package com.bitpay.wallet.pages

import androidx.test.espresso.Espresso.onView
import androidx.test.espresso.action.ViewActions.click
import com.bitpay.wallet.utils.WaitUtils
import com.bitpay.wallet.utils.WaitUtils.withTestId
import androidx.test.espresso.matcher.ViewMatchers.withText
import androidx.test.espresso.matcher.ViewMatchers.isDisplayed
import androidx.test.espresso.assertion.ViewAssertions.matches
import androidx.test.espresso.matcher.ViewMatchers.withContentDescription
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.UiDevice
import java.util.regex.Pattern

class HomePage {

    // ---- Locators ----
    private val portfolioBalanceText = withTestId("portfolio-balance-info-button")
    private val myCryptoAddButton = withTestId("my-crypto-add-button")
    private val buyButton = withTestId("buy-button")
    private val sellButton = withTestId("sell-button")
    private val swapButton = withTestId("swap-button")
    private val receiveButton = withTestId("receive-button")
    private val sendButton = withTestId("send-button")
    private val myKeyWalletCard = withTestId("wallet-card-My Key")
    private val lineChartGraph = withTestId("interactive-line-chart-graph")


    // ---- Actions ----

    fun waitForPageToLoad() {
        WaitUtils.waitForView(
            portfolioBalanceText,
            timeoutMs = 120000
        )
    }

    fun verifyPortfolioBalanceTextDisplayed(): Boolean {
        return try {
            WaitUtils.waitForView(portfolioBalanceText)
            onView(portfolioBalanceText).check(matches(isDisplayed()))
            true
        } catch (e: Throwable) {
            false
        }
    }

    fun clickAddYourCrypto() {
        WaitUtils.waitForView(myCryptoAddButton)
        onView(myCryptoAddButton).perform(click())
    }

    fun clickBuy() {
        WaitUtils.waitForView(buyButton)
        onView(buyButton).perform(click())
    }

    fun clickSell() {
        WaitUtils.waitForView(sellButton)
        onView(sellButton).perform(click())
    }

    fun clickSwap() {
        WaitUtils.waitForView(swapButton)
        onView(swapButton).perform(click())
    }

    fun clickReceive() {
        WaitUtils.waitForView(receiveButton)
        onView(receiveButton).perform(click())
    }

    fun clickSend() {
        // WaitUtils.waitForView(sendButton)
        WaitUtils.waitForViewEnabled(sendButton)
        onView(sendButton).perform(click())
    }


    fun waitForFundedBalance(timeoutMs: Long = 180000, intervalMs: Long = 1000) {
        val device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation())
        val amount = Pattern.compile("^\\$[\\d,]+(\\.\\d+)?$")
        val end = System.currentTimeMillis() + timeoutMs

        while (System.currentTimeMillis() < end) {
            // The portfolio balance is the top-most dollar amount on Home.
            val balance = device.findObjects(By.text(amount))
                .minByOrNull { it.visibleBounds.top }
                ?.text
            if (balance != null && balance.any { it in '1'..'9' }) {
                return
            }
            Thread.sleep(intervalMs)
        }
    }

    fun clickMyKeyInYourCrypto() {
        WaitUtils.waitForViewEnabled(myKeyWalletCard)
        onView(myKeyWalletCard).perform(click())
    }

    fun verifyPortfolioLineChartGraphDisplayed(): Boolean {
        return try {
            WaitUtils.waitForView(lineChartGraph)
            onView(lineChartGraph).check(matches(isDisplayed()))
            true
        } catch (e: Throwable) {
            false
        }
    }
}
