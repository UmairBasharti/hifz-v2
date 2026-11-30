package com.hifzai.tajweedsdk

import android.app.Activity
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.MediaMuxer
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.annotation.RequiresApi
import androidx.core.content.FileProvider
import java.io.File
import java.nio.ByteOrder

/**
 * The learner's own Save and Share of a session's recording (owner decision 2026-11-27, rule 9). The audio held in
 * memory for "Listen to yourself" is encoded once to an M4A (AAC) file in the app's cache, and that file serves both
 * Save and Share while no new audio arrives; Save copies it into the phone's Music/HifzAI folder, Share hands it to the
 * app the learner picks in Android's share sheet. Our code sends nothing itself. The cache file is deleted when a new
 * recording replaces it, and when the module starts.
 */
object RecordingFile {
    // AAC at 48 kbit/s: about 0.36 MB a minute for 16 kHz speech (16-bit WAV would be 1.9 MB)
    private const val BIT_RATE = 48_000
    private const val MIME_TYPE = "audio/mp4"
    private const val FOLDER = "HifzAI"
    private const val CACHE_FOLDER = "recordings"
    // One piece of audio handed to the encoder at most (1 s; less when its input buffer is smaller)
    private const val PIECE_SAMPLES = MicCapture.SAMPLE_RATE
    // How long one wait for the encoder lasts when it had nothing to give and could take nothing (#64: waiting on every
    // poll made Save slow on the phone)
    private const val TIMEOUT_US = 5_000L
    // Waits for the encoder at most this many times TIMEOUT_US (5 s) in a row before giving up
    private const val MAX_IDLE_WAITS = 1000

    // The last file made, and what it was made from (session times and samples written), so Share after Save reuses it
    private var lastFile: File? = null
    private var lastKey: String? = null

    // What one encoding has done so far
    private class Encoding(val from: Long, val to: Long) {
        var position = from
        var inputDone = false
        var outputDone = false
        var track = -1
        var idleWaits = 0
        val piece = ShortArray(PIECE_SAMPLES)
    }

    // Encodes the held audio between two session times to an M4A in the cache, named for the learner (the surah, the
    // ayahs, the date). Throws with what failed; nothing is left behind when it does
    @Synchronized
    fun encode(context: Context, replay: ReplayBuffer, fromMs: Long, toMs: Long, name: String): File {
        val range = replay.range(fromMs, toMs) ?: throw IllegalStateException("No recitation is held in memory to save")
        val key = "$fromMs-$toMs-${replay.writtenSamples()}"
        val reusable = lastFile
        if (key == lastKey && reusable != null && reusable.exists()) return reusable
        clearCache(context)
        val folder = File(context.cacheDir, CACHE_FOLDER).apply { mkdirs() }
        val file = File(folder, "${safeName(name)}.m4a")
        try {
            writeM4a(replay, Encoding(range.first, range.second), file)
        } catch (failure: Exception) {
            file.delete()
            throw failure
        }
        lastFile = file
        lastKey = key
        return file
    }

