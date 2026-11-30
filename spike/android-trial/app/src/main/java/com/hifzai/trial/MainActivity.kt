package com.hifzai.trial

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Typeface
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * The Phase 0 trial screen: one button per measurement and a live log. Plain Android views on purpose,
 * because this app only measures the SDK and is thrown away after Phase 0.
 */
class MainActivity : Activity(), TrialListener {
    private lateinit var runner: TrialRunner
    private lateinit var statusView: TextView
    private lateinit var heardView: TextView
    private lateinit var logView: TextView
    private lateinit var logScroll: ScrollView
    private lateinit var wavButton: Button
    private var actionAfterPermission: (() -> Unit)? = null

    // Builds the screen and reattaches to the process's runner, which outlives the screen
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        runner = TrialApp.runner(this)
        setContentView(buildScreen())
        runner.listener = this
        logView.text = runner.screenLogText()
        statusView.text = runner.statusText
        if (BuildConfig.QURANLAB_KEY.isBlank()) {
            onLog("No Quran Lab key in this build. Add QURANLAB_KEY to spike/android-trial/local.properties, then rebuild.")
        }
        if (savedInstanceState == null) runCommand(intent.getStringExtra(COMMAND_EXTRA))
    }

    // Remote control from the laptop over USB, because MIUI blocks taps sent with adb. For example:
    // adb shell am start -n com.hifzai.app/com.hifzai.trial.MainActivity --es command push
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        runCommand(intent.getStringExtra(COMMAND_EXTRA))
    }

    // Detaches from the runner so it never touches a destroyed screen
    override fun onDestroy() {
        if (runner.listener === this) runner.listener = null
        super.onDestroy()
    }

    // Leaving the screen stops any take, the way the real app will behave
    override fun onStop() {
        super.onStop()
        runner.onAppBackgrounded()
    }

    // Appends a log line and keeps the newest line in view
    override fun onLog(line: String) {
        if (logView.length() > MAX_SCREEN_LOG_CHARACTERS) {
            logView.text = runner.screenLogText()
        } else {
            logView.append(line + "\n")
        }
        logScroll.post { logScroll.fullScroll(View.FOCUS_DOWN) }
    }

    // Shows the end of the model's decoded output, so the newest sounds stay on screen and the log keeps its room
    override fun onHeard(text: String) {
        heardView.text = if (text.length > HEARD_TAIL_CHARACTERS) "…" + text.takeLast(HEARD_TAIL_CHARACTERS) else text
    }

    // Shows the model state line
    override fun onStatus(status: String) {
        statusView.text = status
    }

    // Keeps the screen on during takes: a screen that turns off would stop the take
    override fun onTakeRunning(running: Boolean) {
        if (running) {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    // Runs the pending take once the microphone permission is granted
    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != MICROPHONE_REQUEST) return
        val action = actionAfterPermission
        actionAfterPermission = null
        if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) {
            action?.invoke()
        } else {
            onLog("Microphone permission denied. Takes need it: Settings → Apps → HifzAI Phase 0 → Permissions.")
        }
    }

    // Runs the action now if RECORD_AUDIO is granted, otherwise asks for it first
    private fun withMicrophone(action: () -> Unit) {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            action()
            return
        }
        actionAfterPermission = action
        requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), MICROPHONE_REQUEST)
    }

    // Lays out the status line, four rows of buttons, the heard text and the scrolling log
    private fun buildScreen(): View {
        val padding = dp(12)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(padding, padding, padding, padding)
            fitsSystemWindows = true
        }
        root.addView(TextView(this).apply {
            text = "HifzAI · Phase 0 trial"
            textSize = 20f
        })
        statusView = TextView(this).apply { textSize = 13f }
        root.addView(statusView)

        root.addView(buttonRow(
            actionButton("Prepare model") { runner.prepareModel() },
            actionButton("Sample clip") { runner.runSampleClip() },
            actionButton("Context: default") { button -> button.text = runner.cycleContext() },
        ))
        root.addView(buttonRow(
            actionButton("Listen take") { withMicrophone { runner.startListenTake(autoRestart = false) } },
            actionButton("Listen ×auto") { withMicrophone { runner.startListenTake(autoRestart = true) } },
            actionButton("Stop") { runner.stop() },
        ))
        root.addView(buttonRow(
            actionButton("Push take") { withMicrophone { runner.startPushTake() } },
            actionButton(wavLabel()) { setWav(!runner.saveWav) }.also { button -> wavButton = button },
            actionButton("Soak 30 min") { withMicrophone { runner.startSoakTest(minutes = 30, replayLatestTake = false) } },
        ))
        root.addView(buttonRow(
            actionButton("Soak (replay)") { withMicrophone { runner.startSoakTest(minutes = 30, replayLatestTake = true) } },
            actionButton("Diagnose") { runner.diagnose() },
            actionButton("Clear screen") {
                runner.clearScreenLog()
                logView.text = ""
            },
        ))

        heardView = TextView(this).apply {
            textSize = 16f
            setPadding(0, padding, 0, padding)
        }
        root.addView(heardView)
        logView = TextView(this).apply {
            textSize = 11f
            typeface = Typeface.MONOSPACE
            setTextIsSelectable(true)
        }
        logScroll = ScrollView(this).apply { addView(logView) }
        root.addView(logScroll, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        root.addView(TextView(this).apply {
            textSize = 11f
            text = "Logs: ${runner.log.folder.absolutePath}"
        })
        return root
    }

    // A horizontal row of equally wide buttons
    private fun buttonRow(vararg buttons: Button): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.HORIZONTAL
        for (button in buttons) {
            addView(button, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f))
        }
    }

    // A button that passes itself to its click handler, so the handler can relabel it
    private fun actionButton(label: String, onClick: (Button) -> Unit): Button = Button(this).apply {
        text = label
        isAllCaps = false
        textSize = 13f
        setOnClickListener { onClick(this) }
    }

    // The WAV toggle's label
    private fun wavLabel(): String = if (runner.saveWav) "WAV: on" else "WAV: off"

    // Turns saving push takes as WAV on or off and relabels its button
    private fun setWav(on: Boolean) {
        runner.saveWav = on
        wavButton.text = wavLabel()
    }

    // Runs one remote command as if its button had been tapped (an unknown command is logged and ignored)
    private fun runCommand(command: String?) {
        if (command == null) return
        onLog("Remote command: $command")
        when (command) {
            "prepare" -> runner.prepareModel()
            "sample" -> runner.runSampleClip()
            "push" -> withMicrophone { runner.startPushTake() }
            "stop" -> runner.stop()
            "wav-on" -> setWav(true)
            "wav-off" -> setWav(false)
            "soak" -> withMicrophone { runner.startSoakTest(minutes = 30, replayLatestTake = false) }
            "soak-replay" -> withMicrophone { runner.startSoakTest(minutes = 30, replayLatestTake = true) }
            "diagnose" -> runner.diagnose()
            else -> onLog("Unknown command: $command (use prepare, sample, push, stop, wav-on, wav-off, soak, soak-replay, diagnose)")
        }
    }

    // Converts density-independent pixels to pixels
    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private companion object {
        const val MICROPHONE_REQUEST = 1
        const val COMMAND_EXTRA = "command"
        const val HEARD_TAIL_CHARACTERS = 160
        const val MAX_SCREEN_LOG_CHARACTERS = 80_000
    }
}
