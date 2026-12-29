package com.bitpay.wallet.tests

import com.bitpay.wallet.base.BaseTest
import com.bitpay.wallet.pages.HomePage
import com.bitpay.wallet.pages.OnboardingPage
import com.bitpay.wallet.utils.allureStep
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.bitpay.wallet.pages.KeyboardPage
import com.bitpay.wallet.utils.allureScreenshot
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import com.bitpay.wallet.utils.CommonUtils

@RunWith(AndroidJUnit4::class)
class Test591OnboardingCreateWallet : BaseTest() {
    private val onboardingPage = OnboardingPage()
    private val homePage = HomePage()
    private val keyboardPage = KeyboardPage()
    private val pinCode = CommonUtils.generateRandomPinCode()

    @Test
    fun testOnboardingCreateWallet() {
        allureStep("Click Create Key on onboarding screen") {
            onboardingPage.clickCreateKey()
            allureScreenshot("After Create Key clicked")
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
        }

        allureStep("Verify portfolio balance is displayed on Home page") {
            assertTrue(
                "Home Page - Portfolio balance text not displayed",
                homePage.verifyPortfolioBalanceTextDisplayed()
            )
            allureScreenshot("Final - Portfolio balance verified")
        }

    }
}
