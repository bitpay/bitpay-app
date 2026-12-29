package com.bitpay.wallet.tests

import androidx.test.ext.junit.runners.AndroidJUnit4
import com.bitpay.wallet.base.BaseTest
import com.bitpay.wallet.pages.AddYourCryptoOptionPage
import com.bitpay.wallet.pages.HomePage
import com.bitpay.wallet.pages.ImportWalletPage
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
import com.bitpay.wallet.pages.KeyboardPage
import com.bitpay.wallet.utils.CommonUtils

@RunWith(AndroidJUnit4::class)
class Test594SwapBTC : BaseTest() {

    private val onboardingPage = OnboardingPage()
    private val homePage = HomePage()
    private val addYourCryptoOptionPage = AddYourCryptoOptionPage()
    private val importWalletPage = ImportWalletPage()
    private val myKeyPage = MyKeyPage()
    private val selectCurrencyPage = SelectCurrencyPage()
    private val walletPhrase = TestConfig.WALLET_PHRASE
    private val keyboardPage = KeyboardPage()
    private val pinCode = CommonUtils.generateRandomPinCode()

    @Test
    fun testBTCSwap() {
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

        allureStep("Click Swap on Home page") {
            homePage.clickSwap()
        }

        allureStep("Verify Swap page is displayed") {
            assertTrue(
                "Swap page not displayed",
                selectCurrencyPage.verifySwapTitleDisplayed()
            )
            assertTrue(
                "Swap page - Swap From option not displayed",
                selectCurrencyPage.verifySwapFromOptionDisplayed()
            )
            assertTrue(
                "Swap page - Bitcoin text not displayed",
                selectCurrencyPage.verifyBitcoinTextDisplayed()
            )
            allureScreenshot("Swap page displayed")
        }

        allureStep("Select Bitcoin as Swap From currency") {
            selectCurrencyPage.clickSwapFromOption()
            allureScreenshot("Swap from Option")

            assertTrue(
                "Swap page - Crypto To Swap text not displayed",
                selectCurrencyPage.verifyCryptoToSwapTitleDisplayed()
            )
            assertTrue(
                "Swap page - Bitcoin text not displayed",
                selectCurrencyPage.verifyBitcoinBTCTextDisplayed()
            )

            allureScreenshot("Swap from Option - Before Bitcoin click")
            selectCurrencyPage.clickBTCBitcoin()
            assertTrue(
                "Swap page - Bitcoin text not displayed",
                selectCurrencyPage.verifyBitcoinTextDisplayed()
            )
            allureScreenshot("Swap from Option - After Bitcoin click")
        }
        allureStep("Select Ethereum as Swap To currency") {
            selectCurrencyPage.clickSwapToOption()
            assertTrue(
                "Swap To - Page not displayed",
                selectCurrencyPage.verifySwapToTitleDisplayed()
            )
            allureScreenshot("Swap To click")
            selectCurrencyPage.clickEthereum()
        }

        allureStep("Verify Select Account To Deposit To option is displayed") {
            assertTrue(
                "Select Account To Deposit To option not displayed",
                selectCurrencyPage.verifySelectAccountToDepositToDisplayed()
            )
        }

        allureStep("Select second My Key wallet and EVM account") {
            selectCurrencyPage.clickEVMAccount()
        }

        allureStep("Enter minimum swap amount") {
            selectCurrencyPage.clickEnterSwapAmount()
            selectCurrencyPage.clickMinSwapAmount()
            allureScreenshot("Minimum swap amount entered")
        }

        allureStep("Accept Changelly terms checkbox") {
            selectCurrencyPage.clickChangellyTermsCheckbox()
        }

        allureStep("Verify Slide to Swap button is enabled") {
            assertTrue(
                "Slide to Swap button not enabled",
                selectCurrencyPage.verifySlideToSwapButtonEnabled()
            )
            allureScreenshot("Final - Slide to Swap button enabled")
        }
    }
}