import UIKit
import React
import React_RCTAppDelegate
import ReactAppDependencyProvider
import AppsFlyerLib
import RNBootSplash
import BrazeKit
import BrazeUI
import braze_react_native_sdk
import UserNotifications
import CryptoKit

// MARK: - Bundle Integrity Verification

// Retained to prevent the security window from being deallocated before the alert is dismissed.
// UIAlertController presentation is asynchronous, so the window must outlive the presenting call.
private var securityAlertWindow: UIWindow?

/// Streams a file in 8 KB chunks and returns its SHA256 hex digest.
/// Avoids loading the entire bundle (~10–30 MB) into memory at once.
private func sha256Hash(of url: URL) throws -> String {
    let fileHandle = try FileHandle(forReadingFrom: url)
    defer { fileHandle.closeFile() }

    var hasher = SHA256()
    while case let chunk = fileHandle.readData(ofLength: 8_192), !chunk.isEmpty {
        hasher.update(data: chunk)
    }
    return hasher.finalize().compactMap { String(format: "%02x", $0) }.joined()
}

/// Verifies the integrity of the React Native bundle against the hash embedded at build time.
private func verifyBundleIntegrity() -> Bool {
#if DEBUG
    // Skip verification in debug mode (bundle is served from Metro)
    return true
#else
    // The expected hash is compiled into the Mach-O binary (BundleHash.swift).
    // The build script replaces the placeholder with the real hash after bundling.
    // If the placeholder is still present, the build pipeline didn't run correctly.
    let expectedHash = BundleHash.expected
    let placeholder = "__RN_BUNDLE_HASH_PLACEHOLDER_"
    guard !expectedHash.hasPrefix(placeholder), !expectedHash.isEmpty else {
        NSLog("[Security] Bundle hash placeholder was not replaced — rejecting launch.")
        return false
    }

    guard let bundleURL = Bundle.main.url(forResource: "main", withExtension: "jsbundle") else {
        NSLog("[Security] Could not locate main.jsbundle")
        return false
    }

    do {
        let computedHash = try sha256Hash(of: bundleURL)
        let isValid = computedHash.lowercased() == expectedHash.lowercased()
        if !isValid {
            // Log failure without revealing the expected hash — an attacker with
            // device console access should not learn what value to target.
            NSLog("[Security] Bundle integrity check failed.")
        }
        return isValid
    } catch {
        NSLog("[Security] Error computing bundle hash: %@", error.localizedDescription)
        return false
    }
#endif
}

/// Shows a blocking security alert and calls abort() when the user dismisses it.
/// Must be called on the main thread (already guaranteed by scene(_:willConnectTo:options:)).
private func showBundleTamperedAlert(in scene: UIWindowScene) {
    let alert = UIAlertController(
        title: "Security Warning",
        message: "This application has been modified and cannot run. Please reinstall from the App Store.",
        preferredStyle: .alert
    )
    // abort() raises SIGABRT: App Store-compliant and generates a crash log for forensic review.
    // Preferable to exit() which Apple guidelines discourage.
    alert.addAction(UIAlertAction(title: "Close", style: .destructive) { _ in
        abort()
    })

    // Create a window above all other UI to host the alert.
    // Stored in securityAlertWindow to prevent ARC from deallocating it before
    // the async presentation completes and the user dismisses the alert.
    let window = UIWindow(windowScene: scene)
    window.rootViewController = UIViewController()
    window.windowLevel = .alert + 1
    window.makeKeyAndVisible()
    window.rootViewController?.present(alert, animated: true)
    securityAlertWindow = window
}

// MARK: - React Native Factory Delegate

class ReactNativeDelegate: RCTDefaultReactNativeFactoryDelegate {
    override func sourceURL(for bridge: RCTBridge) -> URL? {
        return bundleURL()
    }

    override func bundleURL() -> URL? {
#if MAESTRO
        // On CI there is no Metro server — use the embedded bundle (requires FORCE_BUNDLING=YES in xcodebuild)
        return Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#elseif DEBUG
        return RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
#else
        return Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
    }

    // Initialize SplashScreen on the real root view
    @objc func customizeRootView(_ rootView: RCTRootView) {
        RNBootSplash.initWithStoryboard("BootSplash", rootView: rootView)
    }

