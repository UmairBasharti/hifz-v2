package com.hifzai.tajweedsdk

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.SystemClock

/**
 * "▶ Me": the learner's own recitation kept in memory as 16-bit PCM so a marked word can be heard again
 * (UI_UX_SPEC §5.5). Only while the setting "Keep my last take for replay" is on (default on); at most 15 minutes, the
 * oldest audio overwritten first; cleared when the session ends or the setting is turned off. Never uploaded; written
 * to a file only when the learner taps Save or Share (RecordingFile.kt, rule 9).
 *
 * Memory is taken one minute (1.9 MB) at a time as audio arrives, so a short session holds a few MB instead of the
 * whole 15 minutes (28.8 MB) from launch (#19). Playback streams from the buffer on its own thread in small pieces,
 * so nothing long is copied on the caller's thread, and each player is released when it finishes.
 */
class ReplayBuffer {
    private val segments = arrayOfNulls<ShortArray>(SEGMENT_COUNT)
    // Session position (in samples) of the next sample written, and how many samples are held
    private var writtenUpTo = 0L
    private var held = 0L
    @Volatile private var kept = true
    @Volatile private var track: AudioTrack? = null

    // Appends one block, converting float samples to 16-bit; nothing is kept while the setting is off
    @Synchronized
    fun add(block: FloatArray) {
        if (!kept) return
        for (sample in block) {
            write(writtenUpTo, (sample.coerceIn(-1f, 1f) * Short.MAX_VALUE).toInt().toShort())
            writtenUpTo++
        }
        held = minOf(CAPACITY_SAMPLES.toLong(), held + block.size)
    }

    // "Keep my last take" turned on or off; off forgets what is held at once (rule 9, #20)
    fun keep(on: Boolean) {
        kept = on
        if (!on) clear()
    }

    // Plays the audio between two session times (ms), clipped to what is still held; false if none of it is, or if the
    // phone could not make a player
    fun play(fromMs: Long, toMs: Long): Boolean {
        val range = heldRange(fromMs, toMs) ?: return false
        stopPlayback()
        val player = runCatching { buildTrack() }.getOrNull() ?: return false
        val started = runCatching { player.play() }.isSuccess
        if (!started) {
            runCatching { player.release() }
            return false
        }
        synchronized(this) { track = player }
        Thread { stream(player, range.first, range.second) }.apply { isDaemon = true }.start()
        return true
    }

    // Stops any replay in progress and releases its player
    @Synchronized
    fun stopPlayback() {
        val player = track ?: return
        track = null
        runCatching { player.stop() }
        runCatching { player.release() }
    }

    // A new recitation run whose first sample sits at this session time. A run that continues the same session keeps
    // the earlier runs, with silence for the gap between them (owner, 2026-11-21: clearing here lost everything before
    // the last pause, so "Listen to yourself" started late and its seek bar pointed at audio that was gone). A new
    // session (its time starts again) or a gap longer than the buffer starts afresh
    @Synchronized
    fun restartAt(sessionMs: Long) {
        val start = sessionMs * MicCapture.SAMPLE_RATE / 1000
        if (start < writtenUpTo || start - writtenUpTo >= CAPACITY_SAMPLES) {
            clearHeld()
            writtenUpTo = start
            return
        }
        val gap = start - writtenUpTo
        while (writtenUpTo < start) {
            write(writtenUpTo, 0)
            writtenUpTo++
        }
        held = minOf(CAPACITY_SAMPLES.toLong(), held + gap)
    }

    // The sample positions held between two session times, for the learner's Save or Share; null when none are
    fun range(fromMs: Long, toMs: Long): Pair<Long, Long>? = heldRange(fromMs, toMs)

    // How many samples were ever written (changes with every new sample): a file made for Save or Share is reused
    // while this and its session times are the same
    @Synchronized
    fun writtenSamples(): Long = writtenUpTo

    // Copies held samples from a position into `piece` for the learner's Save or Share; 0 once they are no longer held
    fun read(position: Long, to: Long, piece: ShortArray): Int = copyPiece(position, to, piece)

    // Forgets every sample and gives the memory back (the session ended or the setting was turned off)
    @Synchronized
    fun clear() {
        stopPlayback()
        clearHeld()
        writtenUpTo = 0
    }

