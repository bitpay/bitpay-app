import XCTest

final class Test725_BuyBTCFromWalletView: XCTestCase {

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
  func test725_BuyBTCFromWalletView() throws {

    AllureXCTestSupport.setDisplayName(
      "[Automation][SMK-008] Buy BTC from Wallet View (Opens Browser)"
    )
    AllureXCTestSupport.addLabel(
      "testlioManualTestID",
      value: "9ff86d2c-5c3e-490c-bb08-36f26c4bb183"
    )
    AllureXCTestSupport.addDescription(
      "Verify a user can navigate to the Bitcoin Wallet View and tap Buy to reach the Buy screen with options to enter an amount and select a currency."
    )

    let portfolioBalancePage = PortfolioBalancePage(app: app)
    let myKeyPage = MyKeyPage(app: app)
    let walletDetailsPage = WalletDetailsPage(app: app)
    let buyPage = BuyPage(app: app)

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

    AllureXCTestSupport.step("Tap Buy.") {
      walletDetailsPage.tapBuy()
    }

    AllureXCTestSupport.step(
      "Wait until the Buy screen is displayed, showing options to enter an amount and select a currency."
    ) {
      XCTAssertTrue(
        buyPage.isBuyAmountAndCurrencyScreenDisplayed(),
        "Buy screen with amount entry and currency selection was not displayed"
      )
    }
  }

}
