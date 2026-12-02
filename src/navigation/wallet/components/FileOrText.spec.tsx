import React from 'react';
import {AppState} from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import {act, fireEvent, render} from '@test/render';
import FileOrText from './FileOrText';

const mockDispatch = jest.fn();
const mockNavigation = {
  addListener: jest.fn(() => jest.fn()),
  navigate: jest.fn(),
  dispatch: jest.fn(),
};
const mockTranslate = (key: string) => key;
const mockOngoingProcess = {
  showOngoingProcess: jest.fn(),
  hideOngoingProcess: jest.fn(),
};
const mockState = {WALLET: {walletTermsAccepted: true}};

jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: mockTranslate}),
}));

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useRoute: () => ({params: {}}),
}));

jest.mock('../../../utils/hooks', () => ({
  ...jest.requireActual('../../../utils/hooks'),
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (state: typeof mockState) => unknown) =>
    selector(mockState),
}));

jest.mock('../../../contexts', () => ({
  ...jest.requireActual('../../../contexts'),
  useOngoingProcess: () => mockOngoingProcess,
}));

jest.mock('../../../components/haptic-feedback/haptic', () => jest.fn());

const exportedBackup = JSON.stringify({iv: 'aXY=', ct: 'Y3Q='});

const mockAppStateChanges = () => {
  const handlers = new Set<(state: string) => void>();
  jest
    .spyOn(AppState, 'addEventListener')
    .mockImplementation((_event, handler: any) => {
      handlers.add(handler);
      return {remove: () => handlers.delete(handler)} as any;
    });
  return (state: string) =>
    act(() => handlers.forEach(handler => handler(state)));
};

describe('FileOrText', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('keeps a pasted backup through the paste alert and clears it on the next inactive', async () => {
    const changeAppState = mockAppStateChanges();
    (Clipboard.getString as jest.Mock).mockResolvedValueOnce(exportedBackup);
    const {getByText, queryByText} = render(<FileOrText />);

    await act(async () => {
      fireEvent.press(getByText('Paste'));
    });
    changeAppState('inactive');

    expect(getByText('Clipboard')).toBeTruthy();

    changeAppState('active');
    changeAppState('inactive');

    expect(queryByText('Clipboard')).toBeNull();
  });

  it('drops a paste that resolves after the app went to the background', async () => {
    const changeAppState = mockAppStateChanges();
    let resolvePaste: (text: string) => void = () => {};
    (Clipboard.getString as jest.Mock).mockReturnValueOnce(
      new Promise<string>(resolve => {
        resolvePaste = resolve;
      }),
    );
    const {getByText, queryByText} = render(<FileOrText />);

    fireEvent.press(getByText('Paste'));
    changeAppState('background');
    await act(async () => {
      resolvePaste(exportedBackup);
    });

    expect(queryByText('Clipboard')).toBeNull();
  });
});
