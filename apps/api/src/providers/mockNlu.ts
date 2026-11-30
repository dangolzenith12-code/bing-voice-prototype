import {
  NluResultSchema,
  type NluInput,
  type NluProvider,
  type NluResult,
} from '@bing/shared';

const DEV_FIXTURES: Array<{
  pattern: RegExp;
  intent: NluResult['intent'];
  detectedLanguage?: NluResult['detectedLanguage'];
}> = [
  { pattern: /\b(confirm|yes book|book it)\b|ठीक है|आयुथु|ಆಯ್ತು/i, intent: 'confirm_booking' },
  { pattern: /\b(cancel|stop booking)\b|रद्द|ರದ್ದು/i, intent: 'cancel_booking' },
  { pattern: /\b(van|truck|auto)\b|गाड़ी|ಗಾಡಿ/i, intent: 'van_status' },
  { pattern: /\b(status|where is)\b|स्थिति|ಸ್ಥಿತಿ/i, intent: 'booking_status' },
  { pattern: /\b(accept|take job)\b|स्वीकार|ತಗೋತೀನಿ/i, intent: 'collector_accept' },
  { pattern: /\b(reject|skip)\b|छोड़ो|ಬೇಡ/i, intent: 'collector_reject' },
  {
    pattern: /\b(pickup|pick up|collect|trash|garbage|waste|bags?)\b|कचरा|पिकअप|ಕಸ|ಪಿಕ್/i,
    intent: 'create_pickup',
  },
];

function inferScriptLang(text: string, preferred: NluInput['preferredLang']): 'en' | 'hi' | 'kn' {
  if (/[\u0C80-\u0CFF]/.test(text)) return 'kn';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  return preferred;
}

export class MockNluProvider implements NluProvider {
  readonly name = 'mock-nlu';
  readonly isMock = true;

  private readonly resolver?: (input: NluInput) => NluResult;

  constructor(options?: { resolver?: (input: NluInput) => NluResult }) {
    this.resolver = options?.resolver;
  }

  async parse(input: NluInput): Promise<NluResult> {
    if (this.resolver) {
      return NluResultSchema.parse(this.resolver(input));
    }

    const trimmed = input.text.trim();
    const replyLanguage = input.languageLocked
      ? input.preferredLang
      : inferScriptLang(trimmed, input.preferredLang);

    const matched = DEV_FIXTURES.find((entry) => entry.pattern.test(trimmed));
    const negated = /\b(do not|don't|never|no)\b|नहीं|ಬೇಡ/i.test(trimmed);

    return NluResultSchema.parse({
      intent: matched?.intent ?? 'unknown',
      detectedLanguage: inferScriptLang(trimmed, input.preferredLang),
      replyLanguage,
      confidence: matched ? 0.9 : 0.3,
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
        negated,
        missingFields: [],
        ambiguityReason: matched ? null : 'mock-nlu-unmatched-fixture',
      },
      provider: this.name,
      isMock: true,
      mockNotice:
        'Deterministic mock NLU output for development/testing; not real multilingual ML understanding.',
    });
  }
}
