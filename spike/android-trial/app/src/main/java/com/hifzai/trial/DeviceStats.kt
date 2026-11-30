package com.hifzai.trial

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import org.json.JSONObject
import java.util.Locale

/** Battery level, battery temperature, charging state and thermal status: the numbers behind check 0.3. */
data class DeviceSnapshot(
    val batteryPercent: Int,
    val batteryTemperatureC: Double,
    val charging: Boolean,
    val thermalStatus: Int,
) {
    // The snapshot as JSON for the log
    fun toJson(): JSONObject = JSONObject()
        .put("batteryPercent", batteryPercent)
        .put("batteryTemperatureC", batteryTemperatureC)
        .put("charging", charging)
        .put("thermalStatus", thermalStatus)

    // One short line for the screen
    fun describe(): String {
        val chargingNote = if (charging) " (charging!)" else ""
        val temperature = String.format(Locale.US, "%.1f", batteryTemperatureC)
        return "battery $batteryPercent%$chargingNote · $temperature °C · thermal status $thermalStatus"
    }
}

/** Reads the device numbers the soak test samples every minute. */
object DeviceStats {
    // Reads battery and thermal state now; thermal status is -1 before Android 10 (0 = none, 1 light, 2 moderate, 3+ severe)
    fun snapshot(context: Context): DeviceSnapshot {
        val batteryManager = context.getSystemService(BatteryManager::class.java)
        val batteryIntent: Intent? = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val temperatureTenths = batteryIntent?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) ?: 0
        val plugged = batteryIntent?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0
        val powerManager = context.getSystemService(PowerManager::class.java)
        val thermalStatus = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) powerManager.currentThermalStatus else -1
        return DeviceSnapshot(
            batteryPercent = batteryManager.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY),
            batteryTemperatureC = temperatureTenths / 10.0,
            charging = plugged != 0,
            thermalStatus = thermalStatus,
        )
    }
}
