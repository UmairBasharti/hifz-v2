package com.hifzai.tajweedsdk

import ai.quranlab.tajweedformer.TajweedChunk
import ai.quranlab.tajweedformer.TajweedError
import ai.quranlab.tajweedformer.TajweedEvent
import ai.quranlab.tajweedformer.TajweedModel
import ai.quranlab.tajweedformer.TajweedSession
import ai.quranlab.tajweedformer.TajweedSessionOptions
import ai.quranlab.tajweedformer.TajweedToken
import android.os.SystemClock
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** What a recitation run reports to the module (and on to JavaScript). */
interface RunnerListener {
    fun onTakeStarted(take: Int, sessionStartMs: Long)
    // tentativeUntilMs: where the chunk's tentative tail ends (lastMs of its last unsettled token), null without one
    fun onChunk(take: Int, chunk: TajweedChunk, newlySettled: List<TajweedToken>, tentativeUntilMs: Long?)
    fun onTakeEnded(take: Int, reason: String)
    fun onLevel(reading: LevelReading)
    fun onNote(message: String)
    fun onStopped(reason: String, error: String?)
}

/**
 * One recitation run (ARCHITECTURE §4.3, strategy A). One microphone for the whole run feeds an unbounded queue; one
 * pump drains it into the open SDK session. Takes are renewed before the SDK's 20-minute limit, at a breath pause when
 * possible; while one session finishes and the next opens, the queue holds the audio, so no block is ever dropped.
 * Every session operation runs in the pump, one after another behind a lock: a session opens only after the previous
 * finish() returned, which is what prevents the session_open failures seen with listen() in Phase 0.
 *
 * The microphone can be paused while the app plays a sound (a buzz sound, the qari's luqma, O3 and O4): echo
 * cancelling is off by design, so the model would hear the phone's own speaker. While paused the take goes on with
 * silence in place of the microphone, so its clock stays real time; recording itself never stops, so resuming is
 * instant.
 */
