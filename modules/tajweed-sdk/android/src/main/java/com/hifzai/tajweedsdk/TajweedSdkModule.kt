package com.hifzai.tajweedsdk

import ai.quranlab.tajweedformer.TajweedChunk
import ai.quranlab.tajweedformer.TajweedError
import ai.quranlab.tajweedformer.TajweedModel
import ai.quranlab.tajweedformer.TajweedToken
import android.Manifest
import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.Build
import expo.modules.interfaces.permissions.Permissions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Options for one recitation run, from JavaScript. */
class StartOptions : Record {
    @Field val context: String? = null
    // Keep the take in memory for "▶ Me" (setting "Keep my last take for replay", default on)
    @Field val keepReplay: Boolean = false
    // Where this run starts on the session's clock, so token times from every take line up (ARCHITECTURE §4.5)
    @Field val sessionStartMs: Double = 0.0
    // Chosen by JavaScript and carried by every event of the run, so a late event of an earlier run is never taken
    // for this one's (#13)
    @Field val runId: Int = 0
}

/** Options for preparing the model, from JavaScript. */
class PrepareOptions : Record {
    // Download the model only on Wi-Fi (or another unmetered connection); a model already on the phone opens anyway
    @Field val unmeteredOnly: Boolean = false
}

/** One recitation run and what belongs to it: the id JavaScript gave it and the audio focus it holds. */
private class ActiveRun(val id: Int, val runner: RecitationRunner, val focus: AudioFocusRequest?)

/**
 * HifzAI's bridge to Quran Lab's TajweedFormer SDK (ARCHITECTURE §4.3). JavaScript gets the model's facts, the
 * calibration and reference units, and during recitation one event per chunk with the newly settled tokens and the
 * chunk's heads. The key stays native (BuildConfig) and audio never leaves the phone.
 *
 * Starting and stopping go one at a time behind one lock for the whole process, so a Stop can never miss a run that
 * a Start was opening, and a reloaded JavaScript bundle waits until the old bundle's run has closed the microphone.
 */
class TajweedSdkModule : Module() {
    private val replay = ReplayBuffer()
    @Volatile private var destroyed = false

