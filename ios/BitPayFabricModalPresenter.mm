#import "BitPayFabricModalPresenter.h"

#import <React/UIView+React.h>
#import <UIKit/UIKit.h>
#import <objc/runtime.h>

using FabricPresent = void (*)(UIView *, SEL, UIViewController *, BOOL, void (^)(void));
static FabricPresent originalFabricPresent;
static NSHashTable<UIViewController *> *closedCoveredModals;

static void BitPayPresentFabricModal(
    UIView *hostView,
    SEL selector,
    UIViewController *modalViewController,
    BOOL animated,
    void (^completion)(void))
{
  if ([closedCoveredModals containsObject:modalViewController]) {
    [closedCoveredModals removeObject:modalViewController];
    if (modalViewController.presentingViewController != nil) {
      if (completion) {
        completion();
      }
      return;
    }
  }

  UIViewController *rootController = [hostView reactViewController];
  UIViewController *controller = rootController;
  UIViewController *presentedController = controller.presentedViewController;
  while (presentedController != nil && !presentedController.isBeingDismissed) {
    controller = presentedController;
    presentedController = controller.presentedViewController;
  }

  if (controller == rootController) {
    originalFabricPresent(hostView, selector, modalViewController, animated, completion);
    return;
  }

  // Preserve RN's animation/completion contract, but present a sibling modal
  // from the current top controller instead of an already-presenting root.
  [controller presentViewController:modalViewController animated:animated completion:completion];
}

static void BitPayDismissFabricModal(
    UIView *hostView,
    SEL selector,
    UIViewController *modalViewController,
    BOOL animated,
    void (^completion)(void))
{
  // UIKit dismisses the covering controller, not the covered one it is sent to.
  if ([modalViewController.presentedViewController isKindOfClass:modalViewController.class]) {
    [closedCoveredModals addObject:modalViewController];
    if (completion) {
      completion();
    }
    return;
  }

  UIViewController *presentingController = modalViewController.presentingViewController;
  while ([closedCoveredModals containsObject:presentingController]) {
    [closedCoveredModals removeObject:presentingController];
    presentingController = presentingController.presentingViewController;
  }

  [(presentingController ?: modalViewController)
      dismissViewControllerAnimated:animated
                         completion:^{
                           if (completion) {
                             completion();
                           }
                           // UIKit starts presentations queued during a dismissal after its completion.
                           dispatch_async(dispatch_get_main_queue(), ^{
                             if ([closedCoveredModals containsObject:presentingController]) {
                               [closedCoveredModals removeObject:presentingController];
                               BitPayDismissFabricModal(hostView, selector, presentingController, NO, nil);
                             }
                           });
                         }];
}

static Method BitPayFabricModalMethod(SEL selector)
{
  Method method = class_getInstanceMethod(NSClassFromString(@"RCTModalHostViewComponentView"), selector);
  if (method == nullptr || method_getNumberOfArguments(method) != 5) {
    [NSException raise:NSInternalInconsistencyException
                format:@"BitPay Fabric modal presenter is incompatible with this React Native build"];
  }
  return method;
}

void BitPayInstallFabricModalPresenter(void)
{
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    // These selectors are the RN 0.87 Fabric modal presentation boundary. Keep
    // the check explicit so a future RN change cannot silently disable the fix.
    Method present = BitPayFabricModalMethod(@selector(presentViewController:animated:completion:));
    Method dismiss = BitPayFabricModalMethod(NSSelectorFromString(@"dismissViewController:animated:completion:"));

    closedCoveredModals = [NSHashTable weakObjectsHashTable];
    originalFabricPresent = reinterpret_cast<FabricPresent>(
        method_setImplementation(present, reinterpret_cast<IMP>(BitPayPresentFabricModal)));
    method_setImplementation(dismiss, reinterpret_cast<IMP>(BitPayDismissFabricModal));
  });
}
