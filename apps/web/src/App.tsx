import type {
  AssistantTurnDto,
  AuthUserDto,
  BookingDto,
  CollectorProgressStatus,
  PickupDraftDto,
  PreferredLang,
} from '@bing/shared';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  acceptCollectorJob,
  clearAssistantSession,
  confirmPickupDraft,
  createBooking,
  discardPickupDraft,
  getAssistantState,
  getCollectorJobs,
  getResidentAddresses,
  getResidentBookings,
  login,
  logout,
  restoreSession,
  sendAssistantMessage,
  updateCollectorJobStatus,
  type ResidentAddressDto,
} from './api/client';
import { LANG_LOCALES, useVoiceAssistant, type MicVisualState } from './hooks/useVoiceAssistant';

const SLOT_OPTIONS = [
  'Morning (8:00 AM - 10:00 AM)',
  'Afternoon (1:00 PM - 3:00 PM)',
  'Evening (6:00 PM - 8:00 PM)',
] as const;

const VOICE_EXAMPLES: Record<PreferredLang, Array<{ label: string; text: string }>> = {
  en: [
    { label: 'Take my trash', text: 'Take my trash' },
    { label: '2 wet + 1 dry at 7 PM', text: 'Pick up 2 wet bags and 1 dry bag at 7 PM' },
    { label: 'Change to 9 PM', text: 'Actually make it 9 PM' },
    { label: 'Confirm', text: 'Confirm' },
    { label: 'Van status?', text: 'Did the van already pass?' },
  ],
  hi: [
    { label: 'कचरा ले जाओ', text: 'मेरा कचरा ले जाओ' },
    { label: 'शाम 7 बजे 2 गीले बैग', text: 'शाम 7 बजे 2 गीले बैग और 1 सूखा बैग ले जाओ' },
    { label: '9 बजे कर दो', text: 'समय रात 9 बजे कर दो' },
    { label: 'ठीक है', text: 'ठीक है' },
    { label: 'गाड़ी आई क्या?', text: 'कचरा गाड़ी आई क्या?' },
  ],
  kn: [
    { label: 'ಕಸ ತೆಗೆದುಕೊಳ್ಳಿ', text: 'ನನ್ನ ಕಸ ತೆಗೆದುಕೊಂಡು ಹೋಗಿ' },
    { label: '7 ಗಂಟೆಗೆ 2 ಹಸಿ ಬ್ಯಾಗ್', text: 'ಸಂಜೆ 7 ಗಂಟೆಗೆ 2 ಹಸಿ ಮತ್ತು 1 ಒಣ ಬ್ಯಾಗ್ ತೆಗೆದುಕೊಂಡು ಹೋಗಿ' },
    { label: '9 ಗಂಟೆಗೆ ಬದಲಿಸಿ', text: '9 ಗಂಟೆಗೆ ಬದಲಿಸಿ' },
    { label: 'ಆಯ್ತು', text: 'ಆಯ್ತು' },
    { label: 'ಗಾಡಿ ಬಂತಾ?', text: 'ಕಸದ ಗಾಡಿ ಬಂತಾ?' },
  ],
};

const COLLECTOR_VOICE_EXAMPLES: Record<PreferredLang, Array<{ label: string; text: string }>> = {
  en: [
    { label: 'Read requests', text: 'Read my available jobs' },
    { label: 'Accept', text: 'Accept' },
    { label: 'On the way', text: 'On the way' },
    { label: 'Arrived', text: 'Arrived' },
    { label: 'Collected', text: 'Collected' },
  ],
  hi: [
    { label: 'काम बताओ', text: 'कितने काम उपलब्ध हैं' },
    { label: 'एक्सेप्ट', text: 'एक्सेप्ट करो' },
    { label: 'रास्ते में हूँ', text: 'रास्ते में हूँ' },
    { label: 'पहुँच गया', text: 'पहुँच गया' },
    { label: 'उठा लिया', text: 'कचरा उठा लिया' },
  ],
  kn: [
    { label: 'ಪಿಕಪ್ ಓದಿ', text: 'ಎಷ್ಟು ಪಿಕಪ್ ಕೆಲಸಗಳಿವೆ' },
    { label: 'ತಗೋತೀನಿ', text: 'ತಗೋತೀನಿ' },
    { label: 'ಬರುತ್ತಿದ್ದೇನೆ', text: 'ಬರುತ್ತಿದ್ದೇನೆ' },
    { label: 'ಬಂದೆ', text: 'ಬಂದೆ' },
    { label: 'ಸಂಗ್ರಹಿಸಲಾಗಿದೆ', text: 'ಸಂಗ್ರಹಿಸಲಾಗಿದೆ' },
  ],
};

const LANG_OPTIONS: Array<{ code: PreferredLang; short: string; name: string }> = [
  { code: 'en', short: 'EN', name: 'English' },
  { code: 'hi', short: 'हिं', name: 'Hindi' },
  { code: 'kn', short: 'ಕನ್', name: 'Kannada' },
];

