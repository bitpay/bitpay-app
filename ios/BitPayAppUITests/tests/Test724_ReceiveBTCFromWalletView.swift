import XCTest

final class Test724_ReceiveBTCFromWalletView: XCTestCase {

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
  func test724_ReceiveBTCFromWalletView() throws {

    AllureXCTestSupport.setDisplayName(
      "[Automation][SMK-007] Receive BTC from Wallet View"
    )
    AllureXCTestSupport.addLabel(
      "testlioManualTestID",
      value: "a25a1116-9a00-4fad-ac9a-75ecd111f2f0"
    )
    AllureXCTestSupport.addDescription(
      "Verify a user can navigate to the Bitcoin Wallet View and tap Receive to reach the Receive / Address screen showing a BTC address and QR code."
    )

    let portfolioBalancePage = PortfolioBalancePage(app: app)
    let myKeyPage = MyKeyPage(app: app)
    let walletDetailsPage = WalletDetailsPage(app: app)
    let receiveAddressPage = ReceiveAddressPage(app: app)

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

    AllureXCTestSupport.step("Tap Receive.") {
      walletDetailsPage.tapReceive()
    }

    AllureXCTestSupport.step(
      "Wait until the Receive / Address screen is displayed, showing a BTC address and a QR code."
    ) {
      XCTAssertTrue(
        receiveAddressPage.isReceiveAddressScreenDisplayed(),
        "Receive / Address screen was not displayed"
      )
      XCTAssertTrue(
        receiveAddressPage.isBtcAddressDisplayed(),
        "BTC address was not displayed on the Receive screen"
      )
      XCTAssertTrue(
        receiveAddressPage.isQrCodeDisplayed(),
        "QR code was not displayed on the Receive screen"
      )
    }
  }

}
