package com.hifzai.trial

import ai.quranlab.tajweedformer.TajweedDecoded
import org.json.JSONObject
import kotlin.math.ceil

// A token's time is the start of a 40 ms frame, so its sound ends at lastMs + 40
private const val TOKEN_FRAME_MS = 40L

/** Remembers when each pushed block was captured, to turn a position in the take's audio into a wall-clock time. */
class AudioClock(private val sampleRate: Int) {
    private val blockEndSamples = ArrayList<Long>()
    private val blockCapturedAtMs = ArrayList<Long>()
    private var totalSamples = 0L

    // Notes that the next block of audio (this many samples) was captured at this time
    @Synchronized
    fun add(sampleCount: Int, capturedAtMs: Long) {
        totalSamples += sampleCount
        blockEndSamples.add(totalSamples)
        blockCapturedAtMs.add(capturedAtMs)
    }

    // The capture time of the block holding the audio at audioMs (the last block when audioMs is past the end)
    @Synchronized
    fun captureTimeOf(audioMs: Long): Long? {
        if (blockEndSamples.isEmpty()) return null
        val sampleIndex = audioMs * sampleRate / 1000
        var low = 0
        var high = blockEndSamples.size - 1
        while (low < high) {
            val middle = (low + high) ushr 1
            if (blockEndSamples[middle] > sampleIndex) high = middle else low = middle + 1
        }
        return blockCapturedAtMs[low]
    }
}

/**
 * Check 0.2: the time from the end of each sound (token) to the moment a chunk on screen reports it as settled.
 * The model emits no word bars in connected recitation, so word ends can't be read from the heard tokens; every
 * word ends on one of these tokens, so their spread stands in for word-end latency until the Tracker aligns words.
 * Tokens settled only by the take's final chunk are left out (the end of the take forced them).
 * Push takes know when each sample was captured, so their numbers are exact (to within one 20 ms block);
 * listen takes estimate capture time from when the take started, so theirs are approximate.
 */
class LatencyMeter(private val wordBarId: Int, private val captureTimeOfAudioMs: (Long) -> Long?) {
    private var measuredUpTo = 0
    val tokenLatenciesMs = mutableListOf<Long>()

    // Called for every chunk as it arrives: measures each sound token that became settled in it
    fun onChunk(decoded: TajweedDecoded, arrivedAtMs: Long) {
        val tokens = decoded.tokens
        val settledNow = minOf(decoded.settled, tokens.size)
        if (!decoded.isFinal) {
            for (index in measuredUpTo until settledNow) {
                if (tokens[index].id != wordBarId) measure(tokens[index].lastMs, arrivedAtMs)
            }
        }
        measuredUpTo = maxOf(measuredUpTo, settledNow)
    }

    // Records arrival time minus the capture time of the moment the sound ended
    private fun measure(lastMs: Long, arrivedAtMs: Long) {
        val soundEndedAtMs = captureTimeOfAudioMs(lastMs + TOKEN_FRAME_MS) ?: return
        tokenLatenciesMs.add(arrivedAtMs - soundEndedAtMs)
    }
}

/** Sums how long session.push took against how much audio it carried: the real-time factor behind check 0.3. */
class ComputeTally(private val sampleRate: Int) {
    private var computeMs = 0L
    private var audioSamples = 0L
    private var slowestPushMs = 0L
    private var worstQueueDelayMs = 0L

    // Adds one push: how long the engine took, how many samples it carried, how long they waited to be pushed
    @Synchronized
    fun add(pushMs: Long, samples: Int, queueDelayMs: Long) {
        computeMs += pushMs
        audioSamples += samples
        slowestPushMs = maxOf(slowestPushMs, pushMs)
        worstQueueDelayMs = maxOf(worstQueueDelayMs, queueDelayMs)
    }

    // Returns the totals since the last call and starts a new window
    @Synchronized
    fun takeWindow(): JSONObject {
        val audioMs = audioSamples * 1000 / sampleRate
        val realTimeFactor = if (audioMs > 0) computeMs.toDouble() / audioMs else 0.0
        val window = JSONObject()
            .put("computeMs", computeMs)
            .put("audioMs", audioMs)
            .put("realTimeFactor", realTimeFactor)
            .put("slowestPushMs", slowestPushMs)
            .put("worstQueueDelayMs", worstQueueDelayMs)
        computeMs = 0
        audioSamples = 0
        slowestPushMs = 0
        worstQueueDelayMs = 0
        return window
    }
}

/** Percentiles for the log lines. */
object Stats {
    // Nearest-rank percentile of a list of milliseconds, or null when the list is empty
    fun percentile(values: List<Long>, percentRank: Int): Long? {
        if (values.isEmpty()) return null
        val sorted = values.sorted()
        val rank = ceil(percentRank / 100.0 * sorted.size).toInt()
        return sorted[(rank - 1).coerceIn(0, sorted.size - 1)]
    }

    // "p50 … · p95 … · max …" for the screen
    fun describe(values: List<Long>): String {
        if (values.isEmpty()) return "nothing measured"
        return "p50 ${percentile(values, 50)} ms · p95 ${percentile(values, 95)} ms · max ${percentile(values, 100)} ms (n=${values.size})"
    }
}
