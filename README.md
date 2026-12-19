# Hachtava (הכתבה)

A lightweight, completely stateless web app for practicing English spelling & Hebrew translation dictation tests (*הכתבה*).

## How it works

1. **Create a list** — Open the page, paste or type your English words/phrases alongside their Hebrew translations (e.g. `beautiful - יפה`, or paste two columns straight from Google Sheets/Excel).
2. **Share a single link** — The entire word list and optional test title are compressed (`deflate-raw` + base64url) directly into the `?d=...` URL query parameter. No backend, accounts, or database required.
3. **Practice by ear** — Opening the shared link launches Practice Mode with every word hidden:
   - **Play** hears the English word/phrase without seeing it.
   - **Slow** plays at `0.75×` speed (pitch-preserved for human audio).
   - **Show** reveals both the English spelling and Hebrew translation together.
   - **Shuffle**, **Reveal all / Hide all**, and per-word checkmarks help track progress while writing on paper.

## Pronunciation audio

- **Human recordings first:** Batches lookups against [Wiktionary](https://en.wiktionary.org/) & [Wikimedia Commons](https://commons.wikimedia.org/) (CORS-enabled MP3 transcodes for universal compatibility across iOS Safari, Android, and desktop), with a **US / UK** accent preference.
- **Automatic fallback:** Multi-word phrases, unrecorded words, or offline usage automatically fall back to the browser's built-in **Web Speech API**.

## Local development & tests

No build step is required—serve the repository root with any static file server:

```bash
python3 -m http.server 8000
```

Run the codec & parser unit tests (Node.js 18+):

```bash
node --test tests/codec.test.mjs
```
