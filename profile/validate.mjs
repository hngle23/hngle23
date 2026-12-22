import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CARDS_DIR = path.join(__dirname, 'cards');
const README_PATH = path.join(ROOT, 'README.md');

function checkXmlBalance(svg, filename) {
  const errors = [];
  if (!svg.trimStart().startsWith('<svg ')) {
    errors.push('Does not start with <svg');
  }
  if (!svg.trimEnd().endsWith('</svg>')) {
    errors.push('Does not end with </svg>');
  }

  // Strip <style>...</style> content before checking tag stack
  const withoutStyle = svg.replace(/<style>[\s\S]*?<\/style>/g, '<style></style>');
  const tagRegex = /<\/?([a-zA-Z][\w:-]*)(?:\s[^<>]*?)?\/?>/g;
  const stack = [];
  let m;
  while ((m = tagRegex.exec(withoutStyle)) !== null) {
    const full = m[0];
    const name = m[1];
    if (full.endsWith('/>')) continue;
    if (full.startsWith('</')) {
      const top = stack.pop();
      if (top !== name) {
        errors.push(`Mismatched closing tag </${name}> (expected </${top || 'none'}>)`);
        break;
      }
    } else {
      stack.push(name);
    }
  }
  if (stack.length > 0) {
    errors.push(`Unclosed tags: ${stack.join(', ')}`);
  }
  return errors.map((e) => `${filename}: ${e}`);
}

async function main() {
  const files = (await fs.readdir(CARDS_DIR)).filter((f) => f.endsWith('.svg')).sort();
  if (files.length === 0) {
    throw new Error('No SVG files found in profile/cards/. Run `npm run render` first.');
  }

  const failures = [];
  let totalBytes = 0;

  for (const file of files) {
    const fullPath = path.join(CARDS_DIR, file);
    const content = await fs.readFile(fullPath, 'utf8');
    totalBytes += Buffer.byteLength(content, 'utf8');

    // 1. XML balance
    failures.push(...checkXmlBalance(content, file));

    // 2. GitHub safety rules
    if (/<script[\s>]/i.test(content)) failures.push(`${file}: contains <script>`);
    if (/\son[a-z]+\s*=/i.test(content)) failures.push(`${file}: contains inline event handler`);
    if (/:hover\b/i.test(content)) failures.push(`${file}: contains :hover selector`);

    const withoutXmlns = content.replace(/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, '');
    if (/https?:\/\//i.test(withoutXmlns)) {
      failures.push(`${file}: contains external URL reference`);
    }
    if (/<image[\s>]/i.test(content)) {
      failures.push(`${file}: contains <image> element`);
    }

    // 3. Required features
    if (!content.includes('data:font/woff2;base64,')) {
      failures.push(`${file}: missing embedded base64 WOFF2 JetBrains Mono font`);
    }
    if (!content.includes('@keyframes')) {
      failures.push(`${file}: missing CSS @keyframes`);
    }
    if (!content.includes('prefers-reduced-motion')) {
      failures.push(`${file}: missing prefers-reduced-motion rule`);
    }
    if (!content.includes('viewBox="')) {
      failures.push(`${file}: missing viewBox attribute`);
    }

    // 4. Verify librsvg/sharp can parse & rasterize the SVG without XML errors
    try {
      const meta = await sharp(Buffer.from(content)).metadata();
      if (!meta.width || !meta.height) {
        failures.push(`${file}: sharp returned empty dimensions`);
      }
    } catch (err) {
      failures.push(`${file}: SVG parse/render failed (${err.message})`);
    }
  }

  // 5. Validate README.md links and picture tags
  const readme = await fs.readFile(README_PATH, 'utf8');
  if (!readme.includes('<picture>') || !readme.includes('prefers-color-scheme: dark')) {
    failures.push('README.md: missing <picture> or prefers-color-scheme media queries');
  }
  const srcMatches = [...readme.matchAll(/(?:src|srcset)="\.\/(profile\/cards\/[^"]+)"/g)];
  for (const match of srcMatches) {
    const rel = match[1];
    try {
      await fs.access(path.join(ROOT, rel));
    } catch {
      failures.push(`README.md: references missing file ${rel}`);
    }
  }
  const imgTags = [...readme.matchAll(/<img\b[^>]*>/g)];
  for (const tag of imgTags) {
    if (!/\balt="[^"]+"/i.test(tag[0])) {
      failures.push(`README.md: <img> missing non-empty alt text: ${tag[0]}`);
    }
  }

  if (failures.length > 0) {
    console.error('Validation FAILED:');
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }

  console.log(
    `Validated ${files.length} SVG cards (${(totalBytes / 1024).toFixed(1)} KB total) + README.md — ALL CHECKS PASSED.`
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
