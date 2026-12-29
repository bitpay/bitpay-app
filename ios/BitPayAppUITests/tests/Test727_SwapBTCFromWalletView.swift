import XCTest

final class Test727_SwapBTCFromWalletView: XCTestCase {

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
  func test727_SwapBTCFromWalletView() throws {

    AllureXCTestSupport.setDisplayName(
      "[Automation][SMK-010] Swap BTC from Wallet View (BTC Pre-selected)"
    )
    AllureXCTestSupport.addLabel(
      "testlioManualTestID",
      value: "c50a28a2-8b46-46bb-beb6-3578a4b7f17b"
    )
    AllureXCTestSupport.addDescription(
      "Verify a user can navigate to the Bitcoin Wallet View and tap Swap to reach the Swap Crypto screen with Bitcoin (BTC) pre-selected as the Swap From currency."
    )

    let portfolioBalancePage = PortfolioBalancePage(app: app)
    let myKeyPage = MyKeyPage(app: app)
    let walletDetailsPage = WalletDetailsPage(app: app)
    let swapPage = SwapPage(app: app)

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

    AllureXCTestSupport.step("Tap Swap.") {
      walletDetailsPage.tapSwap()
    }

    AllureXCTestSupport.step(
      "Wait until the Swap Crypto screen is displayed with Bitcoin (BTC) pre-selected as Swap From, ready to enter an amount and select a target currency."
    ) {
      XCTAssertTrue(
        swapPage.isSwapCryptoScreenDisplayed(),
        "Swap Crypto screen was not displayed"
      )
      XCTAssertTrue(
        swapPage.isBitcoinPreselectedAsSwapFrom(),
        "Bitcoin (BTC) was not pre-selected as the Swap From currency"
      )
      XCTAssertTrue(
        swapPage.isAmountAndTargetCurrencyReady(),
        "Swap Crypto screen did not show amount entry and target currency selection"
      )
    }
  }

}
