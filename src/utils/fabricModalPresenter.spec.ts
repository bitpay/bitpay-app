import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '../..');
const presenter = fs.readFileSync(
  path.join(root, 'ios/BitPayFabricModalPresenter.mm'),
  'utf8',
);
const modalHost = fs.readFileSync(
  path.join(
    root,
    'node_modules/react-native/React/Fabric/Mounting/ComponentViews/Modal/RCTModalHostViewComponentView.mm',
  ),
  'utf8',
);

it('replaces the methods React Native uses to present and dismiss modals', () => {
  expect(modalHost).toContain(
    '[self presentViewController:self.viewController',
  );
  expect(modalHost).toContain(
    '[self dismissViewController:self.viewController',
  );
  expect(presenter).toMatch(
    /method_setImplementation\(present, reinterpret_cast<IMP>\(BitPayPresentFabricModal\)\)/,
  );
  expect(presenter).toMatch(
    /method_setImplementation\(dismiss, reinterpret_cast<IMP>\(BitPayDismissFabricModal\)\)/,
  );
});

it('keeps a covered modal until the one above it is dismissed', () => {
  const dismiss = presenter.slice(
    presenter.indexOf('static void BitPayDismissFabricModal('),
    presenter.indexOf('static Method BitPayFabricModalMethod('),
  );
  expect(dismiss).toMatch(
    /if \(\[modalViewController\.presentedViewController isKindOfClass:modalViewController\.class\]\) \{\s*\[closedCoveredModals addObject:modalViewController\];[\s\S]*?return;/,
  );
  expect(dismiss).toMatch(
    /while \(\[closedCoveredModals containsObject:presentingController\]\) \{[\s\S]*?presentingController = presentingController\.presentingViewController;/,
  );
});
