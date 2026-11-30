package com.hifzai.trial

import ai.quranlab.tajweedformer.TajweedClient
import ai.quranlab.tajweedformer.TajweedError
import ai.quranlab.tajweedformer.TajweedEvent
import ai.quranlab.tajweedformer.TajweedModel
import ai.quranlab.tajweedformer.TajweedSession
import ai.quranlab.tajweedformer.TajweedSessionOptions
import android.content.Context
import android.os.SystemClock
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.MainScope
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.SendChannel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/** What the screen shows. The runner always calls it on the main thread. */
interface TrialListener {
    fun onLog(line: String)
    fun onHeard(text: String)
    fun onStatus(status: String)
    fun onTakeRunning(running: Boolean)
}

/** Holds the process's one TrialRunner, and so its one TajweedClient, while the screen comes and goes. */
object TrialApp {
    private var instance: TrialRunner? = null

    // Returns the runner, making it on first use with the application context
    fun runner(context: Context): TrialRunner =
        instance ?: TrialRunner(context.applicationContext).also { instance = it }
}

/**
 * Runs the Phase 0 measurements listed in docs/PHASE0.md. The SDK allows one TajweedClient per process,
 * so this object lives for the whole process and the screen only attaches to it.
 */
class TrialRunner(private val appContext: Context) {
    private val scope = MainScope()
    val log = TrialLog(appContext)
    var listener: TrialListener? = null

    private val screenLog = ArrayDeque<String>()
    var statusText = "Model not prepared. Tap Prepare model."
        private set

    private var client: TajweedClient? = null
    private var model: TajweedModel? = null
    private var activeTake: Job? = null
    private var listenSession: TajweedSession? = null
    private var stopSignal = CompletableDeferred<Unit>()
    private var stopRequested = false

    var selectedContext: String? = null
        private set
    var saveWav = false

    // The lines kept for the screen, so a reopened screen shows the history
    fun screenLogText(): String = screenLog.joinToString(separator = "\n", postfix = if (screenLog.isEmpty()) "" else "\n")

    // Forgets the kept lines (the JSONL log on disk is untouched)
    fun clearScreenLog() = screenLog.clear()

    // Checks 0.1, 0.4, 0.9, 0.10: makes the client, downloads the model once, opens it, and records what it is
    fun prepareModel() {
        if (model != null) {
            logLine("Model already open: ${describeModel()}")
            return
        }
        if (BuildConfig.QURANLAB_KEY.isBlank()) {
            logLine("No key. Put QURANLAB_KEY=qlk_v1_… in spike/android-trial/local.properties, then rebuild and reinstall.")
            return
        }
        scope.launch {
            try {
                openModel()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                reportFailure("Prepare model", error)
                setStatus("Model not ready (see log)")
            }
        }
    }

    // Runs the model's own sample clip at full speed: proves the engine works without a microphone, and its speed here
    fun runSampleClip() = startTake("Sample clip") { openedModel ->
        val clip = openedModel.sampleClips.firstOrNull()
        if (clip == null) {
            logLine("This model build has no sample clips.")
            return@startTake
        }
        val startedAt = SystemClock.elapsedRealtime()
        val session = openedModel.listen(clip, sessionOptions(pace = TajweedSessionOptions.Pace.FAST))
        listenSession = session
        var lastText = ""
        session.chunks.collect { chunk -> lastText = chunk.decoded.text }
        val computeMs = SystemClock.elapsedRealtime() - startedAt
        val realTimeFactor = computeMs.toDouble() / clip.durationMs
        heard(lastText)
        logLine("Sample clip ${clip.name} (${clip.durationMs} ms) computed in $computeMs ms: real-time factor ${formatDecimal(realTimeFactor)}")
        log.record(
            "sampleClip",
            JSONObject()
                .put("clip", clip.name)
                .put("clipMs", clip.durationMs)
                .put("computeMs", computeMs)
                .put("realTimeFactor", realTimeFactor)
                .put("context", selectedContext ?: openedModel.defaultContext),
        )
    }

