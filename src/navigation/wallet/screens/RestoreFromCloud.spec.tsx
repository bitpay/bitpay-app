import React from 'react';
import {Platform} from 'react-native';
import {act, fireEvent, render} from '@test/render';
import RestoreFromCloud from './RestoreFromCloud';
import {BusyOverlay} from '../../../components/backup/BrandLoader';
import {
  CloudBackupError,
  connectToCloud,
  getCloudBackupGroupId,
  listCloudBackups,
} from '../../../utils/cloud-backup/storage';

const mockDispatch = jest.fn();
const mockNavigation = {
  goBack: jest.fn(),
  navigate: jest.fn(),
  replace: jest.fn(),
  setOptions: jest.fn(),
  setParams: jest.fn(),
};
const mockTranslate = (key: string) => key;
const mockState = {
  WALLET: {
    keys: {
      'key-1': {id: 'key-1', properties: {fingerPrint: 'fp-1'}},
    },
  },
};

jest.mock('react-i18next', () => ({
  useTranslation: () => ({t: mockTranslate}),
}));

jest.mock('../../../utils/hooks', () => ({
  ...jest.requireActual('../../../utils/hooks'),
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (state: typeof mockState) => unknown) =>
    selector(mockState),
}));

jest.mock('../../../store/analytics/analytics.effects', () => ({
  Analytics: {track: () => ({type: 'TEST/TRACK'})},
}));

jest.mock('../../../components/backup/BrandLoader', () => ({
  BusyOverlay: () => null,
}));

jest.mock('../../../utils/cloud-backup/storage', () => ({
  ...jest.requireActual('../../../utils/cloud-backup/storage'),
  connectToCloud: jest.fn(() => Promise.resolve()),
  getCloudAccountEmail: jest.fn(),
  listCloudBackups: jest.fn(),
}));

const mockListCloudBackups = listCloudBackups as jest.Mock;

