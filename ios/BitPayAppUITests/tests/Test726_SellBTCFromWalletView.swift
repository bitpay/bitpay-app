import XCTest

final class Test726_SellBTCFromWalletView: XCTestCase {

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
  func test726_SellBTCFromWalletView() throws {

    AllureXCTestSupport.setDisplayName(
      "[Automation][SMK-009] Sell BTC from Wallet View"
    )
    AllureXCTestSupport.addLabel(
      "testlioManualTestID",
      value: "b2645fe1-1860-4ecb-89de-e306766a2184"
    )
    AllureXCTestSupport.addDescription(
      "Verify a user can navigate to the Bitcoin Wallet View and tap Sell to reach the Sell screen with options to enter an amount and select a currency."
    )

    let portfolioBalancePage = PortfolioBalancePage(app: app)
    let myKeyPage = MyKeyPage(app: app)
    let walletDetailsPage = WalletDetailsPage(app: app)
    let sellPage = SellPage(app: app)

    AllureXCTestSupport.step(
      "Precondition: Home screen is displayed with an imported My Key that has BTC."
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

    AllureXCTestSupport.step("Tap Sell.") {
      walletDetailsPage.tapSell()
    }

    AllureXCTestSupport.step(
      "Wait until the Sell screen is displayed, showing options to enter an amount and select a currency."
    ) {
      XCTAssertTrue(
        sellPage.isSellAmountAndCurrencyScreenDisplayed(),
        "Sell screen with amount entry and currency selection was not displayed"
      )
    }
  }

}