    // Capture strategy B, the SDK's own microphone. With autoRestart a new take starts as soon as one ends,
    // which measures the restart gap (check 0.5)
    fun startListenTake(autoRestart: Boolean) = startTake(if (autoRestart) "Listen (auto-restart)" else "Listen") { openedModel ->
        var previousEndedAt: Long? = null
        do {
            val session = openedModel.listen(sessionOptions(endOnSilenceMs = LISTEN_END_ON_SILENCE_MS))
            val startedAt = SystemClock.elapsedRealtime()
            listenSession = session
            if (stopRequested) finishQuietly(session)
            reportRestartGap(previousEndedAt, startedAt)
            val meter = LatencyMeter(openedModel.tokens.wordBar) { audioMs -> startedAt + audioMs }
            collectTake(session, meter, label = "listen", latencyIsExact = false, compute = null)
            previousEndedAt = SystemClock.elapsedRealtime()
        } while (autoRestart && !stopRequested)
    }

    // Capture strategy A: our own microphone pushed into model.session(). Latency is exact because we know
    // when each block was captured; tap "WAV" first to also save the take for the harness
    fun startPushTake() = startTake("Push") { openedModel ->
        runPushTake(openedModel, maxDurationMs = null, sampleDeviceEveryMinute = false)
    }

    // Check 0.3: push takes back to back for [minutes], sampling battery, temperature and compute every minute.
    // With replayLatestTake the newest WAV take is played into the model instead of the microphone's audio
    // (the microphone still runs), so the soak needs nobody reciting
    fun startSoakTest(minutes: Int, replayLatestTake: Boolean) = startTake(if (replayLatestTake) "Soak $minutes min (replay)" else "Soak $minutes min") { openedModel ->
        val replay = if (replayLatestTake) openReplay() ?: return@startTake else null
        val audio = if (replay == null) "microphone" else "replay of ${replay.file.name}"
        val first = DeviceStats.snapshot(appContext)
        logLine("Soak start: ${first.describe()} · audio: $audio")
        if (first.charging) logLine("Unplug the charger: battery numbers mean nothing while charging.")
        val startedAt = SystemClock.elapsedRealtime()
        val endsAt = startedAt + minutes * 60_000L
        while (!stopRequested && SystemClock.elapsedRealtime() < endsAt) {
            val remainingMs = endsAt - SystemClock.elapsedRealtime()
            runPushTake(openedModel, maxDurationMs = minOf(remainingMs, SOAK_TAKE_MS), sampleDeviceEveryMinute = true, replay = replay)
        }
        val last = DeviceStats.snapshot(appContext)
        val minutesRun = (SystemClock.elapsedRealtime() - startedAt) / 60_000.0
        val batteryDrop = first.batteryPercent - last.batteryPercent
        logLine("Soak end after ${formatDecimal(minutesRun)} min: ${last.describe()} · battery drop $batteryDrop% (passes at ≤ 10% for 30 min)")
        log.record(
            "soakSummary",
            JSONObject()
                .put("minutes", minutesRun)
                .put("audio", audio)
                .put("start", first.toJson())
                .put("end", last.toJson())
                .put("batteryDropPercent", batteryDrop),
        )
    }

    // Steps through default → each model context, for comparing c8_l64 with the default (the fallback in Phase 0)
    fun cycleContext(): String {
        val openedModel = model ?: return "Context: default"
        val choices = listOf<String?>(null) + openedModel.contexts
        val nextIndex = (choices.indexOf(selectedContext) + 1) % choices.size
        selectedContext = choices[nextIndex]
        setStatus("Ready · ${describeModel()}")
        return "Context: ${selectedContext ?: "default"}"
    }

    // Ends the running take: a listen take finishes now, a push take drains its queue first
    fun stop() {
        stopRequested = true
        stopSignal.complete(Unit)
        val session = listenSession ?: return
        scope.launch { finishQuietly(session) }
    }

