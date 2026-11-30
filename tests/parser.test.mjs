import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INDEX_PATH = path.resolve(__dirname, '..', 'index.html');
const html = fs.readFileSync(INDEX_PATH, 'utf8');
const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
if (!scriptMatch) {
  throw new Error('Could not locate <script> block in index.html');
}
const fullScript = scriptMatch[1];
const pureParserScript = fullScript.split('/*UI*/')[0];

/**
 * Load only the pure parser/state-machine section of index.html (no DOM).
 */
function loadParser() {
  const fn = new Function(
    `${pureParserScript}
     return {
       state, WASTE_MAP, NUM_WORDS, HI_WORDS, KN_WORDS, INTENT_WORDS, STRINGS,
       t, normalize, numOf, to24, extractTime, extractBags, extractIntent,
       reduce, detectLang, formatTime, formatBags
     };`
  );
  return fn();
}

/**
 * Create a minimal in-memory DOM/Web Speech mock to exercise handleUtterance,
 * setMode, #noiseSim, and #rescue without modifying index.html.
 */
function loadApp(opts = {}) {
  const elements = new Map();
  const makeEl = (id, extra = {}) => {
    const classes = new Set();
    const attrs = new Map();
    const el = {
      id,
      hidden: false,
      disabled: false,
      checked: false,
      value: '',
      textContent: '',
      _innerHTML: '',
      get innerHTML() {
        return this._innerHTML;
      },
      set innerHTML(val) {
        this._innerHTML = val;
        if (val === '') this.children.length = 0;
      },
      dataset: {},
      children: [],
      style: {},
      classList: {
        toggle(name, force) {
          if (force === undefined) {
            if (classes.has(name)) classes.delete(name);
            else classes.add(name);
          } else if (force) {
            classes.add(name);
          } else {
            classes.delete(name);
          }
        },
        contains(name) {
          return classes.has(name);
        },
      },
      setAttribute(k, v) {
        attrs.set(k, String(v));
      },
      getAttribute(k) {
        return attrs.get(k) ?? null;
      },
      append(...nodes) {
        this.children.push(...nodes);
      },
      focus() {},
      getContext() {
        return { clearRect() {}, fillRect() {}, fillStyle: '' };
      },
      ...extra,
    };
    return el;
  };

  for (const id of [
    '#chips', '#card', '#cardTitle', '#cardRows', '#mic', '#langPill',
    '#lEn', '#lHi', '#lKn',
    '#wave', '#bingSaid', '#youSaid', '#noiseSim', '#noiseCap',
    '#typed', '#send', '#rescue', '#mRes', '#mCol',
  ]) {
    elements.set(id, makeEl(id));
  }
  elements.get('#noiseCap').hidden = true;
  elements.get('#rescue').hidden = true;
  const rescueButtons = ['7 PM', '8 PM', '9 PM', 'Retry Voice'].map((label) =>
    makeEl('rescueBtn', { textContent: label })
  );

  const spoken = [];
  const utterances = [];
  let recInstance = null;
  let startCount = 0;
  let stopCount = 0;
  let abortCount = 0;
  let startError = null;
  const startedLangs = [];
  let getUserMediaCalls = 0;
  let typedFocusCount = 0;

  elements.get('#typed').focus = () => {
    typedFocusCount++;
  };

  class MockSpeechRecognition {
    constructor() {
      recInstance = this;
      this.lang = '';
      this.continuous = false;
      this.interimResults = false;
      this.maxAlternatives = 1;
    }
    start() {
      startCount++;
      startedLangs.push(this.lang);
      if (startError) {
        const err = startError;
        startError = null;
        throw err;
      }
    }
    stop() {
      stopCount++;
    }
    abort() {
      abortCount++;
    }
  }

  const document = {
    documentElement: { lang: 'en' },
    querySelector(sel) {
      return elements.get(sel) ?? makeEl(sel);
    },
    querySelectorAll(sel) {
      return sel === '#rescue button' ? rescueButtons : [];
    },
    createElement(tag) {
      return makeEl(tag);
    },
  };

  let timerId = 1;
  const pendingTimers = new Map();
  const fakeSetTimeout = (fn, ms) => {
    const id = timerId++;
    pendingTimers.set(id, { fn, ms });
    return id;
  };
  const fakeClearTimeout = (id) => {
    pendingTimers.delete(id);
  };

  let cancelCount = 0;
  const speechSynthesis = {
    onvoiceschanged: null,
    getVoices() {
      return opts.voices ?? [];
    },
    cancel() {
      cancelCount++;
    },
    speak(utterance) {
      spoken.push({ text: utterance.text, lang: utterance.lang });
      utterances.push(utterance);
      utterance.onstart?.();
      if (!opts.manualSpeechEnd) {
        utterance.onend?.();
      }
    },
  };

  const windowObj = {
    speechSynthesis,
    SpeechRecognition: opts.withSpeechRecognition ? MockSpeechRecognition : undefined,
    webkitSpeechRecognition: undefined,
  };

  const context = {
    window: windowObj,
    document,
    navigator: {
      mediaDevices: {
        getUserMedia() {
          getUserMediaCalls++;
          return Promise.reject(new Error('should not be called'));
        },
      },
    },
    speechSynthesis,
    SpeechSynthesisUtterance: opts.noUtterance ? undefined : class {
      constructor(text) {
        this.text = text;
        this.lang = '';
        this.rate = 1;
        this.voice = null;
      }
    },
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    setTimeout: opts.fakeTimers ? fakeSetTimeout : setTimeout,
    clearTimeout: opts.fakeTimers ? fakeClearTimeout : clearTimeout,
  };

  vm.runInNewContext(
    `${fullScript}
     this.__app = {
       state, STRINGS, t, reduce, detectLang, handleUtterance, setMode,
       sendTyped, replyText, renderCard, updatePill, startListening, stopSpeech, pickVoice, speak,
       getActiveUtterance: () => activeUtterance,
       getRecState: () => recState
     };`,
    context
  );

  return {
    app: context.__app,
    elements,
    rescueButtons,
    spoken,
    utterances,
    document,
    getRec: () => recInstance,
    getRecCounts: () => ({ startCount, stopCount, abortCount }),
    getStartedLangs: () => startedLangs,
    getCancelCount: () => cancelCount,
    getPendingTimers: () => pendingTimers,
    getUserMediaCalls: () => getUserMediaCalls,
    getTypedFocusCount: () => typedFocusCount,
    setNextStartError: (err) => { startError = err; },
  };
}

function makeState(overrides = {}, mode = 'resident') {
  const { state } = loadParser();
  const s = structuredClone(state);
  s.mode = mode;
  Object.assign(s.booking, overrides);
  if (mode === 'collector') {
    s.lang = 'kn';
    s.stop = {
      address: 'Flat 204, Indiranagar 12th Main',
      wet: 1,
      dry: 1,
      unknown: 0,
      time: { h24: 20, min: 0 },
      status: 'new',
    };
  }
  return s;
}

