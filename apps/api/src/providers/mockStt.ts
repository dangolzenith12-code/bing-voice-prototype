import crypto from 'node:crypto';
import type { SttInput, SttProvider, SttResult } from '@bing/shared';

export class MockSttProvider implements SttProvider {
  readonly name = 'mock-stt';
  readonly isMock = true;

  private readonly fixedTranscript?: string;

  constructor(options?: { fixedTranscript?: string }) {
    this.fixedTranscript = options?.fixedTranscript;
  }

  async transcribe(input: SttInput): Promise<SttResult> {
    if (input.audioBuffer.byteLength === 0) {
      throw new Error('Cannot transcribe an empty audio buffer');
    }

    const digest = crypto.createHash('sha256').update(input.audioBuffer).digest('hex').slice(0, 8);
    const detectedLanguage = input.languageHint ?? 'en';

    const defaultByLang: Record<'en' | 'hi' | 'kn', string> = {
      en: `[mock-stt:${digest}] Pick up 2 wet bags at 7 pm`,
      hi: `[mock-stt:${digest}] शाम 7 बजे 2 गीले बैग ले जाओ`,
      kn: `[mock-stt:${digest}] ಸಂಜೆ 7 ಗಂಟೆಗೆ 2 ಹಸಿ ಕಸ ತೆಗೆದುಕೊಂಡು ಹೋಗಿ`,
    };

    return {
      transcript: this.fixedTranscript ?? defaultByLang[detectedLanguage],
      detectedLanguage,
      confidence: 1,
      provider: this.name,
      isMock: true,
      mockNotice: 'Deterministic mock STT output for development/testing; not real speech recognition.',
    };
  }
}
