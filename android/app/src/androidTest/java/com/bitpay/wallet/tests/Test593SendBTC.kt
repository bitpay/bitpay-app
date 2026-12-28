package com.bitpay.wallet.tests

import androidx.test.ext.junit.runners.AndroidJUnit4
import com.bitpay.wallet.base.BaseTest
import com.bitpay.wallet.pages.AddYourCryptoOptionPage
import com.bitpay.wallet.pages.ConfirmPaymentPage
import com.bitpay.wallet.pages.HomePage
import com.bitpay.wallet.pages.ImportWalletPage
import com.bitpay.wallet.pages.KeyboardPage
import com.bitpay.wallet.pages.MyKeyPage
import com.bitpay.wallet.pages.OnboardingPage
import com.bitpay.wallet.pages.SelectCurrencyPage
import com.bitpay.wallet.utils.allureScreenshot
import com.bitpay.wallet.utils.allureStep
import org.junit.Assert.assertTrue
import org.junit.BeforeClass
import org.junit.Test
import org.junit.runner.RunWith
import com.bitpay.wallet.TestConfig
import com.bitpay.wallet.utils.CommonUtils

@RunWith(AndroidJUnit4::class)
class Test593SendBTC : BaseTest() {

    private val onboardingPage = OnboardingPage()
    private val homePage = HomePage()
    private val addYourCryptoOptionPage = AddYourCryptoOptionPage()
    private val importWalletPage = ImportWalletPage()
    private val myKeyPage = MyKeyPage()
    private val selectCurrencyPage = SelectCurrencyPage()
    private val keyboardPage = KeyboardPage()
    private val confirmPaymentPage = ConfirmPaymentPage()
    private val walletPhrase = TestConfig.WALLET_PHRASE
    private val pinCode = CommonUtils.generateRandomPinCode()

    @Test
    fun testSendBTC() {
        allureStep("Click 'Already have a key' on onboarding screen") {
            onboardingPage.clickAlreadyHaveKey()
        }

        allureStep("Enter recovery phrase and import wallet") {
            importWalletPage.clickRecoveryPhraseOption()
            importWalletPage.enterRecoveryPhrase(walletPhrase)
            allureScreenshot("Recovery phrase entered")
            importWalletPage.clickImportWallet()
        }

        allureStep("Verify Protect your app screen is displayed") {
            assertTrue(
                "Protect your app screen not displayed",
                onboardingPage.verifyProtectYourAppScreenIsDisplayed()
            )
        }

        allureStep("Click pin button") {
            onboardingPage.clickPinButton()
        }

        allureStep("Verify Enter your pin screen is displayed") {
            assertTrue(
                "Enter your pin screen not displayed",
                onboardingPage.verifyEnterYourPinScreenIsDisplayed()
            )
        }

        allureStep("Enter Pin") {
            keyboardPage.enterPin(pinCode)
        }

        allureStep("Verify Confirm pin screen is displayed") {
            assertTrue(
                "Confirm pin screen not displayed",
                onboardingPage.verifyConfirmPinScreenIsDisplayed()
            )
        }

        allureStep("Confirm Pin") {
            keyboardPage.enterPin(pinCode)
        }

        allureStep("Check all three 'I understand' checkboxes") {
            onboardingPage.clickIUnderstandCheckbox1()
            onboardingPage.clickIUnderstandCheckbox2()
            onboardingPage.clickIUnderstandCheckbox3()
        }

        allureStep("Click Agree and Continue") {
            onboardingPage.clickAgreeAndContinue()
        }

        allureStep("Dismiss notification popup") {
            dismissNearbyDevicesPrompt(allow = false)
        }

        allureStep("Enter pin code if screen is present") {
            if (onboardingPage.waitForEnterYourPinScreenIsDisplayed(timeoutMs = 15000)) {
                keyboardPage.enterPin(pinCode)
            }
        }

        allureStep("Wait for Home page to load") {
            homePage.waitForPageToLoad()
            homePage.waitForFundedBalance()
            allureScreenshot("Home page loaded")
        }

        allureStep("Verify portfolio balance is displayed on Home page") {
            assertTrue(
                "Home Page - Portfolio balance text not displayed",
                homePage.verifyPortfolioBalanceTextDisplayed()
            )
        }

        allureStep("Click Send on Home page") {
            homePage.clickSend()
        }

        allureStep("Enter Send To address") {
            selectCurrencyPage.enterSendToAddress("bc1q0effzahtsn685tyjppgukpvfhv37hrlm4g67ws")
        }

        allureStep("Verify Send From page is displayed") {
            assertTrue(
                "Send To page not displayed",
                selectCurrencyPage.verifySendFromDisplayed()
            )
        }

        allureStep("Click Bitcoin currency option") {
            selectCurrencyPage.clickBitcoin()
        }


        allureStep("Enter amount and click Continue") {
            keyboardPage.enterAmount("0.00005")
            keyboardPage.clickContinue()
        }

        allureStep("Verify Confirm Payment page is displayed") {
            assertTrue(
                "Confirm Payment page not displayed",
                confirmPaymentPage.verifyConfirmPaymentTitleDisplayed(),
            )
            allureScreenshot("Confirm Payment page displayed")
        }

        allureStep("Verify Summary text is displayed on Confirm Payment page") {
            assertTrue(
                "Confirm Payment - Summary page not displayed",
                confirmPaymentPage.verifySummaryTextDisplayed()
            )
            allureScreenshot("Final - Summary displayed before sending")
        }
    }
}