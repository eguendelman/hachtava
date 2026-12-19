import test from 'node:test';
import assert from 'node:assert/strict';

import {
  decodeWordList,
  encodeWordList,
  formatWordListText,
  parseWordListText
} from '../js/codec.js';

test('encodes and decodes Hebrew + English word lists including phrases', async () => {
  const input = {
    title: 'הכתבה שבועית — Unit 4',
    words: [
      { en: 'beautiful', he: 'יפה' },
      { en: 'because', he: 'בגלל / כי' },
      { en: 'look forward to', he: 'לצפות ל' },
      { en: 'ice-cream', he: 'גלידה' },
      { en: 'tomorrow', he: '' }
    ]
  };

  const token = await encodeWordList(input);
  assert.match(token, /^[zu]\.[A-Za-z0-9_-]+$/);

  const decoded = await decodeWordList(token);
  assert.deepEqual(decoded, input);
});

test('compresses larger 30-word list cleanly into a short URL token', async () => {
  const words = Array.from({ length: 30 }, (_, i) => ({
    en: `vocabulary word ${i + 1}`,
    he: `תרגום בעברית מספר ${i + 1}`
  }));

  const token = await encodeWordList({ title: 'Grade 6 Test', words });
  assert.ok(token.startsWith('z.'), 'expected compressed z. prefix for larger list');
  assert.ok(token.length < 700, `expected compact token, got ${token.length} chars`);

  const decoded = await decodeWordList(token);
  assert.equal(decoded.title, 'Grade 6 Test');
  assert.equal(decoded.words.length, 30);
  assert.deepEqual(decoded.words[0], words[0]);
  assert.deepEqual(decoded.words[29], words[29]);
});

test('rejects malformed or empty tokens clearly', async () => {
  await assert.rejects(() => decodeWordList(''), /Missing list data/);
  await assert.rejects(() => decodeWordList('x.invalid'), /Unrecognized list format/);
  await assert.rejects(() => decodeWordList('u.not-valid-base64!!!'));
});

test('parses bulk pasted text in multiple common parent formats', () => {
  const pasted = `
    1. beautiful - יפה
    2) because = בגלל / כי
    look forward to, לצפות ל
    ice-cream\tגלידה
    different שונה
    חבר - friend
    standalone
  `;

  const parsed = parseWordListText(pasted);
  assert.deepEqual(parsed, [
    { en: 'beautiful', he: 'יפה' },
    { en: 'because', he: 'בגלל / כי' },
    { en: 'look forward to', he: 'לצפות ל' },
    { en: 'ice-cream', he: 'גלידה' },
    { en: 'different', he: 'שונה' },
    { en: 'friend', he: 'חבר' },
    { en: 'standalone', he: '' }
  ]);

  const formatted = formatWordListText(parsed.slice(0, 2));
  assert.equal(formatted, 'beautiful - יפה\nbecause - בגלל / כי');
});