    // Drops the samples and their memory
    private fun clearHeld() {
        segments.fill(null)
        held = 0
    }

    // Writes one sample at a session position, taking a segment's memory the first time it is written
    private fun write(position: Long, value: Short) {
        val index = (position % CAPACITY_SAMPLES).toInt()
        val segmentIndex = index / SEGMENT_SAMPLES
        val segment = segments[segmentIndex] ?: ShortArray(SEGMENT_SAMPLES).also { segments[segmentIndex] = it }
        segment[index % SEGMENT_SAMPLES] = value
    }

    // The sample positions to play for two session times, clipped to what is held; null when nothing is
    @Synchronized
    private fun heldRange(fromMs: Long, toMs: Long): Pair<Long, Long>? {
        val from = maxOf(writtenUpTo - held, fromMs * MicCapture.SAMPLE_RATE / 1000)
        val to = minOf(writtenUpTo, toMs * MicCapture.SAMPLE_RATE / 1000)
        return if (to > from) Pair(from, to) else null
    }

    // Copies the next piece of a clip into `piece`; 0 when that audio is no longer held (overwritten or cleared)
    @Synchronized
    private fun copyPiece(position: Long, to: Long, piece: ShortArray): Int {
        if (position < writtenUpTo - held) return 0
        val count = minOf(piece.size.toLong(), to - position, writtenUpTo - position).toInt()
        for (offset in 0 until count) {
            val index = ((position + offset) % CAPACITY_SAMPLES).toInt()
            piece[offset] = segments[index / SEGMENT_SAMPLES]?.get(index % SEGMENT_SAMPLES) ?: 0
        }
        return count
    }

    // Writes a clip to the player piece by piece until it is done or the player is replaced, lets the last piece play
    // out, then releases the player if nothing else took over
    private fun stream(player: AudioTrack, from: Long, to: Long) {
        val piece = ShortArray(STREAM_CHUNK_SAMPLES)
        var position = from
        while (position < to && track === player) {
            val count = copyPiece(position, to, piece)
            if (count <= 0) break
            val written = runCatching { player.write(piece, 0, count) }.getOrDefault(-1)
            if (written <= 0) break
            position += written
        }
        waitUntilPlayed(player, (position - from).toInt())
        synchronized(this) {
            if (track === player) stopPlayback()
        }
    }

    // Waits until the player has played `frames` frames, it is replaced, or a little longer than the clip lasts
    private fun waitUntilPlayed(player: AudioTrack, frames: Int) {
        val deadline = SystemClock.elapsedRealtime() + frames * 1000L / MicCapture.SAMPLE_RATE + PLAY_OUT_GRACE_MS
        while (track === player && SystemClock.elapsedRealtime() < deadline) {
            val played = runCatching { player.playbackHeadPosition }.getOrDefault(frames)
            if (played >= frames) return
            Thread.sleep(PLAY_OUT_POLL_MS)
        }
    }

    // A streaming AudioTrack for one clip, routed as speech
    private fun buildTrack(): AudioTrack = AudioTrack.Builder()
        .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
        .setAudioFormat(AudioFormat.Builder().setSampleRate(MicCapture.SAMPLE_RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
        .setTransferMode(AudioTrack.MODE_STREAM)
        .setBufferSizeInBytes(maxOf(AudioTrack.getMinBufferSize(MicCapture.SAMPLE_RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT), STREAM_CHUNK_SAMPLES * 2) * 2)
        .build()

    companion object {
        // 15 minutes: a long surah (Ar-Rahman) lost its first ayahs to the old 5 minutes (owner, 2026-11-22)
        private const val CAPACITY_SECONDS = 900
        const val CAPACITY_SAMPLES = MicCapture.SAMPLE_RATE * CAPACITY_SECONDS
        // Memory is taken a minute at a time
        private const val SEGMENT_SAMPLES = MicCapture.SAMPLE_RATE * 60
        private const val SEGMENT_COUNT = CAPACITY_SAMPLES / SEGMENT_SAMPLES
        // One piece written to the streaming track (0.25 s)
        private const val STREAM_CHUNK_SAMPLES = MicCapture.SAMPLE_RATE / 4
        private const val PLAY_OUT_POLL_MS = 50L
        private const val PLAY_OUT_GRACE_MS = 1000L
    }
}
