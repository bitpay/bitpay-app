package com.bitpay.wallet.base

import android.content.Intent
import androidx.test.espresso.Espresso.onView
import androidx.test.espresso.action.ViewActions.click
import androidx.test.espresso.matcher.ViewMatchers.withId
import androidx.test.espresso.matcher.ViewMatchers.withText
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import com.bitpay.wallet.pages.OnboardingPage
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.rules.TestWatcher
import org.junit.runner.Description
import com.bitpay.wallet.utils.allureScreenshot
import com.bitpay.wallet.utils.WaitUtils
import org.junit.Rule
import androidx.test.uiautomator.Until
import androidx.test.uiautomator.By
import com.bitpay.wallet.utils.RetryRule
import com.bitpay.wallet.MainActivity
import androidx.test.runner.lifecycle.ActivityLifecycleMonitorRegistry
import androidx.test.runner.lifecycle.Stage
import org.junit.After
import org.junit.rules.TestName

open class BaseTest {

    companion object {
        var skipRelaunch: Boolean = false
        var skipOnboardingHandling: Boolean = false
    }

    /**
     * In-process attempts for this test class. Keep at 1: a retry in the same
     * process can't reset the app (the wallet vault allows one cold start per
     * process). Failed tests are retried with cleared data in a fresh process
     * by the connectedDebugAndroidTest retry in app/build.gradle.
     */
    protected open val retryCount: Int = 1

    @get:Rule(order = 0)
    val screenshotOnFailureRule = object : TestWatcher() {
        override fun failed(e: Throwable?, description: Description?) {
            allureScreenshot("Failure - ${description?.methodName}")
        }
    }

    @get:Rule(order = 1)
    val retryRule by lazy { RetryRule(retryCount) }

    val testName = TestName()

    private val onboardingPage = OnboardingPage()

    @Before
    fun setup() {
        if (!skipRelaunch) launchApp()
        dismissNearbyDevicesPrompt(allow = true)
        dismissLogboxIfPresent()
        dismissDebuggerNotificationIfPresent()
    }

    @After
    fun stopRecording() {
        // val video = ScreenRecorder.stop()
        // allureVideo("Screen Recording - ${testName.methodName}", video)
    }

    private fun launchApp() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val context = instrumentation.targetContext

        val device: UiDevice? = try {
            UiDevice.getInstance(instrumentation)
        } catch (e: IllegalStateException) {
            android.util.Log.w("BaseTest", "UiAutomation already registered: ${e.message}")
            null
        }

        device?.let { if (!it.isScreenOn) it.wakeUp() }

        // API 37+ blocks connections to Metro on the host (10.0.2.2) without
        // this runtime permission, and every test install resets it.
        if (android.os.Build.VERSION.SDK_INT >= 37) {
            try {
                instrumentation.uiAutomation.grantRuntimePermission(
                    context.packageName,
                    "android.permission.ACCESS_LOCAL_NETWORK",
                )
            } catch (e: Exception) {
                android.util.Log.w("BaseTest", "Could not grant ACCESS_LOCAL_NETWORK: ${e.message}")
            }
        }

        val intent = context.packageManager.getLaunchIntentForPackage("com.bitpay.wallet")
        intent!!.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
        context.startActivity(intent)

        // CI emulators are typically slower than local hardware to load and
        // render the JS bundle. Give RN's startup a generous window before any
        // test attempts its first onView() lookup, rather than racing ahead.
        device?.wait(Until.hasObject(By.pkg("com.bitpay.wallet").depth(0)), 20000)

        // LaunchActivity skips starting MainActivity while MainApplication still
        // lists one in its back stack; start it directly if nothing resumed.
        if (!waitForResumedActivity(10_000)) {
            android.util.Log.w("BaseTest", "No resumed activity after launch — starting MainActivity directly")
            val mainIntent = Intent(context, MainActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
            context.startActivity(mainIntent)
            waitForResumedActivity(20_000)
        }
        Thread.sleep(2000)
    }