    override fun definition() = ModuleDefinition {
        Name("TajweedSdk")
        Events("onModelProgress", "onNote", "onTakeStarted", "onChunk", "onTakeEnded", "onLevel", "onStopped")

        AsyncFunction("prepareModel") Coroutine { options: PrepareOptions ->
            val model = sdkCall {
                ModelHolder.prepare(context(), options.unmeteredOnly, ::sendModelProgress, ::note)
            } ?: throw CodedException("waiting_for_wifi", "The speech model downloads on Wi-Fi only, and this phone is not on Wi-Fi", null)
            modelInfo(model)
        }

        Function("getModelInfo") { ModelHolder.model?.let { modelInfo(it) } }

        Function("getCalibrationJson") { ModelHolder.model?.calibration?.json }

        AsyncFunction("fetchReference") Coroutine { ->
            val reference = requireModel().reference ?: error("This model build ships no reference units")
            sdkCall { reference.fetch() }
            true
        }

        Function("getReferenceUnits") { surah: Int, ayah: Int ->
            val reference = requireModel().reference ?: error("This model build ships no reference units")
            reference.units(surah, ayah)
        }

        AsyncFunction("diagnose") Coroutine { ->
            val client = ModelHolder.client ?: error("Prepare the model first")
            withContext(Dispatchers.IO) { client.diagnose().toJson() }
        }

        // What the SDK holds on the phone (the Storage screen): `models` with each build's version and bytes
        AsyncFunction("getStorage") Coroutine { ->
            ModelHolder.client?.let { client -> withContext(Dispatchers.IO) { client.storage } }
        }

        // Deletes the model from the phone (the Storage screen); a recitation in progress stops first
        AsyncFunction("removeModels") Coroutine { ->
            runLock.withLock { stopCurrent("stopped") }
            sdkCall { ModelHolder.removeModels() }
            true
        }

        // The connection now, without asking Quran Lab: unmetered (Wi-Fi), metered (mobile data) or none
        Function("getConnection") { connection() }

        AsyncFunction("requestMicrophonePermission") { promise: Promise ->
            Permissions.askForPermissionsWithPermissionsManager(appContext.permissions, promise, Manifest.permission.RECORD_AUDIO)
        }

        AsyncFunction("startRecitation") Coroutine { options: StartOptions ->
            startRecitation(options)
        }

        // Stops the run with this id (any run when none is given). A screen that closes late never stops the run a
        // newer screen started (#13, #17)
        AsyncFunction("stopRecitation") Coroutine { runId: Int? ->
            runLock.withLock {
                if (runId == null || currentRun?.id == runId) stopCurrent("stopped")
            }
            true
        }

        // Mutes the microphone while the app plays a sound (O3, O4); the take goes on with silence. Both return
        // whether a run was there to pause or resume
        Function("pauseMic") {
            val runner = currentRun?.runner
            runner?.pauseMic()
            runner != null
        }
        Function("resumeMic") {
            val runner = currentRun?.runner
            runner?.resumeMic()
            runner != null
        }

        Function("playReplay") { fromMs: Double, toMs: Double -> replay.play(fromMs.toLong(), toMs.toLong()) }
        Function("stopReplay") { replay.stopPlayback() }
        Function("clearReplay") { replay.clear() }
        // "Keep my last take" turned on or off; off forgets what is held at once (rule 9, #20)
        Function("setKeepReplay") { keep: Boolean -> replay.keep(keep) }

        // The learner's Save (owner decision 2026-11-27, rule 9): the session's audio held in memory, as an M4A in the
        // phone's Music/HifzAI folder (Android 10 and later); returns the folder and name it was saved under
        AsyncFunction("saveRecording") Coroutine { fromMs: Double, toMs: Double, name: String ->
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) throw CodedException("save_unsupported", "Saving a recording needs Android 10 or later; Share works instead", null)
            recordingCall("save") {
                val file = RecordingFile.encode(context(), replay, fromMs.toLong(), toMs.toLong(), name)
                RecordingFile.saveToMusic(context(), file)
            }
        }

        // The learner's Share: the same file, handed to the app they pick in Android's share sheet; nothing is sent by us
        AsyncFunction("shareRecording") Coroutine { fromMs: Double, toMs: Double, name: String ->
            val activity = appContext.currentActivity ?: throw CodedException("no_screen", "Sharing needs the app on screen", null)
            val file = recordingCall("share") { RecordingFile.encode(context(), replay, fromMs.toLong(), toMs.toLong(), name) }
            withContext(Dispatchers.Main) { RecordingFile.share(activity, file, name) }
            true
        }

        // Whether this phone can Save (Android 10 and later); Share works on every phone
        Function("canSaveRecording") { Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q }

        // Downloads in the background (DownloadService.kt): shows or updates "HifzAI is downloading", and hides it
        Function("showDownloads") { title: String, text: String, percent: Int -> DownloadService.show(context(), title, text, percent) }
        Function("hideDownloads") { DownloadService.hide(context()) }

        // A file made for an earlier Save or Share never outlives the app's last run
        OnCreate { runCatching { RecordingFile.clearCache(context()) } }

        // The SDK never records in the background, and neither do we: the take closes, the cursor is kept (§4.3)
        OnActivityEntersBackground { stopLater(null, "background") }

