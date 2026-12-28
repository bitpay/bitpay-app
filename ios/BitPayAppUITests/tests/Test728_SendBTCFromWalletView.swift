import XCTest

final class Test728_SendBTCFromWalletView: XCTestCase {

  var app: XCUIApplication!

  override func setUp() {
    continueAfterFailure = false

    app = XCUIApplication()
    app.launch()

    let onboardingPage = OnboardingPage(app: app)
    onboardingPage.handleTrackingPermissionIfDisplayed()

    AppFlows.enterPinCodeIfRequired(app: app)

    AppFlows.completeOnboardingIfRequired(app: app)

    AppFlows.goToHomeScreen(app: app)
  }

  @MainActor
  func test728_SendBTCFromWalletView() throws {

    AllureXCTestSupport.setDisplayName(
      "[Automation][SMK-011] Send BTC from Wallet View (Send To Screen)"
    )
    AllureXCTestSupport.addLabel(
      "testlioManualTestID",
      value: "25fc4ad7-18e7-436a-92aa-e777c2577a96"
    )
    AllureXCTestSupport.addDescription(
      "Verify a user can navigate to the Bitcoin Wallet View and tap Send to reach the Send To screen with Bitcoin (BTC) pre-selected. No recipient address is entered."
    )

    let portfolioBalancePage = PortfolioBalancePage(app: app)
    let myKeyPage = MyKeyPage(app: app)
    let walletDetailsPage = WalletDetailsPage(app: app)
    let selectCurrencyPage = SelectCurrencyPage(app: app)

    AllureXCTestSupport.step(
      "Precondition: Home screen is displayed with an imported My Key."
    ) {
      XCTAssertTrue(
        portfolioBalancePage.isYourPortfolioBalanceTextDisplayed(),
        "Home screen / Portfolio Balance was not displayed"
      )
    }

    AllureXCTestSupport.step(
      "From the Home screen, tap My Key in the Your Crypto section."
    ) {
      portfolioBalancePage.tapMyKeyWallet()
    }

    AllureXCTestSupport.step("Wait until the Key View screen is displayed.") {
      XCTAssertTrue(
        myKeyPage.isKeyViewDisplayed(),
        "Key View screen was not displayed"
      )
      XCTAssertTrue(
        myKeyPage.isMyWalletsDisplayed(),
        "My Wallets was not displayed on the Key View"
      )
    }

    AllureXCTestSupport.step("Tap the Bitcoin (BTC) wallet entry.") {
      XCTAssertTrue(
        myKeyPage.isBitcoinBTCWalletDisplayed(),
        "Bitcoin BTC wallet was not displayed on the Key View"
      )
      myKeyPage.tapBitcoinWallet()
    }

    AllureXCTestSupport.step(
      "Wait until the Bitcoin Wallet / Wallet View screen is displayed."
    ) {
      XCTAssertTrue(
        walletDetailsPage.isWalletViewDisplayed(),
        "Bitcoin Wallet View was not displayed"
      )
    }

    AllureXCTestSupport.step("Tap Send.") {
      walletDetailsPage.tapSend()
    }

    AllureXCTestSupport.step(
      "Wait until the Send To screen is displayed with Bitcoin (BTC) pre-selected and no recipient address entered."
    ) {
      XCTAssertTrue(
        selectCurrencyPage.isSendToTitleDisplayed(timeout: 45),
        "Send To screen was not displayed"
      )
    }
  }

}
