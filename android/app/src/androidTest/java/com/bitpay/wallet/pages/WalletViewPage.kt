package com.bitpay.wallet.pages

import androidx.test.espresso.Espresso.onView
import com.bitpay.wallet.utils.WaitUtils
import com.bitpay.wallet.utils.WaitUtils.withTestId
import androidx.test.espresso.action.ViewActions
import androidx.test.espresso.action.ViewActions.click
import androidx.test.espresso.action.ViewActions.pressImeActionButton
import androidx.test.espresso.assertion.ViewAssertions.matches
import androidx.test.espresso.matcher.ViewMatchers.hasDescendant
import androidx.test.espresso.matcher.ViewMatchers.isClickable
import androidx.test.espresso.matcher.ViewMatchers.isDisplayed
import androidx.test.espresso.matcher.ViewMatchers.withContentDescription
import androidx.test.espresso.matcher.ViewMatchers.withText
import com.bitpay.wallet.utils.WaitUtils.withIndex
import org.hamcrest.CoreMatchers.containsString
import org.hamcrest.CoreMatchers.startsWith
import org.hamcrest.Matchers.allOf
import android.content.ClipboardManager
import android.content.Context
import androidx.test.platform.app.InstrumentationRegistry


class WalletViewPage {

    // ---- Locators ----
    private val myKeyText = withText("My Key")
    private val bitcoinText = withText("Bitcoin")
    private val walletViewScreen = withTestId("wallet-balance-toggle")
    private val buyButton = allOf(withTestId("buy-button"), isDisplayed())
    private val sellButton = allOf(withTestId("sell-button"), isDisplayed())
    private val swapButton = allOf(withTestId("swap-button"), isDisplayed())
    private val sendButton = allOf(withTestId("send-button"), isDisplayed())
    // withIndex keeps a match counter, so each lookup needs a fresh matcher.
    private fun receivedBtn() = withIndex(
        allOf(
            isClickable(),
            hasDescendant(withText(startsWith("Received"))),
            hasDescendant(withText(containsString("BTC")))
        ),
        0
    )
    private val receivedScreenHeader = withText("Received")
    private val DetailsText = withText("DETAILS")
    private val DateText = withText("Date")
    private val ConfirmationText = withText("Confirmations")
    private val TransactionIdText = withText("Transaction ID")
    private val transactionIdCopyBtn = withTestId("transaction-details-copy-txid-button")
    private val TxDescriptionText = withText("Tx Description")
    private val viewOnBlockchainBtn = withTestId("transaction-details-view-on-blockchain-button")


    // ---- Actions ----

    fun waitForPageToLoad() {
        WaitUtils.waitForView(
            walletViewScreen,
            timeoutMs = 900000
        )
    }

    fun verifyWalletViewScreenDisplayed(): Boolean {
        return try {
            WaitUtils.waitForView(walletViewScreen, 900000)
            onView(walletViewScreen).check(matches(isDisplayed()))
            true
        } catch (e: Throwable) {
            false
        }
    }

    fun verifyBitcoinTextDisplayed(): Boolean {
        return try {
            WaitUtils.waitForView(bitcoinText)
            onView(bitcoinText).check(matches(isDisplayed()))
            true
        } catch (e: Throwable) {
            false
        }
    }

    fun clickReceived() {
        WaitUtils.waitForView(receivedBtn())
        onView(receivedBtn()).perform(click())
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

    fun clickSend() {
        WaitUtils.waitForViewEnabled(sendButton)
        onView(sendButton).perform(click())
    }

    fun waitForReceivedPageToLoad() {
        WaitUtils.waitForView(
            receivedScreenHeader,
            timeoutMs = 900000
        )
    }

    fun verifyReceivedScreenDisplayed(): Boolean {
        return try {
            WaitUtils.waitForView(receivedScreenHeader, 900000)
            onView(receivedScreenHeader).check(matches(isDisplayed()))
            true
        } catch (e: Throwable) {
            false
        }
    }

    fun verifyDetailsTextDisplayed(): Boolean {
        return try {
            WaitUtils.waitForView(DetailsText, 900000)
            onView(DetailsText).check(matches(isDisplayed()))
            true
        } catch (e: Throwable) {
            false
        }
    }

    fun verifyDateTextDisplayed(): Boolean {
        return try {
            WaitUtils.waitForView(DateText, 900000)
            onView(DateText).check(matches(isDisplayed()))
            true
        } catch (e: Throwable) {
            false
        }
    }

    fun verifyConfirmationTextDisplayed(): Boolean {
        return try {
            WaitUtils.waitForView(ConfirmationText, 900000)
            onView(ConfirmationText).check(matches(isDisplayed()))
            true
        } catch (e: Throwable) {
            false
        }
    }

    fun verifyTransactionIdTextDisplayed(): Boolean {
        return try {
            WaitUtils.waitForView(TransactionIdText, 900000)
            onView(TransactionIdText).check(matches(isDisplayed()))
            true
        } catch (e: Throwable) {
            false
        }
    }

    fun verifyTxDescriptionTextDisplayed(): Boolean {
        return try {
            WaitUtils.waitForView(TxDescriptionText, 900000)
            onView(TxDescriptionText).check(matches(isDisplayed()))
            true
        } catch (e: Throwable) {
            false
        }
    }

    fun verifyViewOnBlockchainBtntDisplayed(): Boolean {
        return try {
            WaitUtils.waitForView(viewOnBlockchainBtn, 900000)
            onView(viewOnBlockchainBtn).check(matches(isDisplayed()))
            true
        } catch (e: Throwable) {
            false
        }
    }

    fun clickTransactionIdCopyBtn() {
        WaitUtils.waitForView(transactionIdCopyBtn)
        onView(transactionIdCopyBtn).perform(click())
    }

    fun getClipboardText(): String? {
        var result: String? = null
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            val context = InstrumentationRegistry.getInstrumentation().targetContext
            val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            result = clipboard.primaryClip
                ?.getItemAt(0)
                ?.coerceToText(context)
                ?.toString()
        }
        return result
    }

}