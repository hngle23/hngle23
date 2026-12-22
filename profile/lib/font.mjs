import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import subsetFont from 'subset-font';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const FONT_DIR = path.join(ROOT, 'node_modules', '@fontsource', 'jetbrains-mono', 'files');

let regularFontBuf = null;
let boldFontBuf = null;

async function loadFonts() {
  if (!regularFontBuf) {
    regularFontBuf = await fs.readFile(path.join(FONT_DIR, 'jetbrains-mono-latin-400-normal.woff2'));
  }
  if (!boldFontBuf) {
    boldFontBuf = await fs.readFile(path.join(FONT_DIR, 'jetbrains-mono-latin-700-normal.woff2'));
  }
}

function uniqueChars(text) {
  const chars = new Set();
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (code >= 0x20 && code <= 0x7e) {
      chars.add(ch);
    } else if (code >= 0xa0) {
      chars.add(ch);
    }
  }
  chars.add(' ');
  return Array.from(chars).sort().join('');
}

/**
 * Extracts all visible text characters from an SVG markup string,
 * and subsets JetBrains Mono Regular (400) and Bold (700) to only those letters.
 */
export async function buildEmbeddedFontCss(svgBody, { includeBold = true, extraChars = '' } = {}) {
  await loadFonts();

  // Pull text inside <text> and <tspan> elements
  const stripped = svgBody
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");

  const chars = uniqueChars(`${stripped}${extraChars}`);
  const rules = [];

  const regularSubset = await subsetFont(regularFontBuf, chars, { targetFormat: 'woff2' });
  rules.push(
    `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:400;src:url(data:font/woff2;base64,${regularSubset.toString('base64')}) format('woff2');}`
  );

  if (includeBold) {
    const boldSubset = await subsetFont(boldFontBuf, chars, { targetFormat: 'woff2' });
    rules.push(
      `@font-face{font-family:'JetBrains Mono';font-style:normal;font-weight:700;src:url(data:font/woff2;base64,${boldSubset.toString('base64')}) format('woff2');}`
    );
  }

  return rules.join('\n');
}
