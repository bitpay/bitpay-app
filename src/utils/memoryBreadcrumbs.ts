import * as Sentry from '@sentry/react-native';
import {Platform} from 'react-native';
import DeviceInfo from 'react-native-device-info';

const BYTES_PER_MB = 1024 * 1024;

export const addMemoryBreadcrumb = async (stage: string): Promise<void> => {
  try {
    if (Platform.OS !== 'ios') {
      return;
    }
    const usedMemory = await DeviceInfo.getUsedMemory();
    Sentry.addBreadcrumb({
      category: 'log',
      message: `[memory] ${stage}: ${Math.round(usedMemory / BYTES_PER_MB)} MB`,
      level: 'info',
    });
  } catch {}
};