describe('BinG Pure Parser & State Machine', () => {
  describe('1. Normal booking', () => {
    it('books a complete English evening pickup with wet and dry bags', () => {
      const { reduce } = loadParser();
      const res = reduce(
        makeState(),
        'I missed the morning van. Book an 8 PM pickup for one wet and one dry bag outside flat 204'
      );
      assert.equal(res.intent, 'book');
      assert.equal(res.replyKey, 'preview');
      assert.equal(res.fail, false);
      assert.equal(res.state.awaiting, 'confirm');
      assert.deepEqual(res.state.booking, {
        wet: 1,
        dry: 1,
        unknown: 0,
        time: { h24: 20, min: 0 },
        address: 'Flat 204, Indiranagar 12th Main',
        status: 'pending',
        collector: null,
        eta: null,
        fee: 15,
      });
    });

    it('books a Hinglish evening pickup (Chip 2)', () => {
      const { reduce, detectLang } = loadParser();
      const text = 'Subah gaadi miss ho gayi, shaam 8 baje ek geela aur ek sookha bag le jana';
      const lang = detectLang(text);
      const res = reduce(makeState(), text);
      assert.equal(lang.lang, 'hi');
      assert.equal(res.intent, 'book');
      assert.equal(res.replyKey, 'preview');
      assert.equal(res.state.booking.status, 'pending');
      assert.equal(res.state.booking.wet, 1);
      assert.equal(res.state.booking.dry, 1);
      assert.deepEqual(res.state.booking.time, { h24: 20, min: 0 });
    });

    it('enters draft state and asks for slot when time or bags are missing', () => {
      const { reduce } = loadParser();
      const res = reduce(makeState(), 'Book a pickup');
      assert.equal(res.intent, 'book');
      assert.equal(res.replyKey, 'askSlot');
      assert.equal(res.state.booking.status, 'draft');
      assert.equal(res.state.awaiting, 'slot');
    });
  });

  describe('2. Booking confirmation', () => {
    it('confirms a pending booking and assigns Ramesh with ETA', () => {
      const { reduce } = loadParser();
      const pending = makeState({ status: 'pending', wet: 1, dry: 1, time: { h24: 20, min: 0 } });
      const res = reduce(pending, 'confirm');
      assert.equal(res.intent, 'confirm');
      assert.equal(res.replyKey, 'booked');
      assert.equal(res.state.awaiting, null);
      assert.equal(res.state.booking.status, 'confirmed');
      assert.equal(res.state.booking.collector, 'Ramesh');
      assert.deepEqual(res.state.booking.eta, { h24: 20, min: 0 });
    });

    it('does not confirm an incomplete draft booking', () => {
      const { reduce } = loadParser();
      const draft = makeState({ status: 'draft', wet: 1, dry: 0, time: null });
      const res = reduce(draft, 'confirm');
      assert.equal(res.intent, 'unknown');
      assert.equal(res.fail, true);
      assert.equal(res.state.booking.status, 'draft');
    });
  });

  describe('3. Pending booking corrections', () => {
    it('changes only time when user specifies a new time', () => {
      const { reduce } = loadParser();
      const pending = makeState({ status: 'pending', wet: 1, dry: 1, time: { h24: 20, min: 0 } });
      const res = reduce(pending, 'change to 9 PM');
      assert.equal(res.intent, 'change');
      assert.equal(res.replyKey, 'changedTime');
      assert.equal(res.state.booking.wet, 1);
      assert.equal(res.state.booking.dry, 1);
      assert.deepEqual(res.state.booking.time, { h24: 21, min: 0 });
    });

    it('replies changedBags when bag counts change while time stays the same (BUGS.md fix)', () => {
      const { reduce } = loadParser();
      const pending = makeState({ status: 'pending', wet: 1, dry: 1, time: { h24: 20, min: 0 } });
      const res = reduce(pending, '8 PM two wet bags');
      assert.equal(res.intent, 'change');
      assert.equal(res.replyKey, 'changedBags');
      assert.equal(res.state.booking.wet, 2);
      assert.equal(res.state.booking.dry, 1);
      assert.deepEqual(res.state.booking.time, { h24: 20, min: 0 });
    });

    it('[Regression Bug] pending correction with confirmation word ("ok change to 9 PM") should change time, not confirm old slot', () => {
      const { reduce } = loadParser();
      const pending = makeState({ status: 'pending', wet: 1, dry: 1, time: { h24: 20, min: 0 } });
      const res = reduce(pending, 'ok change to 9 PM');
      assert.equal(res.intent, 'change');
      assert.equal(res.state.booking.status, 'pending');
      assert.deepEqual(res.state.booking.time, { h24: 21, min: 0 });
    });

    it('[Regression Bug] changing to unspecified bags ("change to 3 bags") should replace prior wet/dry counts', () => {
      const { reduce } = loadParser();
      const pending = makeState({ status: 'pending', wet: 1, dry: 1, time: { h24: 20, min: 0 } });
      const res = reduce(pending, 'change to 3 bags');
      assert.equal(res.intent, 'change');
      assert.equal(res.state.booking.wet, 0);
      assert.equal(res.state.booking.dry, 0);
      assert.equal(res.state.booking.unknown, 3);
    });
  });

  describe('4. Booking cancellation', () => {
    it('cancels a pending booking and clears old fields on subsequent rebooking', () => {
      const { reduce } = loadParser();
      const pending = makeState({ status: 'pending', wet: 2, dry: 1, time: { h24: 20, min: 0 } });
      const cancelled = reduce(pending, 'cancel');
      assert.equal(cancelled.intent, 'cancel');
      assert.equal(cancelled.replyKey, 'cancelled');
      assert.equal(cancelled.state.booking.status, 'cancelled');

      const rebooked = reduce(cancelled.state, 'Book 9 PM pickup for 2 dry bags');
      assert.equal(rebooked.intent, 'book');
      assert.equal(rebooked.state.booking.wet, 0);
      assert.equal(rebooked.state.booking.dry, 2);
      assert.deepEqual(rebooked.state.booking.time, { h24: 21, min: 0 });
    });

    it('[Regression Bug] cancelling a confirmed booking should clear collector and eta', () => {
      const { reduce } = loadParser();
      const confirmed = makeState({
        status: 'confirmed',
        wet: 1,
        dry: 1,
        time: { h24: 20, min: 0 },
        collector: 'Ramesh',
        eta: { h24: 20, min: 0 },
      });
      const res = reduce(confirmed, 'cancel');
      assert.equal(res.state.booking.status, 'cancelled');
      assert.equal(res.state.booking.collector, null);
      assert.equal(res.state.booking.eta, null);
    });
  });

  describe('5. New booking / changes after confirmation', () => {
    it('[Regression Bug] changing a confirmed booking back to pending should clear stale collector and eta', () => {
      const { reduce } = loadParser();
      const confirmed = makeState({
        status: 'confirmed',
        wet: 1,
        dry: 1,
        time: { h24: 20, min: 0 },
        collector: 'Ramesh',
        eta: { h24: 20, min: 0 },
      });
      const res = reduce(confirmed, 'change to 9 PM');
      assert.equal(res.state.booking.status, 'pending');
      assert.deepEqual(res.state.booking.time, { h24: 21, min: 0 });
      assert.equal(res.state.booking.collector, null);
      assert.equal(res.state.booking.eta, null);
    });

    it('[Regression Bug] saying "Book a new pickup" after confirmation should start a new draft instead of reverting confirmed booking', () => {
      const { reduce } = loadParser();
      const confirmed = makeState({
        status: 'confirmed',
        wet: 1,
        dry: 1,
        time: { h24: 20, min: 0 },
        collector: 'Ramesh',
        eta: { h24: 20, min: 0 },
      });
      const res = reduce(confirmed, 'Book a pickup');
      assert.equal(res.intent, 'book');
      assert.equal(res.replyKey, 'askSlot');
      assert.equal(res.state.booking.status, 'draft');
    });
  });

  describe('6. Wet/dry/unknown bag extraction', () => {
    it('extracts wet, dry, food waste, plastic, and flat-excluded counts', () => {
      const { extractBags, normalize } = loadParser();
      assert.deepEqual(extractBags(normalize('two food waste and three plastic bags outside flat 204'), null), {
        wet: 2,
        dry: 3,
        unknown: 0,
      });
      assert.deepEqual(extractBags(normalize('3 bags'), null), {
        wet: 0,
        dry: 0,
        unknown: 3,
      });
    });

    it('[Regression Bug] extracts count across "2 bags of wet waste"', () => {
      const { extractBags, normalize } = loadParser();
      assert.deepEqual(extractBags(normalize('2 bags of wet waste'), null), {
        wet: 2,
        dry: 0,
        unknown: 0,
      });
    });

    it('[Regression Bug] does not treat address number in "outside 204 wet waste" as bag count', () => {
      const { extractBags, normalize } = loadParser();
      assert.deepEqual(extractBags(normalize('outside 204 wet waste'), null), {
        wet: 1,
        dry: 0,
        unknown: 0,
      });
    });
  });

  describe('7. Hindi waste vocabulary', () => {
    it('extracts Romanized and Devanagari singular Hindi waste words', () => {
      const { extractBags, normalize } = loadParser();
      assert.deepEqual(extractBags(normalize('ek geela aur do sookha bag'), null), {
        wet: 1,
        dry: 2,
        unknown: 0,
      });
      assert.deepEqual(extractBags(normalize('एक गीला और एक सूखा बैग'), null), {
        wet: 1,
        dry: 1,
        unknown: 0,
      });
    });

    it('[Regression Bug] extracts Devanagari plural waste words ("दो गीले बैग और एक सूखे बैग")', () => {
      const { extractBags, normalize } = loadParser();
      assert.deepEqual(extractBags(normalize('दो गीले बैग और एक सूखे बैग'), null), {
        wet: 2,
        dry: 1,
        unknown: 0,
      });
    });

    it('[Regression Bug] extracts Romanized plural waste words ("do geele aur ek sookhe bag")', () => {
      const { extractBags, normalize } = loadParser();
      assert.deepEqual(extractBags(normalize('do geele aur ek sookhe bag'), null), {
        wet: 2,
        dry: 1,
        unknown: 0,
      });
    });

    it('[Regression Bug] extracts Hindi generic bag count ("दो बैग") as unknown bags', () => {
      const { extractBags, normalize } = loadParser();
      assert.deepEqual(extractBags(normalize('दो बैग'), null), {
        wet: 0,
        dry: 0,
        unknown: 2,
      });
    });
  });

  describe('8. Kannada numbers 1-10', () => {
    it('extracts Romanized Kannada numbers 1-10 for bags and times', () => {
      const { numOf, extractTime, normalize } = loadParser();
      const roman = [
        ['ondu', 1], ['eradu', 2], ['mooru', 3], ['naalku', 4], ['aidu', 5],
        ['aaru', 6], ['elu', 7], ['entu', 8], ['ombattu', 9], ['hattu', 10],
      ];
      for (const [word, val] of roman) {
        assert.equal(numOf(word), val);
      }
      const tm = extractTime(normalize('entu gantege'));
      assert.equal(tm?.h24, 20);
      assert.equal(tm?.min, 0);
    });

    it('extracts Kannada script numbers 1-5', () => {
      const { numOf, extractTime, normalize } = loadParser();
      const kn1to5 = [['ಒಂದು', 1], ['ಎರಡು', 2], ['ಮೂರು', 3], ['ನಾಲ್ಕು', 4], ['ಐದು', 5]];
      for (const [word, val] of kn1to5) {
        assert.equal(numOf(word), val);
      }
      const tm = extractTime(normalize('ಐದು ಗಂಟೆಗೆ'));
      assert.equal(tm?.h24, 17);
    });

    it('[Regression Bug] extracts Kannada script numbers 6-10 (ಆರು..ಹತ್ತು) for times and bags', () => {
      const { numOf, extractTime, extractBags, normalize } = loadParser();
      const kn6to10 = [['ಆರು', 6], ['ಏಳು', 7], ['ಎಂಟು', 8], ['ಒಂಬತ್ತು', 9], ['ಹತ್ತು', 10]];
      for (const [word, val] of kn6to10) {
        assert.equal(numOf(word), val);
      }
      const norm = normalize('ಎಂಟು ಗಂಟೆಗೆ ಎರಡು ಹಸಿ ಬ್ಯಾಗ್');
      const tm = extractTime(norm);
      assert.equal(tm?.h24, 20);
      assert.deepEqual(extractBags(norm, tm), { wet: 2, dry: 0, unknown: 0 });
    });

    it('[Regression Bug] extracts Kannada generic bag count ("ಎರಡು ಬ್ಯಾಗ್") as unknown bags', () => {
      const { extractBags, normalize } = loadParser();
      assert.deepEqual(extractBags(normalize('ಎರಡು ಬ್ಯಾಗ್'), null), {
        wet: 0,
        dry: 0,
        unknown: 2,
      });
    });
  });

  describe('9. Time extraction (8 p.m., 8.30, evening, morning)', () => {
    it('extracts standard 12h, 24h, baje, evening, and morning times', () => {
      const { extractTime, normalize } = loadParser();
      assert.deepEqual(
        { h24: extractTime(normalize('8 PM'))?.h24, min: extractTime(normalize('8 PM'))?.min },
        { h24: 20, min: 0 }
      );
      assert.deepEqual(
        { h24: extractTime(normalize('8:30 pm'))?.h24, min: extractTime(normalize('8:30 pm'))?.min },
        { h24: 20, min: 30 }
      );
      assert.deepEqual(
        { h24: extractTime(normalize('7:40 AM'))?.h24, min: extractTime(normalize('7:40 AM'))?.min },
        { h24: 7, min: 40 }
      );
      assert.deepEqual(
        { h24: extractTime(normalize('8 in the evening'))?.h24, min: extractTime(normalize('8 in the evening'))?.min },
        { h24: 20, min: 0 }
      );
    });

    it('[Regression Bug] extracts dotted "8 p.m." time', () => {
      const { extractTime, normalize } = loadParser();
      const tm = extractTime(normalize('Book pickup at 8 p.m.'));
      assert.equal(tm?.h24, 20);
      assert.equal(tm?.min, 0);
    });

    it('[Regression Bug] extracts dotted "8.30 pm" time', () => {
      const { extractTime, normalize } = loadParser();
      const tm = extractTime(normalize('Book pickup at 8.30 pm'));
      assert.equal(tm?.h24, 20);
      assert.equal(tm?.min, 30);
    });

    it('[Regression Bug] does not capture bag count in "Book for this evening 2 wet bags" as 2 PM', () => {
      const { reduce } = loadParser();
      const res = reduce(makeState(), 'Book for this evening 2 wet bags');
      assert.equal(res.state.booking.time, null);
      assert.equal(res.state.booking.wet, 2);
      assert.equal(res.state.booking.status, 'draft');
    });

    it('[Regression Bug] formatTime in Hindi and Kannada does not label morning 7:40 AM as night', () => {
      const { formatTime } = loadParser();
      assert.doesNotMatch(formatTime('hi', { h24: 7, min: 40 }), /रात/);
      assert.doesNotMatch(formatTime('kn', { h24: 7, min: 40 }), /ರಾತ್ರಿ/);
    });
  });

  describe('10. Van status detection', () => {
    it('detects van status query, opens yn follow-up, and transitions on yes / no', () => {
      const { reduce } = loadParser();
      const s1 = reduce(makeState(), 'Did the garbage van already pass my street?');
      assert.equal(s1.intent, 'vanStatus');
      assert.equal(s1.replyKey, 'vanStatus');
      assert.equal(s1.listenAfter, true);
      assert.equal(s1.state.awaiting, 'yn');

      const sYes = reduce(s1.state, 'yes');
      assert.equal(sYes.intent, 'yes');
      assert.equal(sYes.replyKey, 'askSlot');
      assert.equal(sYes.listenAfter, true);
      assert.equal(sYes.state.awaiting, 'slot');

      const sNo = reduce(s1.state, 'no');
      assert.equal(sNo.intent, 'no');
      assert.equal(sNo.replyKey, 'okNoPickup');
      assert.equal(sNo.state.awaiting, null);
    });

    it('[Regression Bug] van query mentioning a morning time ("did the van pass at 7:40 am") should remain vanStatus', () => {
      const { reduce } = loadParser();
      const res = reduce(makeState(), 'did the van pass at 7:40 am');
      assert.equal(res.intent, 'vanStatus');
      assert.equal(res.replyKey, 'vanStatus');
    });
  });

  describe('11. Collector accept/skip commands', () => {
    it('accepts via English, Romanized Kannada, and Kannada ತಗೋತೀನಿ; skips via Skip/beda; blocks resident intents', () => {
      const { reduce } = loadParser();
      for (const phrase of ['Accept', 'Thagothini', 'ತಗೋತೀನಿ']) {
        const res = reduce(makeState({}, 'collector'), phrase);
        assert.equal(res.intent, 'accept');
        assert.equal(res.replyKey, 'accepted');
        assert.equal(res.state.stop.status, 'accepted');
      }
      for (const phrase of ['Skip', 'beda', 'chhod do']) {
        const res = reduce(makeState({}, 'collector'), phrase);
        assert.equal(res.intent, 'skip');
        assert.equal(res.replyKey, 'skipped');
        assert.equal(res.state.stop.status, 'skipped');
      }
      const resBlocked = reduce(makeState({}, 'collector'), 'Book an 8 PM pickup');
      assert.equal(resBlocked.intent, 'unknown');
      assert.equal(resBlocked.fail, true);
    });

    it('[Regression Bug] Collector mode accepts Kannada script "ಸರಿ" and skips on "ಬೇಡ"', () => {
      const { reduce } = loadParser();
      const acc = reduce(makeState({}, 'collector'), 'ಸರಿ');
      assert.equal(acc.intent, 'accept');
      assert.equal(acc.state.stop.status, 'accepted');

      const skp = reduce(makeState({}, 'collector'), 'ಬೇಡ');
      assert.equal(skp.intent, 'skip');
      assert.equal(skp.state.stop.status, 'skipped');
    });
  });
});

