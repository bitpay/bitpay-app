import XCTest

class WalletDetailsPage {

  let app: XCUIApplication

  init(app: XCUIApplication) {
    self.app = app
  }

  // MARK: - Elements

  var walletBalanceToggle: XCUIElement {
    app.descendants(matching: .any)
      .matching(identifier: "wallet-balance-toggle")
      .firstMatch
  }

  var receiveButton: XCUIElement {
    app.descendants(matching: .any)
      .matching(identifier: "receive-button")
      .firstMatch
  }

  var buyButton: XCUIElement {
    app.descendants(matching: .any)
      .matching(identifier: "buy-button")
      .firstMatch
  }

  var sellButton: XCUIElement {
    app.descendants(matching: .any)
      .matching(identifier: "sell-button")
      .firstMatch
  }

  var swapButton: XCUIElement {
    app.descendants(matching: .any)
      .matching(identifier: "swap-button")
      .firstMatch
  }

  var sendButton: XCUIElement {
    app.descendants(matching: .any)
      .matching(identifier: "send-button")
      .firstMatch
  }

  // MARK: - Validations

  func isWalletViewDisplayed(timeout: TimeInterval = 60) -> Bool {
    return walletBalanceToggle.waitForExistence(timeout: timeout)
  }

  // MARK: - Actions

  func tapReceive(timeout: TimeInterval = 30) {
    tapWalletAction(receiveButton, name: "Receive", timeout: timeout)
  }

  func tapBuy(timeout: TimeInterval = 120) {
    tapWalletAction(buyButton, name: "Buy", timeout: timeout)
  }

  func tapSell(timeout: TimeInterval = 120) {
    tapWalletAction(sellButton, name: "Sell", timeout: timeout)
  }

  func tapSwap(timeout: TimeInterval = 120) {
    tapWalletAction(swapButton, name: "Swap", timeout: timeout)
  }

  func tapSend(timeout: TimeInterval = 60) {
    tapWalletAction(sendButton, name: "Send", timeout: timeout)
  }

  private func tapWalletAction(
    _ button: XCUIElement,
    name: String,
    timeout: TimeInterval
  ) {
    XCTAssertTrue(
      button.waitForExistence(timeout: timeout),
      "\(name) button was not displayed on the Bitcoin Wallet View"
    )

    let deadline = Date().addingTimeInterval(timeout)
    while Date() < deadline {
      if button.exists && button.isEnabled && button.isHittable {
        button.tap()
        return
      }
      RunLoop.current.run(until: Date().addingTimeInterval(0.4))
    }

    button.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
  }

}