    // Copies a recording into the phone's Music/HifzAI folder, where music and file apps find it (Android 10 and later,
    // no permission needed); returns the folder and name it was saved under
    @RequiresApi(Build.VERSION_CODES.Q)
    fun saveToMusic(context: Context, file: File): String {
        val resolver = context.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.Audio.Media.DISPLAY_NAME, file.name)
            put(MediaStore.Audio.Media.MIME_TYPE, MIME_TYPE)
            put(MediaStore.Audio.Media.RELATIVE_PATH, "${Environment.DIRECTORY_MUSIC}/$FOLDER")
            put(MediaStore.Audio.Media.IS_PENDING, 1)
        }
        val uri = resolver.insert(MediaStore.Audio.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), values)
            ?: throw IllegalStateException("Android did not make a new file in Music/$FOLDER")
        try {
            copyInto(context, file, uri)
        } catch (failure: Exception) {
            resolver.delete(uri, null, null)
            throw failure
        }
        resolver.update(uri, ContentValues().apply { put(MediaStore.Audio.Media.IS_PENDING, 0) }, null, null)
        return "Music/$FOLDER/${file.name}"
    }

    // Opens Android's share sheet with a recording, so the learner picks where it goes (WhatsApp, Drive, email...)
    fun share(activity: Activity, file: File, title: String) {
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.recordings", file)
        val send = Intent(Intent.ACTION_SEND).apply {
            type = MIME_TYPE
            putExtra(Intent.EXTRA_STREAM, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        activity.startActivity(Intent.createChooser(send, title))
    }

    // Deletes the files made for an earlier Save or Share
    @Synchronized
    fun clearCache(context: Context) {
        File(context.cacheDir, CACHE_FOLDER).listFiles()?.forEach { it.delete() }
        lastFile = null
        lastKey = null
    }

    // A file name Android accepts: letters, digits, spaces and - _ . ( ) ' kept, anything else a dash
    private fun safeName(name: String): String {
        val cleaned = name.map { character -> if (character.isLetterOrDigit() || character in " -_.()'") character else '-' }.joinToString("")
        return cleaned.trim().ifEmpty { "HifzAI recitation" }
    }

    // Copies the cache file into the new file Android made in Music
    private fun copyInto(context: Context, file: File, uri: Uri) {
        val output = context.contentResolver.openOutputStream(uri) ?: throw IllegalStateException("Android did not open the new file in Music/$FOLDER")
        output.use { stream -> file.inputStream().use { input -> input.copyTo(stream) } }
    }

    // Runs the AAC encoder over the held audio and writes its output into an MP4 container
    private fun writeM4a(replay: ReplayBuffer, encoding: Encoding, file: File) {
        val format = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, MicCapture.SAMPLE_RATE, 1).apply {
            setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
            setInteger(MediaFormat.KEY_BIT_RATE, BIT_RATE)
            setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, PIECE_SAMPLES * 2)
        }
        val encoder = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
        val muxer = MediaMuxer(file.path, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
        try {
            encoder.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
            encoder.start()
            pump(replay, encoder, muxer, encoding)
            muxer.stop()
        } finally {
            runCatching { encoder.stop() }
            runCatching { encoder.release() }
            runCatching { muxer.release() }
        }
    }

    // Feeds the encoder the held audio and writes what it gives back, until its last piece is out. Each round gives it
    // every input buffer it has free and takes every piece it has ready, without waiting; it waits briefly only when it
    // could do neither
    private fun pump(replay: ReplayBuffer, encoder: MediaCodec, muxer: MediaMuxer, encoding: Encoding) {
        val info = MediaCodec.BufferInfo()
        while (!encoding.outputDone) {
            var progressed = false
            while (!encoding.inputDone && feedInput(replay, encoder, encoding, 0L)) progressed = true
            if (drainOutput(encoder, muxer, info, encoding, 0L)) progressed = true
            if (progressed) encoding.idleWaits = 0
            if (!progressed && !encoding.outputDone && !drainOutput(encoder, muxer, info, encoding, TIMEOUT_US)) noteIdle(encoding)
        }
    }

    // Gives the encoder the next piece of audio, or the end-of-stream flag once all of it is in (or no longer held);
    // false when it had no free input buffer
    private fun feedInput(replay: ReplayBuffer, encoder: MediaCodec, encoding: Encoding, timeoutUs: Long): Boolean {
        val index = encoder.dequeueInputBuffer(timeoutUs)
        if (index < 0) return false
        val buffer = encoder.getInputBuffer(index) ?: throw IllegalStateException("The audio encoder gave no input buffer")
        val room = minOf(encoding.piece.size, buffer.capacity() / 2).toLong()
        val count = if (encoding.position < encoding.to) replay.read(encoding.position, minOf(encoding.to, encoding.position + room), encoding.piece) else 0
        val timeUs = (encoding.position - encoding.from) * 1_000_000L / MicCapture.SAMPLE_RATE
        if (count <= 0) {
            encoder.queueInputBuffer(index, 0, 0, timeUs, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
            encoding.inputDone = true
            return true
        }
        buffer.clear()
        buffer.order(ByteOrder.nativeOrder()).asShortBuffer().put(encoding.piece, 0, count)
        encoder.queueInputBuffer(index, 0, count * 2, timeUs, 0)
        encoding.position += count
        return true
    }

    // Writes every encoded piece the encoder has ready (waiting up to timeoutUs for the first); the file's audio track
    // starts once the encoder names its format. True when it took anything
    private fun drainOutput(encoder: MediaCodec, muxer: MediaMuxer, info: MediaCodec.BufferInfo, encoding: Encoding, timeoutUs: Long): Boolean {
        var took = false
        var wait = timeoutUs
        while (!encoding.outputDone) {
            val index = encoder.dequeueOutputBuffer(info, wait)
            wait = 0L
            if (index == MediaCodec.INFO_TRY_AGAIN_LATER) return took
            took = true
            if (index == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                encoding.track = muxer.addTrack(encoder.outputFormat)
                muxer.start()
            }
            if (index >= 0) writeOutput(encoder, muxer, index, info, encoding)
        }
        return took
    }

    // Writes one encoded piece into the file (the encoder's own setup piece is not audio) and notes the last one
    private fun writeOutput(encoder: MediaCodec, muxer: MediaMuxer, index: Int, info: MediaCodec.BufferInfo, encoding: Encoding) {
        encoding.idleWaits = 0
        val buffer = encoder.getOutputBuffer(index)
        val isSetup = (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0
        if (buffer != null && info.size > 0 && !isSetup && encoding.track >= 0) {
            buffer.position(info.offset)
            buffer.limit(info.offset + info.size)
            muxer.writeSampleData(encoding.track, buffer, info)
        }
        encoder.releaseOutputBuffer(index, false)
        if ((info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) encoding.outputDone = true
    }

    // Counts the rounds in a row where the encoder took nothing and gave nothing, and gives up when it stops answering
    private fun noteIdle(encoding: Encoding) {
        encoding.idleWaits++
        if (encoding.idleWaits > MAX_IDLE_WAITS) throw IllegalStateException("The audio encoder stopped answering before the end of the recording")
    }
}

/** Hands recording files to the app the learner shares them with (declared in this module's AndroidManifest.xml). */
class RecordingFileProvider : FileProvider()