    private fun waitForResumedActivity(timeoutMs: Long): Boolean {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val deadline = System.currentTimeMillis() + timeoutMs
        while (System.currentTimeMillis() < deadline) {
            var resumed = false
            instrumentation.runOnMainSync {
                resumed = ActivityLifecycleMonitorRegistry.getInstance()
                    .getActivitiesInStage(Stage.RESUMED).isNotEmpty()
            }
            if (resumed) return true
            Thread.sleep(250)
        }
        return false
    }

    /**
     * Dismisses the React Native Logbox error overlay if it is present.
     * The overlay (shown only in DEV builds) blocks all UI interaction, so it
     * must be cleared before any test can proceed. Loops up to 5 times to
     * handle multiple stacked errors (e.g. "Log 2 of 2").
     */
    private fun dismissLogboxIfPresent() {
        val logboxIndicator = withText("Console Error")
        val dismissButton = withText("Dismiss")

        repeat(5) {
            try {
                WaitUtils.waitForView(logboxIndicator, timeoutMs = 3000)
                android.util.Log.w("BaseTest", "Logbox overlay detected — dismissing")
                onView(dismissButton).perform(click())
                Thread.sleep(500)
            } catch (_: Throwable) {
                return
            }
        }
    }

    /**
     * Dismisses React Native's "Open debugger to view warnings." notification if
     * it is showing. In dev builds a console warning surfaces this pill pinned to
     * the bottom of the screen, where it overlays — and swallows taps meant for —
     * bottom-aligned buttons such as "Continue without an account". RN only shows
     * it once per session, so a single dismissal holds. No-op if it isn't present.
     */
    private fun dismissDebuggerNotificationIfPresent() {
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val selector = By.descContains("Open debugger to view warnings")
        val pill = device.wait(Until.findObject(selector), 5000) ?: return

        android.util.Log.w("BaseTest", "Debugger-warnings notification present — dismissing")

        val bounds = pill.visibleBounds
        // The dismiss "X" is the right-most clickable child; fall back to a tap at
        // the notification's trailing edge if it can't be resolved.
        val dismiss = pill.findObjects(By.clickable(true))
            .filter { it.visibleBounds != bounds }
            .maxByOrNull { it.visibleBounds.centerX() }
        dismiss?.click() ?: device.click(bounds.right - 40, bounds.centerY())
        device.waitForIdle()

        if (device.hasObject(selector)) {
            device.click(bounds.right - 40, bounds.centerY())
            device.waitForIdle()
        }
        Thread.sleep(300)
    }

    /**
     * If the onboarding "Continue without an account" screen is currently
     * displayed, walk through the standard onboarding flow once so every
     * test starts from a consistent post-onboarding state.
     * If that screen isn't present (e.g. app is already past onboarding,
     * or skipRelaunch left it on a different screen), this is a no-op.
     */
    private fun handleOnboardingIfPresent() {
        if (!onboardingPage.isContinueWithoutAccountDisplayed()) {
            return
        }

        onboardingPage.waitForPageToLoad()
        dismissDebuggerNotificationIfPresent()
        onboardingPage.clickContinueWithoutAccount()
        onboardingPage.clickSkip() // Skip turn on notifications

        assertTrue(
            "Protect Your Wallet was not displayed",
            onboardingPage.verifyProtectYourWalletIsDisplayed()
        )
        onboardingPage.clickSkip()
    }

    protected fun dismissNearbyDevicesPrompt(allow: Boolean) {
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val buttonId = if (allow) "permission_allow_button" else "permission_deny_button"
        val packages = listOf(
            "com.android.permissioncontroller",
            "com.google.android.permissioncontroller",
        )
        val deadline = System.currentTimeMillis() + 30_000
        var button: UiObject2? = null
        while (button == null && System.currentTimeMillis() < deadline) {
            button = packages.firstNotNullOfOrNull { pkg ->
                device.findObject(By.res(pkg, buttonId))
            }
            if (button == null) Thread.sleep(500)
        }
        button ?: return
        button.click()
        device.waitForIdle()
    }

}
