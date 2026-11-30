package com.hifzai.trial

import android.os.SystemClock
import kotlinx.coroutines.channels.SendChannel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Plays a saved take back as if it were the microphone: the same 20 ms blocks at the same pace, starting again
 * at the end, so the 30-minute soak (check 0.3) runs on real recitation with nobody reciting next to the phone.
 */
class ReplayCapture(val file: File) {
    private val samples: FloatArray = readWav(file)

    val durationMs: Long get() = samples.size * 1000L / PushCapture.SAMPLE_RATE

    // Sends each 20 ms block when a microphone would have delivered it, until the coroutine is cancelled
    suspend fun run(output: SendChannel<CapturedBuffer>) {
        val startedAt = SystemClock.elapsedRealtime()
        var blocksSent = 0L
        var position = 0
        while (currentCoroutineContext().isActive) {
            delay(startedAt + (blocksSent + 1) * BLOCK_MS - SystemClock.elapsedRealtime())
            val end = minOf(position + BLOCK_SAMPLES, samples.size)
            output.send(CapturedBuffer(samples.copyOfRange(position, end), SystemClock.elapsedRealtime()))
            blocksSent++
            position = if (end == samples.size) 0 else end
        }
    }

    companion object {
        private const val BLOCK_MS = 20L
        private const val BLOCK_SAMPLES = PushCapture.SAMPLE_RATE / 50
        private const val HEADER_BYTES = 44
        const val SOAK_AUDIO_NAME = "soak-audio.wav"

        // What a replay soak plays: soak-audio.wav if the developer copied one in with adb, otherwise the newest
        // take saved with WAV on that holds at least a second of audio, or null if there is neither
        fun soakAudio(folder: File): File? {
            val copiedIn = File(folder, SOAK_AUDIO_NAME)
            if (copiedIn.isFile) return copiedIn
            val takes = folder.listFiles { file -> file.name.startsWith("take-") && file.name.endsWith(".wav") }
            return takes
                ?.filter { file -> file.length() > HEADER_BYTES + PushCapture.SAMPLE_RATE * 2 }
                ?.maxByOrNull { file -> file.name }
        }

        // Reads a mono 16-bit 16 kHz WAV as written by WavWriter (44-byte header) into samples in -1..1
        private fun readWav(file: File): FloatArray {
            val bytes = file.readBytes()
            require(bytes.size > HEADER_BYTES && String(bytes, 0, 4, Charsets.US_ASCII) == "RIFF") {
                "${file.name} is not a WAV file"
            }
            val header = ByteBuffer.wrap(bytes, 0, HEADER_BYTES).order(ByteOrder.LITTLE_ENDIAN)
            val channels = header.getShort(22).toInt()
            val sampleRate = header.getInt(24)
            val bitsPerSample = header.getShort(34).toInt()
            require(channels == 1 && sampleRate == PushCapture.SAMPLE_RATE && bitsPerSample == 16) {
                "${file.name} must be mono 16-bit at ${PushCapture.SAMPLE_RATE} Hz, but it is $channels channel(s), $bitsPerSample-bit, $sampleRate Hz"
            }
            val data = ByteBuffer.wrap(bytes, HEADER_BYTES, bytes.size - HEADER_BYTES).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
            val samples = FloatArray(data.remaining())
            for (index in samples.indices) {
                samples[index] = data.get(index) / 32768f
            }
            return samples
        }
    }
}
