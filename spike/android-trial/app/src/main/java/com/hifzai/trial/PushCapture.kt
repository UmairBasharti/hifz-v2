package com.hifzai.trial

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.SystemClock
import kotlinx.coroutines.channels.SendChannel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.isActive

/** One block of microphone audio and the moment it was read, for latency measurement. */
class CapturedBuffer(val samples: FloatArray, val capturedAtMs: Long)

/**
 * Capture strategy A (ARCHITECTURE §4.3): our own AudioRecord on the VOICE_RECOGNITION source, 16 kHz mono float,
 * with no noise suppression, echo cancelling or gain control attached. Its blocks feed `session.push`.
 */
class PushCapture(private val sampleRate: Int = SAMPLE_RATE) {
    // Records until the coroutine is cancelled, sending 20 ms blocks to the channel; the caller must hold RECORD_AUDIO
    @SuppressLint("MissingPermission")
    suspend fun run(output: SendChannel<CapturedBuffer>) {
        val blockSamples = sampleRate / 50
        val minimumBytes = AudioRecord.getMinBufferSize(sampleRate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_FLOAT)
        val record = AudioRecord(
            MediaRecorder.AudioSource.VOICE_RECOGNITION,
            sampleRate,
            AudioFormat.CHANNEL_IN_MONO,
            AudioFormat.ENCODING_PCM_FLOAT,
            maxOf(minimumBytes, blockSamples * Float.SIZE_BYTES * 8),
        )
        if (record.state != AudioRecord.STATE_INITIALIZED) {
            record.release()
            error("AudioRecord did not start at $sampleRate Hz (VOICE_RECOGNITION, float). Is the microphone permission granted?")
        }
        try {
            record.startRecording()
            readUntilCancelled(record, blockSamples, output)
        } finally {
            if (record.recordingState == AudioRecord.RECORDSTATE_RECORDING) record.stop()
            record.release()
        }
    }

    // Reads blocking 20 ms blocks and stamps each with the time it arrived
    private suspend fun readUntilCancelled(record: AudioRecord, blockSamples: Int, output: SendChannel<CapturedBuffer>) {
        while (currentCoroutineContext().isActive) {
            val block = FloatArray(blockSamples)
            val samplesRead = record.read(block, 0, blockSamples, AudioRecord.READ_BLOCKING)
            if (samplesRead < 0) error("AudioRecord.read failed with code $samplesRead")
            val samples = if (samplesRead == blockSamples) block else block.copyOf(samplesRead)
            output.send(CapturedBuffer(samples, SystemClock.elapsedRealtime()))
        }
    }

    companion object {
        const val SAMPLE_RATE = 16_000
    }
}
