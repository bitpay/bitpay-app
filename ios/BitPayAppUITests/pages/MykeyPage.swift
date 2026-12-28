import XCTest

class MyKeyPage {

  let app: XCUIApplication

  init(app: XCUIApplication) {
    self.app = app
  }

  // MARK: - Elements

  var myKeyTab: XCUIElement {
    app.otherElements.matching(
      NSPredicate(format: "label == 'My Key'")
    ).firstMatch
  }

  var myWalletsText: XCUIElement {
    app.staticTexts.matching(
      NSPredicate(format: "label == 'My Wallets'")
    ).firstMatch
  }
  
  var bitcoinWallet: XCUIElement {
      app.descendants(matching: .any).matching(
          NSPredicate(format: "label CONTAINS[c] %@", "Bitcoin, BTC")
      ).firstMatch
  }

  var balanceUpdateErrorOkButton: XCUIElement {
    app.descendants(matching: .any)
      .matching(identifier: "bottom-notification-primary-action-button")
      .firstMatch
  }

  var balanceUpdateErrorTitle: XCUIElement {
    app.staticTexts["Something went wrong"].firstMatch
  }

  // MARK: - Validations

  func isMyKeyDisplayed(timeout: TimeInterval = 900) -> Bool {
    return myKeyTab.waitForExistence(timeout: timeout)
  }

  func isMyWalletsDisplayed(timeout: TimeInterval = 5) -> Bool {
    return myWalletsText.waitForExistence(timeout: timeout)
  }

  func isBitcoinBTCWalletDisplayed(timeout: TimeInterval = 300) -> Bool {
      return bitcoinWallet.waitForExistence(timeout: timeout)
  }

  func isKeyViewDisplayed(timeout: TimeInterval = 60) -> Bool {
    let deadline = Date().addingTimeInterval(timeout)
    while Date() < deadline {
      dismissBalanceUpdateErrorIfPresent()
      if myKeyTab.exists && myWalletsText.exists {
        return true
      }
      RunLoop.current.run(until: Date().addingTimeInterval(0.3))
    }
    return myKeyTab.exists && myWalletsText.exists
  }

  func dismissBalanceUpdateErrorIfPresent(timeout: TimeInterval = 2) {
    if balanceUpdateErrorTitle.waitForExistence(timeout: timeout),
       balanceUpdateErrorOkButton.exists {
      balanceUpdateErrorOkButton.tap()
    }
  }

  func tapBitcoinWallet(timeout: TimeInterval = 60) {
    dismissBalanceUpdateErrorIfPresent()
    XCTAssertTrue(
      bitcoinWallet.waitForExistence(timeout: timeout),
      "Bitcoin BTC wallet was not displayed on the Key View"
    )
    if bitcoinWallet.isHittable {
      bitcoinWallet.tap()
    } else {
      bitcoinWallet.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
    }
  }

}
