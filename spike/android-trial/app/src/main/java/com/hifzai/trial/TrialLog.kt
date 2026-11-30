package com.hifzai.trial

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Writes Phase 0 measurements as JSON lines into the app's external files folder
 * (/sdcard/Android/data/com.hifzai.app/files/phase0), which `adb pull` and Android Studio's
 * Device Explorer can read without any storage permission.
 */
class TrialLog(context: Context) {
    val folder: File = File(context.getExternalFilesDir(null) ?: context.filesDir, "phase0").apply { mkdirs() }

    private val runFile = File(folder, "run-${fileStamp()}.jsonl")

    // Appends one measurement, tagged with its type and the wall-clock time
    @Synchronized
    fun record(type: String, fields: JSONObject = JSONObject()) {
        fields.put("type", type)
        fields.put("atMs", System.currentTimeMillis())
        runFile.appendText(fields.toString() + "\n")
    }

    // Writes a whole file next to the log, replacing an older one of the same name
    fun writeFile(name: String, text: String): File {
        val file = File(folder, name)
        file.writeText(text)
        return file
    }

    // Returns a new file in the log folder, named by the time so takes never overwrite each other
    fun newFile(prefix: String, extension: String): File = File(folder, "$prefix-${fileStamp()}.$extension")

    private companion object {
        // A timestamp that is safe in file names, for example 20261119-142530
        fun fileStamp(): String = SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(Date())
    }
}
