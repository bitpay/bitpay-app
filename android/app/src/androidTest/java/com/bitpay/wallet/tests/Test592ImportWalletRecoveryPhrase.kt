package com.bitpay.wallet.tests

import androidx.test.ext.junit.runners.AndroidJUnit4
import com.bitpay.wallet.base.BaseTest
import com.bitpay.wallet.pages.AddYourCryptoOptionPage
import com.bitpay.wallet.pages.HomePage
import com.bitpay.wallet.pages.ImportWalletPage
import com.bitpay.wallet.pages.MyKeyPage
import com.bitpay.wallet.pages.OnboardingPage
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
class Test592ImportWalletRecoveryPhrase : BaseTest() {

    private val onboardingPage = OnboardingPage()
    private val homePage = HomePage()
    private val addYourCryptoOptionPage = AddYourCryptoOptionPage()
    private val importWalletPage = ImportWalletPage()
    private val myKeyPage = MyKeyPage()
    private val walletPhrase = TestConfig.WALLET_PHRASE
    private val keyboardPage = KeyboardPage()
    private val pinCode = CommonUtils.generateRandomPinCode()


    @Test
    fun testImportWalletRecoveryPhrase() {

        allureStep("Click Create Key on onboarding screen") {
            onboardingPage.clickCreateKey()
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

        allureStep("Dismiss bottom sheet (Later)") {
            onboardingPage.clickBottomSheetLater()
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

        allureStep("Click Add Your Crypto on Home page") {
            homePage.clickAddYourCrypto()
        }

        allureStep("Click Import Key option") {
            addYourCryptoOptionPage.clickImportKey()
        }

        allureStep("Enter recovery phrase and import wallet") {
            importWalletPage.clickRecoveryPhraseOption()
            importWalletPage.enterRecoveryPhrase(walletPhrase)
            importWalletPage.clickImportWallet()
        }

        allureStep("Verify wallet import succeeded - My Key page displayed") {
            assertTrue(
                "Wallet Import Failed - My Key not displayed",
                myKeyPage.verifyMyKeyDisplayed()
            )
            allureScreenshot("My Key page displayed after import")
        }

        allureStep("Verify Bitcoin is displayed in My Key page") {
            assertTrue(
                "Bitcoin not displayed in My Key page",
                myKeyPage.verifyBitcoinTextDisplayed()
            )
            allureScreenshot("Final - Bitcoin shown in My Key page")
        }
    }
}