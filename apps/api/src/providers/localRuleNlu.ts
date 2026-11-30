import {
  NluResultSchema,
  type NluInput,
  type NluProvider,
  type NluResult,
} from '@bing/shared';

const WASTE_MAP: Record<string, 'wet' | 'dry'> = {};
for (const [kind, words] of [
  [
    'wet',
    'wet geela geeli geele gila gile hasi hase गीला गीली गीले गिला गिली गिले वेट ಹಸಿ ವೆಟ್ ವೇಟ್ organic kitchen',
  ],
  [
    'dry',
    'dry sookha sookhe sukha sukhe ona plastic paper cardboard bottle bottles सूखा सूखी सूखे सुखा सुखी सुखे ड्राई प्लास्टिक पेपर ಒಣ ಡ್ರೈ ಪ್ಲಾಸ್ಟಿಕ್ ಪೇಪರ್',
  ],
] as const) {
  for (const w of words.split(' ')) {
    WASTE_MAP[w] = kind;
  }
}

const NUM_WORDS: Record<string, number> = {};
const NUM_PAIRS =
  'one 1 two 2 three 3 four 4 five 5 six 6 seven 7 eight 8 nine 9 ten 10 a 1 an 1 ek 1 do 2 teen 3 char 4 chaar 4 paanch 5 panch 5 chhe 6 che 6 saat 7 sat 7 aath 8 ath 8 nau 9 das 10 ondu 1 eradu 2 yeradu 2 mooru 3 muru 3 naalku 4 nalku 4 aidu 5 eydu 5 aaru 6 elu 7 yelu 7 entu 8 yentu 8 ombattu 9 ombhattu 9 hattu 10 एक 1 दो 2 तीन 3 चार 4 पांच 5 पाँच 5 छह 6 सात 7 आठ 8 नौ 9 दस 10 ಒಂದು 1 ಎರಡು 2 ಮೂರು 3 ನಾಲ್ಕು 4 ಐದು 5 ಆರು 6 ಏಳು 7 ಎಂಟು 8 ಒಂಬತ್ತು 9 ಹತ್ತು 10'.split(
    ' ',
  );
for (let i = 0; i < NUM_PAIRS.length; i += 2) {
  NUM_WORDS[NUM_PAIRS[i]!] = Number(NUM_PAIRS[i + 1]);
}

const KN_HALF: Record<string, number> = {
  ಒಂದೂವರೆ: 1,
  ಎರಡೂವರೆ: 2,
  ಮೂರುವರೆ: 3,
  ನಾಲ್ಕೂವರೆ: 4,
  ಐದೂವರೆ: 5,
  ಆರುವರೆ: 6,
  ಏಳೂವರೆ: 7,
  ಎಂಟೂವರೆ: 8,
  ಎಂಟುವರೆ: 8,
  ಒಂಬತ್ತೂವರೆ: 9,
  ಹತ್ತೂವರೆ: 10,
};

const HI_WORDS =
  'subah subha shaam sham gaadi gadi gayi gai geela geeli geele gila sookha sukha sookhe baje haan nahi kar jana kya raat aaya mera chahiye bhejo theek hai aaj kal pakka aur kachra kachara kooda kuda uthao utha uthwana hatao hatana ghar lene karo'.split(
    ' ',
  );
const KN_WORDS =
  'kasa kasada maadi sari beku thagothini tagothini tagoltini thagoltini hasi ona yaavaga bandhitha banditha bandideya hoytha hoyta thagond hogi raddu ondu eradu yeradu mooru muru naalku nalku aidu eydu aaru elu yelu entu yentu ombattu ombhattu hattu houdu illa beda ratri sanje gante gantege mane maneya kalisi kaluhisi tegedukolli tegedukond tegeyiri banni barabahuda aaythu oppige sangrahisi'.split(
    ' ',
  );

