import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { NotificationAdapter, NluProvider, SttProvider } from '@bing/shared';
import { DevLogNotificationAdapter } from '../providers/devLogNotification.js';
import { MockNluProvider } from '../providers/mockNlu.js';
import { MockSttProvider } from '../providers/mockStt.js';
import { createProviders } from '../providers/registry.js';

describe('Replaceable provider interfaces & mocks', () => {
  it('MockSttProvider transcribes deterministically without network or API keys', async () => {
    const stt = new MockSttProvider();
    const audio = new Uint8Array([1, 2, 3, 4, 5]);
    const r1 = await stt.transcribe({ audioBuffer: audio, mimeType: 'audio/webm', languageHint: 'hi' });
    const r2 = await stt.transcribe({ audioBuffer: audio, mimeType: 'audio/webm', languageHint: 'hi' });

    assert.equal(r1.isMock, true);
    assert.equal(r1.provider, 'mock-stt');
    assert.equal(r1.detectedLanguage, 'hi');
    assert.equal(r1.transcript, r2.transcript);
    assert.ok(r1.mockNotice);

    await assert.rejects(() =>
      stt.transcribe({ audioBuffer: new Uint8Array(), mimeType: 'audio/webm' }),
    );
  });

  it('MockNluProvider produces schema-valid deterministic NluResult and honors language lock', async () => {
    const nlu = new MockNluProvider();
    const res = await nlu.parse({
      text: 'pick up 2 bags',
      userRole: 'RESIDENT',
      preferredLang: 'kn',
      languageLocked: true,
    });

    assert.equal(res.isMock, true);
    assert.equal(res.provider, 'mock-nlu');
    assert.equal(res.intent, 'create_pickup');
    assert.equal(res.replyLanguage, 'kn');
    assert.ok(res.mockNotice);
  });

  it('DevLogNotificationAdapter never marks dev messages as SENT', async () => {
    const adapter = new DevLogNotificationAdapter();
    const result = await adapter.send({
      userId: '00000000-0000-0000-0000-000000000001',
      channel: 'IN_APP',
      locale: 'en',
      eventType: 'test.event',
      title: 'Test',
      body: 'Body',
    });

    assert.equal(result.status, 'DEV_LOGGED');
    assert.equal(result.isMockOrDev, true);
    assert.notEqual(result.status, 'SENT');
  });

  it('createProviders supports replacing STT, NLU, and Notification implementations via DI', async () => {
    const customStt: SttProvider = {
      name: 'custom-test-stt',
      isMock: false,
      async transcribe() {
        return {
          transcript: 'custom transcript',
          detectedLanguage: 'en',
          confidence: 0.99,
          provider: 'custom-test-stt',
          isMock: false,
        };
      },
    };

    const customNlu: NluProvider = {
      name: 'custom-test-nlu',
      isMock: false,
      async parse(input) {
        return {
          intent: 'van_status',
          detectedLanguage: 'en',
          replyLanguage: input.preferredLang,
          confidence: 0.95,
          entities: {
            wetBags: null,
            dryBags: null,
            otherBags: null,
            clearCategories: [],
            pickupDate: null,
            pickupTime24h: null,
            timeWindow: null,
            addressRef: null,
            bookingRef: null,
            targetStatus: null,
            negated: false,
            missingFields: [],
            ambiguityReason: null,
          },
          provider: 'custom-test-nlu',
          isMock: false,
        };
      },
    };

    const customNotif: NotificationAdapter = {
      name: 'custom-test-notif',
      isDevOnly: false,
      async send() {
        return { status: 'SENT', adapter: 'custom-test-notif', isMockOrDev: false, providerRef: 'ext-1' };
      },
    };

    const registry = createProviders(
      { STT_PROVIDER: 'mock', NLU_PROVIDER: 'mock', NOTIFICATION_ADAPTER: 'devlog' },
      { stt: customStt, nlu: customNlu, notifications: customNotif },
    );

    assert.equal(registry.stt.name, 'custom-test-stt');
    assert.equal(registry.nlu.name, 'custom-test-nlu');
    assert.equal(registry.notifications.name, 'custom-test-notif');
  });
});