describe('RestoreFromCloud', () => {
  const os = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    Platform.OS = 'android';
  });

  afterEach(() => {
    Platform.OS = os;
  });

  it.each([
    {
      result: 'Restore Key',
      groups: [
        {
          kind: 'phrase',
          groupId: 'fp-1',
          files: [{name: 'backup.json', createdAt: 1}],
        },
      ],
    },
    {result: 'No backups found', groups: []},
  ])(
    'dismisses the search overlay when showing "$result"',
    async ({result, groups}) => {
      let finishSearch!: () => void;
      mockListCloudBackups.mockImplementationOnce(
        () =>
          new Promise(resolve => {
            finishSearch = () => resolve(groups);
          }),
      );
      const {getByText, UNSAFE_getByType} = render(
        <RestoreFromCloud
          navigation={mockNavigation as any}
          route={{key: 'RestoreFromCloud', name: 'RestoreFromCloud'} as any}
        />,
      );
      await act(async () => {});
      const overlay = UNSAFE_getByType(BusyOverlay);
      expect(overlay.props.visible).toBe(true);

      await act(async () => finishSearch());

      expect(getByText(result)).toBeTruthy();
      expect(overlay.props.visible).toBe(false);
    },
  );

  it('lets the person restore a key that is already on this phone', async () => {
    const files = [{name: 'BitPay-Backup-1.json', createdAt: 1}];
    mockListCloudBackups.mockResolvedValue([
      {kind: 'phrase', groupId: getCloudBackupGroupId('fp-1'), files},
    ]);
    const {getByText} = render(
      <RestoreFromCloud
        navigation={mockNavigation as any}
        route={{key: 'RestoreFromCloud', name: 'RestoreFromCloud'} as any}
      />,
    );

    await act(async () => {});
    expect(getByText('Already on this phone')).toBeTruthy();
    fireEvent.press(getByText('Restore Key'));

    expect(mockNavigation.navigate).toHaveBeenCalledWith(
      'RestoreFromCloudPassword',
      {
        context: undefined,
        files,
        kind: 'phrase',
      },
    );
  });

  it('restores the keyshare backup the person picks, even when a phrase backup shares its key', async () => {
    const groupId = getCloudBackupGroupId('tss-1');
    const files = [{name: 'BitPay-Keyshare-1.json', createdAt: 1}];
    mockListCloudBackups.mockResolvedValue([
      {
        kind: 'phrase',
        groupId,
        files: [{name: 'BitPay-Backup-2.json', createdAt: 2}],
      },
      {kind: 'keyshare', groupId, files},
    ]);
    const {getByText} = render(
      <RestoreFromCloud
        navigation={mockNavigation as any}
        route={{key: 'RestoreFromCloud', name: 'RestoreFromCloud'} as any}
      />,
    );

    await act(async () => {});
    fireEvent.press(getByText('BitPay Keyshare'));
    fireEvent.press(getByText('Restore Key'));

    expect(mockNavigation.navigate).toHaveBeenCalledWith(
      'RestoreFromCloudPassword',
      {
        context: undefined,
        files,
        kind: 'keyshare',
      },
    );
  });

  it('opens the Google account chooser when Drive access is unavailable', async () => {
    mockListCloudBackups
      .mockRejectedValueOnce(new CloudBackupError('unavailable'))
      .mockResolvedValueOnce([
        {
          kind: 'phrase',
          groupId: 'fp-1',
          files: [{name: 'backup.json', createdAt: 1}],
        },
      ]);
    const {getByText} = render(
      <RestoreFromCloud
        navigation={mockNavigation as any}
        route={{key: 'RestoreFromCloud', name: 'RestoreFromCloud'} as any}
      />,
    );

    await act(async () => {});
    await act(async () => {
      fireEvent.press(getByText('Connect'));
    });

    expect(connectToCloud).toHaveBeenNthCalledWith(1, {chooseAccount: false});
    expect(connectToCloud).toHaveBeenNthCalledWith(2, {chooseAccount: true});
    expect(getByText('Restore Key')).toBeTruthy();
  });

  it('asks to sign in when the person cancels choosing another account', async () => {
    mockListCloudBackups.mockResolvedValue([]);
    const {getByText} = render(
      <RestoreFromCloud
        navigation={mockNavigation as any}
        route={{key: 'RestoreFromCloud', name: 'RestoreFromCloud'} as any}
      />,
    );
    await act(async () => {});
    (connectToCloud as jest.Mock).mockRejectedValueOnce(
      new CloudBackupError('cancelled'),
    );

    await act(async () => {
      fireEvent.press(getByText('Try Another Account'));
    });

    expect(connectToCloud).toHaveBeenCalledTimes(2);
    expect(getByText('Sign in to {{cloudName}}')).toBeTruthy();
    expect(mockNavigation.goBack).not.toHaveBeenCalled();
  });

  it.each([
    {
      interruptedStep: 'connecting',
      mockStep: connectToCloud as jest.Mock,
      chooseAccount: true,
    },
    {
      interruptedStep: 'listing backups',
      mockStep: mockListCloudBackups,
      chooseAccount: false,
    },
  ])(
    'retries an offline account switch interrupted while $interruptedStep',
    async ({mockStep, chooseAccount}) => {
      mockListCloudBackups.mockResolvedValue([]);
      const {getByText} = render(
        <RestoreFromCloud
          navigation={mockNavigation as any}
          route={{key: 'RestoreFromCloud', name: 'RestoreFromCloud'} as any}
        />,
      );
      await act(async () => {});
      mockStep.mockRejectedValueOnce(new CloudBackupError('network'));

      await act(async () => {
        fireEvent.press(getByText('Try Another Account'));
      });
      expect(getByText('You’re offline')).toBeTruthy();

      await act(async () => {
        fireEvent.press(getByText('Try Again'));
      });

      expect(connectToCloud).toHaveBeenNthCalledWith(2, {chooseAccount: true});
      expect(connectToCloud).toHaveBeenNthCalledWith(3, {chooseAccount});
      expect(getByText('No backups found')).toBeTruthy();
    },
  );

  it('clears the old backup list while reconnecting after a read failure', async () => {
    mockListCloudBackups.mockResolvedValueOnce([
      {
        kind: 'phrase',
        groupId: 'fp-1',
        files: [{name: 'old-backup.json', createdAt: 1}],
      },
    ]);
    const route = {key: 'RestoreFromCloud', name: 'RestoreFromCloud'};
    const {getByText, queryByText, rerender} = render(
      <RestoreFromCloud
        navigation={mockNavigation as any}
        route={route as any}
      />,
    );
    await act(async () => {});
    expect(getByText('Restore Key')).toBeTruthy();

    let finishSignIn!: () => void;
    (connectToCloud as jest.Mock).mockImplementationOnce(
      () => new Promise<void>(resolve => (finishSignIn = resolve)),
    );
    mockListCloudBackups.mockResolvedValueOnce([]);
    rerender(
      <RestoreFromCloud
        navigation={mockNavigation as any}
        route={{...route, params: {reconnect: true}} as any}
      />,
    );

    expect(queryByText('Restore Key')).toBeNull();
    expect(connectToCloud).toHaveBeenLastCalledWith({chooseAccount: true});
    expect(mockNavigation.setParams).toHaveBeenCalledWith({
      reconnect: undefined,
    });
    expect(mockListCloudBackups).toHaveBeenCalledTimes(1);

    await act(async () => finishSignIn());

    expect(getByText('No backups found')).toBeTruthy();
    expect(mockListCloudBackups).toHaveBeenCalledTimes(2);
  });
});
