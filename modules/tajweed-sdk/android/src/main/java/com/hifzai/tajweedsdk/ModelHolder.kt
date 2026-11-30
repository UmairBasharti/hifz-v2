package com.hifzai.tajweedsdk

import ai.quranlab.tajweedformer.TajweedClient
import ai.quranlab.tajweedformer.TajweedModel
import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** What model preparation is doing, for an honest label: looking at what is on the phone, downloading, or opening. */
enum class ModelPhase(val key: String) { CHECKING("checking"), DOWNLOADING("downloading"), OPENING("opening") }

/**
 * The process's one TajweedClient and its model (the SDK allows one client per process). Holds them for the whole
 * process, so a reloaded JavaScript bundle finds the model already open.
 */
object ModelHolder {
    private val lock = Mutex()
    // Checks for a newer model build in the background once the model is open (never cancelled with a module)
    private val updates = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    @Volatile private var sharingNoted = false
    @Volatile var client: TajweedClient? = null
        private set
    @Volatile var model: TajweedModel? = null
        private set

    /**
     * Opens the model, downloading it first only when none is on the phone. A model already on the phone opens without
     * the config round trip a prefetch adds (#49), and the label never says "downloading" for files that are only
     * being checked (#21). Returns null when there is no model on the phone and [unmeteredOnly] kept the download
     * waiting for Wi-Fi (SDK 4 downloads on any network, so the wait is ours, #55).
     */
    suspend fun prepare(context: Context, unmeteredOnly: Boolean, onPhase: (ModelPhase, Long, Long) -> Unit, onNote: (String) -> Unit): TajweedModel? = lock.withLock {
        model?.let { return it }
        val openedClient = openClient(context, onNote)
        onPhase(ModelPhase.CHECKING, 0, 0)
        val onPhone = hasModelOnPhone(openedClient)
        if (!onPhone) {
            if (unmeteredOnly && !onUnmeteredNetwork(context)) return null
            withContext(Dispatchers.IO) {
                openedClient.prefetch { done, total -> onPhase(ModelPhase.DOWNLOADING, done, total) }
            }
            if (!hasModelOnPhone(openedClient)) return null
        }
        onPhase(ModelPhase.OPENING, 0, 0)
        val openedModel = withContext(Dispatchers.IO) { openedClient.model() }
        model = openedModel
        if (onPhone) fetchUpdateOnWifi(context, openedClient)
        openedModel
    }

    /** Removes every model file from the phone (the Storage screen); the next prepare downloads it again. */
    suspend fun removeModels() = lock.withLock {
        val openedClient = client ?: return@withLock
        withContext(Dispatchers.IO) { openedClient.removeModels() }
        model = null
    }

    /**
     * AGENTS.md rule 10 (owner decision 2026-11-19): recitation sharing stays off. Called when the client is made and
     * before every take. Off is accepted whether or not Quran Lab offers sharing, and it is recorded as a final no, so
     * the SDK never shows its consent sheet, even after a later config starts offering sharing (#15). A yes could
     * only come from that sheet, so before a take a quick look at isOn is enough.
     */
    fun keepSharingOff(onNote: (String) -> Unit, force: Boolean = false) {
        val sharing = client?.sharing ?: return
        if (force || sharing.isOn) sharing.setOn(false)
        if (sharing.isAvailable && !sharingNoted) {
            sharingNoted = true
            onNote("Recitation sharing is offered by Quran Lab: kept off (owner decision)")
        }
    }

    // Makes the client once and records sharing as off. SDK 4 has no analytics option: Quran Lab's anonymous daily
    // counts are always on (owner accepted 2026-11-27, #55; O8 was "off" on SDK 3). Made without cancellation and kept
    // the moment it exists: if the JavaScript side restarts while the client is being made, a cancelled wait would lose
    // it, and the next attempt would hit client_exists (seen 2026-11-21)
    private suspend fun openClient(context: Context, onNote: (String) -> Unit): TajweedClient {
        client?.let { return it }
        if (BuildConfig.QURANLAB_KEY.isBlank()) {
            error("This build has no Quran Lab key. Put QURANLAB_KEY=qlk_v1_… in apps/mobile/quranlab.properties, then rebuild.")
        }
        return withContext(NonCancellable + Dispatchers.IO) {
            val made = TajweedClient(context.applicationContext, BuildConfig.QURANLAB_KEY)
            client = made
            keepSharingOff(onNote, force = true)
            made
        }
    }

    // True when a complete model build is on the phone: the SDK writes the build it names only after every file of
    // it arrived and was verified
    private suspend fun hasModelOnPhone(openedClient: TajweedClient): Boolean = withContext(Dispatchers.IO) {
        openedClient.diagnose().modelVersion != null
    }

    // A model on the phone is opened without a prefetch; a newer build, if Quran Lab serves one, is downloaded now when
    // the phone is on Wi-Fi, so the next start opens it (on mobile data we start nothing; SDK 4 lets a download it has
    // begun finish on any network). The SDK's model() still asks for its config once per process (#53)
    private fun fetchUpdateOnWifi(context: Context, openedClient: TajweedClient) {
        if (!onUnmeteredNetwork(context)) return
        updates.launch {
            runCatching { openedClient.prefetch() }
        }
    }

    // True when the phone's network now is unmetered (Wi-Fi): SDK 4 downloads on any network, so waiting for Wi-Fi is
    // our own choice (#55)
    private fun onUnmeteredNetwork(context: Context): Boolean {
        val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val capabilities = manager.getNetworkCapabilities(manager.activeNetwork) ?: return false
        return capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
    }
}
