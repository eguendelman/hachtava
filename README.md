# Hachtava (הכתבה)

A lightweight, completely stateless web app for practicing English spelling & Hebrew translation dictation tests (*הכתבה*).

**Live app:** https://eguendelman.github.io/hachtava/

## How it works

1. **Create a list** — Open the page, paste or type your English words/phrases alongside their Hebrew translations (e.g. `beautiful - יפה`, or paste two columns straight from Google Sheets/Excel).
2. **Share a single link** — Everything (title + word list) is carried directly in the URL—no backend, accounts, or database required.
3. **Practice by ear** — Opening the shared link launches Practice Mode with every word hidden:
   - **Play** speaks the English word/phrase without showing it.
   - **Slow** plays at `0.75×` speed (pitch-preserved for human audio).
   - **Show** reveals both the English spelling and Hebrew translation together.
   - **Shuffle**, **Reveal all / Hide all**, and per-word checkmarks help track progress while writing on paper.

---

## URL & Payload Syntax

Hachtava reads the word list from the URL query string or hash fragment and accepts **either regular JSON or base64-encoded payloads**.

### Supported URL Parameters

| Parameter | Where | Description |
| :--- | :--- | :--- |
| `?d=<payload>` | Query string | Primary parameter (accepts encoded tokens **or** URL-encoded regular JSON). |
| `?json=<json>` | Query string | Alias intended for readable URL-encoded regular JSON payloads. |
| `#d=<payload>` / `#json=<json>` / `#<payload>` | URL hash | Hash fragment equivalents (never sent to any server). |
| `?title=<text>` / `?t=<text>` | Query string | Optional fallback title when the JSON payload omits a title (e.g., shorthand array payloads). |

### 1. Regular JSON Payload

Pass any of the JSON shapes below (URL-encoded) in `?json=...` or `?d=...`:

#### Standard object (recommended for hand-written / script-generated links)

```json
{
  "title": "Unit 4 — Vocabulary Practice",
  "words": [
    { "en": "beautiful", "he": "יפה" },
    { "en": "because", "he": "בגלל / כי" },
    { "en": "look forward to", "he": "לצפות ל" },
    { "en": "tomorrow", "he": "" }
  ]
}
```

- `title` *(optional, string)* — Test title shown at the top of Practice Mode (alias: `t`).
- `words` *(required, array)* — List of entries (alias: `w`). Each entry can be:
  - An object: `{ "en": "apple", "he": "תפוח" }` (key aliases: `english`/`word` for `en`, `hebrew`/`translation` for `he`; Hebrew is optional)
  - A 2-element tuple: `["apple", "תפוח"]`
  - A plain string (English spelling only): `"apple"`

#### Compact object (used internally by the List Builder)

```json
{
  "v": 1,
  "t": "Unit 4",
  "w": [
    ["beautiful", "יפה"],
    ["because", "בגלל / כי"]
  ]
}
```

#### Shorthand top-level array

If you don't need a wrapper object, you can pass a JSON array directly (and optionally add `&title=...`):

```json
[
  { "en": "beautiful", "he": "יפה" },
  { "en": "because", "he": "בגלל / כי" }
]
```

Or as tuples / strings:

```json
[["beautiful", "יפה"], ["because", "בגלל / כי"]]
```

```json
["beautiful", "because", "tomorrow"]
```

**Example regular JSON URL:**

```text
https://eguendelman.github.io/hachtava/?json=%7B%22title%22%3A%22Unit%204%22%2C%22words%22%3A%5B%7B%22en%22%3A%22beautiful%22%2C%22he%22%3A%22%D7%99%D7%A4%D7%94%22%7D%2C%7B%22en%22%3A%22friend%22%2C%22he%22%3A%22%D7%97%D7%91%D7%A8%22%7D%5D%7D
```

**Generating a regular JSON URL in JavaScript:**

```js
const payload = {
  title: 'Unit 4',
  words: [
    { en: 'beautiful', he: 'יפה' },
    { en: 'look forward to', he: 'לצפות ל' }
  ]
};
const url = `https://eguendelman.github.io/hachtava/?json=${encodeURIComponent(JSON.stringify(payload))}`;
```

### 2. Base64 & Compressed Encoded Payloads

To keep shared links short and prevent the student from casually reading the words in the URL bar, the built-in List Builder encodes the compact JSON payload into `?d=<token>`:

| Format | Prefix | Encoding |
| :--- | :--- | :--- |
| Compressed *(default for most lists)* | `z.` | `deflate-raw` compressed UTF-8 JSON, then base64url (no `=` padding) |
| Uncompressed base64url | `u.` | Raw UTF-8 JSON, then base64url (no `=` padding) |
| Plain base64 / base64url | *(none)* | Standard base64 or base64url of any valid UTF-8 JSON payload above |

**Generating a plain base64 URL (e.g., from Node.js or CLI):**

```bash
PAYLOAD='{"title":"Unit 4","words":[["beautiful","יפה"],["friend","חבר"]]}'
B64=$(printf '%s' "$PAYLOAD" | base64 -w0 | tr '+/' '-_' | tr -d '=')
echo "https://eguendelman.github.io/hachtava/?d=$B64"
```

---

## Pronunciation Audio

- **Human recordings first:** Batches lookups against [Wiktionary](https://en.wiktionary.org/) & [Wikimedia Commons](https://commons.wikimedia.org/) (CORS-enabled MP3 transcodes for universal compatibility across iOS Safari, Android, and desktop), with a **US / UK** accent preference.
- **Automatic fallback:** Multi-word phrases, unrecorded words, or offline usage automatically fall back to the browser's built-in **Web Speech API**.

## Local Development & Tests

No build step is required—serve the repository root with any static file server:

```bash
python3 -m http.server 8000
```

Run the codec & parser unit tests (Node.js 18+):

```bash
node --test tests/codec.test.mjs
```