        // A JavaScript reload: the old run is stopped on a scope that outlives this module, so the microphone really
        // closes (cancelling first used to cancel the stop as well, #14)
        OnDestroy {
            destroyed = true
            stopLater(null, "closed")
            // Off rather than only cleared: the old run still adds audio until its stop finishes
            replay.keep(false)
        }
    }

    // Starts a recitation run after any previous one has fully stopped. Refuses while a call holds the microphone
    private suspend fun startRecitation(options: StartOptions): Boolean = runLock.withLock {
        val model = requireModel()
        stopCurrent("restarted")
        checkMicrophoneFree()
        replay.keep(options.keepReplay)
        val focus = requestAudioFocus(options.runId)
        val runner = RecitationRunner(model, options.context, options.sessionStartMs.toLong(), if (options.keepReplay) replay else null, listener(options.runId))
        currentRun = ActiveRun(options.runId, runner, focus)
        runner.start()
        true
    }

    // Stops the current run and waits until it has closed; called with the run lock held
    private suspend fun stopCurrent(reason: String) {
        val run = currentRun ?: return
        currentRun = null
        run.runner.stop(reason)
        abandonAudioFocus(run.focus)
    }

    // Stops a run from a callback that cannot wait (background, focus loss, reload): the run with this id, or any run
    private fun stopLater(runId: Int?, reason: String) {
        cleanup.launch {
            runLock.withLock {
                if (runId == null || currentRun?.id == runId) stopCurrent(reason)
            }
        }
    }

    // A call (or another app in a call) holds the microphone: starting now would only record silence
    private fun checkMicrophoneFree() {
        val mode = audioManager().mode
        if (mode == AudioManager.MODE_IN_CALL || mode == AudioManager.MODE_IN_COMMUNICATION) {
            throw CodedException("microphone_busy", "A call is using the microphone", null)
        }
    }

    // Asks for exclusive audio focus while reciting, so media pauses; a call or another app taking focus pauses the
    // run. A refused request means something with priority holds the audio (a call), so the run does not start
    private fun requestAudioFocus(runId: Int): AudioFocusRequest {
        val attributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(attributes)
            .setOnAudioFocusChangeListener { change ->
                if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) stopLater(runId, "interrupted")
            }
            .build()
        if (audioManager().requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_FAILED) {
            throw CodedException("microphone_busy", "Another app with priority (a call) holds the audio", null)
        }
        return request
    }

    // Gives a run's audio focus back
    private fun abandonAudioFocus(request: AudioFocusRequest?) {
        if (request == null) return
        runCatching { audioManager().abandonAudioFocusRequest(request) }
    }

    // Forwards one run's reports to JavaScript as events, each with the run's id
    private fun listener(runId: Int): RunnerListener = object : RunnerListener {
        override fun onTakeStarted(take: Int, sessionStartMs: Long) {
            send("onTakeStarted", mapOf("run" to runId, "take" to take, "sessionStartMs" to sessionStartMs.toDouble()))
        }

        override fun onChunk(take: Int, chunk: TajweedChunk, newlySettled: List<TajweedToken>, tentativeUntilMs: Long?) {
            send("onChunk", chunkPayload(runId, take, chunk, newlySettled, tentativeUntilMs))
        }

        override fun onTakeEnded(take: Int, reason: String) {
            send("onTakeEnded", mapOf("run" to runId, "take" to take, "reason" to reason))
        }

        override fun onLevel(reading: LevelReading) {
            send("onLevel", mapOf("run" to runId, "rmsDb" to reading.rmsDb, "peakDb" to reading.peakDb, "clipping" to reading.clipping, "quiet" to reading.quiet))
        }

        override fun onNote(message: String) = note(message)

        override fun onStopped(reason: String, error: String?) {
            send("onStopped", mapOf("run" to runId, "reason" to reason, "error" to error))
        }
    }

    // One chunk for JavaScript: its times, the newly settled tokens, where its tentative tail ends, and its heads as
    // little-endian float32 bytes
    private fun chunkPayload(runId: Int, take: Int, chunk: TajweedChunk, newlySettled: List<TajweedToken>, tentativeUntilMs: Long?): Map<String, Any?> {
        val tokens = newlySettled.map { token ->
            mapOf("id" to token.id, "firstMs" to token.firstMs.toDouble(), "peakMs" to token.peakMs.toDouble(), "lastMs" to token.lastMs.toDouble(), "confidence" to token.confidence.toDouble())
        }
        val heads = RecitationRunner.HEADS.mapNotNull { name ->
            val head = chunk.heads[name] ?: return@mapNotNull null
            name to mapOf(
                "frameMs" to head.frameMs,
                "frames" to head.frames,
                "classes" to head.classes,
                "firstFrame" to chunk.firstFrame * (40 / head.frameMs),
                "data" to floatBytes(head.values),
            )
        }.toMap()
        return mapOf(
            "run" to runId,
            "take" to take,
            "index" to chunk.index,
            "startMs" to chunk.startMs.toDouble(),
            "endMs" to chunk.endMs.toDouble(),
            "isFinal" to chunk.decoded.isFinal,
            "speech" to chunk.speech,
            "tentativeUntilMs" to tentativeUntilMs?.toDouble(),
            "tokens" to tokens,
            "heads" to heads,
        )
    }

    // The model's facts JavaScript needs: identity, contexts, vocabulary, and whether reference units exist
    private fun modelInfo(model: TajweedModel): Map<String, Any?> = mapOf(
        "id" to model.id,
        "version" to model.version,
        "build" to model.build,
        "defaultContext" to model.defaultContext,
        "contexts" to model.contexts,
        "chunkMs" to model.contexts.associateWith { model.chunkMs(it) },
        "tokenNames" to model.tokens.names,
        "referenceAvailable" to (model.reference != null),
        "referenceDownloaded" to (model.reference?.isDownloaded == true),
        "sharingOffered" to (ModelHolder.client?.sharing?.isAvailable == true),
    )

    // Model preparation's phase and, while downloading, its bytes
    private fun sendModelProgress(phase: ModelPhase, done: Long, total: Long) {
        send("onModelProgress", mapOf("phase" to phase.key, "done" to done.toDouble(), "total" to total.toDouble()))
    }

    // The connection now, from Android itself (no request to Quran Lab)
    private fun connection(): String {
        val manager = context().getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val capabilities = manager.getNetworkCapabilities(manager.activeNetwork) ?: return "none"
        if (!capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) return "none"
        return if (capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)) "unmetered" else "metered"
    }

    // Runs an SDK call; its TajweedError reaches JavaScript with the SDK's stable code, its message and its fix
    // (AGENTS.md style rule 4), so the app can say what to do for each failure (#27)
    private suspend fun <T> sdkCall(body: suspend () -> T): T = try {
        body()
    } catch (error: TajweedError) {
        throw CodedException(error.code, "${error.message} (${error.fix})", error)
    }

    // Runs a step of the learner's Save or Share off the main thread; a failure reaches JavaScript as recording_failed,
    // saying what failed
    private suspend fun <T> recordingCall(action: String, body: () -> T): T = withContext(Dispatchers.IO) {
        try {
            body()
        } catch (failure: Exception) {
            throw CodedException("recording_failed", "Could not $action the recording: ${failure.message}", failure)
        }
    }

    // Sends a developer note (pre-processing found, route changes, sharing kept off)
    private fun note(message: String) {
        send("onNote", mapOf("message" to message))
    }

    // Sends an event unless this module was destroyed (a run stopping after a reload reports to nobody)
    private fun send(name: String, body: Map<String, Any?>) {
        if (destroyed) return
        runCatching { sendEvent(name, body) }
    }

    // The open model, or a clear error
    private fun requireModel(): TajweedModel = ModelHolder.model ?: error("Prepare the model first")

    // The application context
    private fun context(): Context = appContext.reactContext?.applicationContext ?: error("React context is not ready")

    // The audio manager
    private fun audioManager(): AudioManager = context().getSystemService(Context.AUDIO_SERVICE) as AudioManager

    // FloatArray as little-endian bytes (reaches JavaScript as a Uint8Array)
    private fun floatBytes(values: FloatArray): ByteArray {
        val buffer = ByteBuffer.allocate(values.size * Float.SIZE_BYTES).order(ByteOrder.LITTLE_ENDIAN)
        buffer.asFloatBuffer().put(values)
        return buffer.array()
    }

    companion object {
        // One run at a time for the whole process, across JavaScript reloads
        private val runLock = Mutex()
        @Volatile private var currentRun: ActiveRun? = null
        // Stops that must finish even after a module is destroyed
        private val cleanup = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    }
}