    // Keep Concurrent React root enabled
    @objc func concurrentRootEnabled() -> Bool { true }

    /// RCTSurfacePresenter suspends on terminate, freeing the scheduler delegate that rendering updates queued on the JS thread still use.
    @objc(hostDidStart:) func hostDidStart(_ host: NSObject) {
        if let surfacePresenter = host.value(forKey: "surfacePresenter") {
            NotificationCenter.default.removeObserver(surfacePresenter, name: UIApplication.willTerminateNotification, object: nil)
        }
    }
}

@main
class AppDelegate: UIResponder, UIApplicationDelegate, BrazeInAppMessageUIDelegate, UNUserNotificationCenterDelegate {
    static private(set) var shared: AppDelegate!
    // MARK: - Static & Instance Properties
    private var braze: Braze?

    public var isBitPayAppLoaded: Bool = false
    public var cachedInAppMessage: Braze.InAppMessage?
    private var keyEvent: RNKeyEvent?
    private var isBundleTampered = false

    // MARK: - React Native bootstrap helpers
    // Mirrors the scene's window for libraries that still read UIApplication.delegate.window.
    var window: UIWindow?
    private var reactNativeDelegate: ReactNativeDelegate?
    private var reactNativeFactory: RCTReactNativeFactory?

    // MARK: - UIApplicationDelegate
    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey : Any]? = nil) -> Bool {
        AppDelegate.shared = self

        // Verify React Native bundle integrity to prevent tampering.
        // On failure: return early without starting React Native; the scene shows a blocking security window.
        // We return true (not false) so UIKit doesn't log a spurious launch-URL error.
        // Skipped during Maestro E2E test runs (MAESTRO compilation condition set by CI build).
        #if !MAESTRO
        if !verifyBundleIntegrity() {
            isBundleTampered = true
            return true
        }
        #endif

        // Apply the compiled Fabric presenter override before starting React Native.
        BitPayInstallFabricModalPresenter()

        // 1. React Native setup using factory
        let rnDelegate = ReactNativeDelegate()
        let factory = RCTReactNativeFactory(delegate: rnDelegate)
        rnDelegate.dependencyProvider = RCTAppDependencyProvider()

        self.reactNativeDelegate = rnDelegate
        self.reactNativeFactory = factory

        // 2. The window and RN root view are created in SceneDelegate (UIScene life cycle is required).

        // MARK: Braze SDK setup
        BrazeReactInitializer.configure({ config in
            config.logger.level = .info
            config.triggerMinimumTimeInterval = 1
        }, postInitialization: { [weak self] braze in
            self?.braze = braze
            let inAppUI = BrazeInAppMessageUI()
            inAppUI.delegate = self
            braze.inAppMessagePresenter = inAppUI
        })

        // Disable URL caching globally to prevent sensitive data disclosure
        URLCache.shared.removeAllCachedResponses()
        URLCache.shared = URLCache(memoryCapacity: 0, diskCapacity: 0, diskPath: nil)

        // GuidePoint - Protect sensitive storage directories with file-level encryption
        do {
            let fileManager = FileManager.default
            let protection: [FileAttributeKey: Any] = [
                .protectionKey: FileProtectionType.completeUntilFirstUserAuthentication
            ]

            struct ProtectedPath {
                let url: URL
                let createIfMissing: Bool
                let excludeFromBackup: Bool
                let label: String
            }

            var paths: [ProtectedPath] = []

            // MMKV storage directory
            if let documentsURL = fileManager.urls(for: .documentDirectory, in: .userDomainMask).first {
                paths.append(ProtectedPath(
                    url: documentsURL.appendingPathComponent("mmkv"),
                    createIfMissing: true, excludeFromBackup: true, label: "MMKV"))
            }

            // NSUserDefaults Preferences plist
            if let libraryURL = fileManager.urls(for: .libraryDirectory, in: .userDomainMask).first,
               let bundleId = Bundle.main.bundleIdentifier {
                let prefsURL = libraryURL.appendingPathComponent("Preferences")
                paths.append(ProtectedPath(
                    url: prefsURL,
                    createIfMissing: false, excludeFromBackup: false, label: "Preferences"))
                paths.append(ProtectedPath(
                    url: prefsURL.appendingPathComponent("\(bundleId).plist"),
                    createIfMissing: false, excludeFromBackup: false, label: "Preferences plist"))
            }

            for path in paths {
                if path.createIfMissing && !fileManager.fileExists(atPath: path.url.path) {
                    try fileManager.createDirectory(at: path.url, withIntermediateDirectories: true)
                }
                guard fileManager.fileExists(atPath: path.url.path) else { continue }

                try fileManager.setAttributes(protection, ofItemAtPath: path.url.path)

                if path.excludeFromBackup {
                    var resourceURL = path.url
                    var resourceValues = URLResourceValues()
                    resourceValues.isExcludedFromBackup = true
                    try resourceURL.setResourceValues(resourceValues)
                }

                #if DEBUG && !targetEnvironment(simulator)
                let attrs = try fileManager.attributesOfItem(atPath: path.url.path)
                assert(attrs[.protectionKey] as? FileProtectionType == .completeUntilFirstUserAuthentication,
                       "\(path.label) missing file protection!")
                if path.excludeFromBackup {
                    let verifyValues = try path.url.resourceValues(forKeys: [.isExcludedFromBackupKey])
                    assert(verifyValues.isExcludedFromBackup == true,
                           "\(path.label) not excluded from backups!")
                }
                #endif
            }
        } catch {
            NSLog("BitPay: Failed to set file protection: \(error)")
        }

        #if !MAESTRO
        // Custom NSURLProtocol to whitelist URL prefixes
        RCTSetCustomNSURLSessionConfigurationProvider {
            let configuration = URLSessionConfiguration.default
            // Disable caching for all network requests
            configuration.urlCache = nil
            configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
            var classes = configuration.protocolClasses ?? []
            classes.insert(AllowedUrlPrefixProtocol.self, at: 0)
            configuration.protocolClasses = classes
            return configuration
        }
        #endif

        // Set UNUserNotificationCenter delegate to receive foreground notifications
        UNUserNotificationCenter.current().delegate = self

        return true
    }

    // MARK: - Scene bootstrap
    /// Creates the scene's window and starts React Native in it. Returns nil when the bundle was tampered with.
    func startReactNative(in scene: UIWindowScene, connectionOptions: UIScene.ConnectionOptions) -> UIWindow? {
        if isBundleTampered {
            showBundleTamperedAlert(in: scene)
            return nil
        }

        let window = UIWindow(windowScene: scene)
        applyDesktopZoom(to: window)
        if let rootViewController = self.window?.rootViewController {
            self.window?.rootViewController = nil
            window.rootViewController = rootViewController
        } else {
            reactNativeFactory?.startReactNative(
                withModuleName: "BitPay",
                in: window,
                launchOptions: launchOptions(from: connectionOptions)
            )
        }
        self.window = window
        window.makeKeyAndVisible()
        return window
    }

    /// macOS draws iPad apps at 77% of their size. Zooming the window by the inverse brings text and
    /// controls back to their real size; the layout gets proportionally fewer points.
    private func applyDesktopZoom(to window: UIWindow) {
        guard ProcessInfo.processInfo.isiOSAppOnMac else { return }
        let frame = window.frame
        let zoom = 1 / 0.77
        window.transform = CGAffineTransform(scaleX: zoom, y: zoom)
        window.frame = frame
    }

    /// RCTLinkingManager.getInitialURL and RNQuickActionManager read the cold-start URL/shortcut from
    /// launchOptions, which UIKit no longer populates under the scene life cycle.
    private func launchOptions(from connectionOptions: UIScene.ConnectionOptions) -> [UIApplication.LaunchOptionsKey: Any] {
        var options: [UIApplication.LaunchOptionsKey: Any] = [:]
        if let url = connectionOptions.urlContexts.first?.url {
            options[.url] = url
        }
        if let userActivity = connectionOptions.userActivities.first {
            options[.userActivityDictionary] = [
                UIApplication.LaunchOptionsKey.userActivityType.rawValue: userActivity.activityType,
                "UIApplicationLaunchOptionsUserActivityKey": userActivity
            ]
        }
        if let shortcutItem = connectionOptions.shortcutItem {
            options[.shortcutItem] = shortcutItem
        }
        return options
    }

    // MARK: - Deep Linking
    func handleOpen(_ urlContext: UIOpenURLContext) {
        var options: [UIApplication.OpenURLOptionsKey: Any] = [:]
        options[.sourceApplication] = urlContext.options.sourceApplication
        options[.annotation] = urlContext.options.annotation
        RCTLinkingManager.application(UIApplication.shared, open: urlContext.url, options: options)
        AppsFlyerAttribution.shared().handleOpen(urlContext.url, options: options)
    }

    func handleUserActivity(_ userActivity: NSUserActivity) {
        RCTLinkingManager.application(UIApplication.shared, continue: userActivity) { _ in }
        AppsFlyerAttribution.shared().continue(userActivity, restorationHandler: nil)
    }

    // MARK: - Hardware Keyboard Handling
    override var keyCommands: [UIKeyCommand]? {
        var commands: [UIKeyCommand] = []

        if keyEvent == nil {
            keyEvent = RNKeyEvent()
        }

        if keyEvent?.isListening() == true, let keyString = keyEvent?.getKeys() {
            keyString.split(separator: ",").forEach { name in
                commands.append(UIKeyCommand(input: String(name), modifierFlags: [], action: #selector(keyInput(_:))))
            }
        }

        return commands
    }

    @objc private func keyInput(_ sender: UIKeyCommand) {
        if let key = sender.input {
            keyEvent?.send(key)
        }
    }

    // MARK: - Remote Notifications
    func application(_ application: UIApplication,
                     didReceiveRemoteNotification userInfo: [AnyHashable : Any],
                     fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void) {
        SilentPushEvent.emitEvent(withName: "SilentPushNotification", andPayload: userInfo)

        if let braze = braze,
           braze.notifications.handleBackgroundNotification(userInfo: userInfo, fetchCompletionHandler: completionHandler) {
            return
        }
        completionHandler(.noData)
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        braze?.notifications.register(deviceToken: deviceToken)
    }

    // MARK: - UNUserNotificationCenterDelegate
    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        if notification.request.trigger is UNPushNotificationTrigger {
            SilentPushEvent.emitEvent(withName: "SilentPushNotification", andPayload: notification.request.content.userInfo)
        }

        if UIApplication.shared.applicationState == .active {
            completionHandler([]) // suppress banner while in foreground
        } else {
            completionHandler([.alert, .sound, .badge])
        }
    }

    // MARK: - BrazeInAppMessageUIDelegate
    func inAppMessage(
        _ ui: BrazeInAppMessageUI,
        displayChoiceForMessage message: Braze.InAppMessage
      ) -> BrazeInAppMessageUI.DisplayChoice {
      if !isBitPayAppLoaded {
        cachedInAppMessage = message
        return .reenqueue
      }
      return .now
    }

    // MARK: - BitPay App load state helper
    @objc func setBitPayAppLoaded(_ loaded: Bool) {
      isBitPayAppLoaded = loaded

      guard loaded, let braze else { return }

      (braze.inAppMessagePresenter as? BrazeInAppMessageUI)?.presentNext()
      cachedInAppMessage = nil
    }
}

// MARK: - Scene Delegate

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene,
               willConnectTo session: UISceneSession,
               options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        window = AppDelegate.shared.startReactNative(in: windowScene, connectionOptions: connectionOptions)
        guard window != nil else { return }

        // Under the app life cycle UIKit also delivered cold-start URLs, activities and shortcuts
        // to the open/continue/performAction callbacks; keep that so AppsFlyer still sees them.
        connectionOptions.urlContexts.forEach { AppDelegate.shared.handleOpen($0) }
        connectionOptions.userActivities.forEach { AppDelegate.shared.handleUserActivity($0) }
        if let shortcutItem = connectionOptions.shortcutItem {
            RNQuickActionManager.onQuickActionPress(shortcutItem) { _ in }
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        URLContexts.forEach { AppDelegate.shared.handleOpen($0) }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        AppDelegate.shared.handleUserActivity(userActivity)
    }

    // MARK: - Quick Actions
    func windowScene(_ windowScene: UIWindowScene,
                     performActionFor shortcutItem: UIApplicationShortcutItem,
                     completionHandler: @escaping (Bool) -> Void) {
        RNQuickActionManager.onQuickActionPress(shortcutItem, completionHandler: completionHandler)
    }
}
