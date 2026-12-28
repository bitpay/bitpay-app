import XCTest

final class Test595_BasicSellBTC: XCTestCase {
  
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
  func test595_BasicSellBTC() throws {
    
    AllureXCTestSupport.setDisplayName(
      "Basic Sell BTC - Select Bitcoin"
    )
    AllureXCTestSupport.addLabel(
      "testlioManualTestID",
      value: "dfc4301a-fad9-4d7f-a13a-91ca1f1d54a7"
    )
    AllureXCTestSupport.addDescription(
      "Basic Sell BTC (Select Bitcoin and reach the sell amount flow)"
    )
    
    let portfolioBalancePage = PortfolioBalancePage(app: app)
    let sellPage = SellPage(app: app)
    let enterAmountPage = EnterAmountPage(app: app)
    let selectCurrencyPage = SelectCurrencyPage(app: app)
    
    AllureXCTestSupport.step("(1 to 4) From the Home screen, tap Sell.") {
      portfolioBalancePage.isPortfolioGraphChartDisplayed()
      portfolioBalancePage.tapSellButton()
    }
    
    AllureXCTestSupport.step("(5) Wait until the Sell screen is displayed.") {
      XCTAssertTrue(sellPage.isChooseCryptoDisplayed(), "Sell page not displayed")
    }
    
    AllureXCTestSupport.step("(6) Enter $30 as the sell amount.") {
      enterAmountPage.enterAmount(amount: "30")
    }
    
    AllureXCTestSupport.step("(7) Tap Choose Crypto.") {
      sellPage.tapChooseCrypto()
    }
    
    AllureXCTestSupport.step("(8) On the Select Crypto screen, tap Bitcoin (BTC). ") {
      selectCurrencyPage.tapBitcoinCurrency()
      //tap swap currency
    }
    
    AllureXCTestSupport.step("(9) Tap Continue with.") {
      enterAmountPage.tapContinue()
    }
    
  }
}
