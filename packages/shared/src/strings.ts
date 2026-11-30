import type { PreferredLang } from './enums.js';

export interface LocalizedStrings {
  greetingTitle: string;
  pendingApprovalNotice: string;
  mockAssistantNotice: string;
  bookingConfirmedPrefix: string;
  unrecognizedPrompt: string;
}

export const STRINGS: Record<PreferredLang, LocalizedStrings> = {
  en: {
    greetingTitle: 'BinG Household Pickup Coordination',
    pendingApprovalNotice: 'Collector verification pending admin approval.',
    mockAssistantNotice: 'Development mock speech/NLU provider active (not real multilingual ML).',
    bookingConfirmedPrefix: 'Pickup confirmed.',
    unrecognizedPrompt: 'Tell me what waste pickup or collection status update you need.',
  },
  hi: {
    greetingTitle: 'बिनजी कचरा पिकअप समन्वय',
    pendingApprovalNotice: 'कलेक्टर खाता एडमिन स्वीकृति की प्रतीक्षा में है।',
    mockAssistantNotice: 'डेवलपमेंट मॉक स्पीच/एनएलयू प्रदाता सक्रिय है (वास्तविक बहुभाषी एमएल नहीं)।',
    bookingConfirmedPrefix: 'पिकअप पक्का हो गया।',
    unrecognizedPrompt: 'बताएं कि आपको कचरा पिकअप या कलेक्शन स्थिति में क्या सहायता चाहिए।',
  },
  kn: {
    greetingTitle: 'ಬಿನ್‌ಜಿ ಕಸ ಪಿಕ್‌ಅಪ್ ಸಮನ್ವಯ',
    pendingApprovalNotice: 'ಕಲೆಕ್ಟರ್ ಖಾತೆ ಅಡ್ಮಿನ್ ಅನುಮೋದನೆಗಾಗಿ ಕಾಯುತ್ತಿದೆ.',
    mockAssistantNotice: 'ಡೆವಲಪ್‌ಮೆಂಟ್ ಮಾಕ್ ಧ್ವನಿ/ಎನ್‌ಎಲ್‌ಯು ಪ್ರೊವೈಡರ್ ಸಕ್ರಿಯವಾಗಿದೆ (ನಿಜವಾದ ಬಹುಭಾಷಾ ಎಂಎಲ್ ಅಲ್ಲ).',
    bookingConfirmedPrefix: 'ಪಿಕ್‌ಅಪ್ ದೃಢೀಕರಿಸಲಾಗಿದೆ.',
    unrecognizedPrompt: 'ನಿಮಗೆ ಕಸ ಪಿಕ್‌ಅಪ್ ಅಥವಾ ಸಂಗ್ರಹಣೆ ಸ್ಥಿತಿಯಲ್ಲಿ ಏನು ಸಹಾಯ ಬೇಕು ತಿಳಿಸಿ.',
  },
};