const INTENT_WORDS = {
  confirm:
    'confirm|yes|ok|okay|book it|go ahead|sounds good|lock it in|that works|looks good|proceed|done|sure|perfect|fine|do it|haan|ha|book kar do|kar do|pakka|sari maadi|sari|houdu|confirm maadi|हाँ|हां|कन्फर्म|ठीक है|हाँ ठीक है|चलो ठीक है|बिल्कुल|पक्का बुक कर दो|बुक कर दो|कर दो|पक्का|सही है|ಕನ್ಫರ್ಮ್|ಕನ್ಫರ್ಮ್ ಮಾಡಿ|ಹೌದು|ಸರಿ|ಸರಿ ಮಾಡಿ|ಸರಿಯಾಗಿದೆ|ಆಯ್ತು|ಒಪ್ಪಿಗೆ|ಬುಕ್ ಮಾಡಿ|ಮಾಡಿ'.split(
      '|',
    ),
  cancel:
    'cancel|forget it|never mind|nevermind|call it off|abort|drop it|stop pickup|stop the pickup|not needed|no longer need|cancel kar|rehne do|nahi chahiye|mat aao|raddu|cancel maadi|beda|barabedi|कैंसल करो|कैंसल|रद्द कर दो|रद्द करो|रद्द|पिकअप कैंसल करो|रहने दो|नहीं चाहिए|मत आओ|बंद करो|ಕ್ಯಾನ್ಸಲ್ ಮಾಡಿ|ಕ್ಯಾನ್ಸಲ್|ರದ್ದು ಮಾಡಿ|ರದ್ದು|ಪಿಕಪ್ ಕ್ಯಾನ್ಸಲ್ ಮಾಡಿ|ಬರಬೇಡಿ|ಬೇಕಾಗಿಲ್ಲ|ಬೇಡ'.split(
      '|',
    ),
  van: 'van|truck|lorry|vehicle|gaadi|gadi|aaya|nikal gayi|bandhitha|banditha|bandideya|hoytha|hoyta|kasada gaadi|kasa gaadi|गाड़ी|कचरा गाड़ी|ट्रक|लारी|ವಾಹನ|ಕಸದ ಗಾಡಿ|ಕಸ ಗಾಡಿ|ಗಾಡಿ|ವ್ಯಾನ್|ಬಂತಾ|ಬಂದಿದೆಯಾ|ಹೋಯ್ತಾ'.split(
    '|',
  ),
  book: 'book|pickup|pick up|picked up|schedule|collect|le jana|leke jao|bula do|pickup maadi|tegedukond hogi|kasa tegedukolli|kasa thagond hogi|thagond hogi|मेरा कचरा ले जाओ|कचरा उठाओ|पिकअप बुक करो|ले जाओ|ले जाना|पिकअप|बुक करो|ನನ್ನ ಕಸ ತೆಗೆದುಕೊಂಡು ಹೋಗಿ|ಕಸ ತೆಗೆದುಕೊಳ್ಳಿ|ಪಿಕಪ್ ಬುಕ್ ಮಾಡಿ|ತೆಗೆದುಕೊಂಡು ಹೋಗಿ|ತೆಗೆದುಕೊಳ್ಳಿ|ತಗೊಂಡು ಹೋಗಿ|ಪಿಕಪ್'.split(
    '|',
  ),
  collectorAccept:
    'accept|take it|take job|i will take it|ill take it|accept request|le lunga|kar lunga|accept kar|thagothini|tagothini|thagoltini|tagoltini|thagotini|tagotini|sari|haan|yes|ok|okay|एक्सेप्ट|एक्सेप्ट करो|स्वीकार|ले लूंगा|कर लूंगा|हाँ|हां|ತಗೋತೀನಿ|ತಗೋತಿನಿ|ತಗೋಳ್ತೀನಿ|ತಗೊಳ್ಳುತ್ತೇನೆ|ನಾನು ತಗೋತೀನಿ|ಅಕ್ಸೆಪ್ಟ್|ಎಕ್ಸೆಪ್ಟ್|ಸ್ವೀಕರಿಸಿ|ಸರಿ|ಹೌದು'.split(
      '|',
    ),
  collectorReject:
    'skip|reject|pass|next|unable|leave it|drop it|chhod do|chhodo|chodo|aage badho|beda|bidi|bittubidi|स्किप|छोड़ दो|छोड़ो|आगे बढ़ो|ಬೇಡ|ಸ್ಕಿಪ್|ಬಿಡಿ|ಬಿಟ್ಟುಬಿಡಿ'.split(
      '|',
    ),
  collectorOnTheWay:
    'on the way|on my way|omw|starting|headed|leaving now|raaste mein|nikal raha|nikla|ja raha|ರಸ್ತೆಯಲ್ಲಿದ್ದೇನೆ|ಬರುತ್ತಿದ್ದೇನೆ|ಹೊರಟೆ|रास्ते में|निकल रहा|जा रहा'.split(
      '|',
    ),
  collectorArrived:
    'arrived|reached|here|at gate|at door|outside|pahunch gaya|pahuncha|aa gaya|aaya|ತಲುಪಿದೆ|ಬಂದೆ|ಬಂದಿದ್ದೇನೆ|ಗೇಟ್|ಪहुंच गया|पहुँच गया|आ गया'.split(
      '|',
    ),
  collectorCollected:
    'collected|picked up|done|completed|finished|complete|finish|utha liya|ho gaya|le liya|ಸಂಗ್ರಹಿಸಲಾಗಿದೆ|ಸಂಗ್ರಹಿಸಿದೆ|ಮುಗಿಯಿತು|ಆಯ್ತು|उठा लिया|हो गया|पूरा हुआ'.split(
      '|',
    ),
  collectorReadJobs:
    'jobs|pickups|requests|available|assigned|route|read|list|status|kaam|kitne|ಎಷ್ಟು|ಕೆಲಸ|ಪಿಕಪ್|ಕ್ಯೂ|काम|कितने|सूची'.split(
      '|',
    ),
};

