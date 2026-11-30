package com.hifzai.tajweedsdk

import android.annotation.SuppressLint
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.AudioRouting
import android.media.MediaRecorder
import android.media.audiofx.AcousticEchoCanceler
import android.media.audiofx.AudioEffect
import android.media.audiofx.AutomaticGainControl
import android.media.audiofx.NoiseSuppressor
import android.os.Build
import android.os.SystemClock
import android.util.Log
import kotlinx.coroutines.channels.SendChannel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.isActive

/** One 20 ms block of microphone audio and the moment it was read. */
class CapturedBlock(val samples: FloatArray, val capturedAtMs: Long)

/** The system gave the microphone to something with priority (a phone call): the run pauses, as when the app leaves. */
class MicrophoneTaken : Exception("A call or another app with priority took the microphone")

/**
 * Capture strategy A (ARCHITECTURE §4.3): our own AudioRecord on the VOICE_RECOGNITION source, 16 kHz mono float, with
 * Android's noise suppression, echo cancelling and gain control switched off. It records until cancelled and reopens
 * itself when the input device changes (a headset plugged in or out), so the stream of blocks never stops. When the
 * system silences it for a call (Android 10 and later deliver zeros instead of stopping the recorder), it stops with
 * [MicrophoneTaken] rather than recording silence (#13).
 */
class MicCapture(private val onEvent: (String) -> Unit) {
    @Volatile private var routeChanged = false
    @Volatile private var currentDeviceId: Int? = null

    // Records 20 ms blocks into the channel until the coroutine is cancelled; the caller holds RECORD_AUDIO
    suspend fun run(output: SendChannel<CapturedBlock>) {
        while (currentCoroutineContext().isActive) {
            val record = openRecord()
            val effects = disablePreprocessing(record.audioSessionId)
            routeChanged = false
            currentDeviceId = null
            val listener = AudioRouting.OnRoutingChangedListener { router -> noteRoute(router.routedDevice?.id) }
            record.addOnRoutingChangedListener(listener, null)
            try {
                record.startRecording()
                noteRoute(record.routedDevice?.id)
                readUntilRouteChanges(record, output)
            } finally {
                record.removeOnRoutingChangedListener(listener)
                if (record.recordingState == AudioRecord.RECORDSTATE_RECORDING) record.stop()
                record.release()
                effects.forEach { it.release() }
            }
            if (routeChanged) onEvent("Input device changed (${describeDevice(record.routedDevice)}): microphone reopened")
        }
    }

    // Remembers the input device and flags a real change of device. Android also reports the first route right after
    // recording starts; treating that as a change reopened the microphone every 300 ms on the Redmi (2026-11-20)
    private fun noteRoute(deviceId: Int?) {
        if (deviceId == null) return
        val previous = currentDeviceId
        currentDeviceId = deviceId
        if (previous != null && previous != deviceId) routeChanged = true
    }

    // A VOICE_RECOGNITION recorder at 16 kHz mono float, marked privacy-sensitive so no other app records at the same time
    @SuppressLint("MissingPermission")
    private fun openRecord(): AudioRecord {
        val format = AudioFormat.Builder()
            .setSampleRate(SAMPLE_RATE)
            .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
            .setEncoding(AudioFormat.ENCODING_PCM_FLOAT)
            .build()
        val minimumBytes = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_FLOAT)
        val builder = AudioRecord.Builder()
            .setAudioSource(MediaRecorder.AudioSource.VOICE_RECOGNITION)
            .setAudioFormat(format)
            .setBufferSizeInBytes(maxOf(minimumBytes, BLOCK_SAMPLES * Float.SIZE_BYTES * 16))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) builder.setPrivacySensitive(true)
        val record = builder.build()
        if (record.state != AudioRecord.STATE_INITIALIZED) {
            record.release()
            error("The microphone did not open at $SAMPLE_RATE Hz (VOICE_RECOGNITION, float). Is the microphone permission granted?")
        }
        return record
    }

    // Some phones attach noise suppression, echo cancelling or gain control to this source by default. Creating each
    // effect on the recorder's session and disabling it switches the default off; the instances are kept until the
    // recorder closes, and what the phone had is reported
    private fun disablePreprocessing(sessionId: Int): List<AudioEffect> {
        val effects = mutableListOf<AudioEffect>()
        val found = mutableListOf<String>()
        if (NoiseSuppressor.isAvailable()) NoiseSuppressor.create(sessionId)?.let { effects.add(it); found.add("noise suppression${if (it.enabled) " (on by default)" else ""}") }
        if (AcousticEchoCanceler.isAvailable()) AcousticEchoCanceler.create(sessionId)?.let { effects.add(it); found.add("echo cancelling${if (it.enabled) " (on by default)" else ""}") }
        if (AutomaticGainControl.isAvailable()) AutomaticGainControl.create(sessionId)?.let { effects.add(it); found.add("gain control${if (it.enabled) " (on by default)" else ""}") }
        effects.forEach { effect -> runCatching { effect.setEnabled(false) } }
        val report = if (found.isEmpty()) "none available" else "${found.joinToString()}, all switched off"
        onEvent("Microphone pre-processing: $report")
        Log.i(TAG, "Pre-processing on session $sessionId: $report")
        return effects
    }

    // Reads blocking 20 ms blocks, stamping each with the time it arrived, until cancelled or the route changes
    private suspend fun readUntilRouteChanges(record: AudioRecord, output: SendChannel<CapturedBlock>) {
        var blocksRead = 0
        var silencedChecks = 0
        while (currentCoroutineContext().isActive && !routeChanged) {
            val block = FloatArray(BLOCK_SAMPLES)
            val samplesRead = record.read(block, 0, BLOCK_SAMPLES, AudioRecord.READ_BLOCKING)
            if (samplesRead < 0) error("The microphone stopped delivering audio (AudioRecord.read returned $samplesRead)")
            val samples = if (samplesRead == BLOCK_SAMPLES) block else block.copyOf(samplesRead)
            output.send(CapturedBlock(samples, SystemClock.elapsedRealtime()))
            blocksRead++
            if (blocksRead % SILENCE_CHECK_BLOCKS != 0) continue
            silencedChecks = if (isSilencedBySystem(record)) silencedChecks + 1 else 0
            if (silencedChecks >= SILENCED_CHECKS_TO_STOP) throw MicrophoneTaken()
        }
    }

    // True when the system is feeding this recorder silence because something with priority (a call) has the
    // microphone; Android 9 and older cannot tell, and stop the recorder or take audio focus instead
    private fun isSilencedBySystem(record: AudioRecord): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return false
        return runCatching { record.activeRecordingConfiguration?.isClientSilenced == true }.getOrDefault(false)
    }

    // "built-in microphone", "wired headset", … for the route change message
    private fun describeDevice(device: AudioDeviceInfo?): String = when (device?.type) {
        null -> "unknown"
        AudioDeviceInfo.TYPE_BUILTIN_MIC -> "built-in microphone"
        AudioDeviceInfo.TYPE_WIRED_HEADSET -> "wired headset"
        AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_DEVICE -> "USB microphone"
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> "Bluetooth headset"
        else -> "device type ${device.type}"
    }

    companion object {
        const val SAMPLE_RATE = 16_000
        const val BLOCK_SAMPLES = SAMPLE_RATE / 50
        private const val TAG = "TajweedSdk"
        // Whether the system silenced the recorder is asked every half second; two answers in a row stop the run
        private const val SILENCE_CHECK_BLOCKS = 25
        private const val SILENCED_CHECKS_TO_STOP = 2
    }
}
