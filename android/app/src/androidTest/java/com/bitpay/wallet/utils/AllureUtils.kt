package com.bitpay.wallet.utils

import android.util.Log
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import io.qameta.allure.kotlin.Allure
import java.io.File

fun allureScreenshot(name: String = "Screenshot") {
    try {
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val file = File(context.cacheDir, "screenshot_${System.currentTimeMillis()}.png")

        val saved = device.takeScreenshot(file)
        if (saved && file.exists()) {
            Allure.attachment(name, file.inputStream())
        }
    } catch (t: Throwable) {
        // Reporting must never fail the test (e.g. missing Allure results dir /
        // TestStorage when running outside the wired runner).
        Log.w("AllureUtils", "allureScreenshot(\"$name\") failed: ${t.message}")
    }
}

inline fun allureStep(name: String, crossinline block: () -> Unit) {
    var ran = false
    try {
        Allure.step(name) {
            ran = true
            block()
        }
    } catch (t: Throwable) {
        // Lifecycle idle / results-dir errors: run the body once if Allure never
        // entered it. Never re-run after a successful UI step.
        val allurePlumbing = t.message?.contains("no test", ignoreCase = true) == true ||
            t is io.qameta.allure.kotlin.AllureResultsWriteException
        if (allurePlumbing && !ran) {
            Log.w("AllureUtils", "Allure.step(\"$name\") unavailable (${t.message}); running body without Allure")
            block()
            return
        }
        if (allurePlumbing && ran) {
            Log.w("AllureUtils", "Allure.step(\"$name\") reporting failed after body ran: ${t.message}")
            return
        }
        throw t
    }
}

fun allureVideo(name: String, file: File?) {
    if (file == null || !file.exists()) return
    try {
        Allure.attachment(name, file.inputStream(), "video/mp4")
    } catch (t: Throwable) {
        Log.w("AllureUtils", "allureVideo(\"$name\") failed: ${t.message}")
    } finally {
        file.delete()
    }
}
