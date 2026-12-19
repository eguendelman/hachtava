/**
 * Stateless URL codec and word-list parser for Hachtava (הכתבה).
 *
 * Payload format (JSON):
 *   { v: 1, t?: string, w: Array<[english: string, hebrew: string]> }
 *
 * Encoded token formats:
 *   - "z.<base64url>" : deflate-raw compressed UTF-8 JSON
 *   - "u.<base64url>" : raw UTF-8 JSON (used when smaller or CompressionStream unavailable)
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(str) {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function pipeBytes(bytes, stream) {
  const writer = stream.writable.getWriter();
  writer.write(bytes);
  writer.close();
  const reader = stream.readable.getReader();
  const chunks = [];
  let totalLen = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    totalLen += value.length;
  }
  const result = new Uint8Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

export async function encodeWordList({ title = '', words = [] }) {
  const cleanedWords = words
    .map((item) => [String(item.en || '').trim(), String(item.he || '').trim()])
    .filter(([en]) => en.length > 0);

  const payload = { v: 1, w: cleanedWords };
  const trimmedTitle = String(title || '').trim();
  if (trimmedTitle) {
    payload.t = trimmedTitle;
  }

  const rawBytes = textEncoder.encode(JSON.stringify(payload));
  const uncompressed = `u.${bytesToBase64Url(rawBytes)}`;

  if (typeof CompressionStream === 'function') {
    try {
      const compressedBytes = await pipeBytes(rawBytes, new CompressionStream('deflate-raw'));
      const compressed = `z.${bytesToBase64Url(compressedBytes)}`;
      return compressed.length < uncompressed.length ? compressed : uncompressed;
    } catch {
      return uncompressed;
    }
  }

  return uncompressed;
}

export async function decodeWordList(token) {
  if (!token || typeof token !== 'string') {
    throw new Error('Missing list data in link.');
  }

  const trimmed = token.trim();
  let jsonText;

  if (trimmed.startsWith('z.')) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('This browser cannot decompress the link. Please try a newer browser.');
    }
    const compressedBytes = base64UrlToBytes(trimmed.slice(2));
    const rawBytes = await pipeBytes(compressedBytes, new DecompressionStream('deflate-raw'));
    jsonText = textDecoder.decode(rawBytes);
  } else if (trimmed.startsWith('u.')) {
    const rawBytes = base64UrlToBytes(trimmed.slice(2));
    jsonText = textDecoder.decode(rawBytes);
  } else {
    throw new Error('Unrecognized list format in link.');
  }

  const parsed = JSON.parse(jsonText);
  if (!parsed || !Array.isArray(parsed.w)) {
    throw new Error('Invalid word list payload.');
  }

  const words = parsed.w
    .filter((entry) => Array.isArray(entry) && typeof entry[0] === 'string' && entry[0].trim().length > 0)
    .map((entry) => ({
      en: entry[0].trim(),
      he: typeof entry[1] === 'string' ? entry[1].trim() : ''
    }));

  if (words.length === 0) {
    throw new Error('The shared link contains no words.');
  }

  return {
    title: typeof parsed.t === 'string' ? parsed.t.trim() : '',
    words
  };
}

const HAS_HEBREW = /[\u0590-\u05FF]/;
const HAS_LATIN = /[A-Za-z]/;

function normalizePair(left, right) {
  const a = left.trim();
  const b = right.trim();
  if (!a && !b) return null;
  if (!b) return { en: a, he: '' };

  // Handle RTL copy-paste where Hebrew ended up on the left and English on the right.
  if (HAS_HEBREW.test(a) && !HAS_LATIN.test(a) && HAS_LATIN.test(b) && !HAS_HEBREW.test(b)) {
    return { en: b, he: a };
  }
  return { en: a, he: b };
}

/**
 * Parses pasted text into an array of { en, he } word pairs.
 * Supports tabs (Google Sheets/Excel), " - ", " = ", ":", ",", or direct English+Hebrew adjacency.
 */
export function parseWordListText(rawText) {
  if (!rawText || typeof rawText !== 'string') return [];

  const lines = rawText.split(/\r?\n/);
  const result = [];

  for (const originalLine of lines) {
    // Strip leading numbering or bullet characters (e.g. "1. ", "2) ", "• ", "- ")
    const line = originalLine.trim().replace(/^(?:\d+[.)]\s+|[-•*]\s+)/, '').trim();
    if (!line) continue;

    let pair = null;

    // 1. Tab-separated (spreadsheets / tables)
    if (line.includes('\t')) {
      const idx = line.indexOf('\t');
      pair = normalizePair(line.slice(0, idx), line.slice(idx + 1).replace(/\t+/g, ' '));
    }
    // 2. Spaced dash / en-dash / em-dash or equals or pipe or colon
    else if (/\s+[-–—=|:]\s+/.test(line)) {
      const match = line.match(/\s+[-–—=|:]\s+/);
      const idx = match.index;
      pair = normalizePair(line.slice(0, idx), line.slice(idx + match[0].length));
    }
    // 3. Unspaced "=" or "|" or ":" or "–" / "—"
    else if (/[=|–—:]/.test(line)) {
      const match = line.match(/[=|–—:]/);
      const idx = match.index;
      pair = normalizePair(line.slice(0, idx), line.slice(idx + 1));
    }
    // 4. Comma separator (only split on first comma)
    else if (line.includes(',')) {
      const idx = line.indexOf(',');
      pair = normalizePair(line.slice(0, idx), line.slice(idx + 1));
    }
    // 5. Space-separated English + Hebrew boundary (e.g. "look forward to לצפות ל")
    else if (HAS_LATIN.test(line) && HAS_HEBREW.test(line)) {
      const firstHebrew = line.search(HAS_HEBREW);
      const firstLatin = line.search(HAS_LATIN);
      if (firstLatin < firstHebrew) {
        pair = normalizePair(line.slice(0, firstHebrew), line.slice(firstHebrew));
      } else {
        pair = normalizePair(line.slice(0, firstLatin), line.slice(firstLatin));
      }
    }
    // 6. English-only line (spelling without translation)
    else {
      pair = { en: line, he: '' };
    }

    if (pair && pair.en) {
      result.push(pair);
    }
  }

  return result;
}

export function formatWordListText(words) {
  return words
    .filter((w) => w && (w.en || w.he))
    .map((w) => (w.he ? `${w.en} - ${w.he}` : w.en))
    .join('\n');
}
