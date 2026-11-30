package com.hifzai.tajweedsdk

import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.sqrt

/** One reading of the microphone level, in dBFS, for the meter and the "move closer" hint. */
class LevelReading(val rmsDb: Double, val peakDb: Double, val clipping: Boolean, val quiet: Boolean)

/**
 * Measures every 20 ms block: RMS and peak in dBFS, clipping, and how long the input has been quiet (a breath pause,
 * which is where a take may be renewed). Readings go out ten times a second (enough for the mic button's ring, and
 * fewer events for JavaScript, #11); the loudest block of each interval is reported, so a short peak is never hidden.
 */
class LevelMeter(private val onReading: (LevelReading) -> Unit) {
    private var quietBlocks = 0
    private var blocksSinceReport = 0
    private var loudestRmsDb = SILENCE_DB
    private var loudestPeakDb = SILENCE_DB
    private var clippedSinceReport = false

    // Measures one block and reports when an interval is complete
    fun add(samples: FloatArray) {
        var sumOfSquares = 0.0
        var peak = 0f
        for (sample in samples) {
            sumOfSquares += sample * sample
            peak = maxOf(peak, abs(sample))
        }
        val rmsDb = toDb(sqrt(sumOfSquares / maxOf(1, samples.size)))
        val peakDb = toDb(peak.toDouble())
        quietBlocks = if (rmsDb < QUIET_DB) quietBlocks + 1 else 0
        loudestRmsDb = maxOf(loudestRmsDb, rmsDb)
        loudestPeakDb = maxOf(loudestPeakDb, peakDb)
        clippedSinceReport = clippedSinceReport || peakDb >= CLIPPING_DB
        blocksSinceReport++
        if (blocksSinceReport >= BLOCKS_PER_REPORT) report()
    }

    // True once the input has been quiet for a breath pause (300 ms)
    fun inPause(): Boolean = quietBlocks >= PAUSE_BLOCKS

    // Sends the interval's loudest reading and starts the next interval
    private fun report() {
        onReading(LevelReading(loudestRmsDb, loudestPeakDb, clippedSinceReport, quietBlocks >= PAUSE_BLOCKS))
        blocksSinceReport = 0
        loudestRmsDb = SILENCE_DB
        loudestPeakDb = SILENCE_DB
        clippedSinceReport = false
    }

    // 20·log10(amplitude), floored at −90 dBFS
    private fun toDb(amplitude: Double): Double = if (amplitude <= 0.0) SILENCE_DB else maxOf(SILENCE_DB, 20 * log10(amplitude))

    companion object {
        private const val SILENCE_DB = -90.0
        // [P0] Phase 0 recordings: speech −30…−15 dBFS, the room −55…−45 dBFS, road noise up to −40
        private const val QUIET_DB = -42.0
        private const val CLIPPING_DB = -0.5
        private const val PAUSE_BLOCKS = 15
        private const val BLOCKS_PER_REPORT = 5
    }
}
