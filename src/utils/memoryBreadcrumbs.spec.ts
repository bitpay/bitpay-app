import * as Sentry from '@sentry/react-native';
import DeviceInfo from 'react-native-device-info';
import {addMemoryBreadcrumb} from './memoryBreadcrumbs';

describe('addMemoryBreadcrumb', () => {
  const originalOS = require('react-native').Platform.OS;
  const getUsedMemory = DeviceInfo.getUsedMemory as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    require('react-native').Platform.OS = 'ios';
    getUsedMemory.mockResolvedValue(512 * 1024 * 1024);
  });

  afterEach(() => {
    require('react-native').Platform.OS = originalOS;
  });

  it('adds a breadcrumb with the stage and the used memory on iOS', async () => {
    await addMemoryBreadcrumb('wallet init start');

    expect(Sentry.addBreadcrumb).toHaveBeenCalledWith({
      category: 'log',
      message: '[memory] wallet init start: 512 MB',
      level: 'info',
    });
  });

  it('does not read memory outside iOS', async () => {
    require('react-native').Platform.OS = 'android';

    await addMemoryBreadcrumb('wallet init start');

    expect(getUsedMemory).not.toHaveBeenCalled();
    expect(Sentry.addBreadcrumb).not.toHaveBeenCalled();
  });

  it('skips the breadcrumb when the memory read fails', async () => {
    getUsedMemory.mockRejectedValue(new Error('task_info failed'));

    await addMemoryBreadcrumb('wallet init start');

    expect(getUsedMemory).toHaveBeenCalledTimes(1);
    expect(Sentry.addBreadcrumb).not.toHaveBeenCalled();
  });
});