const FRIENDLY_STATUS: Record<string, { label: string; badge: string }> = {
  DRAFT: { label: 'Draft', badge: 'bg-slate-100 text-slate-700' },
  AWAITING_CONFIRMATION: { label: 'Ready to Confirm', badge: 'bg-amber-100 text-amber-800' },
  CONFIRMED: { label: 'Booked', badge: 'bg-amber-100 text-amber-800' },
  ACCEPTED: { label: 'Assigned', badge: 'bg-sky-100 text-sky-800' },
  ASSIGNED: { label: 'Assigned', badge: 'bg-sky-100 text-sky-800' },
  ON_THE_WAY: { label: 'On the Way', badge: 'bg-indigo-100 text-indigo-800' },
  ARRIVED: { label: 'Arrived', badge: 'bg-purple-100 text-purple-800' },
  COLLECTED: { label: 'Picked Up', badge: 'bg-emerald-100 text-emerald-800' },
  CANCELLED: { label: 'Cancelled', badge: 'bg-slate-200 text-slate-600' },
};

function firstName(fullName: string | undefined | null, fallback: string): string {
  const clean = (fullName ?? '').replace(/\s*\(.*?\)\s*/g, '').trim();
  return clean.split(/\s+/)[0] || fallback;
}

function todayYyyyMmDd(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function StatusPill({ status }: { status: string }) {
  const meta = FRIENDLY_STATUS[status] ?? {
    label: status,
    badge: 'bg-slate-100 text-slate-700',
  };
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${meta.badge}`}>
      {meta.label}
    </span>
  );
}

function formatBags(item: { wetBags: number; dryBags: number; otherBags: number }): string {
  const parts: string[] = [];
  if (item.wetBags > 0) parts.push(`${item.wetBags} Wet`);
  if (item.dryBags > 0) parts.push(`${item.dryBags} Dry`);
  if (item.otherBags > 0) parts.push(`${item.otherBags} Other`);
  return parts.join(' · ') || 'Bags not set';
}

function nextCollectorAction(
  status: string,
): { nextStatus: CollectorProgressStatus; label: string } | null {
  switch (status) {
    case 'ACCEPTED':
      return { nextStatus: 'ON_THE_WAY', label: 'Start Route' };
    case 'ON_THE_WAY':
      return { nextStatus: 'ARRIVED', label: 'Arrived' };
    case 'ARRIVED':
      return { nextStatus: 'COLLECTED', label: 'Mark Picked Up' };
    default:
      return null;
  }
}

function MicIcon({ state }: { state: MicVisualState }) {
  if (state === 'listening') {
    return (
      <svg viewBox="0 0 24 24" className="h-7 w-7 fill-current" aria-hidden="true">
        <rect x="6" y="6" width="12" height="12" rx="3" />
      </svg>
    );
  }
  if (state === 'speaking') {
    return (
      <svg viewBox="0 0 24 24" className="h-7 w-7 fill-current" aria-hidden="true">
        <path d="M14 5.23v13.54c0 .84-.98 1.3-1.64.77L7.7 15.8H4a1 1 0 0 1-1-1V9.2a1 1 0 0 1 1-1h3.7l4.66-3.74c.66-.53 1.64-.07 1.64.77Zm3.5 2.52a1 1 0 0 1 1.41.05 6.5 6.5 0 0 1 0 8.4 1 1 0 0 1-1.46-1.36 4.5 4.5 0 0 0 0-5.68 1 1 0 0 1 .05-1.41Z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="h-7 w-7 fill-current" aria-hidden="true">
      <path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v5a3 3 0 0 0 3 3Zm5-3a1 1 0 1 1 2 0 7 7 0 0 1-6 6.92V21h3a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2h3v-3.08A7 7 0 0 1 5 11a1 1 0 1 1 2 0 5 5 0 1 0 10 0Z" />
    </svg>
  );
}

function DemoNoticeFooter({ compact = false }: { compact?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <footer className={compact ? 'mt-5 text-center' : 'mx-auto max-w-5xl px-4 pb-8 pt-2 text-center'}>
      <p className="text-[11px] text-slate-500">
        Demonstration prototype only — bookings do not guarantee an actual pickup.{' '}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="font-medium text-teal-700 underline hover:text-teal-900"
        >
          {expanded ? 'Hide details' : 'Demo limitations'}
        </button>
      </p>
      {expanded && (
        <ul className="mx-auto mt-2 max-w-xl space-y-1 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left text-[11px] text-slate-600 shadow-xs">
          <li>• Language understanding uses a development rule-based parser, not production ML.</li>
          <li>• Voice recognition depends on browser and device Web Speech support (Chrome/Edge).</li>
          <li>• Notifications are development-only (no real SMS or WhatsApp delivery).</li>
          <li>• No real municipal vehicle tracking or payment/UPI processing is connected.</li>
        </ul>
      )}
    </footer>
  );
}

function LanguageSelector({
  selected,
  accentClass,
  onSelect,
}: {
  selected: PreferredLang;
  accentClass: string;
  onSelect: (lang: PreferredLang) => void;
}) {
  return (
    <div className="inline-flex rounded-full bg-slate-100 p-1">
      {LANG_OPTIONS.map((opt) => (
        <button
          key={opt.code}
          type="button"
          aria-pressed={selected === opt.code}
          title={opt.name}
          onClick={() => onSelect(opt.code)}
          className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
            selected === opt.code
              ? `${accentClass} text-white shadow-xs`
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          {opt.short}
        </button>
      ))}
    </div>
  );
}

export function App() {
  const [user, setUser] = useState<AuthUserDto | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);

  useEffect(() => {
    let active = true;
    restoreSession()
      .then((restored) => {
        if (active) setUser(restored);
      })
      .finally(() => {
        if (active) setBootstrapping(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleLogout() {
    try {
      await logout();
    } finally {
      setUser(null);
    }
  }

  if (bootstrapping) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="h-6 w-6 animate-spin rounded-full border-2 border-teal-600 border-t-transparent" />
      </main>
    );
  }

  if (!user) {
    return <LoginView onSuccess={setUser} />;
  }

  if (user.role === 'RESIDENT') {
    return <ResidentDashboard user={user} onLogout={handleLogout} />;
  }

  if (user.role === 'COLLECTOR') {
    return <CollectorDashboard user={user} onLogout={handleLogout} />;
  }

  return (
    <main className="mx-auto max-w-md p-8 text-center">
      <h1 className="text-lg font-semibold text-slate-900">BinG</h1>
      <p className="mt-2 text-sm text-slate-600">Signed in as {user.role}.</p>
      <button
        type="button"
        onClick={() => void handleLogout()}
        className="mt-4 rounded-full bg-slate-900 px-5 py-2 text-sm font-medium text-white"
      >
        Sign Out
      </button>
    </main>
  );
}

function LoginView({ onSuccess }: { onSuccess: (user: AuthUserDto) => void }) {
  const [identifier, setIdentifier] = useState('resident@bing.local');
  const [password, setPassword] = useState('ResidentDemo123!');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await login(identifier.trim(), password);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-teal-50/70 via-slate-50 to-slate-100 p-6">
      <div className="w-full max-w-sm rounded-3xl border border-slate-200/80 bg-white p-8 shadow-sm">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-700 text-sm font-bold text-white">
            B
          </span>
          <span className="text-xl font-bold tracking-tight text-slate-900">BinG</span>
        </div>
        <h1 className="mt-4 text-2xl font-bold text-slate-900">Welcome back</h1>

        <div className="mt-5 grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => {
              setIdentifier('resident@bing.local');
              setPassword('ResidentDemo123!');
              setError(null);
            }}
            className={`rounded-xl py-2 text-xs font-semibold transition ${
              identifier === 'resident@bing.local'
                ? 'bg-white text-teal-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Resident
          </button>
          <button
            type="button"
            onClick={() => {
              setIdentifier('collector@bing.local');
              setPassword('CollectorDemo123!');
              setError(null);
            }}
            className={`rounded-xl py-2 text-xs font-semibold transition ${
              identifier === 'collector@bing.local'
                ? 'bg-white text-sky-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Collector
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          <input
            id="identifier"
            type="text"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            placeholder="Email or phone"
            aria-label="Email or phone"
            required
            className="block w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
          />

          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            aria-label="Password"
            required
            className="block w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
          />

          {error && (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-teal-700 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-teal-800 disabled:opacity-50"
          >
            {loading ? 'Signing in…' : 'Continue'}
          </button>
        </form>
        <DemoNoticeFooter compact />
      </div>
    </main>
  );
}

function ResidentDashboard({
  user,
  onLogout,
}: {
  user: AuthUserDto;
  onLogout: () => Promise<void>;
}) {
  const [selectedLang, setSelectedLang] = useState<PreferredLang>(user.preferredLang ?? 'en');
  const [languageLocked, setLanguageLocked] = useState(false);
  const [sessionId] = useState(() => crypto.randomUUID());

  const [savedAddress, setSavedAddress] = useState<ResidentAddressDto | null>(null);
  const [draft, setDraft] = useState<PickupDraftDto | null>(null);
  const [turns, setTurns] = useState<AssistantTurnDto[]>([]);
  const [bookings, setBookings] = useState<BookingDto[]>([]);
  const [textInput, setTextInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyAssistant, setBusyAssistant] = useState(false);
  const [confirmingDraft, setConfirmingDraft] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showManualFallback, setShowManualFallback] = useState(false);

  const [flatOrHouse, setFlatOrHouse] = useState('Flat 204');
  const [streetLine, setStreetLine] = useState('12th Main Road, HAL 2nd Stage');
  const [wardOrArea, setWardOrArea] = useState('Indiranagar');
  const [pincode, setPincode] = useState('560038');
  const [wetBags, setWetBags] = useState(2);
  const [dryBags, setDryBags] = useState(1);
  const [otherBags, setOtherBags] = useState(0);
  const [scheduledDate, setScheduledDate] = useState(todayYyyyMmDd());
  const [slotLabel, setSlotLabel] = useState<string>(SLOT_OPTIONS[2]);
  const [submittingManual, setSubmittingManual] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [addrList, assistantState, bookingList] = await Promise.all([
        getResidentAddresses(),
        getAssistantState(),
        getResidentBookings(),
      ]);
      const def = addrList.find((a) => a.isDefault) ?? addrList[0] ?? null;
      setSavedAddress(def);
      if (def) {
        setFlatOrHouse(def.flatOrHouse);
        setStreetLine(def.streetLine);
        setWardOrArea(def.wardOrArea);
        setPincode(def.pincode);
      }
      setDraft(assistantState.draft);
      setTurns(assistantState.turns);
      setBookings(bookingList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to refresh data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const submitUtterance = useCallback(
    async (utterance: string, inputMode: 'VOICE' | 'TEXT') => {
      const trimmed = utterance.trim();
      if (!trimmed) return null;
      setBusyAssistant(true);
      setError(null);
      try {
        const res = await sendAssistantMessage({
          text: trimmed,
          language: selectedLang,
          languageLocked,
          inputMode,
          sessionId,
        });
        setDraft(res.draft);
        if (!languageLocked && res.replyLanguage !== selectedLang) {
          setSelectedLang(res.replyLanguage);
        }
        setTurns((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            inputMode,
            rawTranscript: trimmed,
            detectedLang: res.detectedLanguage,
            assistantReply: res.replyText,
            createdAt: new Date().toISOString(),
          },
        ]);
        if (res.confirmedBooking) {
          setBookings(await getResidentBookings());
        }
        return res;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not process request');
        return null;
      } finally {
        setBusyAssistant(false);
      }
    },
    [languageLocked, selectedLang, sessionId],
  );

  const voice = useVoiceAssistant({
    lang: selectedLang,
    onFinalTranscript: async (transcript) => {
      const res = await submitUtterance(transcript, 'VOICE');
      if (res) voice.speak(res.replyText, res.replyLanguage);
    },
  });

  async function handleTextSubmit(event: FormEvent) {
    event.preventDefault();
    const msg = textInput.trim();
    if (!msg) return;
    setTextInput('');
    const res = await submitUtterance(msg, 'TEXT');
    if (res && !voice.ttsMuted) voice.speak(res.replyText, res.replyLanguage);
  }

  async function handleConfirmDraftButton() {
    if (!draft) return;
    setConfirmingDraft(true);
    setError(null);
    try {
      const booking = await confirmPickupDraft(draft.id);
      setDraft(null);
      const reply = `Booked ${formatBags(booking)} for ${booking.slotLabel}.`;
      setTurns((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          inputMode: 'TEXT',
          rawTranscript: 'Confirm pickup',
          detectedLang: selectedLang,
          assistantReply: reply,
          createdAt: new Date().toISOString(),
        },
      ]);
      setBookings(await getResidentBookings());
      voice.speak(reply, selectedLang);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to confirm booking');
    } finally {
      setConfirmingDraft(false);
    }
  }

  async function handleDiscardDraft() {
    if (!draft) return;
    await discardPickupDraft(draft.id);
    setDraft(null);
  }

  async function handleResetChat() {
    voice.stopSpeech();
    await clearAssistantSession();
    setDraft(null);
    setTurns([]);
  }

  async function handleManualBooking(event: FormEvent) {
    event.preventDefault();
    setSubmittingManual(true);
    setError(null);
    try {
      await createBooking({
        address: {
          label: 'Home',
          flatOrHouse: flatOrHouse.trim(),
          streetLine: streetLine.trim(),
          wardOrArea: wardOrArea.trim(),
          city: 'Bengaluru',
          pincode: pincode.trim(),
        },
        wetBags: Number(wetBags),
        dryBags: Number(dryBags),
        otherBags: Number(otherBags),
        scheduledDate,
        slotLabel,
      });
      setShowManualFallback(false);
      setBookings(await getResidentBookings());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save booking');
    } finally {
      setSubmittingManual(false);
    }
  }

  const micHint =
    voice.micState === 'listening'
      ? 'Listening…'
      : voice.micState === 'speaking'
        ? 'Tap to mute'
        : voice.micState === 'processing'
          ? 'Thinking…'
          : `Tap to speak (${LANG_LOCALES[selectedLang]})`;

  const name = firstName(user.residentProfile?.fullName, 'Resident');

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-10 border-b border-slate-200/80 bg-white/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-teal-700 text-xs font-bold text-white">
              B
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-slate-900">Hi, {name}</span>
              {savedAddress && (
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600">
                  {savedAddress.flatOrHouse} · {savedAddress.wardOrArea}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <LanguageSelector
              selected={selectedLang}
              accentClass="bg-teal-700"
              onSelect={(code) => {
                setSelectedLang(code);
                setLanguageLocked(true);
              }}
            />
            <button
              type="button"
              onClick={() => void onLogout()}
              className="rounded-full px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-5xl gap-6 p-4 md:grid-cols-12 md:py-6">
        {/* Left: Clean Voice Hero */}
        <section className="md:col-span-7">
          <div className="overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-xs">
            <div className="flex flex-col items-center bg-gradient-to-b from-teal-50/70 to-white px-6 pt-8 pb-6 text-center">
              <button
                type="button"
                onClick={voice.toggleMic}
                aria-label={micHint}
                className={`flex h-20 w-20 items-center justify-center rounded-full text-white shadow-lg transition active:scale-95 ${
                  voice.micState === 'listening'
                    ? 'animate-pulse bg-rose-600 ring-8 ring-rose-100'
                    : voice.micState === 'speaking'
                      ? 'bg-indigo-600 ring-8 ring-indigo-100'
                      : voice.micState === 'processing'
                        ? 'bg-amber-500'
                        : 'bg-teal-700 hover:bg-teal-800 ring-8 ring-teal-50'
                }`}
              >
                <MicIcon state={voice.micState} />
              </button>

              <p className="mt-4 text-sm font-semibold text-slate-800">{micHint}</p>

              {voice.interimTranscript && (
                <p className="mt-2 rounded-full bg-slate-100 px-4 py-1 text-xs text-slate-700">
                  “{voice.interimTranscript}”
                </p>
              )}

              <div className="mt-3 flex items-center gap-4 text-xs text-slate-500">
                <button
                  type="button"
                  onClick={() => voice.setTtsMuted(!voice.ttsMuted)}
                  className="hover:text-slate-800"
                >
                  {voice.ttsMuted ? 'Sound off' : 'Sound on'}
                </button>
                {turns.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleResetChat()}
                    className="hover:text-slate-800"
                  >
                    Clear chat
                  </button>
                )}
              </div>
            </div>

            {(voice.voiceError || error) && (
              <div className="mx-5 mb-3 rounded-xl bg-amber-50 px-3.5 py-2 text-xs text-amber-900">
                {voice.voiceError ?? error}
              </div>
            )}

            {/* Quick Voice Chips */}
            <div className="flex flex-wrap justify-center gap-1.5 px-5 pb-4">
              {VOICE_EXAMPLES[selectedLang].map((ex) => (
                <button
                  key={ex.text}
                  type="button"
                  disabled={busyAssistant}
                  onClick={async () => {
                    const res = await submitUtterance(ex.text, 'TEXT');
                    if (res && !voice.ttsMuted) voice.speak(res.replyText, res.replyLanguage);
                  }}
                  className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-700 transition hover:border-teal-600 hover:bg-teal-50 disabled:opacity-50"
                >
                  {ex.label}
                </button>
              ))}
            </div>

            {/* Clean Chat Thread */}
            {turns.length > 0 && (
              <div className="max-h-60 space-y-2.5 overflow-y-auto border-t border-slate-100 bg-slate-50/60 px-5 py-4">
                {turns.map((turn) => (
                  <div key={turn.id} className="space-y-1.5 text-sm">
                    <div className="flex justify-end">
                      <span className="max-w-[82%] rounded-2xl rounded-br-sm bg-teal-700 px-3.5 py-2 text-white">
                        {turn.rawTranscript}
                      </span>
                    </div>
                    <div className="flex justify-start">
                      <span className="max-w-[85%] rounded-2xl rounded-bl-sm bg-white px-3.5 py-2 text-slate-800 shadow-2xs ring-1 ring-slate-200/70">
                        {turn.assistantReply}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Minimal Type Fallback */}
            <form
              onSubmit={(e) => void handleTextSubmit(e)}
              className="flex gap-2 border-t border-slate-100 bg-white p-3.5"
            >
              <input
                type="text"
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Type a message…"
                className="flex-1 rounded-full bg-slate-100 px-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-teal-600/30 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busyAssistant || !textInput.trim()}
                className="rounded-full bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-40"
              >
                Send
              </button>
            </form>
          </div>
        </section>

        {/* Right: Active Draft + Pickups */}
        <section className="space-y-4 md:col-span-5">
          {draft && (
            <div className="rounded-3xl border border-amber-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900">Current Request</h2>
                <StatusPill status={draft.status} />
              </div>

              <div className="mt-3 space-y-1.5 text-sm text-slate-700">
                <p className="font-medium text-slate-900">{formatBags(draft)}</p>
                <p className="text-xs text-slate-500">
                  {draft.slotLabel ? `${draft.scheduledDate} · ${draft.slotLabel}` : 'Time needed'}
                </p>
              </div>

              <div className="mt-4 flex gap-2">
                {draft.status === 'AWAITING_CONFIRMATION' && (
                  <button
                    type="button"
                    disabled={confirmingDraft}
                    onClick={() => void handleConfirmDraftButton()}
                    className="flex-1 rounded-xl bg-teal-700 py-2.5 text-xs font-semibold text-white transition hover:bg-teal-800 disabled:opacity-50"
                  >
                    {confirmingDraft ? 'Confirming…' : 'Confirm Pickup'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleDiscardDraft()}
                  className="rounded-xl border border-slate-200 px-3.5 py-2.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">Your Pickups</h2>
              <button
                type="button"
                onClick={() => void loadAll()}
                className="text-xs font-medium text-teal-700 hover:text-teal-900"
              >
                Refresh
              </button>
            </div>

            {loading ? (
              <p className="mt-4 text-xs text-slate-400">Loading…</p>
            ) : bookings.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">No bookings yet.</p>
            ) : (
              <div className="mt-3 max-h-96 space-y-2.5 overflow-y-auto">
                {bookings.map((b) => (
                  <article key={b.id} className="rounded-2xl bg-slate-50 p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-slate-900">
                          {formatBags(b)}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {b.scheduledDate} · {b.slotLabel}
                        </p>
                      </div>
                      <StatusPill status={b.status} />
                    </div>
                    {b.assignedCollectorName && (
                      <p className="mt-2 text-xs font-medium text-sky-800">
                        {firstName(b.assignedCollectorName, 'Collector')} · {b.assignedCollectorVehicle}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowManualFallback((v) => !v)}
              className="mt-4 text-xs font-medium text-slate-500 hover:text-slate-800"
            >
              {showManualFallback ? 'Hide manual form' : '+ Book manually'}
            </button>

            {showManualFallback && (
              <form onSubmit={(e) => void handleManualBooking(e)} className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-xs">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={flatOrHouse}
                    onChange={(e) => setFlatOrHouse(e.target.value)}
                    placeholder="Flat / House"
                    required
                    className="rounded-xl border border-slate-200 px-3 py-1.5"
                  />
                  <input
                    type="text"
                    value={wardOrArea}
                    onChange={(e) => setWardOrArea(e.target.value)}
                    placeholder="Ward / Area"
                    required
                    className="rounded-xl border border-slate-200 px-3 py-1.5"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={streetLine}
                    onChange={(e) => setStreetLine(e.target.value)}
                    placeholder="Street"
                    required
                    className="col-span-2 rounded-xl border border-slate-200 px-3 py-1.5"
                  />
                  <input
                    type="text"
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value)}
                    pattern="[1-9][0-9]{5}"
                    placeholder="Pincode"
                    required
                    className="rounded-xl border border-slate-200 px-3 py-1.5"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={wetBags}
                    onChange={(e) => setWetBags(Number(e.target.value))}
                    placeholder="Wet"
                    aria-label="Wet bags"
                    className="rounded-xl border border-slate-200 px-3 py-1.5"
                  />
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={dryBags}
                    onChange={(e) => setDryBags(Number(e.target.value))}
                    placeholder="Dry"
                    aria-label="Dry bags"
                    className="rounded-xl border border-slate-200 px-3 py-1.5"
                  />
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={otherBags}
                    onChange={(e) => setOtherBags(Number(e.target.value))}
                    placeholder="Other"
                    aria-label="Other bags"
                    className="rounded-xl border border-slate-200 px-3 py-1.5"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    required
                    className="rounded-xl border border-slate-200 px-3 py-1.5"
                  />
                  <select
                    value={slotLabel}
                    onChange={(e) => setSlotLabel(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5"
                  >
                    {SLOT_OPTIONS.map((slot) => (
                      <option key={slot} value={slot}>
                        {slot}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={submittingManual}
                  className="w-full rounded-xl bg-teal-700 py-2 font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                >
                  {submittingManual ? 'Saving…' : 'Book Pickup'}
                </button>
              </form>
            )}
          </div>
        </section>
      </main>

      <DemoNoticeFooter />
    </div>
  );
}

function CollectorDashboard({
  user,
  onLogout,
}: {
  user: AuthUserDto;
  onLogout: () => Promise<void>;
}) {
  const [selectedLang, setSelectedLang] = useState<PreferredLang>(user.preferredLang ?? 'en');
  const [languageLocked, setLanguageLocked] = useState(false);
  const [sessionId] = useState(() => crypto.randomUUID());

  const [availableJobs, setAvailableJobs] = useState<BookingDto[]>([]);
  const [assignedJobs, setAssignedJobs] = useState<BookingDto[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [turns, setTurns] = useState<AssistantTurnDto[]>([]);
  const [textInput, setTextInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [busyAssistant, setBusyAssistant] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [jobsData, assistantState] = await Promise.all([
        getCollectorJobs(),
        getAssistantState(),
      ]);
      setAvailableJobs(jobsData.availableJobs);
      setAssignedJobs(jobsData.assignedJobs);
      setTurns(assistantState.turns);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load route');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadJobs();
  }, [loadJobs]);

  const submitCollectorUtterance = useCallback(
    async (utterance: string, inputMode: 'VOICE' | 'TEXT') => {
      const trimmed = utterance.trim();
      if (!trimmed) return null;
      setBusyAssistant(true);
      setError(null);
      try {
        const res = await sendAssistantMessage({
          text: trimmed,
          language: selectedLang,
          languageLocked,
          inputMode,
          sessionId,
          targetJobId: selectedJobId ?? undefined,
        });
        if (!languageLocked && res.replyLanguage !== selectedLang) {
          setSelectedLang(res.replyLanguage);
        }
        setTurns((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            inputMode,
            rawTranscript: trimmed,
            detectedLang: res.detectedLanguage,
            assistantReply: res.replyText,
            createdAt: new Date().toISOString(),
          },
        ]);
        if (res.confirmedBooking) {
          setSelectedJobId(res.confirmedBooking.id);
          const refreshed = await getCollectorJobs();
          setAvailableJobs(refreshed.availableJobs);
          setAssignedJobs(refreshed.assignedJobs);
        } else if (res.intent === 'collector_reject' && availableJobs.length > 1) {
          const idx = availableJobs.findIndex((j) => j.id === selectedJobId);
          const nextJob = availableJobs[(idx + 1) % availableJobs.length];
          if (nextJob) setSelectedJobId(nextJob.id);
        }
        return res;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Voice command failed');
        return null;
      } finally {
        setBusyAssistant(false);
      }
    },
    [availableJobs, languageLocked, selectedJobId, selectedLang, sessionId],
  );

  const voice = useVoiceAssistant({
    lang: selectedLang,
    onFinalTranscript: async (transcript) => {
      const res = await submitCollectorUtterance(transcript, 'VOICE');
      if (res) voice.speak(res.replyText, res.replyLanguage);
    },
  });

  async function handleTextSubmit(event: FormEvent) {
    event.preventDefault();
    const msg = textInput.trim();
    if (!msg) return;
    setTextInput('');
    const res = await submitCollectorUtterance(msg, 'TEXT');
    if (res && !voice.ttsMuted) voice.speak(res.replyText, res.replyLanguage);
  }

  async function handleResetChat() {
    voice.stopSpeech();
    await clearAssistantSession();
    setTurns([]);
  }

  async function handleAccept(jobId: string) {
    setBusyJobId(jobId);
    setError(null);
    try {
      await acceptCollectorJob(jobId);
      setSelectedJobId(jobId);
      await loadJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not accept pickup');
    } finally {
      setBusyJobId(null);
    }
  }

  async function handleAdvance(jobId: string, nextStatus: CollectorProgressStatus) {
    setBusyJobId(jobId);
    setError(null);
    try {
      await updateCollectorJobStatus(jobId, nextStatus);
      await loadJobs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update status');
    } finally {
      setBusyJobId(null);
    }
  }

  const allJobs = [...assignedJobs, ...availableJobs];
  const selectedJob = allJobs.find((j) => j.id === selectedJobId) ?? null;

  const micHint =
    voice.micState === 'listening'
      ? 'Listening…'
      : voice.micState === 'speaking'
        ? 'Tap to mute'
        : voice.micState === 'processing'
          ? 'Thinking…'
          : `Tap to speak (${LANG_LOCALES[selectedLang]})`;

  const name = firstName(user.collectorProfile?.fullName, 'Collector');

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-10 border-b border-slate-200/80 bg-white/90 backdrop-blur-sm">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-sky-700 text-xs font-bold text-white">
              B
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-slate-900">Hi, {name}</span>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600">
                {user.collectorProfile?.vehicleNumber}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <LanguageSelector
              selected={selectedLang}
              accentClass="bg-sky-700"
              onSelect={(code) => {
                setSelectedLang(code);
                setLanguageLocked(true);
              }}
            />
            <button
              type="button"
              onClick={() => void loadJobs()}
              className="rounded-full px-3 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-50"
            >
              Refresh
            </button>
            <button
              type="button"
              onClick={() => void onLogout()}
              className="rounded-full px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 p-4 md:py-6">
        {/* Clean Voice Bar */}
        <section className="overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-xs">
          <div className="grid items-center gap-4 md:grid-cols-12">
            <div className="flex flex-col items-center bg-gradient-to-b from-sky-50/70 to-white px-5 py-6 text-center md:col-span-4">
              <button
                type="button"
                onClick={voice.toggleMic}
                aria-label={micHint}
                className={`flex h-16 w-16 items-center justify-center rounded-full text-white shadow-md transition active:scale-95 ${
                  voice.micState === 'listening'
                    ? 'animate-pulse bg-rose-600 ring-8 ring-rose-100'
                    : voice.micState === 'speaking'
                      ? 'bg-indigo-600 ring-8 ring-indigo-100'
                      : voice.micState === 'processing'
                        ? 'bg-amber-500'
                        : 'bg-sky-700 hover:bg-sky-800 ring-8 ring-sky-50'
                }`}
              >
                <MicIcon state={voice.micState} />
              </button>
              <p className="mt-3 text-xs font-semibold text-slate-800">{micHint}</p>
              {voice.interimTranscript && (
                <p className="mt-1 rounded-full bg-slate-100 px-3 py-0.5 text-xs text-slate-700">
                  “{voice.interimTranscript}”
                </p>
              )}
              <div className="mt-2 flex items-center gap-3 text-xs text-slate-500">
                <button
                  type="button"
                  onClick={() => voice.setTtsMuted(!voice.ttsMuted)}
                  className="hover:text-slate-800"
                >
                  {voice.ttsMuted ? 'Sound off' : 'Sound on'}
                </button>
                {turns.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleResetChat()}
                    className="hover:text-slate-800"
                  >
                    Clear chat
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-col justify-between space-y-3 p-4 md:col-span-8">
              <div className="flex flex-wrap gap-1.5">
                {COLLECTOR_VOICE_EXAMPLES[selectedLang].map((ex) => (
                  <button
                    key={ex.text}
                    type="button"
                    disabled={busyAssistant}
                    onClick={async () => {
                      const res = await submitCollectorUtterance(ex.text, 'TEXT');
                      if (res && !voice.ttsMuted) voice.speak(res.replyText, res.replyLanguage);
                    }}
                    className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-700 transition hover:border-sky-600 hover:bg-sky-50 disabled:opacity-50"
                  >
                    {ex.label}
                  </button>
                ))}
              </div>

              {turns.length > 0 && (
                <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-2xl bg-slate-50 p-3 text-xs">
                  {turns.map((turn) => (
                    <div key={turn.id} className="space-y-1">
                      <div className="flex justify-end">
                        <span className="max-w-[82%] rounded-2xl rounded-br-sm bg-sky-700 px-3 py-1.5 text-white">
                          {turn.rawTranscript}
                        </span>
                      </div>
                      <div className="flex justify-start">
                        <span className="max-w-[85%] rounded-2xl rounded-bl-sm bg-white px-3 py-1.5 text-slate-800 ring-1 ring-slate-200/70">
                          {turn.assistantReply}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={(e) => void handleTextSubmit(e)} className="flex gap-2">
                <input
                  type="text"
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder="Type a command…"
                  className="flex-1 rounded-full bg-slate-100 px-4 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-sky-600/30 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busyAssistant || !textInput.trim()}
                  className="rounded-full bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
                >
                  Send
                </button>
              </form>
            </div>
          </div>

          {(voice.voiceError || error) && (
            <div className="border-t border-amber-100 bg-amber-50 px-5 py-2 text-xs text-amber-900">
              {voice.voiceError ?? error}
            </div>
          )}
        </section>

        {selectedJob && (
          <section className="rounded-3xl border border-sky-200 bg-sky-50/70 p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="text-sm font-bold text-slate-900">
                  {selectedJob.address.flatOrHouse}, {selectedJob.address.wardOrArea}
                </span>
                <StatusPill status={selectedJob.status} />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    voice.speak(
                      `${firstName(selectedJob.residentName, 'Resident')}, ${selectedJob.address.flatOrHouse}, ${selectedJob.address.streetLine}, ${selectedJob.address.wardOrArea}. ${formatBags(selectedJob)}. ${selectedJob.slotLabel}.`,
                      selectedLang,
                    )
                  }
                  className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-sky-800 ring-1 ring-sky-200 hover:bg-sky-100"
                >
                  Read aloud
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedJobId(null)}
                  className="rounded-full px-2.5 py-1 text-xs text-slate-500 hover:bg-white"
                >
                  Close
                </button>
              </div>
            </div>
            <p className="mt-2 text-xs text-slate-700">
              {firstName(selectedJob.residentName, 'Resident')} · {selectedJob.address.streetLine} ({selectedJob.address.pincode}) · {formatBags(selectedJob)} · {selectedJob.scheduledDate} {selectedJob.slotLabel}
            </p>
            {selectedJob.notes && (
              <p className="mt-1 text-xs text-slate-500">Note: {selectedJob.notes}</p>
            )}
          </section>
        )}

        <div className="grid gap-6 md:grid-cols-2">
          <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">New Requests</h2>
              <span className="text-xs text-slate-400">{availableJobs.length}</span>
            </div>

            {loading ? (
              <p className="mt-4 text-xs text-slate-400">Loading…</p>
            ) : availableJobs.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">No open requests right now.</p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {availableJobs.map((job) => (
                  <article key={job.id} className="rounded-2xl bg-slate-50 p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {job.address.wardOrArea} · {formatBags(job)}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {job.address.flatOrHouse}, {job.address.streetLine} · {job.slotLabel}
                        </p>
                      </div>
                      <StatusPill status={job.status} />
                    </div>
                    <div className="mt-3 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedJobId(job.id)}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        Details
                      </button>
                      <button
                        type="button"
                        disabled={busyJobId === job.id}
                        onClick={() => void handleAccept(job.id)}
                        className="rounded-xl bg-sky-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-800 disabled:opacity-50"
                      >
                        {busyJobId === job.id ? 'Accepting…' : 'Accept'}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-3xl border border-slate-200/80 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900">My Route</h2>
              <span className="text-xs text-slate-400">{assignedJobs.length}</span>
            </div>

            {loading ? (
              <p className="mt-4 text-xs text-slate-400">Loading…</p>
            ) : assignedJobs.length === 0 ? (
              <p className="mt-4 text-xs text-slate-500">Accept a request or say “Accept”.</p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {assignedJobs.map((job) => {
                  const action = nextCollectorAction(job.status);
                  return (
                    <article key={job.id} className="rounded-2xl bg-slate-50 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            {firstName(job.residentName, 'Resident')} · {formatBags(job)}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {job.address.flatOrHouse}, {job.address.wardOrArea} · {job.slotLabel}
                          </p>
                        </div>
                        <StatusPill status={job.status} />
                      </div>
                      <div className="mt-3 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedJobId(job.id)}
                          className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          Details
                        </button>
                        {action && (
                          <button
                            type="button"
                            disabled={busyJobId === job.id}
                            onClick={() => void handleAdvance(job.id, action.nextStatus)}
                            className="rounded-xl bg-teal-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                          >
                            {busyJobId === job.id ? 'Updating…' : action.label}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </main>

      <DemoNoticeFooter />
    </div>
  );
}
