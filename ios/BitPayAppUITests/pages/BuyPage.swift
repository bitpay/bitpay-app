import XCTest

class BuyPage {

  let app: XCUIApplication

  init(app: XCUIApplication) {
    self.app = app
  }

  // MARK: - Elements

  // Detect the Buy screen by its amount keypad; "Buy" static text also exists on Home.
  var buyTitle: XCUIElement {
    app.staticTexts["5"].firstMatch
  }

  var bitcoin: XCUIElement {
    app.otherElements.matching(
      NSPredicate(format: "label == 'Bitcoin'")
    ).firstMatch
  }

  var amountKeypadKey: XCUIElement {
    app.buttons["5"].firstMatch
  }

  // MARK: - Validations

  func isBuyPageTitleDisplayed(timeout: TimeInterval = 30) -> Bool {
    return buyTitle.waitForExistence(timeout: timeout)
  }

  /// Buy screen from Wallet View: amount keypad plus a currency selector.
  func isBuyAmountAndCurrencyScreenDisplayed(timeout: TimeInterval = 90) -> Bool {
    return amountKeypadKey.waitForExistence(timeout: timeout)
      && bitcoin.waitForExistence(timeout: timeout)
  }
  
  func tapBitcoin() {
    bitcoin.tap()
  }
  

}
