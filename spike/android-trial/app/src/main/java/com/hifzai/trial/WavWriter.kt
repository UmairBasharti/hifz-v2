package com.hifzai.trial

import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * Writes mono 16-bit PCM WAV, filling in the header sizes on close. Only for the developer's own Phase 0
 * recordings (the data for check 0.8); the product never stores recitation audio.
 */
class WavWriter(val file: File, private val sampleRate: Int) {
    private val output = RandomAccessFile(file, "rw")
    private var dataBytes = 0L
    private var closed = false

    init {
        output.setLength(0)
        output.write(ByteArray(HEADER_BYTES))
    }

    // Appends float samples in -1..1 as 16-bit little-endian PCM
    @Synchronized
    fun write(samples: FloatArray) {
        if (closed) return
        val bytes = ByteArray(samples.size * 2)
        for (index in samples.indices) {
            val value = (samples[index].coerceIn(-1f, 1f) * 32767f).toInt()
            bytes[index * 2] = (value and 0xff).toByte()
            bytes[index * 2 + 1] = ((value shr 8) and 0xff).toByte()
        }
        output.write(bytes)
        dataBytes += bytes.size
    }

    // Fills in the RIFF header now that the data length is known, and closes the file (safe to call twice)
    @Synchronized
    fun close() {
        if (closed) return
        closed = true
        output.seek(0)
        output.write(header())
        output.close()
    }

    // Builds the 44-byte header for mono 16-bit PCM
    private fun header(): ByteArray {
        val buffer = ByteBuffer.allocate(HEADER_BYTES).order(ByteOrder.LITTLE_ENDIAN)
        buffer.put("RIFF".toByteArray(Charsets.US_ASCII))
        buffer.putInt((36 + dataBytes).toInt())
        buffer.put("WAVE".toByteArray(Charsets.US_ASCII))
        buffer.put("fmt ".toByteArray(Charsets.US_ASCII))
        buffer.putInt(16)
        buffer.putShort(1.toShort()) // PCM
        buffer.putShort(1.toShort()) // mono
        buffer.putInt(sampleRate)
        buffer.putInt(sampleRate * 2)
        buffer.putShort(2.toShort()) // bytes per frame
        buffer.putShort(16.toShort()) // bits per sample
        buffer.put("data".toByteArray(Charsets.US_ASCII))
        buffer.putInt(dataBytes.toInt())
        return buffer.array()
    }

    private companion object {
        const val HEADER_BYTES = 44
    }
}
