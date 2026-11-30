import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CreateAddressSchema,
  NluResultSchema,
  RegisterCollectorSchema,
  RegisterResidentSchema,
  STRINGS,
} from '../index.js';

describe('@bing/shared schemas and contracts', () => {
  it('rejects arbitrary role injection on resident and collector registration', () => {
    const resParsed = RegisterResidentSchema.safeParse({
      email: 'resident@example.com',
      password: 'Password123!',
      fullName: 'Asha Rao',
      role: 'ADMIN',
    });
    assert.equal(resParsed.success, false);

    const colParsed = RegisterCollectorSchema.safeParse({
      phone: '+919876543210',
      password: 'Password123!',
      fullName: 'Ravi Kumar',
      vehicleType: 'Auto Tipper',
      vehicleNumber: 'KA01AB1234',
      identityDocType: 'DL',
      identityDocLast4: '9876',
      serviceWards: ['Indiranagar'],
      role: 'ADMIN',
    });
    assert.equal(colParsed.success, false);
  });

  it('requires valid 6-digit pincode on CreateAddressSchema', () => {
    const bad = CreateAddressSchema.safeParse({
      label: 'Home',
      flatOrHouse: '204',
      streetLine: '12th Main',
      wardOrArea: 'Indiranagar',
      pincode: '5600',
    });
    assert.equal(bad.success, false);

    const good = CreateAddressSchema.safeParse({
      label: 'Home',
      flatOrHouse: '204',
      streetLine: '12th Main',
      wardOrArea: 'Indiranagar',
      pincode: '560038',
    });
    assert.equal(good.success, true);
  });

  it('provides localized STRINGS across en, hi, and kn and validates NluResultSchema', () => {
    for (const lang of ['en', 'hi', 'kn'] as const) {
      assert.ok(STRINGS[lang].pendingApprovalNotice.length > 0);
      assert.ok(STRINGS[lang].mockAssistantNotice.length > 0);
    }

    const parsed = NluResultSchema.safeParse({
      intent: 'create_pickup',
      detectedLanguage: 'mixed',
      replyLanguage: 'kn',
      confidence: 0.91,
      entities: {
        wetBags: 2,
        dryBags: 1,
        otherBags: null,
        clearCategories: [],
        pickupDate: null,
        pickupTime24h: '19:00',
        timeWindow: null,
        addressRef: null,
        bookingRef: null,
        targetStatus: null,
        negated: false,
        missingFields: [],
        ambiguityReason: null,
      },
      provider: 'mock-nlu',
      isMock: true,
    });
    assert.equal(parsed.success, true);
  });
});
