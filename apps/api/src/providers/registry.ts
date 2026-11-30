import type {
  NotificationAdapter,
  NluProvider,
  SttProvider,
} from '@bing/shared';
import type { AppConfig } from '../config.js';
import { DevLogNotificationAdapter } from './devLogNotification.js';
import { LocalRuleNluProvider } from './localRuleNlu.js';
import { MockNluProvider } from './mockNlu.js';
import { MockSttProvider } from './mockStt.js';

export interface ProviderRegistry {
  stt: SttProvider;
  nlu: NluProvider;
  notifications: NotificationAdapter;
}

export function createProviders(
  config: Pick<AppConfig, 'STT_PROVIDER' | 'NLU_PROVIDER' | 'NOTIFICATION_ADAPTER'>,
  overrides?: Partial<ProviderRegistry>,
): ProviderRegistry {
  const stt: SttProvider =
    overrides?.stt ??
    (() => {
      switch (config.STT_PROVIDER) {
        case 'mock':
          return new MockSttProvider();
      }
    })();

  const nlu: NluProvider =
    overrides?.nlu ??
    (() => {
      switch (config.NLU_PROVIDER) {
        case 'local-rule':
          return new LocalRuleNluProvider();
        case 'mock':
          return new MockNluProvider();
      }
    })();

  const notifications: NotificationAdapter =
    overrides?.notifications ??
    (() => {
      switch (config.NOTIFICATION_ADAPTER) {
        case 'devlog':
          return new DevLogNotificationAdapter();
      }
    })();

  return { stt, nlu, notifications };
}