const BAG_WORDS = new Set(['bag', 'bags', 'बैग', 'बैग्स', 'ब्याग', 'ಬ್ಯಾಗ್', 'ಬ್ಯಾಗ್ಸ್']);
const SEP = new Set(['and', 'aur', 'or', 'ya', 'और', 'या', 'ಮತ್ತು', 'ಅಥವಾ']);
const BAG_NEG = new Set([
  'no',
  'zero',
  '0',
  'without',
  'remove',
  'don',
  'dont',
  'not',
  'nahi',
  'mat',
  'bina',
  'illa',
  'beda',
  'maadbeda',
  'नहीं',
  'मत',
  'बिना',
  'शून्य',
  'ಇಲ್ಲ',
  'ಬೇಡ',
  'ಬೇಡಿ',
  'ಮಾಡಬೇಡಿ',
]);

const NEG_RE =
  /(?:^|\s)(?:no|not|dont|don t|do not|never|mat|nahi|illa|beda|maadbeda|नहीं|मत|बिना|ಇಲ್ಲ|ಬೇಡ|ಬೇಡಿ|ಮಾಡಬೇಡಿ)(?=\s|$)|ಬೇಡಿ(?=\s|$)/u;
const WASTE_OBJ =
  'trash|garbage|waste|rubbish|junk|litter|bin|bins|dustbin|bag|bags|wet|dry|कचरा|कचरे|कूड़ा|गंदगी|थैली|बैग|बैग्स|ब्याग|डस्टबिन|ಕಸ|ಕಸದ|ತ್ಯಾಜ್ಯ|ಬ್ಯಾಗ್|ಬ್ಯಾಗ್ಸ್|ಕವರ್|ಡಸ್ಟ್|ಕಸದಬುಟ್ಟಿ|kachra|kachara|kooda|kuda|gandagi|geela|geeli|geele|gila|sookha|sukha|sookhe|hasi|ona|kasa|kasada'.split(
    '|',
  );
const VAN_OBJ = 'van|truck|lorry|vehicle|gaadi|gadi|गाड़ी|ट्रक|लारी|ವಾಹನ|ಗಾಡಿ|ವ್ಯಾನ್|ಲಾರಿ'.split(
  '|',
);
const VAN_QUERY =
  'where|did|has|is|pass|passed|come|came|already|yet|reach|reached|here|left|gone|status|when|कहाँ|कब|आई|आया|गई|गया|निकली|पहुंची|क्या|ಎಲ್ಲಿ|ಯಾವಾಗ|ಬಂತಾ|ಬಂದಿದೆಯಾ|ಬಂದಿದೆ|ಹೋಯ್ತಾ|ಹೋಗಿದೆಯಾ|ಹೋಯಿತು|bandhitha|banditha|bandideya|hoytha|hoyta|yaavaga|aayi|aaya|gayi'.split(
    '|',
  );
