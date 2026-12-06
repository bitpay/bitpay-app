import React from 'react';
import {CommonActions, StackRouter} from '@react-navigation/routers';
import {act, fireEvent, render, waitFor} from '@test/render';
import ContactsDetails from './ContactsDetails';

// The root stack's own route names that matter here. ContactsGroup and
// SettingsGroup register these on the root navigator in Root.tsx, so the root
// stack knows a SettingsHome of its own besides the Settings tab's one.
const ROOT_ROUTE_NAMES = [
  'Tabs',
  'SettingsHome',
  'SettingsDetails',
  'ContactsRoot',
  'ContactsDetails',
  'ContactsAdd',
  'TransactionDetails',
];
const router = StackRouter({});
const routerOptions = {
  routeNames: ROOT_ROUTE_NAMES,
  routeParamList: {},
  routeGetIdList: {},
};

const mockContact = {
  name: 'Alice',
  address: '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa',
  coin: 'btc',
  chain: 'btc',
  network: 'livenet',
};

let mockContacts: unknown[] = [];
let mockRootState: any;
type HeaderRight = () => React.ReactElement<{onPress: () => void}>;
let mockHeaderRight: HeaderRight | undefined;

const mockApply = (action: any) => {
  const next = router.getStateForAction(mockRootState, action, routerOptions);
  if (next) {
    mockRootState = next;
  }
};

const mockNavigation = {
  navigate: jest.fn(),
  getState: () => mockRootState,
  dispatch: (action: any) => mockApply(action),
  goBack: () => mockApply(CommonActions.goBack()),
  setOptions: (opts: {headerRight?: HeaderRight}) => {
    mockHeaderRight = opts.headerRight;
  },
};

const mockReduxDispatch = jest.fn();

jest.mock('@react-navigation/core', () => ({
  ...jest.requireActual('@react-navigation/core'),
  useNavigation: () => mockNavigation,
}));

jest.mock('react-redux', () => ({
  ...jest.requireActual('react-redux'),
  useDispatch: () => mockReduxDispatch,
  useSelector: (selector: (state: unknown) => unknown) =>
    selector({CONTACT: {list: mockContacts}, WALLET: {keys: {}}}),
}));

jest.mock('../../../../utils/helper-methods', () => ({
  ...jest.requireActual('../../../../utils/helper-methods'),
  sleep: () => Promise.resolve(),
}));

jest.mock('../../../../components/modal/base/sheet/SheetModal', () => ({
  __esModule: true,
  default: ({isVisible, children}: any) => (isVisible ? children : null),
}));

jest.mock('../components/ContactIcon', () => ({
  __esModule: true,
  default: () => null,
}));

const buildRootState = (routes: Array<{name: string; params?: object}>) => {
  let state: any = router.getInitialState(routerOptions);
  routes.forEach(({name, params}) => {
    state = router.getStateForAction(
      state,
      CommonActions.navigate({name, params}),
      routerOptions,
    );
  });
  return state;
};

const deleteThroughUi = async () => {
  const screen = render(
    <ContactsDetails
      {...({route: {params: {contact: mockContact}}} as any)}
    />,
  );
  expect(mockHeaderRight).toBeDefined();
  // The header's "More" button opens the options sheet.
  act(() => {
    mockHeaderRight!().props.onPress();
  });
  await act(async () => {
    fireEvent.press(
      screen.getByTestId('contacts-details-option-delete-contact-button'),
    );
  });
  const modal = mockReduxDispatch.mock.calls
    .map(([action]) => action)
    .find(action => action?.payload?.actions);
  expect(modal).toBeDefined();
  await act(async () => {
    await modal.payload.actions[0].action();
  });
};

const routeNames = () => mockRootState.routes.map((r: any) => r.name);

describe('ContactsDetails delete', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockHeaderRight = undefined;
  });

  it('returns to the Settings tab after deleting the last contact', async () => {
    mockContacts = [mockContact];
    mockRootState = buildRootState([
      {name: 'SettingsDetails', params: {initialRoute: 'Contacts'}},
      {name: 'ContactsDetails', params: {contact: mockContact}},
    ]);

    await deleteThroughUi();

    await waitFor(() => expect(routeNames()).toEqual(['Tabs']));
    expect(routeNames()).not.toContain('SettingsHome');
  });

  it('also leaves the full contacts list opened through View all', async () => {
    mockContacts = [mockContact];
    mockRootState = buildRootState([
      {name: 'SettingsDetails', params: {initialRoute: 'Contacts'}},
      {name: 'ContactsRoot'},
      {name: 'ContactsDetails', params: {contact: mockContact}},
    ]);

    await deleteThroughUi();

    await waitFor(() => expect(routeNames()).toEqual(['Tabs']));
  });

  it('keeps screens that were open before Contacts', async () => {
    mockContacts = [mockContact];
    mockRootState = buildRootState([
      {name: 'TransactionDetails'},
      {name: 'SettingsDetails', params: {initialRoute: 'Contacts'}},
      {name: 'ContactsDetails', params: {contact: mockContact}},
    ]);

    await deleteThroughUi();

    await waitFor(() =>
      expect(routeNames()).toEqual(['Tabs', 'TransactionDetails']),
    );
  });

  it('just goes back when other contacts remain', async () => {
    mockContacts = [mockContact, {...mockContact, address: 'other'}];
    mockRootState = buildRootState([
      {name: 'SettingsDetails', params: {initialRoute: 'Contacts'}},
      {name: 'ContactsDetails', params: {contact: mockContact}},
    ]);

    await deleteThroughUi();

    await waitFor(() =>
      expect(routeNames()).toEqual(['Tabs', 'SettingsDetails']),
    );
  });
});
