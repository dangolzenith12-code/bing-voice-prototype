import crypto from 'node:crypto';
import type {
  NotificationAdapter,
  NotificationDeliveryResult,
  NotificationMessage,
} from '@bing/shared';

export class DevLogNotificationAdapter implements NotificationAdapter {
  readonly name = 'devlog';
  readonly isDevOnly = true;

  async send(message: NotificationMessage): Promise<NotificationDeliveryResult> {
    const providerRef = `devlog-${crypto.randomUUID()}`;
    console.info(
      JSON.stringify({
        event: 'notification.dev_logged',
        adapter: this.name,
        providerRef,
        userId: message.userId,
        channel: message.channel,
        locale: message.locale,
        eventType: message.eventType,
        title: message.title,
        status: 'DEV_LOGGED',
      }),
    );

    return {
      status: 'DEV_LOGGED',
      adapter: this.name,
      isMockOrDev: true,
      providerRef,
    };
  }
}