const DISPATCH_ACT =
  'send|dispatch|call|bring|book|schedule|arrange|request|bhejo|bhej do|bulao|bula do|भेजो|भेज दो|बुलाओ|बुला दो|ಕಳುಹಿಸಿ|ಕಳಿಸಿ|ಕರೆಯಿರಿ|ಬುಕ್|ಬುಕ್ ಮಾಡಿ'.split(
    '|',
  );
const COLL_ACT =
  'take|taken|collect|collected|remove|removed|pick up|picked up|pickup|empty|emptying|emptied|clear|cleared|dispose|disposed|throw away|haul|come|need|needs|want|have|get rid|book|schedule|arrange|request|le jao|le jana|leke jao|lene aao|uthao|utha lo|uthana|uthwana|hatao|hatana|saaf|bhejo|bula do|chahiye|ले जाओ|ले जाना|ले जाइए|ले जाने|लेने|उठा लो|उठाओ|उठाना|उठवाना|उठवा|हटाओ|हटाना|हटवाना|साफ|फेंक|भेजो|बुला|बुक|पिकअप|चाहिए|ತೆಗೆದುಕೊಂಡು ಹೋಗಿ|ತೆಗೆದುಕೊಂಡು ಹೋಗಬೇಕು|ತೆಗೆದುಕೊಂಡು ಹೋಗಲು|ತೆಗೆದುಕೊಳ್ಳಿ|ತಗೊಂಡು ಹೋಗಿ|ತಗೊಂಡು ಹೋಗಬೇಕು|ತೆಗೆಯಿರಿ|ತೆಗೆಯಬೇಕು|ತೆಗಿರಿ|ಸಂಗ್ರಹಿಸಿ|ಸಂಗ್ರಹಿಸಲು|ಖಾಲಿ|ಸ್ವಚ್ಛ|ಕಳುಹಿಸಿ|ಕಳಿಸಿ|ಬನ್ನಿ|ಬರಬಹುದಾ|ಬುಕ್|ಪಿಕಪ್|ಬೇಕು|tegedukond hogi|tegedukondu|tegedukolli|thagond hogi|thago|tegi|tegeyabeku|sangrahisalu|hogbeku|hogalu|kaluhisi|kalisi|banni|barabahuda|beku'.split(
    '|',
  );
const HOME_LOC =
  'outside|house|home|flat|door|gate|apartment|ghar|mane|maneya|घर|मकान|फ्लैट|दरवाजे|ಮನೆ|ಮನೆಯ|ಫ್ಲ್ಯಾಟ್|ಬಾಗಿಲು|ಹೊರಗೆ'.split(
    '|',
  );
const COMMENTARY =
  'hate|love|seeing|smell|smelly|problem|issue|road|street|people|always|why|नफरत|सड़क|लोग|ರಸ್ತೆ|ಜನ|ಸಮಸ್ಯೆ'.split(
    '|',
  );
const META_Q =
  'what does|what is|what s|whats|meaning of|explain|define|how does|tell me about|क्या होता|क्या मतलब|मतलब क्या|परिभाषा|ಎಂದರೆ ಏನು|ಅರ್ಥ ಏನು|ಏನು ಅರ್ಥ'.split(
    '|',
  );
const EDIT_ACT =
  'change|modify|update|edit|shift|move|reschedule|instead|switch|adjust|replace|make it|बदलो|बदलना|बदल दो|चेंज|ಬದಲಿಸಿ|ಬದಲಾಯಿಸಿ|ಚೇಂಜ್'.split(
    '|',
  );

const NW =
  '(\\d{1,2}|' +
  Object.keys(NUM_WORDS)
    .filter((w) => w !== 'a' && w !== 'an')
    .sort((a, b) => b.length - a.length)
    .join('|') +
  ')';
const BF = '(?<![\\p{L}\\d:])';
const BAG_FOLLOW =
  '(?!\\s*(?:' +
  Object.keys(WASTE_MAP)
    .concat(['bag', 'bags', 'food', 'kitchen', 'बैग', 'ಬ್ಯಾಗ್'])
    .join('|') +
  ')(?!\\p{L}))';
const KN_HALF_RE = Object.keys(KN_HALF).join('|');

