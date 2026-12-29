package com.bitpay.wallet.tests

import androidx.test.ext.junit.runners.AndroidJUnit4
import com.bitpay.wallet.TestConfig
import com.bitpay.wallet.base.BaseTest
import com.bitpay.wallet.pages.HomePage
import com.bitpay.wallet.pages.ImportWalletPage
import com.bitpay.wallet.pages.KeyboardPage
import com.bitpay.wallet.pages.MyKeyPage
import com.bitpay.wallet.pages.OnboardingPage
import com.bitpay.wallet.pages.SelectCurrencyPage
import com.bitpay.wallet.pages.WalletViewPage
import com.bitpay.wallet.utils.CommonUtils
import com.bitpay.wallet.utils.allureScreenshot
import com.bitpay.wallet.utils.allureStep
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class Test727SwapBTCFromWalletView : BaseTest() {

    private val onboardingPage = OnboardingPage()
    private val homePage = HomePage()
    private val importWalletPage = ImportWalletPage()
    private val myKeyPage = MyKeyPage()
    private val selectCurrencyPage = SelectCurrencyPage()
    private val keyboardPage = KeyboardPage()
    private val walletViewPage = WalletViewPage()
    private val walletPhrase = TestConfig.WALLET_PHRASE
    private val pinCode = CommonUtils.generateRandomPinCode()

    @Test
    fun testSwapBTCFromWalletView() {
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

        allureStep("From the Home screen, tap My Key in the \"Your Crypto\" section.") {
            homePage.clickMyKeyInYourCrypto()
        }

        allureStep("Wait until the Key View screen is displayed.") {
            myKeyPage.waitForPageToLoad()
            assertTrue(
                "My Key View screen not displayed",
                myKeyPage.verifyMyKeyDisplayed()
            )
            assertTrue(
                "Bitcoin wallet entry not displayed",
                myKeyPage.verifyBitcoinTextDisplayed()
            )
        }

        allureStep("Tap the Bitcoin (BTC) wallet entry.") {
            myKeyPage.clickBitcoinWalletEntry()
        }

        allureStep("Wait until the Bitcoin Wallet / Wallet View screen is displayed.") {
            walletViewPage.waitForPageToLoad()
            assertTrue(
                "Wallet view Page not displayed",
                walletViewPage.verifyWalletViewScreenDisplayed()
            )
            assertTrue(
                "Bitcoin text not displayed",
                walletViewPage.verifyBitcoinTextDisplayed()
            )
        }

        allureStep("Tap Swap.") {
            walletViewPage.clickSwap()
        }

        allureStep("Wait until the Swap Crypto screen is displayed.") {
            assertTrue(
                "Swap Crypto screen not displayed",
                selectCurrencyPage.verifySwapTitleDisplayed()
            )
            assertTrue(
                "Swap Crypto screen - Swap From option not displayed",
                selectCurrencyPage.verifySwapFromOptionDisplayed()
            )
            assertTrue(
                "Swap Crypto screen - Bitcoin not pre-selected",
                selectCurrencyPage.verifyBitcoinTextDisplayed()
            )
            allureScreenshot("Swap Crypto screen displayed with BTC pre-selected")
        }
    }
}
