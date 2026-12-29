package com.bitpay.wallet.tests

import androidx.test.ext.junit.runners.AndroidJUnit4
import com.bitpay.wallet.base.BaseTest
import com.bitpay.wallet.pages.AddYourCryptoOptionPage
import com.bitpay.wallet.pages.HomePage
import com.bitpay.wallet.pages.ImportWalletPage
import com.bitpay.wallet.pages.KeyboardPage
import com.bitpay.wallet.pages.MyKeyPage
import com.bitpay.wallet.pages.OnboardingPage
import com.bitpay.wallet.pages.SelectCurrencyPage
import com.bitpay.wallet.utils.CommonUtils
import com.bitpay.wallet.utils.allureScreenshot
import com.bitpay.wallet.utils.allureStep
import org.junit.Assert.assertTrue
import org.junit.BeforeClass
import org.junit.Test
import org.junit.runner.RunWith
import com.bitpay.wallet.TestConfig

@RunWith(AndroidJUnit4::class)
class Test596BuyBTC : BaseTest() {

    private val onboardingPage = OnboardingPage()
    private val homePage = HomePage()
    private val addYourCryptoOptionPage = AddYourCryptoOptionPage()
    private val importWalletPage = ImportWalletPage()
    private val myKeyPage = MyKeyPage()
    private val selectCurrencyPage = SelectCurrencyPage()
    private val keyboardPage = KeyboardPage()
    private val walletPhrase = TestConfig.WALLET_PHRASE
    private val pinCode = CommonUtils.generateRandomPinCode()

    @Test
    fun testBTCBuy() {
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
            allureScreenshot("Home page loaded")
        }

        allureStep("Verify portfolio balance is displayed on Home page") {
            assertTrue(
                "Home Page - Portfolio balance text not displayed",
                homePage.verifyPortfolioBalanceTextDisplayed()
            )
        }

        allureStep("Click Buy on Home page") {
            homePage.clickBuy()
        }

        allureStep("Verify Buy page is displayed") {
            assertTrue(
                "Buy page not displayed",
                selectCurrencyPage.verifyUSDTextDisplayed()
            )
            allureScreenshot("Buy page displayed")
        }

        allureStep("Clear default amount and enter buy amount") {
            keyboardPage.clickBackspace(3)
            keyboardPage.enterAmount("30")
        }

        allureStep("Select Bitcoin as the crypto to buy") {
            selectCurrencyPage.clickBitcoin()
            assertTrue(
                "Select Crypto page not displayed",
                selectCurrencyPage.verifySelectCryptoTitleDisplayed()
            )
            selectCurrencyPage.clickBTCBitcoin() // Select Crypto page
            allureScreenshot("Bitcoin selected for buy")
        }

        // Select Key screen is shown only when more than one key holds Bitcoin;
        // with a single key the app skips it and goes straight to the Buy page.
        val selectKeyScreenShown = selectCurrencyPage.isSelectKeyToDepositToDisplayed()

        allureStep("Verify Select Key To Deposit To option is displayed") {
            if (selectKeyScreenShown) {
                assertTrue(
                    "Select Key To Deposit To option not displayed",
                    selectCurrencyPage.verifySelectKeyToDepositToDisplayed()
                )
            }
        }

        allureStep("Select My Key wallet") {
            if (selectKeyScreenShown) {
                selectCurrencyPage.clickSecondMyKeyWallet()
            }
        }

        allureStep("Verify Continue button is enabled") {
            assertTrue(
                "Buy - Continue button not enabled",
                selectCurrencyPage.verifyBuyContinueButtonEnabled()
            )
            allureScreenshot("Final - Continue button enabled")
        }
    }
}