const TIME_PATTERNS: Array<[RegExp, string]> = [
  [new RegExp(BF + '(\\d{1,2}):(\\d{2})\\s*(am|pm)?', 'u'), 'hm'],
  [
    new RegExp(
      BF + '(\\d{1,2})\\s+([0-5]\\d)\\s*(am|pm|baje|gante|gantege|ಕ್ಕೆ|ಬಜೆ|बजे|ಗಂಟೆಗೆ|ಗಂಟೆ)(?![\\p{L}\\p{M}])',
      'u',
    ),
    'hms',
  ],
  [
    new RegExp(
      '(?<![\\p{L}])(?:half\\s+past|साढ़े|साढे|sadhe)\\s+' +
        NW +
        '(?:\\s*(am|pm|बजे|baje))?(?![\\p{L}\\p{M}\\d])',
      'u',
    ),
    'half',
  ],
  [
    new RegExp(BF + '(' + KN_HALF_RE + ')(?:\\s*(?:ಗಂಟೆಗೆ|ಗಂಟೆ|ಕ್ಕೆ))?(?![\\p{L}\\p{M}])', 'u'),
    'knhalf',
  ],
  [
    new RegExp(BF + '(\\d{1,2})\\s*ವರೆ(?:\\s*(?:ಗಂಟೆಗೆ|ಗಂಟೆ|ಕ್ಕೆ))?(?![\\p{L}\\p{M}])', 'u'),
    'knhalfn',
  ],
  [new RegExp(BF + NW + '\\s*(am|pm)(?![\\p{L}\\p{M}])', 'u'), 'ap'],
  [
    new RegExp(
      BF + NW + '\\s*(?:baje|gante|gantege|ಕ್ಕೆ|ಬಜೆ|बजे|ಗಂಟೆಗೆ|ಗಂಟೆ)(?![\\p{L}\\p{M}])',
      'u',
    ),
    'n',
  ],
  [
    new RegExp(
      '(?<!in the )(?<![\\p{L}])(?:raat|shaam|sham|ratri|sanje|night|evening|tonight|शाम|रात|रात्रि|ಸಂಜೆ|ರಾತ್ರಿ)\\s+(?:at\\s+)?' +
        NW +
        '(?![\\p{L}\\d])' +
        BAG_FOLLOW,
      'u',
    ),
    'n',
  ],
  [new RegExp(BF + NW + '\\s+(?:in the (?:night|evening)|tonight)', 'u'), 'n'],
  [
    new RegExp(
      '(?<![\\p{L}])(?:book|pickup|pick up|schedule|collect|change|shift|move|reschedule|update|make it)\\b[^\\n]*?\\b((?:at|(?<!\\d\\s)to)\\s+(\\d{1,2}))(?![\\p{L}\\d:])' +
        BAG_FOLLOW +
        '(?!\\s*(?:th|st|nd|rd|cross|main|block|phase|stage|sector|floor|flat|road|street|min|mins|minute|minutes|hour|hours)\\b)',
      'u',
    ),
    'ctx',
  ],
];

