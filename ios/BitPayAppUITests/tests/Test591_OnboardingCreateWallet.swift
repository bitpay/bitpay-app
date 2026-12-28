import XCTest

final class Test591_OnboardingCreateWallet: XCTestCase {
  
  var app: XCUIApplication!
  
  override func setUp() {
    continueAfterFailure = false
    
    app = XCUIApplication()
    app.launch()
    
    let onboardingPage = OnboardingPage(app: app)
    onboardingPage.handleTrackingPermissionIfDisplayed()
  }
  
  @MainActor
  func test591_OnboardingCreateWallet() throws {
    
    AllureXCTestSupport.setDisplayName(
      "Onboarding Create Wallet (Continue Without Account)"
    )
    AllureXCTestSupport.addLabel(
      "testlioManualTestID",
      value: "003e6686-1128-4e66-b020-aa03f3b6ec67"
    )
    AllureXCTestSupport.addDescription(
      "Onboarding Create Wallet without creating a new"
    )
    
    let onboardingPage = OnboardingPage(app: app)
    let enterAmountPage = EnterAmountPage(app: app)
    let pinCode = PinCodeUtil.pinCode

    AllureXCTestSupport.step(
      "(4) On the “Create a key or import an existing key” screen, tap Create a Key."
    ) {
      onboardingPage.createWallet()
    }
    
    AllureXCTestSupport.step(
      "(5) On the Protect Your App, tap Use pin instead."
    ) {
      XCTAssertTrue(
        onboardingPage.isProtectYourAppScreenDisplayed(),
        "Protect your app page did not appear after tapping 'Create a Key'"
      )
      onboardingPage.tapUsePinBtn()
    }
    
    AllureXCTestSupport.step(
      "(6) Enter your pin"
    ) {
      XCTAssertTrue(
        onboardingPage.isEnterYourPinScreenDisplayed(),
        "Enteer your pin app page did not appear after tapping 'Use pin'"
      )
      enterAmountPage.enterAmount(amount: pinCode)
    }
    
    AllureXCTestSupport.step(
      "(7) Confirm your entered pin."
    ) {
      XCTAssertTrue(
        onboardingPage.isConfirmYourPinScreenDisplayed(),
        "Confirm your pin app page did not appear"
      )
      enterAmountPage.enterAmount(amount: pinCode)
    }
    
    AllureXCTestSupport.step(
      "(11, 12 & 13) On the “Important” screen, select all the three agreements checkbox. "
    ) {
      onboardingPage.acceptTerms()
    }
    
    AllureXCTestSupport.step("(14) Tap Agree and Continue. ") {
      onboardingPage.tapAgreeAndContinueButton()
    }
    
    AllureXCTestSupport.step("Deny permission for notification") {
      onboardingPage.handleNotificationPermissionIfDisplayed()
    }
    
    AllureXCTestSupport.step("Enter pin if screen present") {
      AppFlows.enterPinCodeIfRequired(app: app, timeout: 20)
    }
    
    AllureXCTestSupport.step("Click not now button if bottom sheet displayed") {
      if onboardingPage.isBackupYourRecoveryPhraseBottomSheetDisplayed() {
        onboardingPage.tapNotNowBtn()
      }
    }
    
    AllureXCTestSupport.step(
      "(15) Wait until the Home screen finishes loading. "
    ) {
      XCTAssertTrue(
        onboardingPage.isYourPortfolioBalanceTextDisplayed(),
        "Home Page - Your Portfolio Balance text is not displayed"
      )
    }
    
  }
  
}