class RecitationRunner(
    private val model: TajweedModel,
    private val contextName: String?,
    private val sessionStartMs: Long,
    private val replay: ReplayBuffer?,
    private val listener: RunnerListener,
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val blocks = Channel<CapturedBlock>(Channel.UNLIMITED)
    private val lifecycle = Mutex()
    private val levelMeter = LevelMeter { reading -> listener.onLevel(reading) }
    private var captureJob: Job? = null
    private var pumpJob: Job? = null
    private var session: TajweedSession? = null
    private var takeJobs: List<Job> = emptyList()
    private var take = -1
    private var pushedSamples = 0L
    private var takeStartSamples = 0L
    @Volatile private var stopReason = "stopped"
    // The microphone is muted for blocks read from mutedFromMs until mutedUntilMs (elapsedRealtime); null: not muted
    @Volatile private var mutedFromMs: Long? = null
    @Volatile private var mutedUntilMs = Long.MAX_VALUE
    @Volatile var running = false
        private set

    // Opens the microphone and the first take
    fun start() {
        running = true
        replay?.restartAt(sessionStartMs)
        captureJob = scope.launch(Dispatchers.IO) { captureUntilCancelled() }
        pumpJob = scope.launch { pumpUntilClosed() }
    }

    // Stops the microphone, pushes what is queued, finishes the take and waits until everything is closed. A run that
    // already ended by itself (a microphone failure, a call) keeps the reason it ended with
    suspend fun stop(reason: String) {
        if (running) {
            running = false
            stopReason = reason
            captureJob?.cancelAndJoin()
            blocks.close()
        }
        pumpJob?.join()
        scope.cancel()
    }

    // Mutes the microphone from now on, until resumeMic
    fun pauseMic() {
        mutedUntilMs = Long.MAX_VALUE
        mutedFromMs = SystemClock.elapsedRealtime()
    }

    // Unmutes the microphone after a short guard, so the end of the sound and its echo in the room are not heard
    fun resumeMic() {
        if (mutedFromMs == null) return
        mutedUntilMs = SystemClock.elapsedRealtime() + RESUME_GUARD_MS
    }

    // Records until cancelled; a microphone failure stops the run with the reason, a call pauses it
    private suspend fun captureUntilCancelled() {
        try {
            MicCapture { message -> listener.onNote(message) }.run(blocks)
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (taken: MicrophoneTaken) {
            stopReason = "interrupted"
            blocks.close()
        } catch (error: Exception) {
            stopReason = "error: ${error.message}"
            blocks.close()
        }
    }

    // Drains the queue into the open take, renewing takes as needed, then closes the last take
    private suspend fun pumpUntilClosed() {
        var failure: String? = null
        try {
            openTake()
            for (captured in blocks) {
                val samples = if (isMuted(captured)) FloatArray(captured.samples.size) else captured.samples
                levelMeter.add(samples)
                replay?.add(samples)
                if (shouldRenew()) renewTake("renewed")
                pushOrRenew(samples)
                pushedSamples += samples.size
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (error: Exception) {
            failure = describe(error)
        } finally {
            closeTake(if (failure == null) stopReason else "error")
        }
        running = false
        captureJob?.cancel()
        listener.onStopped(if (failure == null) stopReason else "error", failure ?: stopReason.removePrefix("error: ").takeIf { stopReason.startsWith("error") })
    }

    // True for a block read while the microphone was paused (or in the guard after resuming)
    private fun isMuted(captured: CapturedBlock): Boolean {
        val from = mutedFromMs ?: return false
        return captured.capturedAtMs >= from && captured.capturedAtMs < mutedUntilMs
    }

    // Renew from 18 minutes of take audio at the next breath pause, and at 19.5 minutes at the latest
    private fun shouldRenew(): Boolean {
        val takeMs = (pushedSamples - takeStartSamples) * 1000 / MicCapture.SAMPLE_RATE
        return takeMs >= HARD_RENEW_MS || (takeMs >= SOFT_RENEW_MS && levelMeter.inPause())
    }

    // Pushes one block; if the SDK closed the take (its 20-minute limit), opens the next take and pushes it there
    private suspend fun pushOrRenew(samples: FloatArray) {
        try {
            session?.push(samples)
        } catch (closed: TajweedError) {
            if (closed.code != "session_closed") throw closed
            renewTake("limit")
            session?.push(samples)
        }
    }

    // Opens a new SDK session (only when none is open) and starts forwarding its chunks. Sharing is checked first:
    // it must be off before every take (rule 10)
    private suspend fun openTake() = lifecycle.withLock {
        check(session == null) { "a take is already open" }
        ModelHolder.keepSharingOff({ message -> listener.onNote(message) })
        val opened = model.session(TajweedSessionOptions(context = contextName, sampleRate = MicCapture.SAMPLE_RATE, heads = HEADS))
        session = opened
        take++
        takeStartSamples = pushedSamples
        val thisTake = take
        listener.onTakeStarted(thisTake, sessionStartMs + pushedSamples * 1000 / MicCapture.SAMPLE_RATE)
        takeJobs = listOf(
            scope.launch { forwardChunks(opened, thisTake) },
            scope.launch { forwardEvents(opened) },
        )
    }

    // Sends each chunk with only the tokens that became settled in it (all remaining ones on the final chunk), and
    // where its tentative tail ends: the reciter is still being heard until then (#51)
    private suspend fun forwardChunks(opened: TajweedSession, thisTake: Int) {
        var emitted = 0
        opened.chunks.collect { chunk ->
            val tokens = chunk.decoded.tokens
            val settled = if (chunk.decoded.isFinal) tokens.size else minOf(chunk.decoded.settled, tokens.size)
            val fresh = if (settled > emitted) tokens.subList(emitted, settled).toList() else emptyList()
            emitted = maxOf(emitted, settled)
            val tentativeUntilMs = if (settled < tokens.size) tokens.last().lastMs else null
            listener.onChunk(thisTake, chunk, fresh, tentativeUntilMs)
        }
    }

    // Reports a take that ended on its own with an error
    private suspend fun forwardEvents(opened: TajweedSession) {
        opened.events.collect { event ->
            if (event is TajweedEvent.Ended && event.error != null) listener.onNote("Take ended: ${event.reason} (${event.error?.code}: ${event.error?.fix})")
        }
    }

    // Finishes the open session, waits for its last chunk to be forwarded, and only then forgets it
    private suspend fun closeTake(reason: String) = lifecycle.withLock {
        val open = session ?: return@withLock
        try {
            open.finish()
        } catch (error: TajweedError) {
            if (error.code != "cancelled") listener.onNote("finish(): ${error.code}")
        }
        takeJobs.forEach { it.join() }
        session = null
        listener.onTakeEnded(take, reason)
    }

    // One take closed, the next opened, with the queue holding the audio in between
    private suspend fun renewTake(reason: String) {
        closeTake(reason)
        openTake()
    }

    // A readable failure; a TajweedError carries its own code and fix
    private fun describe(error: Exception): String = if (error is TajweedError) "${error.code}: ${error.message} (${error.fix})" else "${error.javaClass.simpleName}: ${error.message}"

    companion object {
        val HEADS = listOf("log_probs", "inter1_log_probs", "timing_log_probs")
        private const val SOFT_RENEW_MS = 18 * 60_000L
        private const val HARD_RENEW_MS = 19 * 60_000L + 30_000L
        // After resuming, the microphone stays muted this long more: the phone's sound and its echo fade out
        private const val RESUME_GUARD_MS = 150L
    }
}
