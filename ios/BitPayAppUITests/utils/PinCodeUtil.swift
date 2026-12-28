import Foundation

enum PinCodeUtil {

  /// Generated once per test run, so every test in the same run unlocks the app
  /// with the PIN that Test591 set during onboarding. To run a single test against
  /// a simulator onboarded in an earlier run, set `TEST_PIN_CODE` in the scheme's
  /// Test environment variables to that run's PIN (printed in the test log).
  static let pinCode: String = {
    let pin: String
    if let envPin = ProcessInfo.processInfo.environment["TEST_PIN_CODE"], isValid(envPin) {
      pin = envPin
    } else {
      pin = generateRandomPinCode()
    }
    print("Test PIN code: \(pin)")
    return pin
  }()

  static func generateRandomPinCode(length: Int = 4) -> String {
    (0..<length).map { _ in String(Int.random(in: 0...9)) }.joined()
  }

  private static func isValid(_ pin: String) -> Bool {
    pin.count == 4 && pin.allSatisfy { $0.isASCII && $0.isNumber }
  }
}
