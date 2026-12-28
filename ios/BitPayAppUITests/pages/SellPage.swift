import XCTest

class SellPage {

  let app: XCUIApplication

  init(app: XCUIApplication) {
    self.app = app
  }

  // MARK: - Elements

  var sellTitle: XCUIElement {
      app.staticTexts["Sell"].firstMatch
  }
  
  var chooseCrypto: XCUIElement {
    app.otherElements.matching(
      NSPredicate(format: "label == 'Choose Crypto'")
    ).firstMatch
  }

  var amountKeypadKey: XCUIElement {
    app.buttons["5"].firstMatch
  }

  var selectedBitcoinCurrency: XCUIElement {
    app.otherElements["Bitcoin"].firstMatch
  }

  // MARK: - Validations

  func isSellPageTitleDisplayed(timeout: TimeInterval = 180) -> Bool {
    return sellTitle.waitForExistence(timeout: timeout)
  }

  /// Sell screen from Wallet View: amount keypad plus a currency selector.
  func isSellAmountAndCurrencyScreenDisplayed(timeout: TimeInterval = 90) -> Bool {
    return amountKeypadKey.waitForExistence(timeout: timeout)
      && selectedBitcoinCurrency.waitForExistence(timeout: timeout)
  }
  
  func tapChooseCrypto() {
    chooseCrypto.tap()
  }
  
  func isChooseCryptoDisplayed(timeout: TimeInterval = 180) -> Bool {
    return chooseCrypto.waitForExistence(timeout: timeout)
  }

}
