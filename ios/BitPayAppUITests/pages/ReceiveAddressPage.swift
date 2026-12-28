import XCTest

class ReceiveAddressPage {

  let app: XCUIApplication

  init(app: XCUIApplication) {
    self.app = app
  }

  // MARK: - Elements

  var addressTitle: XCUIElement {
    app.staticTexts["Address"].firstMatch
  }

  var generatingAddressText: XCUIElement {
    app.staticTexts["Generating Address..."].firstMatch
  }

  var btcAddress: XCUIElement {
    app.otherElements.matching(
      NSPredicate(format: "label BEGINSWITH 'bc1'")
    ).firstMatch
  }

  var mainnetWarning: XCUIElement {
    app.descendants(matching: .any).element(
      matching: NSPredicate(format: "label CONTAINS 'Receive only BTC'")
    ).firstMatch
  }

  // MARK: - Validations

  func isReceiveAddressScreenDisplayed(timeout: TimeInterval = 45) -> Bool {
    let deadline = Date().addingTimeInterval(timeout)
    while Date() < deadline {
      if generatingAddressText.exists {
        RunLoop.current.run(until: Date().addingTimeInterval(0.4))
        continue
      }
      if addressTitle.exists && btcAddress.exists {
        return true
      }
      RunLoop.current.run(until: Date().addingTimeInterval(0.3))
    }
    return addressTitle.exists && btcAddress.exists
  }

  func isBtcAddressDisplayed(timeout: TimeInterval = 30) -> Bool {
    return btcAddress.waitForExistence(timeout: timeout)
  }

  /// The QR code is an unlabeled square (~200pt) under the BTC address.
  func isQrCodeDisplayed(timeout: TimeInterval = 20) -> Bool {
    let deadline = Date().addingTimeInterval(timeout)
    while Date() < deadline {
      if qrCodeElement() != nil {
        return true
      }
      RunLoop.current.run(until: Date().addingTimeInterval(0.3))
    }
    return qrCodeElement() != nil
  }

  private func qrCodeElement() -> XCUIElement? {
    let others = app.otherElements
    let count = min(others.count, 120)
    for index in 0..<count {
      let element = others.element(boundBy: index)
      guard element.exists else { continue }
      let frame = element.frame
      let isSquare = abs(frame.width - frame.height) <= 8
      let isQrSize = frame.width >= 180 && frame.width <= 230
      if isSquare && isQrSize && frame.minY > 350 {
        return element
      }
    }
    return nil
  }

}