    // Leaving the screen ends takes, as in the real app (a listen take ends by itself; ours must stop the microphone)
    fun onAppBackgrounded() {
        if (activeTake?.isActive == true) {
            logLine("App left the foreground: stopping the take.")
            stop()
        }
    }

    // Logs the SDK's own diagnosis: key accepted, connection, storage, last error (safe to paste into an issue)
    fun diagnose() {
        val openedClient = client
        if (openedClient == null) {
            logLine("Prepare the model first.")
            return
        }
        scope.launch {
            try {
                val diagnosis = withContext(Dispatchers.IO) { openedClient.diagnose() }
                logLine(diagnosis.toJson())
                log.record("diagnosis", JSONObject(diagnosis.toJson()))
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                reportFailure("Diagnose", error)
            }
        }
    }

    // Creates the process's one client, downloads the model with progress, opens it and logs its facts
    private suspend fun openModel() {
        val startedAt = SystemClock.elapsedRealtime()
        val openedClient = client ?: withContext(Dispatchers.IO) { TajweedClient(appContext, BuildConfig.QURANLAB_KEY) }
        client = openedClient
        keepRecitationSharingOff(openedClient)
        setStatus("Downloading model…")
        withContext(Dispatchers.IO) {
            openedClient.prefetch { done, total ->
                val percent = if (total > 0) done * 100 / total else 0
                setStatus("Downloading model: $percent% of ${total / 1_048_576} MB")
            }
        }
        val prefetchMs = SystemClock.elapsedRealtime() - startedAt
        setStatus("Opening model…")
        val openedModel = withContext(Dispatchers.IO) { openedClient.model() }
        val openMs = SystemClock.elapsedRealtime() - startedAt - prefetchMs
        model = openedModel
        setStatus("Ready · ${describeModel()}")
        logLine("Model ready in ${prefetchMs + openMs} ms (download/verify $prefetchMs ms, open $openMs ms): ${describeModel()}")
        val referenceState = if (openedModel.reference == null) "NOT AVAILABLE in this build" else "available"
        logLine("Reference units: $referenceState · recitation sharing offered: ${openedClient.sharing.isAvailable}")
        recordModelFacts(openedClient, openedModel, prefetchMs, openMs)
        describeCalibration(openedModel)
    }

    // Owner decision 2026-11-19: recitation sharing is off by default. If Quran Lab ever offers it for this app,
    // switch it off before the first take so the SDK's consent sheet never appears (a learner who turned it off is
    // never asked). A later opt-in setting could turn it on with setOn(true).
    private fun keepRecitationSharingOff(openedClient: TajweedClient) {
        if (!openedClient.sharing.isAvailable) return
        openedClient.sharing.setOn(false)
        logLine("Recitation sharing was offered by Quran Lab: switched off (owner decision: off by default).")
        log.record("sharingSwitchedOff")
    }

    // Writes the model facts and the SDK's own diagnosis to the log (the evidence for 0.9 and 0.10)
    private suspend fun recordModelFacts(openedClient: TajweedClient, openedModel: TajweedModel, prefetchMs: Long, openMs: Long) {
        val diagnosis = withContext(Dispatchers.IO) { openedClient.diagnose() }
        log.record(
            "modelReady",
            JSONObject()
                .put("prefetchMs", prefetchMs)
                .put("openMs", openMs)
                .put("modelId", openedModel.id)
                .put("version", openedModel.version)
                .put("build", openedModel.build)
                .put("contexts", JSONArray(openedModel.contexts))
                .put("defaultContext", openedModel.defaultContext)
                .put("backend", describeBackend(openedModel))
                .put("referenceAvailable", openedModel.reference != null)
                .put("sharingOffered", openedClient.sharing.isAvailable)
                .put("diagnosis", JSONObject(diagnosis.toJson())),
        )
        logLine("Diagnosis: connection ${diagnosis.connection}, key accepted ${diagnosis.keyAccepted}, config ${diagnosis.config}")
    }