describe('BinG App Orchestration (Language Switching, Noise Sim & Fallbacks)', () => {
  describe('12. English / Hindi / Kannada language detection & switching', () => {
    it('detects English, Devanagari/Romanized Hindi, and Kannada script/Romanized Kannada', () => {
      const { detectLang } = loadParser();
      assert.equal(detectLang('Book an 8 PM pickup').lang, 'en');
      assert.equal(detectLang('दो बैग 8 बजे').lang, 'hi');
      assert.equal(detectLang('Subah gaadi miss ho gayi').lang, 'hi');
      assert.equal(detectLang('ನನ್ನ ಕಸ ತೆಗೆದುಕೊಳ್ಳಿ').lang, 'kn');
      assert.equal(detectLang('kasa maadi sanje').lang, 'kn');
    });

    it('[Regression Bug] switching from Hinglish back to English should update state.lang to "en"', () => {
      const { app, elements } = loadApp();
      app.handleUtterance('Subah gaadi miss ho gayi, shaam 8 baje ek geela aur ek sookha bag le jana', { confidence: 1 });
      assert.equal(app.state.lang, 'hi');
      assert.equal(elements.get('#langPill').textContent, 'हिं');

      app.handleUtterance('Book a 9 PM pickup for two wet bags outside flat 204', { confidence: 1 });
      assert.equal(app.state.lang, 'en');
      assert.equal(elements.get('#langPill').textContent, 'EN');
    });

    it('[Regression Bug] STRINGS.hi and STRINGS.kn include localized noSupport, micBlocked, and tapHint', () => {
      const { STRINGS } = loadParser();
      for (const lang of ['hi', 'kn']) {
        for (const key of ['noSupport', 'micBlocked', 'tapHint']) {
          assert.equal(typeof STRINGS[lang][key], 'string', `Missing STRINGS.${lang}.${key}`);
          assert.ok(STRINGS[lang][key].length > 0);
        }
      }
    });
  });

  describe('13. Noise simulation & manual fallback handling', () => {
    it('triggers rescue bar after 2 low-confidence failures and resets on valid typed fallback', () => {
      const { app, elements } = loadApp();
      app.handleUtterance('book pickup', { confidence: 0.4 });
      assert.equal(app.state.failCount, 1);
      assert.equal(elements.get('#rescue').hidden, true);

      app.handleUtterance('book pickup', { confidence: 0.5 });
      assert.equal(app.state.failCount, 2);
      assert.equal(elements.get('#rescue').hidden, false);

      elements.get('#typed').value = 'Book 8 PM pickup for 1 wet bag';
      app.sendTyped();
      assert.equal(app.state.failCount, 0);
      assert.equal(elements.get('#rescue').hidden, true);
      assert.equal(app.state.booking.status, 'pending');
    });

    it('does not treat confidence === 0 (Android Chrome quirk) as low confidence', () => {
      const { app, elements } = loadApp();
      app.handleUtterance('Book 8 PM pickup for 1 wet bag', { confidence: 0 });
      assert.equal(app.state.failCount, 0);
      assert.equal(app.state.booking.status, 'pending');
    });

    it('[Regression Bug] tapping rescue bar "8 PM" while Simulate Street Noise is checked should book 8 PM, not repeat noise error', () => {
      const { app, elements, rescueButtons } = loadApp();
      const noiseCheckbox = elements.get('#noiseSim');
      noiseCheckbox.checked = true;
      noiseCheckbox.onchange({ target: noiseCheckbox });

      app.handleUtterance('book 8 pm', { confidence: 1 });
      app.handleUtterance('book 8 pm', { confidence: 1 });
      assert.equal(elements.get('#rescue').hidden, false);

      // Tap "8 PM" (button index 1) while noise simulation is still on (README Demo Step 3)
      rescueButtons[1].onclick();
      assert.deepEqual(structuredClone(app.state.booking.time), { h24: 20, min: 0 });
      assert.equal(app.state.failCount, 0);
    });

    it('[Regression Bug] failing twice in Collector mode should not expose Resident time-slot rescue bar', () => {
      const { app, elements } = loadApp();
      app.setMode('collector');
      app.handleUtterance('hello', { confidence: 1 });
      app.handleUtterance('hello', { confidence: 1 });
      assert.equal(elements.get('#rescue').hidden, true);
    });
  });

  describe('14. Voice lifecycle hardening (mocked SpeechRecognition & SpeechSynthesis)', () => {
    it('manual typed input, demo chips, and rescue buttons abort active SpeechRecognition and ignore late callbacks', () => {
      const { app, elements, rescueButtons, getRec, getRecCounts } = loadApp({ withSpeechRecognition: true });
      const mic = elements.get('#mic');
      const rec = getRec();

      // 1. Typed input aborts active recognition
      mic.onclick();
      assert.equal(mic.classList.contains('listening'), true);
      assert.equal(getRecCounts().startCount, 1);

      elements.get('#typed').value = 'Book 8 PM pickup for 1 wet bag';
      app.sendTyped();
      assert.equal(getRecCounts().abortCount, 1);
      assert.equal(mic.classList.contains('listening'), false);

      // Late onresult + async onend from aborted session must be ignored
      rec.onresult({ results: [[{ transcript: 'cancel', confidence: 1 }]] });
      rec.onend();
      assert.equal(app.state.booking.status, 'pending');
      assert.equal(app.state.failCount, 0);

      // 2. Demo chip aborts active recognition
      mic.onclick();
      assert.equal(getRecCounts().startCount, 2);
      elements.get('#chips').children[0].onclick();
      assert.equal(getRecCounts().abortCount, 2);
      assert.equal(mic.classList.contains('listening'), false);
      rec.onend();
      assert.equal(app.state.failCount, 0);

      // 3. Rescue button aborts active recognition
      mic.onclick();
      assert.equal(getRecCounts().startCount, 3);
      rescueButtons[1].onclick();
      assert.equal(getRecCounts().abortCount, 3);
      assert.equal(mic.classList.contains('listening'), false);
      rec.onend();
      assert.equal(app.state.failCount, 0);
    });

    it('stale async onend after mode switch does not trigger listenFail or double-start rec.start()', () => {
      const { app, elements, spoken, getRec, getRecCounts } = loadApp({ withSpeechRecognition: true });
      const mic = elements.get('#mic');
      const rec = getRec();

      mic.onclick();
      assert.equal(getRecCounts().startCount, 1);
      assert.equal(app.getRecState(), 'listening');

      // Switch to collector while TTS ends synchronously before rec.onend fires
      app.setMode('collector');
      assert.equal(getRecCounts().abortCount, 1);
      // Should defer startListening until stale onend arrives (no second rec.start() yet)
      assert.equal(getRecCounts().startCount, 1);
      assert.equal(app.getRecState(), 'stopping');

      // Now stale onend arrives: must NOT call listenFail/noise, and must start collector listening once
      rec.onend();
      assert.equal(app.state.failCount, 0);
      assert.equal(spoken.length, 1);
      assert.equal(getRecCounts().startCount, 2);
      assert.equal(app.getRecState(), 'listening');
    });

    it('recovers cleanly from InvalidStateError and non-InvalidStateError without stuck UI or false failures', () => {
      const { app, elements, getRec, getRecCounts, setNextStartError } = loadApp({ withSpeechRecognition: true });
      const mic = elements.get('#mic');
      const rec = getRec();

      // InvalidStateError should abort, keep failCount 0, clear stuck UI, and restart on onend
      setNextStartError(Object.assign(new Error('already started'), { name: 'InvalidStateError' }));
      app.startListening();
      assert.equal(getRecCounts().abortCount, 1);
      assert.equal(mic.classList.contains('listening'), false);
      assert.equal(app.getRecState(), 'stopping');

      rec.onend();
      assert.equal(app.state.failCount, 0);
      assert.equal(getRecCounts().startCount, 2);
      assert.equal(mic.classList.contains('listening'), true);

      // Abort back to idle, then test non-InvalidStateError
      app.setMode('collector');
      rec.onend(); // collector speak->startListening ran synchronously, now flush collector rec
      app.setMode('resident');
      rec.onend();
      assert.equal(app.getRecState(), 'idle');
      setNextStartError(Object.assign(new Error('not allowed'), { name: 'NotAllowedError' }));
      app.startListening();
      assert.equal(mic.classList.contains('listening'), false);
      assert.equal(app.getRecState(), 'idle');
    });

    it('retains active SpeechSynthesisUtterance reference during playback and clears on end or stopSpeech', () => {
      const { app, elements, utterances } = loadApp({ manualSpeechEnd: true });
      app.handleUtterance('Book 8 PM pickup for 1 wet bag', { confidence: 1, manual: true });
      assert.equal(utterances.length, 1);
      assert.equal(app.getActiveUtterance(), utterances[0]);
      assert.equal(elements.get('#mic').classList.contains('speaking'), true);

      // Completing playback clears reference
      utterances[0].onend();
      assert.equal(app.getActiveUtterance(), null);
      assert.equal(elements.get('#mic').classList.contains('speaking'), false);

      // stopSpeech() also clears active reference immediately
      app.handleUtterance('confirm', { confidence: 1, manual: true });
      assert.equal(utterances.length, 2);
      assert.equal(app.getActiveUtterance(), utterances[1]);
      app.stopSpeech();
      assert.equal(app.getActiveUtterance(), null);
      assert.equal(elements.get('#mic').classList.contains('speaking'), false);
    });
  });

  describe('15. Runtime & browser compatibility hardening (mocked Web APIs)', () => {
    it('handles audio-capture and language-not-supported with localized feedback, idle state, and no auto-retry', () => {
      const { app, elements, getRec, getRecCounts, getTypedFocusCount } = loadApp({ withSpeechRecognition: true });
      const mic = elements.get('#mic');
      const rec = getRec();

      // 1. audio-capture in English
      app.startListening();
      assert.equal(getRecCounts().startCount, 1);
      rec.onerror({ error: 'audio-capture' });
      rec.onend();
      assert.equal(app.getRecState(), 'idle');
      assert.equal(mic.classList.contains('listening'), false);
      assert.equal(app.state.failCount, 0);
      assert.equal(getRecCounts().startCount, 1);
      assert.equal(elements.get('#bingSaid').textContent, app.STRINGS.en.noMic);
      assert.equal(getTypedFocusCount(), 1);

      // 2. language-not-supported in Collector (Kannada)
      app.setMode('collector');
      assert.equal(getRecCounts().startCount, 2);
      rec.onerror({ error: 'language-not-supported' });
      rec.onend();
      assert.equal(app.getRecState(), 'idle');
      assert.equal(mic.classList.contains('listening'), false);
      assert.equal(app.state.failCount, 0);
      assert.equal(getRecCounts().startCount, 2);
      assert.equal(elements.get('#bingSaid').textContent, app.STRINGS.kn.langUnsupported);
      assert.equal(getTypedFocusCount(), 2);
    });

    it('startListening does not invoke getUserMedia concurrently with SpeechRecognition', () => {
      const { app, getUserMediaCalls, getRec } = loadApp({ withSpeechRecognition: true });
      app.startListening();
      assert.equal(getUserMediaCalls(), 0);
      app.setMode('collector');
      getRec().onend();
      app.setMode('resident');
      getRec().onend();
    });

    it('pickVoice falls back gracefully when Hindi or Kannada voices are missing', () => {
      const { app } = loadApp({ voices: [{ lang: 'en-IN', name: 'English India' }] });
      assert.equal(app.pickVoice('kn')?.lang, 'en-IN');
      assert.equal(app.pickVoice('hi')?.lang, 'en-IN');
      assert.equal(app.pickVoice('en')?.lang, 'en-IN');
    });

    it('handles permission denial with recovery guidance and handles missing SpeechSynthesisUtterance', () => {
      const { app, elements, rescueButtons, getRec, getTypedFocusCount } = loadApp({
        withSpeechRecognition: true,
        noUtterance: true,
      });
      const mic = elements.get('#mic');
      const rec = getRec();

      app.startListening();
      rec.onerror({ error: 'not-allowed' });
      rec.onend();
      assert.equal(mic.disabled, true);
      assert.equal(app.getRecState(), 'idle');
      assert.equal(elements.get('#bingSaid').textContent, app.STRINGS.en.micBlocked);
      assert.match(elements.get('#bingSaid').textContent, /site settings/i);
      assert.equal(getTypedFocusCount(), 1);

      // Tapping Retry Voice when mic is disabled surfaces guidance instead of silent no-op
      rescueButtons[3].onclick();
      assert.equal(elements.get('#bingSaid').textContent, app.STRINGS.en.micBlocked);
      assert.equal(getTypedFocusCount(), 2);

      // Missing SpeechSynthesisUtterance still updates #bingSaid and runs follow-up cleanly
      app.handleUtterance('Did the garbage van already pass my street?', { confidence: 1, manual: true });
      assert.equal(elements.get('#bingSaid').textContent, app.STRINGS.en.vanStatus);
    });
  });

  describe('16. Acceptance defect regressions (Step 5 Defects 1-5)', () => {
    it('Defect 1: Kannada changedTime and other time templates have no duplicate "ಗೆ ಗೆ"', () => {
      const { app, elements } = loadApp();
      app.handleUtterance('ಎಂಟು ಗಂಟೆಗೆ ಎರಡು ಹಸಿ ಬ್ಯಾಗ್', { confidence: 1, manual: true });
      app.handleUtterance('ಒಂಬತ್ತು ಗಂಟೆಗೆ ಬದಲಾಯಿಸಿ', { confidence: 1, manual: true });
      const changedReply = app.replyText('changedTime');
      assert.doesNotMatch(changedReply, /ಗೆ\s+ಗೆ/);
      assert.match(changedReply, /ರಾತ್ರಿ 9 ಗಂಟೆಗೆ ಬದಲಾಯಿಸಿದೆ/);
      for (const key of ['preview', 'booked', 'changedTime', 'stopNew', 'accepted']) {
        assert.doesNotMatch(app.replyText(key), /ಗೆ\s+ಗೆ/);
      }
    });

    it('Defect 2: stalled speech synthesis recovers via fallback timer and ignores late callbacks', () => {
      const { app, elements, utterances, getPendingTimers, getCancelCount, getRecCounts } = loadApp({
        withSpeechRecognition: true,
        manualSpeechEnd: true,
        fakeTimers: true,
      });
      const mic = elements.get('#mic');
      app.handleUtterance('Did the garbage van already pass my street?', { confidence: 1, manual: true });
      assert.equal(mic.classList.contains('speaking'), true);
      assert.equal(mic.getAttribute('aria-label'), 'Tap to silence');
      assert.equal(app.getActiveUtterance(), utterances[0]);

      // Simulate stalled TTS where neither onend nor onerror fires
      const timers = Array.from(getPendingTimers().values());
      assert.equal(timers.length, 1);
      const cancelsBefore = getCancelCount();
      timers[0].fn();

      assert.ok(getCancelCount() > cancelsBefore);
      assert.equal(app.getActiveUtterance(), null);
      assert.equal(getRecCounts().startCount, 1);
      assert.equal(mic.classList.contains('listening'), true);
      assert.equal(mic.getAttribute('aria-label'), 'Tap to stop');

      // Late onend/onstart from stalled utterance must be ignored and must not start a duplicate session
      utterances[0].onstart();
      utterances[0].onend();
      utterances[0].onerror();
      assert.equal(getRecCounts().startCount, 1);
      assert.equal(mic.classList.contains('speaking'), false);
    });

    it('Defect 3: returning from Collector to Resident resets #youSaid while preserving booking and language', () => {
      const { app, elements } = loadApp();
      app.handleUtterance('Subah gaadi miss ho gayi, shaam 8 baje ek geela aur ek sookha bag le jana', {
        confidence: 1,
        manual: true,
      });
      app.handleUtterance('confirm', { confidence: 1, manual: true });
      assert.equal(app.state.lang, 'hi');
      assert.equal(app.state.booking.status, 'confirmed');

      app.setMode('collector');
      elements.get('#chips').children[2].onclick(); // Skip
      assert.equal(elements.get('#youSaid').textContent, 'Skip');

      app.setMode('resident');
      assert.equal(elements.get('#youSaid').textContent, '…');
      assert.equal(app.state.lang, 'hi');
      assert.equal(app.state.booking.status, 'confirmed');
    });

    it('Defect 4: Collector mode shows Collector-specific guidance on unrecognized commands', () => {
      const { app, elements } = loadApp();
      app.setMode('collector');
      app.handleUtterance('hello', { confidence: 1, manual: true });
      assert.equal(elements.get('#bingSaid').textContent, app.STRINGS.kn.collectorDidntGet);
      assert.doesNotMatch(app.STRINGS.kn.collectorDidntGet, /ಪಿಕಪ್ ಬುಕ್|ವಾಹನ/);
      assert.doesNotMatch(app.STRINGS.en.collectorDidntGet, /book a pickup|van pass/i);

      // Existing Accept / Thagothini / Skip still work unchanged
      elements.get('#chips').children[1].onclick();
      assert.equal(app.state.stop.status, 'accepted');
      elements.get('#chips').children[2].onclick();
      assert.equal(app.state.stop.status, 'skipped');
    });

    it('Defect 5: van-status "yes" renders info prompt card instead of previous Cancelled/Confirmed booking while preserving booking data', () => {
      const { app, elements } = loadApp();
      app.handleUtterance('Book 9 PM pickup for 2 wet bags', { confidence: 1, manual: true });
      app.handleUtterance('confirm', { confidence: 1, manual: true });
      app.handleUtterance('cancel', { confidence: 1, manual: true });
      assert.equal(elements.get('#cardTitle').textContent, 'Cancelled');

      app.handleUtterance('Did the garbage van already pass my street?', { confidence: 1, manual: true });
      assert.equal(elements.get('#cardTitle').textContent, 'Van status');

      app.handleUtterance('yes', { confidence: 1, manual: true });
      assert.equal(elements.get('#card').dataset.state, 'info');
      assert.equal(elements.get('#cardTitle').textContent, 'Needs time and bags');
      // Underlying booking data remains preserved until new booking is explicitly created
      assert.equal(app.state.booking.status, 'cancelled');
      assert.equal(app.state.booking.wet, 2);

      // Saying "no" restores prior card view
      app.handleUtterance('Did the garbage van already pass my street?', { confidence: 1, manual: true });
      app.handleUtterance('no', { confidence: 1, manual: true });
      assert.equal(elements.get('#cardTitle').textContent, 'Cancelled');
    });
  });

  describe('17. Multilingual P0 intents & time extraction (Step 1 P0)', () => {
    it('recognizes Hindi and Kannada Devanagari/script book pickup phrases and English "pick up"', () => {
      const { reduce } = loadParser();
      for (const phrase of [
        'मेरा कचरा ले जाओ',
        'कचरा उठाओ',
        'पिकअप बुक करो',
        'ले जाओ',
        'ನನ್ನ ಕಸ ತೆಗೆದುಕೊಂಡು ಹೋಗಿ',
        'ಕಸ ತೆಗೆದುಕೊಳ್ಳಿ',
        'ಪಿಕಪ್ ಬುಕ್ ಮಾಡಿ',
        'ತೆಗೆದುಕೊಂಡು ಹೋಗಿ',
        'Pick up my waste',
      ]) {
        const res = reduce(makeState(), phrase);
        assert.equal(res.intent, 'book', `Expected book for: ${phrase}`);
        assert.equal(res.state.booking.status, 'draft');
      }
    });

    it('recognizes Hindi and Kannada confirm phrases when pending', () => {
      const { reduce } = loadParser();
      for (const phrase of ['ठीक है', 'पक्का बुक कर दो', 'बुक कर दो', 'ಆಯ್ತು', 'ಒಪ್ಪಿಗೆ', 'ಬುಕ್ ಮಾಡಿ']) {
        const pending = makeState({ status: 'pending', wet: 1, dry: 1, time: { h24: 20, min: 0 } });
        const res = reduce(pending, phrase);
        assert.equal(res.intent, 'confirm', `Expected confirm for: ${phrase}`);
        assert.equal(res.state.booking.status, 'confirmed');
      }
    });

    it('recognizes Hindi and Kannada cancel phrases', () => {
      const { reduce } = loadParser();
      for (const phrase of [
        'कैंसल करो',
        'रद्द कर दो',
        'पिकअप कैंसल करो',
        'ಕ್ಯಾನ್ಸಲ್ ಮಾಡಿ',
        'ರದ್ದು ಮಾಡಿ',
        'ಪಿಕಪ್ ಕ್ಯಾನ್ಸಲ್ ಮಾಡಿ',
      ]) {
        const pending = makeState({ status: 'pending', wet: 1, dry: 1, time: { h24: 20, min: 0 } });
        const res = reduce(pending, phrase);
        assert.equal(res.intent, 'cancel', `Expected cancel for: ${phrase}`);
        assert.equal(res.state.booking.status, 'cancelled');
      }
    });

    it('recognizes Kannada script and Romanized van status queries', () => {
      const { reduce } = loadParser();
      for (const phrase of ['ಕಸದ ಗಾಡಿ ಬಂತಾ?', 'ಕಸ ಗಾಡಿ ಹೋಯ್ತಾ?', 'kasa gaadi banditha?', 'kasada gaadi hoyta?']) {
        const res = reduce(makeState(), phrase);
        assert.equal(res.intent, 'vanStatus', `Expected vanStatus for: ${phrase}`);
        assert.equal(res.replyKey, 'vanStatus');
      }
    });

    it('recognizes Hindi and Kannada Collector accept and skip variations', () => {
      const { reduce } = loadParser();
      for (const phrase of ['ತಗೋತಿನಿ', 'ತಗೋತೀನಿ', 'ಅಕ್ಸೆಪ್ಟ್', 'tagoltini', 'thagoltini']) {
        const res = reduce(makeState({}, 'collector'), phrase);
        assert.equal(res.intent, 'accept', `Expected accept for: ${phrase}`);
        assert.equal(res.state.stop.status, 'accepted');
      }
      for (const phrase of ['छोड़ दो', 'ಸ್ಕಿಪ್', 'ಬಿಡಿ', 'ಬಿಟ್ಟುಬಿಡಿ']) {
        const res = reduce(makeState({}, 'collector'), phrase);
        assert.equal(res.intent, 'skip', `Expected skip for: ${phrase}`);
        assert.equal(res.state.stop.status, 'skipped');
      }
    });

    it('extracts Hindi, Kannada, and contextual English times (12h and 24h) accurately', () => {
      const { extractTime, normalize, reduce } = loadParser();
      const cases = [
        ['शाम 8 एक गीला बैग', 20, 0],
        ['रात 8 एक गीला बैग', 20, 0],
        ['रात्रि 8 एक गीला बैग', 20, 0],
        ['8 पीएम', 20, 0],
        ['8 एएम', 8, 0],
        ['ಸಂಜೆ 8 ಎರಡು ಹಸಿ ಬ್ಯಾಗ್', 20, 0],
        ['ರಾತ್ರಿ 8 ಎರಡು ಹಸಿ ಬ್ಯಾಗ್', 20, 0],
        ['ರಾತ್ರಿ 8ಕ್ಕೆ ಎರಡು ಹಸಿ ಬ್ಯಾಗ್', 20, 0],
        ['8 ಪಿಎಂ', 20, 0],
        ['8 ಎಎಂ', 8, 0],
        ['Need a garbage pickup tonight at 8 for 1 wet bag', 20, 0],
        ['Book a pickup at 8 for 1 wet bag', 20, 0],
        ['Shift my pickup to 9', 21, 0],
        ['Book pickup at 14:30 for 1 wet bag', 14, 30],
        ['Book pickup at 20 for 1 wet bag', 20, 0],
      ];
      for (const [text, h24, min] of cases) {
        const tm = extractTime(normalize(text));
        assert.ok(tm, `Expected time for: ${text}`);
        assert.equal(tm.h24, h24, `Unexpected hour for: ${text}`);
        assert.equal(tm.min, min, `Unexpected min for: ${text}`);
      }
      // Ensure contextual "at 8" does not swallow bag count in "Book 2 wet bags at 8"
      const bagRes = reduce(makeState(), 'Book 2 wet bags at 8');
      assert.equal(bagRes.state.booking.wet, 2);
      assert.deepEqual(bagRes.state.booking.time, { h24: 20, min: 0 });
    });

    it('negative guards: ordinary conversation, collector-in-resident, state guards, and ambiguous bare hours', () => {
      const { extractTime, normalize, reduce } = loadParser();
      // 1. Ordinary conversation does not trigger booking
      for (const phrase of ['hello how are you', 'thank you very much', 'नमस्ते कैसे हो', 'ನಮಸ್ಕಾರ ಹೇಗಿದ್ದೀರಾ']) {
        const res = reduce(makeState(), phrase);
        assert.equal(res.intent, 'unknown', `Expected unknown for conversation: ${phrase}`);
        assert.equal(res.state.booking.status, 'none');
      }

      // 2. Collector commands in Resident mode do not trigger booking
      for (const phrase of ['Thagothini', 'tagoltini', 'ತಗೋತಿನಿ', 'ತಗೋತೀನಿ', 'ಅಕ್ಸೆಪ್ಟ್', 'ಸ್ಕಿಪ್', 'ಬಿಡಿ', 'ಬಿಟ್ಟುಬಿಡಿ', 'छोड़ दो']) {
        const res = reduce(makeState(), phrase);
        assert.equal(res.intent, 'unknown', `Expected unknown in resident mode for: ${phrase}`);
        assert.equal(res.state.booking.status, 'none');
      }

      // 3. Confirmation & cancellation state guards remain intact
      const draft = makeState({ status: 'draft', wet: 1, dry: 0, time: null });
      assert.equal(reduce(draft, 'ठीक है').intent, 'unknown');
      assert.equal(reduce(draft, 'ಆಯ್ತು').intent, 'unknown');
      const pending = makeState({ status: 'pending', wet: 1, dry: 1, time: { h24: 20, min: 0 } });
      const edited = reduce(pending, 'haan 9 PM');
      assert.equal(edited.intent, 'change');
      assert.deepEqual(edited.state.booking.time, { h24: 21, min: 0 });

      // 4. Ambiguous bare hours or numeric ranges are not assigned arbitrary AM/PM values
      for (const phrase of ['8', '9', 'at 8', 'to 9', 'call me at 8', 'did the van pass at 8', '2 to 3 bags', 'Book 2 to 3 wet bags']) {
        assert.equal(extractTime(normalize(phrase)), null, `Expected null time for ambiguous phrase: ${phrase}`);
      }
    });
  });

  describe('18. Multilingual P1 parser, negation, language & time formats (Step 2 P1)', () => {
    it('extracts wet and dry counts accurately in both word orders across EN, HI, and KN without swapping', () => {
      const { extractBags, normalize } = loadParser();
      const expected2Wet1Dry = [
        'wet 2 dry 1',
        '2 wet 1 dry',
        'गीले 2 और सूखे 1',
        'गीला 2 बैग और सूखा 1 बैग',
        '2 गीले और 1 सूखे बैग',
        'ಹಸಿ 2 ಮತ್ತು ಒಣ 1',
        'ಹಸಿ 2 ಬ್ಯಾಗ್ ಒಣ 1 ಬ್ಯಾಗ್',
        '2 ಹಸಿ ಮತ್ತು 1 ಒಣ ಬ್ಯಾಗ್',
      ];
      for (const phrase of expected2Wet1Dry) {
        assert.deepEqual(
          extractBags(normalize(phrase), null),
          { wet: 2, dry: 1, unknown: 0 },
          `Failed bag order for: ${phrase}`
        );
      }
    });

    it('does not cross conjunctions or assign counts to the wrong category', () => {
      const { extractBags, normalize } = loadParser();
      assert.deepEqual(extractBags(normalize('wet and 2 dry bags'), null), { wet: 1, dry: 2, unknown: 0 });
      assert.deepEqual(extractBags(normalize('one wet and dry bag'), null), { wet: 1, dry: 1, unknown: 0 });
      assert.deepEqual(extractBags(normalize('ಹಸಿ ಮತ್ತು 2 ಒಣ ಬ್ಯಾಗ್'), null), { wet: 1, dry: 2, unknown: 0 });
      assert.deepEqual(extractBags(normalize('गीला और 3 सूखे बैग'), null), { wet: 1, dry: 3, unknown: 0 });
    });

    it('blocks negated confirmation, booking, cancel, accept, and skip while preserving positive confirmation', () => {
      const { reduce } = loadParser();
      const pending = makeState({ status: 'pending', wet: 1, dry: 1, time: { h24: 20, min: 0 } });

      // Negated confirmations must neither confirm nor cancel
      for (const phrase of [
        'do not confirm',
        "don't confirm",
        'कन्फर्म मत करो',
        'कन्फर्म नहीं करना',
        'ಕನ್ಫರ್ಮ್ ಮಾಡಬೇಡಿ',
        'ಕನ್ಫರ್ಮ್ ಬೇಡ',
        'confirm maadbeda',
      ]) {
        const res = reduce(pending, phrase);
        assert.equal(res.intent, 'unknown', `Negated confirm should be unknown for: ${phrase}`);
        assert.equal(res.state.booking.status, 'pending', `Status should stay pending for: ${phrase}`);
      }

      // Negated book / cancel / accept / skip must not trigger actions
      assert.equal(reduce(makeState(), 'do not book').intent, 'unknown');
      assert.equal(reduce(pending, 'do not cancel').intent, 'unknown');
      assert.equal(reduce(makeState({}, 'collector'), 'do not accept').intent, 'unknown');
      assert.equal(reduce(makeState({}, 'collector'), 'do not skip').intent, 'unknown');

      // Positive confirmation still works
      assert.equal(reduce(pending, 'confirm').state.booking.status, 'confirmed');
      assert.equal(reduce(pending, 'ठीक है').state.booking.status, 'confirmed');
      assert.equal(reduce(pending, 'ಆಯ್ತು').state.booking.status, 'confirmed');
    });

    it('clears waste categories on "no dry bags" and EN/HI/KN equivalents', () => {
      const { reduce } = loadParser();
      for (const phrase of ['no dry bags', 'कोई सूखा बैग नहीं', 'ಒಣ ಬ್ಯಾಗ್ ಬೇಡ', 'dry bag nahi', 'ona bag illa']) {
        const pending = makeState({ status: 'pending', wet: 1, dry: 1, time: { h24: 20, min: 0 } });
        const res = reduce(pending, phrase);
        assert.equal(res.intent, 'change', `Expected change for: ${phrase}`);
        assert.equal(res.replyKey, 'changedBags');
        assert.equal(res.state.booking.wet, 1);
        assert.equal(res.state.booking.dry, 0);
        assert.equal(res.state.booking.status, 'pending');
      }

      // Clearing the only remaining category transitions to draft (0 bags cannot be confirmed)
      const wetOnly = makeState({ status: 'pending', wet: 1, dry: 0, time: { h24: 20, min: 0 } });
      const zeroRes = reduce(wetOnly, 'no wet bags');
      assert.equal(zeroRes.state.booking.wet, 0);
      assert.equal(zeroRes.state.booking.status, 'draft');
    });

    it('detects Hindi/Kannada variants, number/loanword variants, ties, single-word switches, and English switch-back', () => {
      const { detectLang, numOf, extractBags, normalize } = loadParser();
      const { app, elements } = loadApp();

      // Vocabulary variants in numbers and waste
      assert.equal(numOf('पाँच'), 5);
      for (const [w, v] of [['yeradu', 2], ['muru', 3], ['nalku', 4], ['eydu', 5], ['yelu', 7], ['yentu', 8], ['ombhattu', 9]]) {
        assert.equal(numOf(w), v);
      }
      assert.deepEqual(extractBags(normalize('2 वेट और 1 ड्राई बैग'), null), { wet: 2, dry: 1, unknown: 0 });
      assert.deepEqual(extractBags(normalize('2 ವೆಟ್ ಮತ್ತು 1 ಡ್ರೈ ಬ್ಯಾಗ್'), null), { wet: 2, dry: 1, unknown: 0 });

      // Hindi & Kannada Romanized detection
      assert.equal(detectLang('subha gadi gai gila sukha chahiye bhejo theek hai aaj kal').lang, 'hi');
      assert.equal(detectLang('yeradu muru nalku eydu yelu yentu ombhattu gante gantege banditha hoytha thagond hogi raddu').lang, 'kn');

      // Tie case (h === k) must NOT fall back to English
      const tie = detectLang('kasa gaadi');
      assert.notEqual(tie.lang, 'en');
      assert.equal(detectLang('ಒಂದು ಗಂಟೆ एक').lang, 'kn');

      // Single-word switch after langSet ("8 baje"), no false switch on ordinary English, and switch back to EN
      app.handleUtterance('Book an 8 PM pickup for one wet bag', { confidence: 1, manual: true });
      assert.equal(app.state.lang, 'en');
      app.handleUtterance('hello how are you', { confidence: 1, manual: true });
      assert.equal(app.state.lang, 'en');
      app.handleUtterance('8 baje', { confidence: 1, manual: true });
      assert.equal(app.state.lang, 'hi');
      app.handleUtterance('Book a 9 PM pickup for two wet bags outside flat 204', { confidence: 1, manual: true });
      assert.equal(app.state.lang, 'en');
    });

    it('extracts ASR spaced times and EN/HI/KN half-past times while keeping ambiguous hours null', () => {
      const { extractTime, normalize } = loadParser();
      const cases = [
        ['8 30 pm', 20, 30],
        ['8 30 am', 8, 30],
        ['8 30 पीएम', 20, 30],
        ['8 30 ಪಿಎಂ', 20, 30],
        ['8 30 बजे', 20, 30],
        ['8 30 ಗಂಟೆಗೆ', 20, 30],
        ['साढ़े आठ बजे', 20, 30],
        ['साढ़े आठ बजे एक गीला बैग', 20, 30],
        ['half past 8', 20, 30],
        ['half past 8 am', 8, 30],
        ['ಎಂಟೂವರೆ', 20, 30],
        ['ಎಂಟೂವರೆ ಗಂಟೆಗೆ ಎರಡು ಹಸಿ ಬ್ಯಾಗ್', 20, 30],
      ];
      for (const [text, h24, min] of cases) {
        const tm = extractTime(normalize(text));
        assert.ok(tm, `Expected time for: ${text}`);
        assert.equal(tm.h24, h24, `Hour mismatch for: ${text}`);
        assert.equal(tm.min, min, `Min mismatch for: ${text}`);
      }
      // Ambiguous bare space-number without unit/am/pm remains null
      assert.equal(extractTime(normalize('8 30')), null);
      assert.equal(extractTime(normalize('8 30 wet bags')), null);
    });
  });

  describe('19. Explicit voice language selection & locale lifecycle (P2)', () => {
    it('defaults to en-IN and starts Hindi (hi-IN) or Kannada (kn-IN) immediately on explicit selection', () => {
      const { app, elements, getRec, getStartedLangs } = loadApp({ withSpeechRecognition: true });
      const mic = elements.get('#mic');
      const rec = getRec();

      // Initial English selection starts with en-IN
      assert.equal(app.state.lang, 'en');
      assert.equal(elements.get('#lEn').getAttribute('aria-pressed'), 'true');
      mic.onclick();
      assert.deepEqual(getStartedLangs(), ['en-IN']);
      mic.onclick();
      rec.onend();

      // Selecting Hindi starts next recognition session with hi-IN
      elements.get('#lHi').onclick();
      assert.equal(app.state.lang, 'hi');
      assert.equal(elements.get('#langPill').textContent, 'हिं');
      assert.equal(elements.get('#lHi').getAttribute('aria-pressed'), 'true');
      mic.onclick();
      assert.deepEqual(getStartedLangs(), ['en-IN', 'hi-IN']);
      mic.onclick();
      rec.onend();

      // Selecting Kannada starts next recognition session with kn-IN
      elements.get('#lKn').onclick();
      assert.equal(app.state.lang, 'kn');
      assert.equal(elements.get('#langPill').textContent, 'ಕನ್');
      assert.equal(elements.get('#lKn').getAttribute('aria-pressed'), 'true');
      mic.onclick();
      assert.deepEqual(getStartedLangs(), ['en-IN', 'hi-IN', 'kn-IN']);
    });

    it('changing language while recognition is stopped or stopping updates and preserves locale across restarts', () => {
      const { app, elements, getRec, getStartedLangs, getRecCounts } = loadApp({ withSpeechRecognition: true });
      const mic = elements.get('#mic');
      const rec = getRec();

      // Start in EN, stop, switch to Hindi before onend completes, and restart
      mic.onclick();
      assert.deepEqual(getStartedLangs(), ['en-IN']);
      mic.onclick(); // recState = 'stopping'
      elements.get('#lHi').onclick();
      assert.equal(getRecCounts().startCount, 1);
      rec.onend();

      mic.onclick();
      assert.deepEqual(getStartedLangs(), ['en-IN', 'hi-IN']);

      // Complete voice turn with Hindi transcript and restart mic: locale remains hi-IN
      rec.onresult({ results: [Object.assign([{ transcript: 'शाम 8 बजे दो गीले बैग', confidence: 0.95 }], { isFinal: true })] });
      rec.onend();
      assert.equal(app.state.booking.status, 'pending');
      mic.onclick();
      assert.deepEqual(getStartedLangs(), ['en-IN', 'hi-IN', 'hi-IN']);
    });

    it('preserves explicit language across resident English inputs and restores across Collector/Resident transitions', () => {
      const { app, elements, getRec, getStartedLangs } = loadApp({ withSpeechRecognition: true });
      const mic = elements.get('#mic');
      const rec = getRec();

      // User explicitly selects Hindi before speaking
      elements.get('#lHi').onclick();

      // Even an English or misrecognized English-looking transcript must NOT silently switch back to English
      app.handleUtterance('Book a 9 PM pickup for two wet bags outside flat 204', { confidence: 0.9, voice: true });
      assert.equal(app.state.lang, 'hi');
      assert.equal(elements.get('#langPill').textContent, 'हिं');
      assert.equal(elements.get('#lHi').getAttribute('aria-pressed'), 'true');

      // Switch to Collector (kn-IN) and back to Resident -> restores explicit Hindi (hi-IN)
      app.setMode('collector');
      assert.equal(app.state.lang, 'kn');
      assert.deepEqual(getStartedLangs(), ['kn-IN']);
      rec.onend();

      app.setMode('resident');
      rec.onend();
      assert.equal(app.state.lang, 'hi');
      assert.equal(elements.get('#langPill').textContent, 'हिं');
      assert.equal(elements.get('#lHi').getAttribute('aria-pressed'), 'true');

      mic.onclick();
      assert.deepEqual(getStartedLangs(), ['kn-IN', 'hi-IN']);

      // Explicit language remains locked after Collector round-trip
      app.handleUtterance('confirm', { confidence: 0.95, voice: true });
      assert.equal(app.state.lang, 'hi');
      assert.equal(app.state.booking.status, 'confirmed');
    });

    it('shows localized error and preserves typed-input fallback when selected locale is unsupported or start throws', () => {
      const { app, elements, getRec, getTypedFocusCount, setNextStartError } = loadApp({ withSpeechRecognition: true });
      const rec = getRec();

      elements.get('#lKn').onclick();
      app.startListening();
      rec.onerror({ error: 'language-not-supported' });
      rec.onend();
      assert.equal(app.getRecState(), 'idle');
      assert.equal(elements.get('#bingSaid').textContent, app.STRINGS.kn.langUnsupported);
      assert.equal(getTypedFocusCount(), 1);

      // Typed fallback continues to work in selected language
      elements.get('#typed').value = 'ಎಂಟು ಗಂಟೆಗೆ ಎರಡು ಹಸಿ ಬ್ಯಾಗ್';
      app.sendTyped();
      assert.equal(app.state.booking.status, 'pending');
      assert.equal(app.state.lang, 'kn');

      // Synchronous LanguageNotSupportedError on rec.start() also recovers cleanly with typed fallback
      elements.get('#lHi').onclick();
      setNextStartError(Object.assign(new Error('locale unsupported'), { name: 'LanguageNotSupportedError' }));
      app.startListening();
      assert.equal(app.getRecState(), 'idle');
      assert.equal(elements.get('#bingSaid').textContent, app.STRINGS.hi.langUnsupported);
      elements.get('#typed').value = 'कन्फर्म';
      app.sendTyped();
      assert.equal(app.state.booking.status, 'confirmed');
    });
  });

  describe('20. Natural-language intent recognition & partial-slot flow', () => {
    it('recognizes varied English direct and conversational waste-collection requests', () => {
      const { reduce } = loadParser();
      for (const phrase of [
        'Take my trash.',
        'Collect my garbage.',
        'Remove the waste from my house.',
        'I need my garbage picked up.',
        'Can someone come and collect the rubbish?',
        'Please send a garbage van.',
        'I have waste to dispose of.',
        'My bins need emptying.',
        "There's trash outside my house.",
        'I want my trash removed',
      ]) {
        const res = reduce(makeState(), phrase);
        assert.equal(res.intent, 'book', `Expected book for EN: ${phrase}`);
        assert.equal(res.state.booking.status, 'draft');
        assert.equal(res.replyKey, 'askSlot');
      }
    });

    it('recognizes varied Hindi (Devanagari & Romanized) waste-collection requests', () => {
      const { reduce } = loadParser();
      for (const phrase of [
        'मेरा कचरा ले जाओ।',
        'मेरा कूड़ा उठा लो।',
        'घर से कचरा ले जाना है।',
        'कचरा लेने आओ।',
        'कचरा गाड़ी भेजो।',
        'मेरा कूड़ा उठवाना है।',
        'घर का कचरा हटाना है।',
        'mera kachra le jao',
        'mera kooda utha lo',
        'ghar se kachra le jana hai',
        'kachra gaadi bhejo',
        'ghar ka kachra hatana hai',
      ]) {
        const res = reduce(makeState(), phrase);
        assert.equal(res.intent, 'book', `Expected book for HI: ${phrase}`);
        assert.equal(res.state.booking.status, 'draft');
      }
    });

    it('recognizes varied Kannada (script & Romanized) waste-collection requests', () => {
      const { reduce } = loadParser();
      for (const phrase of [
        'ನನ್ನ ಕಸ ತೆಗೆದುಕೊಂಡು ಹೋಗಿ.',
        'ಕಸ ತೆಗೆದುಕೊಂಡು ಹೋಗಬೇಕು.',
        'ಮನೆ ಕಸ ತೆಗೆದುಕೊಳ್ಳಿ.',
        'ಕಸ ಸಂಗ್ರಹಿಸಲು ಬನ್ನಿ.',
        'ಕಸದ ಗಾಡಿ ಕಳುಹಿಸಿ.',
        'ನಮ್ಮ ಮನೆಯ ಕಸ ತೆಗೆಯಬೇಕು.',
        'ಕಸ ತೆಗೆದುಕೊಂಡು ಹೋಗಲು ಯಾರಾದರೂ ಬರಬಹುದಾ?',
        'nanna kasa tegedukond hogi',
        'kasa tegedukondu hogbeku',
        'mane kasa tegedukolli',
        'kasada gaadi kaluhisi',
        'namma maneya kasa tegeyabeku',
      ]) {
        const res = reduce(makeState(), phrase);
        assert.equal(res.intent, 'book', `Expected book for KN: ${phrase}`);
        assert.equal(res.state.booking.status, 'draft');
      }
    });

    it('handles partial-slot bookings incrementally without re-asking supplied information', () => {
      const { app, elements } = loadApp();

      // 1. Time supplied, bags missing -> asks only for bags
      app.handleUtterance('Take my trash at 8 PM', { confidence: 1, manual: true });
      assert.equal(app.state.booking.status, 'draft');
      assert.deepEqual(structuredClone(app.state.booking.time), { h24: 20, min: 0 });
      assert.match(elements.get('#bingSaid').textContent, /Got 8 PM/i);

      // 2. Bags supplied next -> preserves 8 PM and enters pending preview
      app.handleUtterance('2 wet bags', { confidence: 1, manual: true });
      assert.equal(app.state.booking.status, 'pending');
      assert.equal(app.state.booking.wet, 2);
      assert.deepEqual(structuredClone(app.state.booking.time), { h24: 20, min: 0 });

      // 3. Natural Hindi flow starting with bags only -> asks for time, then preserves bags
      app.handleUtterance('cancel', { confidence: 1, manual: true });
      app.handleUtterance('मेरे दो गीले बैग उठा लो', { confidence: 1, manual: true });
      assert.equal(app.state.lang, 'hi');
      assert.equal(app.state.booking.status, 'draft');
      assert.equal(app.state.booking.wet, 2);
      assert.equal(app.state.booking.time, null);
      assert.match(elements.get('#bingSaid').textContent, /2 गीला बैग.*किस समय/);

      app.handleUtterance('शाम 8 बजे', { confidence: 1, manual: true });
      assert.equal(app.state.booking.status, 'pending');
      assert.equal(app.state.booking.wet, 2);
      assert.deepEqual(structuredClone(app.state.booking.time), { h24: 20, min: 0 });

      // 4. Natural Kannada flow with both slots -> goes directly to pending preview
      app.handleUtterance('cancel', { confidence: 1, manual: true });
      app.handleUtterance('ಸಂಜೆ 8 ಗಂಟೆಗೆ ಎರಡು ಹಸಿ ಬ್ಯಾಗ್ ತೆಗೆದುಕೊಂಡು ಹೋಗಿ', { confidence: 1, manual: true });
      assert.equal(app.state.lang, 'kn');
      assert.equal(app.state.booking.status, 'pending');
      assert.equal(app.state.booking.wet, 2);
      assert.deepEqual(structuredClone(app.state.booking.time), { h24: 20, min: 0 });
    });

    it('recognizes natural confirm, change, cancel, van-status, and collector commands across EN/HI/KN', () => {
      const { reduce } = loadParser();
      const pending = makeState({ status: 'pending', wet: 1, dry: 1, time: { h24: 20, min: 0 } });

      // Confirm variations
      for (const phrase of ['go ahead', 'sounds good', 'lock it in', 'बिल्कुल', 'ಸರಿಯಾಗಿದೆ']) {
        const res = reduce(pending, phrase);
        assert.equal(res.intent, 'confirm', `Expected confirm for: ${phrase}`);
      }

      // Change without fields asks clarification instead of previewing unchanged booking
      const chgTimeAsk = reduce(pending, 'I want to change the time');
      assert.equal(chgTimeAsk.intent, 'change');
      assert.equal(chgTimeAsk.replyKey, 'askTime');

      const chgBagAsk = reduce(pending, 'change my bags');
      assert.equal(chgBagAsk.intent, 'change');
      assert.equal(chgBagAsk.replyKey, 'askBags');

      // Confirmed booking + reschedule phrase stays a change (preserves bags) rather than new booking
      const confirmed = makeState({
        status: 'confirmed',
        wet: 2,
        dry: 1,
        time: { h24: 20, min: 0 },
        collector: 'Ramesh',
        eta: { h24: 20, min: 0 },
      });
      const resched = reduce(confirmed, 'Reschedule my garbage pickup to 9 PM');
      assert.equal(resched.intent, 'change');
      assert.equal(resched.state.booking.wet, 2);
      assert.equal(resched.state.booking.dry, 1);
      assert.deepEqual(resched.state.booking.time, { h24: 21, min: 0 });
      assert.equal(resched.state.booking.collector, null);

      // Natural cancel variations
      for (const phrase of ['never mind', 'call it off', 'मत आओ', 'ಬರಬೇಡಿ']) {
        const res = reduce(pending, phrase);
        assert.equal(res.intent, 'cancel', `Expected cancel for: ${phrase}`);
      }

      // Natural van status queries
      for (const phrase of [
        'Where is the garbage van right now?',
        'When will the garbage van come?',
        'Did the truck come?',
        'गाड़ी कहाँ है?',
        'ಕಸದ ಗಾಡಿ ಎಲ್ಲಿದೆ?',
      ]) {
        const res = reduce(makeState(), phrase);
        assert.equal(res.intent, 'vanStatus', `Expected vanStatus for: ${phrase}`);
      }

      // Natural collector accept / skip
      for (const phrase of ["I'll take it", 'count me in', 'ले लूंगा', 'ನಾನು ತಗೋತೀನಿ', 'ಮಾಡ್ತೀನಿ']) {
        const res = reduce(makeState({}, 'collector'), phrase);
        assert.equal(res.intent, 'accept', `Expected accept for collector: ${phrase}`);
      }
      for (const phrase of ['next', 'leave it', 'आगे बढ़ो', 'ಮುಂದಕ್ಕೆ', 'ಆಗಲ್ಲ']) {
        const res = reduce(makeState({}, 'collector'), phrase);
        assert.equal(res.intent, 'skip', `Expected skip for collector: ${phrase}`);
      }
    });

    it('negative & ambiguity tests: conversation, meta questions, negated requests, collector-in-resident, out-of-state confirm, and explicit lang lock', () => {
      const { reduce } = loadParser();
      const { app, elements } = loadApp();

      // 1. General conversation mentioning trash without requesting collection
      for (const phrase of [
        'I hate seeing trash on the road',
        'People throw garbage on the street',
        'There is no trash outside my house',
        'रस्ते पर कचरा पड़ा है',
        'ರಸ್ತೆಯಲ್ಲಿ ಕಸ ಬಿದ್ದಿದೆ',
      ]) {
        const res = reduce(makeState(), phrase);
        assert.equal(res.intent, 'unknown', `Expected unknown for commentary: ${phrase}`);
        assert.equal(res.state.booking.status, 'none');
      }

      // 2. Meta / definitional questions
      for (const phrase of [
        'What does waste collection mean?',
        'How does garbage pickup work?',
        'ಕಸ ಸಂಗ್ರಹಣೆ ಎಂದರೆ ಏನು?',
      ]) {
        const res = reduce(makeState(), phrase);
        assert.equal(res.intent, 'unknown', `Expected unknown for meta question: ${phrase}`);
      }

      // 3. Negated collection requests
      for (const phrase of [
        "Don't collect my trash.",
        "Don't send a garbage van.",
        'कचरा मत ले जाओ',
        'ಕಸ ತೆಗೆದುಕೊಂಡು ಹೋಗಬೇಡಿ',
      ]) {
        const res = reduce(makeState(), phrase);
        assert.equal(res.intent, 'unknown', `Expected unknown for negated collection: ${phrase}`);
        assert.equal(res.state.booking.status, 'none');
      }

      // 4. Collector commands in Resident mode must not book
      for (const phrase of ["I'll take it", 'count me in', 'ಮುಂದಕ್ಕೆ', 'ಆಗಲ್ಲ']) {
        const res = reduce(makeState(), phrase);
        assert.equal(res.intent, 'unknown', `Expected unknown in resident mode: ${phrase}`);
      }

      // 5. Confirmation outside pending state must not confirm
      for (const status of ['none', 'draft', 'confirmed', 'cancelled']) {
        const res = reduce(makeState({ status }), 'sounds good');
        assert.notEqual(res.intent, 'confirm', `Should not confirm in ${status} state`);
      }

      // 6. Explicit language lock (P2) preserved across natural English collection request
      elements.get('#lKn').onclick();
      app.handleUtterance('Take my trash.', { confidence: 1, manual: true });
      assert.equal(app.state.lang, 'kn');
      assert.equal(app.state.booking.status, 'draft');
    });
  });
});