function normalize(input: string): string {
  return input
    .toLowerCase()
    .replace(/\b(food|kitchen)\s+waste\b/g, 'wet')
    .replace(/(?<!\p{L})([ap])\.m\.?(?!\p{L})/gu, '$1m')
    .replace(/(?<!\p{L})(?:पी\.?\s*एम\.?|ಪಿ\.?\s*ಎಂ\.?)(?![\p{L}\p{M}])/gu, ' pm')
    .replace(/(?<!\p{L})(?:ए\.?\s*एम\.?|ಎ\.?\s*ಎಂ\.?)(?![\p{L}\p{M}])/gu, ' am')
    .replace(/(?<!\d)(\d{1,2})\.([0-5]\d)(?!\d)/g, '$1:$2')
    .replace(/[^\p{L}\p{N}\p{M}:]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function numOf(word: string | undefined): number | null {
  if (!word) return null;
  if (/^\d+$/.test(word)) return Number(word);
  return word in NUM_WORDS ? (NUM_WORDS[word] ?? null) : null;
}

function to24(hour: number, ap: string | null | undefined): number {
  if (ap === 'am') return hour % 12;
  if (ap === 'pm') return hour < 12 ? hour + 12 : hour;
  return hour >= 1 && hour <= 11 ? hour + 12 : hour;
}

function extractTime(s: string): {
  h24: number;
  min: number;
  start: number;
  end: number;
} | null {
  for (const [re, kind] of TIME_PATTERNS) {
    const m = re.exec(s);
    if (!m) continue;
    let h: number | null = null;
    let mi = 0;
    let ap: string | undefined;
    let st = m.index;
    const en = m.index + m[0].length;

    if (kind === 'hm') {
      h = Number(m[1]);
      mi = Number(m[2]);
      ap = m[3];
    } else if (kind === 'hms') {
      h = Number(m[1]);
      mi = Number(m[2]);
      if (m[3] === 'am' || m[3] === 'pm') ap = m[3];
    } else if (kind === 'half') {
      h = numOf(m[1]);
      mi = 30;
      if (m[2] === 'am' || m[2] === 'pm') ap = m[2];
    } else if (kind === 'knhalf') {
      h = KN_HALF[m[1] ?? ''] ?? null;
      mi = 30;
    } else if (kind === 'knhalfn') {
      h = Number(m[1]);
      mi = 30;
    } else if (kind === 'ap') {
      h = numOf(m[1]);
      ap = m[2];
    } else if (kind === 'ctx') {
      h = Number(m[2]);
      st = en - (m[1]?.length ?? 0);
    } else {
      h = numOf(m[1]);
    }

    if (h === null || h > 23 || mi > 59) continue;
    return { h24: to24(h, ap), min: mi, start: st, end: en };
  }
  return null;
}

function extractWindow(s: string): string | null {
  const padded = ` ${s} `;
  if (/\b(morning|subah|subha)\b|ಬೆಳಿಗ್ಗೆ|ಸುಬಹ|सुबह/.test(padded)) return 'Morning (8:00 AM - 10:00 AM)';
  if (/\b(afternoon|midday|dopahar)\b|ಮಧ್ಯಾಹ್ನ|दोपहर/.test(padded)) return 'Afternoon (1:00 PM - 3:00 PM)';
  if (/\b(evening|tonight|shaam|sham|sanje)\b|ಸಂಜೆ|ಶಾಮ್|शाम/.test(padded)) return 'Evening (6:00 PM - 8:00 PM)';
  return null;
}

function stripAddr(s: string): string {
  return s.replace(/(?:flat|outside|house|door|no|apt|फ्लैट|ಫ್ಲ್ಯಾಟ್)\s*\d+/gu, ' ');
}

function isNegWaste(tk: string[], idx: number): boolean {
  for (let j = idx - 1; j >= Math.max(0, idx - 3); j--) {
    const token = tk[j]!;
    if (WASTE_MAP[token] || SEP.has(token)) break;
    if (BAG_NEG.has(token)) return true;
  }
  for (let j = idx + 1; j <= Math.min(tk.length - 1, idx + 2); j++) {
    const token = tk[j]!;
    if (WASTE_MAP[token] || SEP.has(token)) break;
    if (BAG_NEG.has(token)) return true;
  }
  return false;
}

function extractBagsAndClears(
  s: string,
  tm: { start: number; end: number } | null,
): {
  wet: number;
  dry: number;
  other: number;
  clears: Array<'wet' | 'dry' | 'other'>;
} {
  const cleaned = tm ? `${s.slice(0, tm.start)} ${s.slice(tm.end)}` : s;
  const tk = stripAddr(cleaned).split(/\s+/).filter(Boolean);
  const used = new Set<number>();
  const clearsSet = new Set<'wet' | 'dry' | 'other'>();
  let wet = 0;
  let dry = 0;
  let other = 0;

  const bagN = (w: string): number | null => {
    const v = numOf(w);
    return v !== null && v <= 20 ? v : null;
  };

  tk.forEach((w, i) => {
    const kind = WASTE_MAP[w];
    if (!kind) return;
    if (isNegWaste(tk, i)) {
      clearsSet.add(kind);
      return;
    }
    let n: number | null = null;
    for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
      const tok = tk[j]!;
      if (WASTE_MAP[tok] || SEP.has(tok)) break;
      const v = bagN(tok);
      if (v !== null && !used.has(j)) {
        n = v;
        used.add(j);
        break;
      }
    }
    if (n === null) {
      for (let j = i + 1; j <= Math.min(tk.length - 1, i + 2); j++) {
        const tok = tk[j]!;
        if (WASTE_MAP[tok] || SEP.has(tok)) break;
        const v = bagN(tok);
        if (v !== null && !used.has(j)) {
          n = v;
          used.add(j);
          break;
        }
      }
    }
    if (kind === 'wet') wet += n ?? 1;
    else dry += n ?? 1;
  });

  if (wet === 0 && dry === 0) {
    tk.forEach((w, i) => {
      if (BAG_WORDS.has(w) && !isNegWaste(tk, i)) {
        if (i > 0) {
          const prev = bagN(tk[i - 1]!);
          if (prev !== null && !used.has(i - 1)) {
            other += prev;
            used.add(i - 1);
            return;
          }
        }
        other += 1;
      }
    });
  }

  return { wet, dry, other, clears: Array.from(clearsSet) };
}

function detectLanguage(
  rawText: string,
  normalized: string,
  preferred: NluInput['preferredLang'],
): 'en' | 'hi' | 'kn' | 'mixed' {
  const hiScript = (rawText.match(/[\u0900-\u097F]/g) ?? []).length;
  const knScript = (rawText.match(/[\u0C80-\u0CFF]/g) ?? []).length;
  if (hiScript > 0 && knScript === 0) return 'hi';
  if (knScript > 0 && hiScript === 0) return 'kn';
  if (hiScript > 0 && knScript > 0) return 'mixed';

  const tokens = normalized.split(' ');
  const hiScore = tokens.filter((w) => HI_WORDS.includes(w)).length;
  const knScore = tokens.filter((w) => KN_WORDS.includes(w)).length;
  if (hiScore > 0 && knScore === 0) return 'hi';
  if (knScore > 0 && hiScore === 0) return 'kn';
  if (hiScore > 0 && knScore > 0) return 'mixed';
  return preferred === 'en' ? 'en' : preferred;
}

function resolveIstDate(offsetDays: number): string {
  const nowIst = new Date(Date.now() + 330 * 60 * 1000 + offsetDays * 86400 * 1000);
  return nowIst.toISOString().slice(0, 10);
}

export class LocalRuleNluProvider implements NluProvider {
  readonly name = 'local-rule-nlu-dev';
  readonly isMock = true;

  async parse(input: NluInput): Promise<NluResult> {
    const normalized = normalize(input.text);
    const padded = ` ${normalized} `;
    const hasWord = (list: string[]) => list.some((w) => padded.includes(` ${w} `));

    const tm = extractTime(normalized);
    const windowLabel = tm ? null : extractWindow(normalized);
    const bags = extractBagsAndClears(normalized, tm);

    const detectedLanguage = detectLanguage(input.text, normalized, input.preferredLang);
    const replyLanguage = input.languageLocked
      ? input.preferredLang
      : detectedLanguage === 'mixed'
        ? input.preferredLang
        : detectedLanguage;

    const hasFields =
      tm !== null ||
      windowLabel !== null ||
      bags.wet + bags.dry + bags.other > 0 ||
      bags.clears.length > 0;

    const hasNeg = NEG_RE.test(normalized);
    const hasMeta = hasWord(META_Q);
    const hasConfirm = hasWord(INTENT_WORDS.confirm);
    const hasCancel = hasWord(INTENT_WORDS.cancel);
    const hasEdit = hasWord(EDIT_ACT);
    const hasBook =
      hasWord(INTENT_WORDS.book) ||
      (!hasWord(COMMENTARY) &&
        ((hasWord(VAN_OBJ) && hasWord(DISPATCH_ACT)) ||
          (hasWord(WASTE_OBJ) && (hasWord(COLL_ACT) || (hasWord(HOME_LOC) && !hasNeg)))));
    const isVanQuery =
      (hasWord(INTENT_WORDS.van) || hasWord(VAN_OBJ)) &&
      hasWord(VAN_QUERY) &&
      !hasWord(DISPATCH_ACT) &&
      !hasWord(WASTE_OBJ);

    let intent: NluResult['intent'] = 'unknown';
    let negated = false;
    let targetStatus: string | null = null;

    if (input.userRole === 'COLLECTOR') {
      if (hasMeta && !hasFields) {
        intent = 'unknown';
      } else if (hasWord(INTENT_WORDS.collectorCollected)) {
        intent = 'update_collection_status';
        targetStatus = 'COLLECTED';
        negated = hasNeg;
      } else if (hasWord(INTENT_WORDS.collectorArrived)) {
        intent = 'update_collection_status';
        targetStatus = 'ARRIVED';
        negated = hasNeg;
      } else if (hasWord(INTENT_WORDS.collectorOnTheWay)) {
        intent = 'update_collection_status';
        targetStatus = 'ON_THE_WAY';
        negated = hasNeg;
      } else if (hasWord(INTENT_WORDS.collectorAccept)) {
        intent = 'collector_accept';
        negated = hasNeg;
      } else if (hasWord(INTENT_WORDS.collectorReject)) {
        intent = 'collector_reject';
        negated =
          hasNeg &&
          hasWord(['skip', 'reject', 'bidi', 'chhodo', 'स्किप', 'छोड़ो', 'ಸ್ಕಿಪ್', 'ಬಿಡಿ']);
      } else if (hasWord(INTENT_WORDS.collectorReadJobs)) {
        intent = 'booking_status';
      }

      return NluResultSchema.parse({
        intent,
        detectedLanguage,
        replyLanguage,
        confidence: intent === 'unknown' ? 0.35 : 0.9,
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
          targetStatus,
          negated,
          missingFields: [],
          ambiguityReason: intent === 'unknown' ? 'unrecognized-collector-utterance' : null,
        },
        provider: this.name,
        isMock: true,
        mockNotice:
          'Development rule-based multilingual parser active behind replaceable NluProvider interface (not production cloud ML).',
      });
    }

    if (hasMeta && !hasFields) {
      intent = 'unknown';
    } else if (hasConfirm && hasNeg && !hasFields) {
      intent = 'confirm_booking';
      negated = true;
    } else if (hasCancel && !hasFields) {
      intent = 'cancel_booking';
      negated = hasNeg && hasWord(['cancel', 'raddu', 'कैंसल', 'ರದ್ದು']);
    } else if (
      input.activeDraftSummary?.status === 'AWAITING_CONFIRMATION' &&
      hasConfirm &&
      !hasFields &&
      !hasEdit
    ) {
      intent = 'confirm_booking';
    } else if (isVanQuery && !hasFields) {
      intent = 'van_status';
    } else if (!hasFields && hasWord(INTENT_WORDS.van) && !hasBook && !hasEdit) {
      intent = 'van_status';
    } else if (hasFields || hasBook || (input.activeDraftSummary && hasEdit)) {
      if (!hasFields && hasNeg && hasBook) {
        intent = 'create_pickup';
        negated = true;
      } else if (input.activeDraftSummary && !hasBook) {
        intent = 'modify_booking';
      } else {
        intent = input.activeDraftSummary && hasEdit ? 'modify_booking' : 'create_pickup';
      }
    }

    const pickupDate = /\b(tomorrow|kal|ನಾಳೆ|कल)\b/.test(padded)
      ? resolveIstDate(1)
      : resolveIstDate(0);

    const pickupTime24h = tm
      ? `${String(tm.h24).padStart(2, '0')}:${String(tm.min).padStart(2, '0')}`
      : null;

    return NluResultSchema.parse({
      intent,
      detectedLanguage,
      replyLanguage,
      confidence: intent === 'unknown' ? 0.35 : 0.9,
      entities: {
        wetBags: bags.wet > 0 ? bags.wet : null,
        dryBags: bags.dry > 0 ? bags.dry : null,
        otherBags: bags.other > 0 ? bags.other : null,
        clearCategories: bags.clears,
        pickupDate,
        pickupTime24h,
        timeWindow: windowLabel,
        addressRef: null,
        bookingRef: null,
        targetStatus: null,
        negated,
        missingFields: [],
        ambiguityReason: intent === 'unknown' ? 'unrecognized-utterance' : null,
      },
      provider: this.name,
      isMock: true,
      mockNotice:
        'Development rule-based multilingual parser active behind replaceable NluProvider interface (not production cloud ML).',
    });
  }
}