    // Saves calibration.json verbatim and lists each class's status for the default context (check 0.10)
    private fun describeCalibration(openedModel: TajweedModel) {
        val calibration = openedModel.calibration
        if (calibration == null) {
            logLine("Calibration: none shipped with this model")
            return
        }
        val file = log.writeFile("calibration.json", calibration.json)
        val contextName = calibration.defaultContext ?: openedModel.defaultContext
        val statuses = calibration.classes.joinToString(", ") { className ->
            "$className=${calibration.status(contextName, className) ?: "?"}"
        }
        logLine("Calibration ${calibration.format}, presets ${calibration.presets.joinToString("/")}; $contextName: $statuses")
        logLine("Saved ${file.name}")
    }

    // Starts one measurement as the only running take; the block gets the open model
    private fun startTake(label: String, block: suspend CoroutineScope.(TajweedModel) -> Unit) {
        val openedModel = model
        if (openedModel == null) {
            logLine("Prepare the model first.")
            return
        }
        if (activeTake?.isActive == true) {
            logLine("A take is already running. Tap Stop first.")
            return
        }
        stopRequested = false
        stopSignal = CompletableDeferred()
        logLine("▶ $label")
        activeTake = scope.launch {
            listener?.onTakeRunning(true)
            try {
                block(openedModel)
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (error: Exception) {
                reportFailure(label, error)
            } finally {
                listenSession = null
                listener?.onTakeRunning(false)
                logLine("■ $label done")
            }
        }
    }

    // Loads the audio for a replay soak (soak-audio.wav or the newest WAV take), or says how to make some and returns null
    private suspend fun openReplay(): ReplayCapture? {
        val file = ReplayCapture.soakAudio(log.folder)
        if (file == null) {
            logLine("No recording to replay yet. Copy in ${ReplayCapture.SOAK_AUDIO_NAME}, or tap WAV, then Push take, recite, and Stop. Then start this soak again.")
            return null
        }
        val replay = withContext(Dispatchers.IO) { ReplayCapture(file) }
        logLine("Replaying ${file.name} (${replay.durationMs / 1000} s, looped). The microphone runs but its audio is ignored.")
        return replay
    }

    // One push take: microphone (or a replayed take) → queue → session.push, chunks collected on the main thread,
    // until Stop, the time limit, or the take ends by itself
    private suspend fun runPushTake(openedModel: TajweedModel, maxDurationMs: Long?, sampleDeviceEveryMinute: Boolean, replay: ReplayCapture? = null) = coroutineScope {
        val session = openedModel.session(sessionOptions())
        val clock = AudioClock(PushCapture.SAMPLE_RATE)
        val compute = ComputeTally(PushCapture.SAMPLE_RATE)
        val meter = LatencyMeter(openedModel.tokens.wordBar) { audioMs -> clock.captureTimeOf(audioMs) }
        val buffers = Channel<CapturedBuffer>(Channel.UNLIMITED)
        val wav = if (saveWav && replay == null) WavWriter(log.newFile("take", "wav"), PushCapture.SAMPLE_RATE) else null
        val takeEnded = CompletableDeferred<Unit>()
        try {
            val collectJob = launch {
                collectTake(session, meter, label = "push", latencyIsExact = true, compute = compute)
                takeEnded.complete(Unit)
            }
            val captureJob = launch(Dispatchers.IO) { capture(buffers, replay) }
            val pushJob = launch(Dispatchers.Default) { pushBuffers(session, buffers, clock, compute, wav) }
            val samplerJob = if (sampleDeviceEveryMinute) launch { sampleEveryMinute(compute) } else null
            val stopWatcher = launch {
                stopSignal.await()
                takeEnded.complete(Unit)
            }
            withTimeoutOrNull(maxDurationMs ?: Long.MAX_VALUE) { takeEnded.await() }
            stopWatcher.cancel()
            samplerJob?.cancel()
            captureJob.cancelAndJoin()
            buffers.close()
            pushJob.join()
            withContext(Dispatchers.IO) { finishQuietly(session) }
            collectJob.join()
        } finally {
            session.cancel()
            wav?.close()
        }
        if (wav != null) logLine("Saved ${wav.file.name}: copy it to recordings/ for the harness")
    }

    // Feeds a take: the live microphone, or a replayed take while the microphone still records (so a replay soak
    // pays the microphone's battery cost too) and its blocks are thrown away
    private suspend fun capture(buffers: SendChannel<CapturedBuffer>, replay: ReplayCapture?) = coroutineScope {
        if (replay == null) {
            PushCapture().run(buffers)
            return@coroutineScope
        }
        val ignored = Channel<CapturedBuffer>(Channel.CONFLATED)
        launch { PushCapture().run(ignored) }
        replay.run(buffers)
    }

    // Pushes each captured block in order, noting how long the engine took and how long the block waited in the queue
    private suspend fun pushBuffers(session: TajweedSession, buffers: Channel<CapturedBuffer>, clock: AudioClock, compute: ComputeTally, wav: WavWriter?) {
        for (buffer in buffers) {
            clock.add(buffer.samples.size, buffer.capturedAtMs)
            wav?.write(buffer.samples)
            val pushStartedAt = SystemClock.elapsedRealtime()
            val queueDelayMs = pushStartedAt - buffer.capturedAtMs
            try {
                session.push(buffer.samples)
            } catch (closed: TajweedError) {
                logLine("Push stopped: ${closed.code} (${closed.message})")
                return
            }
            compute.add(SystemClock.elapsedRealtime() - pushStartedAt, buffer.samples.size, queueDelayMs)
        }
    }

    // Every minute of a soak take: battery, temperature, thermal status and the compute window
    private suspend fun sampleEveryMinute(compute: ComputeTally) {
        while (true) {
            delay(60_000)
            val snapshot = DeviceStats.snapshot(appContext)
            val window = compute.takeWindow()
            val realTimeFactor = formatDecimal(window.optDouble("realTimeFactor"))
            logLine("Soak minute: ${snapshot.describe()} · real-time factor $realTimeFactor · worst queue ${window.optLong("worstQueueDelayMs")} ms")
            log.record("soakMinute", snapshot.toJson().put("compute", window))
        }
    }

    // Collects one take's chunks and events until the take ends, then logs and records its latency summary
    private suspend fun collectTake(session: TajweedSession, meter: LatencyMeter, label: String, latencyIsExact: Boolean, compute: ComputeTally?) = coroutineScope {
        val eventsJob = launch { session.events.collect { event -> reportEvent(event) } }
        var chunkCount = 0
        var lastText = ""
        var audioEndMs = 0L
        session.chunks.collect { chunk ->
            chunkCount++
            audioEndMs = chunk.endMs
            meter.onChunk(chunk.decoded, SystemClock.elapsedRealtime())
            if (chunk.decoded.text != lastText) {
                lastText = chunk.decoded.text
                heard(lastText)
            }
        }
        eventsJob.cancel()
        val latencies = meter.tokenLatenciesMs.toList()
        val approximateNote = if (latencyIsExact) "" else " (approx.)"
        logLine("$label take: $chunkCount chunks, ${audioEndMs / 1000.0} s audio · sound settle latency$approximateNote: ${Stats.describe(latencies)}")
        val record = JSONObject()
            .put("label", label)
            .put("context", selectedContext ?: model?.defaultContext)
            .put("chunks", chunkCount)
            .put("audioMs", audioEndMs)
            .put("latencyIsExact", latencyIsExact)
            .put("tokenLatencyP50Ms", Stats.percentile(latencies, 50))
            .put("tokenLatencyP95Ms", Stats.percentile(latencies, 95))
            .put("tokenLatenciesMs", JSONArray(latencies))
            .put("heard", lastText)
        if (compute != null) record.put("compute", compute.takeWindow())
        log.record("take", record)
    }

    // Logs the time between one listen take ending and the next starting: audio in that gap is lost
    private fun reportRestartGap(previousEndedAt: Long?, startedAt: Long) {
        if (previousEndedAt == null) return
        val gapMs = startedAt - previousEndedAt
        logLine("Take restart gap: $gapMs ms (check 0.5: over 50 ms means use push capture)")
        log.record("takeRestartGap", JSONObject().put("gapMs", gapMs))
    }

    // Logs a take's events: speech start and end, interruptions, backend changes, and why a take ended
    private fun reportEvent(event: TajweedEvent) {
        val description = when (event) {
            is TajweedEvent.SpeechStarted -> "speech started at ${event.atMs} ms"
            is TajweedEvent.SpeechEnded -> "speech ended at ${event.atMs} ms after ${event.silenceMs} ms of silence"
            is TajweedEvent.Interrupted -> "interrupted (${event.cause})"
            is TajweedEvent.Resumed -> "resumed"
            is TajweedEvent.BackendChanged -> "backend changed to ${event.backend.kind}/${event.backend.name} from chunk ${event.fromChunk}"
            is TajweedEvent.Ended -> "take ended: ${event.reason}" + (event.error?.let { error -> " (${error.code}: ${error.fix})" } ?: "")
        }
        logLine("  · $description")
        log.record("event", JSONObject().put("event", description))
    }

    // Finishes a session, ignoring the error a take that already ended may raise
    private suspend fun finishQuietly(session: TajweedSession) {
        try {
            session.finish()
        } catch (error: TajweedError) {
            if (error.code != "cancelled") logLine("finish(): ${error.code}")
        }
    }

    // Logs a failure; a TajweedError carries its own code and the fix to apply
    private fun reportFailure(what: String, error: Exception) {
        val message = if (error is TajweedError) {
            "${error.code}: ${error.message}\n  What to do: ${error.fix}"
        } else {
            "${error.javaClass.simpleName}: ${error.message}"
        }
        logLine("✖ $what failed. $message")
        log.record("failure", JSONObject().put("what", what).put("error", message))
    }

    // The session options every take uses, with the context picked on screen
    private fun sessionOptions(
        endOnSilenceMs: Int? = null,
        pace: TajweedSessionOptions.Pace = TajweedSessionOptions.Pace.REAL_TIME,
    ) = TajweedSessionOptions(
        context = selectedContext,
        sampleRate = PushCapture.SAMPLE_RATE,
        endOnSilenceMs = endOnSilenceMs,
        pace = pace,
    )

    // "4.0.0 · c16_l64 (320 ms) · CPU/…" for the status line
    private fun describeModel(): String {
        val openedModel = model ?: return "no model"
        val contextName = selectedContext ?: openedModel.defaultContext
        return "${openedModel.version} · $contextName (${openedModel.chunkMs(contextName)} ms) · ${describeBackend(openedModel)}"
    }

    // The backend as kind/name/stage, for example CPU/cpu/CPU
    private fun describeBackend(openedModel: TajweedModel): String {
        val backend = openedModel.backend
        return "${backend.kind}/${backend.name}/${backend.stage}"
    }

    // Shows a line on screen (from any thread) and keeps it for a reopened screen
    private fun logLine(line: String) {
        scope.launch {
            screenLog.addLast(line)
            while (screenLog.size > SCREEN_LOG_LINES) screenLog.removeFirst()
            listener?.onLog(line)
        }
    }

    // Updates the status line (from any thread)
    private fun setStatus(text: String) {
        scope.launch {
            statusText = text
            listener?.onStatus(text)
        }
    }

    // Shows what the model heard so far (from any thread)
    private fun heard(text: String) {
        scope.launch { listener?.onHeard(text) }
    }

    // Two decimals, with a dot whatever the phone's language
    private fun formatDecimal(value: Double): String = String.format(Locale.US, "%.2f", value)

    private companion object {
        const val LISTEN_END_ON_SILENCE_MS = 1500
        const val SOAK_TAKE_MS = 10 * 60_000L
        const val SCREEN_LOG_LINES = 400
    }
}
