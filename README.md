# BinG Voice Prototype

BinG is a voice-first household waste-pickup coordinator for Bengaluru. Residents book an evening pickup by speaking in English, Hindi, Kannada or mixed speech. Collectors accept stops by voice. Nobody fills a form.

Built for Scaler Build for Bharat, Round 2 (voice-first prototype for India).

**Live demo:** https://<username>.github.io/bing-voice-prototype/

## What it does

- **Book:** say what you need, e.g. "Book an 8 PM pickup for one wet and one dry bag". BinG reads it back and asks you to confirm.
- **Confirm, change or cancel** by voice. A correction changes only the field you name.
- **Van status:** ask "Did the garbage van already pass my street?" and BinG offers an evening pickup. The mic reopens for your answer.
- **Language:** detected from each sentence (EN / हिं / ಕನ್). Replies come back in the same language. There is no language selector.
- **Collector mode:** hears a new stop read aloud in Kannada and says "Thagothini" to accept.
- **Resilience:** a street-noise simulator, a noise reply, and a one-tap rescue bar (7 PM / 8 PM / 9 PM / Retry Voice) after two failed attempts.
- **Fallbacks:** every voice path also works through the demo chips and the typed-input box.

## How it works

One file, `index.html`. Vanilla HTML, CSS and JavaScript. No libraries, no backend, no network calls.

- A rule-based parser (no LLM) extracts time, bag counts and intent.
- `state` is the single source of truth. `renderCard()` draws the status card from it.
- Reply text lives in one `STRINGS` object (en, hi, kn).
- Speech uses the browser's Web Speech API (recognition and synthesis).

## Run locally

```bash
python3 -m http.server 8000
```

Open http://localhost:8000 in Chrome or Edge and allow the microphone.

## Demo script (90 seconds)

1. Tap chip 1. Show the amber "Awaiting confirmation" card. Say "confirm". The card turns green with Ramesh and 8 PM.
2. Tap the mic and say "Did the garbage van already pass my street?" Answer "yes" when the mic reopens.
3. Turn on "Simulate Street Noise". Say anything and show the calm repeat request. Say anything again to show the rescue bar. Tap "8 PM".
4. Turn noise off. Tap chip 2 (Hinglish) to show the Hindi reply and the language pill change.
5. Switch to Collector. Listen to the stop read aloud. Say "Thagothini". Show the green "Accepted" card.

## Known limits

- Chrome and Edge only. Firefox has no speech recognition.
- A Kannada voice may be missing on some devices. The reply text is always shown, and BinG falls back to a Hindi or English voice.
- All data is mocked. There is no real UPI payment, no real batching and no real collectors.
- Romanized Kannada keyword coverage is limited.

## License

MIT
