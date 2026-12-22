import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildEmbeddedFontCss } from './lib/font.mjs';
import { renderIconSvg } from './lib/icons.mjs';
import { buildPixelNameMatrix } from './lib/pixel-font.mjs';
import { processPortraitGrid } from './lib/portrait.mjs';
import { buildSampleGithubData, computeStreakMetrics } from './lib/sample-data.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DATA_PATH = path.join(__dirname, 'data', 'github.json');
const CARDS_DIR = path.join(__dirname, 'cards');
const README_PATH = path.join(ROOT, 'README.md');

const DEFAULT_COLORS = {
  light: {
    card: '#F5FAFE',
    surface: '#EAF3FA',
    badgeBg: '#DFEEFA',
    border: '#CBE0F0',
    text: '#0B1B2E',
    secondary: '#4E6D8A',
    squares: ['#E3EFF8', '#B5DDF7', '#5AB7F2', '#1278DC', '#073B8C'],
    portraitShades: ['#EDF6FD', '#C2E3F8', '#86C9F5', '#3EA4EB', '#1278DC', '#094A9E', '#041F52'],
    languagePalette: ['#073B8C', '#1278DC', '#4AB1F2', '#9BD3F7', '#6B8AA6']
  },
  dark: {
    card: '#08111B',
    surface: '#0E1B2A',
    badgeBg: '#13273D',
    border: '#1B334B',
    text: '#F2F8FD',
    secondary: '#8AA8C4',
    squares: ['#122234', '#0C3C6E', '#1068BD', '#2BA8F7', '#AEE6FF'],
    portraitShades: ['#F0F9FF', '#B6E7FF', '#68CCFF', '#229BF0', '#0F62B3', '#09396E', '#051C3A'],
    languagePalette: ['#AEE6FF', '#2BA8F7', '#1068BD', '#0D4580', '#6A8CAE']
  }
};

const LANG_COLORS = {
  TypeScript: '#3178C6',
  JavaScript: '#E6B800',
  Python: '#3572A5',
  PHP: '#4F5D95',
  Go: '#00ADD8',
  Rust: '#DEA584',
  GLSL: '#5686A5',
  CSS: '#663399',
  HTML: '#E34C26',
  C: '#555555',
  'C++': '#F34B7D',
  Java: '#B07219',
  Ruby: '#701516',
  Shell: '#89E051',
  Swift: '#F05138',
  Kotlin: '#A97BFF'
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function shortHash(text) {
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 7);
}

function formatNumber(n) {
  return Number(n || 0).toLocaleString('en-US');
}

function formatShortDate(iso, includeYear = false) {
  if (!iso) return '-';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return includeYear ? `${MONTHS[m - 1]} ${d}, ${y}` : `${MONTHS[m - 1]} ${d}`;
}

function formatDateRange(startIso, endIso) {
  if (!startIso || !endIso) return 'No active streak';
  if (startIso === endIso) return formatShortDate(startIso, true);
  const sy = startIso.slice(0, 4);
  const ey = endIso.slice(0, 4);
  if (sy === ey) {
    return `${formatShortDate(startIso)} - ${formatShortDate(endIso, true)}`;
  }
  return `${formatShortDate(startIso, true)} - ${formatShortDate(endIso, true)}`;
}

function truncateText(text, maxChars) {
  const s = String(text ?? '');
  if (s.length <= maxChars) return s;
  return `${s.slice(0, Math.max(0, maxChars - 3)).trimEnd()}...`;
}

function wrapLines(text, maxCharsPerLine, maxLines = 2) {
  const words = String(text ?? '').trim().split(/\s+/);
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  // Handle overflow on the last line
  const joinedCount = lines.join(' ').split(/\s+/).length;
  if (joinedCount < words.length && lines.length === maxLines) {
    const remaining = `${lines[maxLines - 1]} ${words.slice(joinedCount).join(' ')}`;
    lines[maxLines - 1] = truncateText(remaining, maxCharsPerLine);
  } else if (lines[lines.length - 1]?.length > maxCharsPerLine) {
    lines[lines.length - 1] = truncateText(lines[lines.length - 1], maxCharsPerLine);
  }

  return lines;
}

function hashSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function getTheme(config, mode) {
  const base = DEFAULT_COLORS[mode];
  const custom = config.colors?.[mode] || {};
  const squares = custom.squares?.length === 5 ? custom.squares : base.squares;
  const portraitShades = custom.portraitShades?.length === 7 ? custom.portraitShades : base.portraitShades;
  const languagePalette =
    custom.languagePalette?.length === 5
      ? custom.languagePalette
      : [squares[4], squares[3], squares[2], squares[1], custom.secondary || base.secondary];
  return {
    mode,
    card: custom.card || base.card,
    border: custom.border || base.border,
    text: custom.text || base.text,
    secondary: custom.secondary || base.secondary,
    squares,
    portraitShades,
    languagePalette,
    accent: squares[3],
    accentPeak: squares[4],
    surface: custom.surface || base.surface,
    badgeBg: custom.badgeBg || base.badgeBg
  };
}

function sampleBadgeSvg(xRight, y, theme) {
  const w = 104;
  const h = 22;
  const x = xRight - w;
  return [
    `<g class="sample-badge">`,
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="5" fill="${theme.badgeBg}" stroke="${theme.border}" stroke-width="1"/>`,
    `<rect x="${x + 9}" y="${y + 7.5}" width="7" height="7" rx="1.5" fill="${theme.accent}"/>`,
    `<text x="${x + 22}" y="${y + 14.5}" class="mono" font-size="10.5" fill="${theme.secondary}">Sample data</text>`,
    `</g>`
  ].join('');
}

async function wrapSvg({ width, height, title, css, body, includeBold = true }) {
  const fontCss = await buildEmbeddedFontCss(body, { includeBold });
  const reducedMotionCss = `@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }`;
  const baseCss = [
    fontCss,
    `.mono { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; }`,
    `.bold { font-weight: 700; }`,
    css,
    reducedMotionCss
  ].join('\n');

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">`,
    `<title>${esc(title)}</title>`,
    `<style>`,
    baseCss,
    `</style>`,
    body,
    `</svg>`
  ].join('\n');
}

function cardFrame(width, height, theme) {
  return `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="16" fill="${theme.card}" stroke="${theme.border}" stroke-width="1"/>`;
}

// ============================================================================
// CARD 1: HEADER (1280 x 420)
// ============================================================================
async function renderHeaderCard(config, portrait, theme) {
  const W = 1280;
  const H = 420;
  const duration = 13;

  // Left: 40x40 portrait grid of rounded squares
  const pSize = 7;
  const pGap = 1.5;
  const pStep = pSize + pGap; // 8.5 -> 40*8.5 - 1.5 = 338.5
  const pOriginX = 41;
  const pOriginY = 41;
  const portraitRects = [];

  for (let r = 0; r < portrait.height; r++) {
    for (let c = 0; c < portrait.width; c++) {
      const shadeIdx = portrait.grid[r][c];
      const fill = shadeIdx < 0 ? theme.squares[0] : theme.portraitShades[shadeIdx];
      const wave = Math.min(19, Math.floor(((r + c) / (portrait.width + portrait.height - 2)) * 19));
      const x = (pOriginX + c * pStep).toFixed(1);
      const y = (pOriginY + r * pStep).toFixed(1);
      portraitRects.push(
        `<rect x="${x}" y="${y}" width="${pSize}" height="${pSize}" rx="1.6" fill="${fill}" class="pw pw${wave}"/>`
      );
    }
  }

  // Right: 5x7 pixel name on 49x11 contribution square grid
  const gridCols = 49;
  const gridRows = 11;
  const sq = 13;
  const gap = 3;
  const step = sq + gap; // 16 -> 49*16 - 3 = 781
  const gOriginX = 432;
  const gOriginY = 82;

  const { matrix, colOffset, nameEndCol, nameWidth } = buildPixelNameMatrix(
    config.headerName,
    gridCols,
    gridRows
  );

  const seedBase = hashSeed(`${config.username}|${config.headerName}`);
  const bgCells = [];
  const nameCells = [];
  const nameClipRects = [];

  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const x = gOriginX + c * step;
      const y = gOriginY + r * step;
      const randVal = ((seedBase + r * 73 + c * 137 + r * c * 31) >>> 0) % 100;
      const randLvl = randVal < 46 ? 0 : randVal < 72 ? 1 : randVal < 90 ? 2 : 3;

      if (matrix[r][c]) {
        const colIdx = Math.max(0, c - colOffset);
        const colBucket = Math.min(23, Math.floor((colIdx / Math.max(1, nameWidth - 1)) * 23));
        nameCells.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.8" fill="${theme.squares[4]}" class="nc nc${colBucket}"/>`
        );
        nameClipRects.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.8"/>`
        );
      } else {
        // Resting state is clean subtle empty square so the name stands out;
        // during initial random phase, cells with randLvl > 0 flash as a live contribution graph
        const cls = randLvl > 0 ? `bgc bgl${randLvl}` : 'bgc bgl0';
        const wave = Math.min(11, Math.floor(((r + c) / (gridCols + gridRows - 2)) * 11));
        bgCells.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.8" fill="${theme.squares[0]}" class="${cls} bgw${wave}"/>`
        );
      }
    }
  }

  // Portrait wave delays (0s..1.15s)
  const pwRules = Array.from({ length: 20 }, (_, i) => {
    const d = (i * 0.055).toFixed(3);
    return `.pw${i}{animation-delay:${d}s;}`;
  }).join('');

  // Background grid wave delays (0s..0.55s)
  const bgwRules = Array.from({ length: 12 }, (_, i) => {
    const d = (i * 0.045).toFixed(3);
    return `.bgw${i}{animation-delay:${d}s;}`;
  }).join('');

  // Name column light-up delays (left-to-right sweep across columns)
  const ncRules = Array.from({ length: 24 }, (_, i) => {
    const d = (i * 0.042).toFixed(3);
    return `.nc${i}{animation-delay:${d}s;}`;
  }).join('');

  const sheenColor = theme.mode === 'light' ? '#FFFFFF' : '#FFFFFF';
  const roleLines = wrapLines(config.role, 66, 2);
  const roleY = roleLines.length === 1 ? 318 : 304;

  const roleSvg = roleLines
    .map(
      (line, i) =>
        `<text x="432" y="${roleY + i * 26}" class="mono bold meta-line m1" font-size="19" fill="${theme.text}">${esc(line)}</text>`
    )
    .join('');

  const locY = roleLines.length === 1 ? 356 : 362;

  // Mini legend squares top-right of the pixel grid
  const legendSquares = theme.squares
    .map(
      (col, idx) =>
        `<rect x="${1126 + idx * 14}" y="44" width="10" height="10" rx="2" fill="${col}"/>`
    )
    .join('');

  const clipId = `name-clip-${theme.mode}`;
  const sheenGradId = `sheen-grad-${theme.mode}`;
  const gridRightX = gOriginX + gridCols * step;

  const css = `
    .pw { transform-box: fill-box; transform-origin: center; animation: portraitPop ${duration}s cubic-bezier(.22,1,.36,1) infinite both; }
    ${pwRules}
    @keyframes portraitPop {
      0%, 1% { opacity: 0; transform: scale(0.25); }
      6%, 85% { opacity: 1; transform: scale(1); }
      91%, 100% { opacity: 0; transform: scale(0.35); }
    }

    .bgc { transform-box: fill-box; transform-origin: center; }
    .bgl0 { animation: bgEmpty ${duration}s ease infinite both; }
    .bgl1 { animation: bgRand1 ${duration}s ease infinite both; }
    .bgl2 { animation: bgRand2 ${duration}s ease infinite both; }
    .bgl3 { animation: bgRand3 ${duration}s ease infinite both; }
    ${bgwRules}
    @keyframes bgEmpty {
      0% { opacity: 0; transform: scale(0.3); }
      4%, 87% { opacity: 1; transform: scale(1); }
      93%, 100% { opacity: 0; transform: scale(0.4); }
    }
    @keyframes bgRand1 {
      0% { opacity: 0; transform: scale(0.3); fill: ${theme.squares[1]}; }
      4%, 13% { opacity: 1; transform: scale(1); fill: ${theme.squares[1]}; }
      20%, 87% { opacity: 1; transform: scale(1); fill: ${theme.squares[0]}; }
      93%, 100% { opacity: 0; transform: scale(0.4); fill: ${theme.squares[0]}; }
    }
    @keyframes bgRand2 {
      0% { opacity: 0; transform: scale(0.3); fill: ${theme.squares[2]}; }
      4%, 13% { opacity: 1; transform: scale(1); fill: ${theme.squares[2]}; }
      20%, 87% { opacity: 1; transform: scale(1); fill: ${theme.squares[0]}; }
      93%, 100% { opacity: 0; transform: scale(0.4); fill: ${theme.squares[0]}; }
    }
    @keyframes bgRand3 {
      0% { opacity: 0; transform: scale(0.3); fill: ${theme.squares[3]}; }
      4%, 13% { opacity: 1; transform: scale(1); fill: ${theme.squares[3]}; }
      20%, 87% { opacity: 1; transform: scale(1); fill: ${theme.squares[0]}; }
      93%, 100% { opacity: 0; transform: scale(0.4); fill: ${theme.squares[0]}; }
    }

    .nc { transform-box: fill-box; transform-origin: center; animation: nameLight ${duration}s cubic-bezier(.22,1,.36,1) infinite both; }
    ${ncRules}
    @keyframes nameLight {
      0% { opacity: 0; transform: scale(0.35); fill: ${theme.squares[1]}; }
      4%, 11% { opacity: 1; transform: scale(1); fill: ${theme.squares[2]}; }
      15% { opacity: 1; transform: scale(1.16); fill: ${theme.squares[4]}; }
      19%, 86% { opacity: 1; transform: scale(1); fill: ${theme.squares[4]}; }
      92%, 100% { opacity: 0; transform: scale(0.35); fill: ${theme.squares[0]}; }
    }

    .sheen { opacity: 0; animation: lightSweep ${duration}s ease-in-out infinite; }
    @keyframes lightSweep {
      0%, 26% { opacity: 0; transform: translateX(-220px); }
      30% { opacity: 0.72; }
      40% { opacity: 0.72; }
      44% { opacity: 0; transform: translateX(${gridRightX - gOriginX + 180}px); }
      45%, 64% { opacity: 0; transform: translateX(-220px); }
      68% { opacity: 0.45; }
      78% { opacity: 0; transform: translateX(${gridRightX - gOriginX + 180}px); }
      100% { opacity: 0; transform: translateX(${gridRightX - gOriginX + 180}px); }
    }

    .meta-line { animation: metaIn ${duration}s ease-out infinite both; }
    .m1 { animation-delay: 0.65s; }
    .m2 { animation-delay: 0.9s; }
    @keyframes metaIn {
      0%, 8% { opacity: 0; transform: translateY(8px); }
      16%, 86% { opacity: 1; transform: translateY(0); }
      92%, 100% { opacity: 0; transform: translateY(4px); }
    }
  `;

  const body = [
    `<defs>`,
    `<clipPath id="${clipId}">${nameClipRects.join('')}</clipPath>`,
    `<linearGradient id="${sheenGradId}" x1="0%" y1="0%" x2="100%" y2="25%">`,
    `<stop offset="0%" stop-color="${sheenColor}" stop-opacity="0"/>`,
    `<stop offset="45%" stop-color="${sheenColor}" stop-opacity="0.78"/>`,
    `<stop offset="55%" stop-color="${sheenColor}" stop-opacity="0.9"/>`,
    `<stop offset="100%" stop-color="${sheenColor}" stop-opacity="0"/>`,
    `</linearGradient>`,
    `</defs>`,
    cardFrame(W, H, theme),
    // Portrait outer frame
    `<rect x="30" y="30" width="361" height="360" rx="12" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
    `<g>${portraitRects.join('')}</g>`,
    // Top bar above pixel grid
    `<rect x="432" y="45" width="9" height="9" rx="2" fill="${theme.accent}"/>`,
    `<text x="449" y="53.5" class="mono bold" font-size="12" fill="${theme.secondary}">@${esc(config.username)}</text>`,
    `<text x="1090" y="53" class="mono" font-size="10.5" fill="${theme.secondary}">Less</text>`,
    legendSquares,
    `<text x="1200" y="53" class="mono" font-size="10.5" fill="${theme.secondary}">More</text>`,
    // Contribution name grid frame
    `<rect x="422" y="72" width="802" height="193" rx="10" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
    `<g>${bgCells.join('')}</g>`,
    `<g>${nameCells.join('')}</g>`,
    `<g clip-path="url(#${clipId})">`,
    `<rect x="${gOriginX}" y="${gOriginY - 12}" width="170" height="${gridRows * step + 24}" fill="url(#${sheenGradId})" class="sheen"/>`,
    `</g>`,
    // Role & location
    roleSvg,
    `<g class="meta-line m2">`,
    // Minimal square location pin icon
    `<rect x="432" y="${locY - 12}" width="12" height="12" rx="2.5" fill="none" stroke="${theme.accent}" stroke-width="1.6"/>`,
    `<rect x="436" y="${locY - 8}" width="4" height="4" rx="0.8" fill="${theme.accent}"/>`,
    `<text x="452" y="${locY - 1}" class="mono" font-size="14" fill="${theme.secondary}">${esc(config.location)}</text>`,
    `</g>`
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: `${config.headerName} - ${config.role} (${config.location})`,
    css,
    body
  });
}

// ============================================================================
// CARD 2: ABOUT - git log --graph (1280 x dynamic)
// ============================================================================
async function renderAboutCard(config, theme) {
  const W = 1280;
  const commits = (config.about || []).slice(0, 6);
  const rowH = 50;
  const startY = 104;
  const H = Math.max(260, startY + commits.length * rowH + 22);
  const duration = 12;

  const lineX = 56;
  const firstNodeY = startY;
  const lastNodeY = startY + Math.max(0, commits.length - 1) * rowH;
  const lineLen = Math.max(1, lastNodeY - firstNodeY);

  const rowsSvg = [];
  const delayRules = [];

  commits.forEach((item, idx) => {
    const y = startY + idx * rowH;
    const hash = shortHash(`${item.message}|${item.date}|${idx}`);
    const isHead = idx === 0;
    const msgMaxChars = isHead ? 60 : 78;
    const msg = truncateText(item.message, msgMaxChars);
    const delay = (0.2 + idx * 0.34).toFixed(2);
    delayRules.push(`.cm${idx}{animation-delay:${delay}s;}`);

    const nodeSvg = isHead
      ? `<rect x="${lineX - 7}" y="${y - 7}" width="14" height="14" rx="3" fill="${theme.accentPeak}" stroke="${theme.card}" stroke-width="2"/>`
      : `<rect x="${lineX - 6}" y="${y - 6}" width="12" height="12" rx="2.5" fill="${theme.squares[Math.max(1, 3 - idx)]}" stroke="${theme.card}" stroke-width="2"/>`;

    const refBadge = isHead
      ? [
          `<rect x="158" y="${y - 12}" width="116" height="22" rx="5" fill="${theme.badgeBg}" stroke="${theme.accent}" stroke-width="1"/>`,
          `<text x="216" y="${y + 3}" text-anchor="middle" class="mono bold" font-size="11.5" fill="${theme.accentPeak}">(HEAD -&gt; main)</text>`
        ].join('')
      : '';

    const msgX = isHead ? 288 : 158;

    rowsSvg.push(
      `<g class="commit-row cm${idx}">`,
      nodeSvg,
      `<text x="84" y="${y + 4.5}" class="mono bold" font-size="13.5" fill="${theme.accent}">${hash}</text>`,
      refBadge,
      `<text x="${msgX}" y="${y + 4.5}" class="mono" font-size="14" fill="${theme.text}">${esc(msg)}</text>`,
      `<text x="${W - 40}" y="${y + 4.5}" text-anchor="end" class="mono" font-size="12.5" fill="${theme.secondary}">${esc(item.date)}</text>`,
      `</g>`
    );
  });

  const css = `
    .branch-line {
      stroke-dasharray: ${lineLen};
      stroke-dashoffset: 0;
      animation: drawBranch ${duration}s ease-out infinite both;
    }
    @keyframes drawBranch {
      0%, 2% { stroke-dashoffset: ${lineLen}; opacity: 0.4; }
      18%, 85% { stroke-dashoffset: 0; opacity: 1; }
      92%, 100% { stroke-dashoffset: ${lineLen}; opacity: 0; }
    }
    .commit-row {
      animation: commitIn ${duration}s cubic-bezier(.22,1,.36,1) infinite both;
    }
    ${delayRules.join('')}
    @keyframes commitIn {
      0%, 2% { opacity: 0; transform: translateX(-10px); }
      8%, 85% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; transform: translateX(6px); }
    }
  `;

  const body = [
    cardFrame(W, H, theme),
    // Top terminal header bar (top-only rounded corners so bottom edge sits flush with divider)
    `<path d="M16 1 H${W - 16} A15 15 0 0 1 ${W - 1} 16 V53 H1 V16 A15 15 0 0 1 16 1 Z" fill="${theme.surface}"/>`,
    `<line x1="1" y1="53" x2="${W - 1}" y2="53" stroke="${theme.border}" stroke-width="1"/>`,
    `<rect x="34" y="22" width="10" height="10" rx="2" fill="${theme.accent}"/>`,
    `<text x="54" y="31.5" class="mono bold" font-size="13.5" fill="${theme.text}">$ git log --graph --oneline --decorate</text>`,
    // Three square dots on top-right
    `<rect x="${W - 86}" y="22" width="10" height="10" rx="2" fill="${theme.squares[1]}"/>`,
    `<rect x="${W - 68}" y="22" width="10" height="10" rx="2" fill="${theme.squares[2]}"/>`,
    `<rect x="${W - 50}" y="22" width="10" height="10" rx="2" fill="${theme.squares[3]}"/>`,
    // Branch line
    commits.length > 1
      ? `<line x1="${lineX}" y1="${firstNodeY}" x2="${lineX}" y2="${lastNodeY}" stroke="${theme.accent}" stroke-width="3" stroke-linecap="square" class="branch-line"/>`
      : '',
    rowsSvg.join('\n')
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: 'About - git log graph',
    css,
    body
  });
}

// ============================================================================
// CARD 3: STACK (1280 x dynamic, 8 square tiles per row)
// ============================================================================
async function renderStackCard(config, theme) {
  const W = 1280;
  const tools = (config.stack || []).slice(0, 16);
  const cols = 8;
  const rows = Math.max(1, Math.ceil(tools.length / cols));
  const tile = 136;
  const gap = 16;
  const gridW = cols * tile + (cols - 1) * gap; // 1200
  const startX = (W - gridW) / 2; // 40
  const startY = 74;
  const H = startY + rows * tile + (rows - 1) * gap + 34;
  const duration = 12;

  const tilesSvg = [];
  const delayRules = [];

  tools.forEach((tool, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = startX + c * (tile + gap);
    const y = startY + r * (tile + gap);
    const delay = (idx * 0.085).toFixed(3);
    delayRules.push(`.st${idx}{animation-delay:${delay}s;}`);

    const iconSize = 40;
    const iconX = x + (tile - iconSize) / 2;
    const iconY = y + 32;
    const accentPip = theme.squares[1 + (idx % 4)];

    tilesSvg.push(
      `<g class="stack-tile st${idx}">`,
      `<rect x="${x}" y="${y}" width="${tile}" height="${tile}" rx="12" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
      `<rect x="${x + tile - 16}" y="${y + 10}" width="6" height="6" rx="1.5" fill="${accentPip}"/>`,
      renderIconSvg(tool.icon, { x: iconX, y: iconY, size: iconSize, color: theme.text }),
      `<text x="${x + tile / 2}" y="${y + 106}" text-anchor="middle" class="mono bold" font-size="13" fill="${theme.text}">${esc(truncateText(tool.name, 12))}</text>`,
      `</g>`
    );
  });

  const css = `
    .stack-tile {
      transform-box: fill-box;
      transform-origin: center;
      animation: tileFlip ${duration}s cubic-bezier(.22,1,.36,1) infinite both;
    }
    ${delayRules.join('')}
    @keyframes tileFlip {
      0%, 1% { opacity: 0; transform: scaleX(0.05) scaleY(0.92); }
      7%, 85% { opacity: 1; transform: scaleX(1) scaleY(1); }
      91%, 100% { opacity: 0; transform: scaleX(0.05) scaleY(0.92); }
    }
  `;

  const body = [
    cardFrame(W, H, theme),
    `<rect x="40" y="30" width="10" height="10" rx="2" fill="${theme.accent}"/>`,
    `<text x="60" y="39.5" class="mono bold" font-size="14" fill="${theme.text}">TECH STACK</text>`,
    `<text x="${W - 40}" y="39.5" text-anchor="end" class="mono" font-size="12" fill="${theme.secondary}">${String(tools.length).padStart(2, '0')} TOOLS</text>`,
    tilesSvg.join('\n')
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: `Tech Stack - ${tools.map((t) => t.name).join(', ')}`,
    css,
    body
  });
}

// ============================================================================
// CARD 4: STATS (Half width: 630 x 340)
// ============================================================================
async function renderStatsCard(data, theme) {
  const W = 630;
  const H = 340;
  const duration = 12;

  const metrics = [
    { key: 'commits', label: 'Commits', value: data.stats.commits },
    { key: 'prs', label: 'PRs', value: data.stats.prs },
    { key: 'issues', label: 'Issues', value: data.stats.issues },
    { key: 'stars', label: 'Stars', value: data.stats.stars },
    { key: 'repos', label: 'Repos', value: data.stats.repos }
  ];

  const maxVal = Math.max(100, ...metrics.map((m) => m.value));
  const maxLevels = 10;
  const sq = 16;
  const sqGap = 4;
  const towerW = sq * 2 + sqGap; // 36px (2 squares per tier)
  const levelStep = 18;
  const baseY = 278;
  const colSpacing = 112;
  const startCenterX = 91;

  const towersSvg = [];
  const delayRules = [];

  metrics.forEach((m, colIdx) => {
    const cx = startCenterX + colIdx * colSpacing;
    const tx = cx - towerW / 2;

    const blocks =
      m.value <= 0
        ? 0
        : Math.max(
            1,
            Math.min(
              maxLevels,
              Math.round((Math.log10(m.value + 1) / Math.log10(maxVal * 1.15 + 1)) * maxLevels)
            )
          );

    // Subtle base pad squares at ground level so every tower sits on a crisp baseline
    towersSvg.push(
      `<rect x="${tx - 4}" y="${baseY + 2}" width="${towerW + 8}" height="3" rx="1.5" fill="${theme.border}"/>`
    );

    // Stacked dropping blocks
    for (let lv = 0; lv < blocks; lv++) {
      const y = baseY - (lv + 1) * levelStep;
      const shadeIdx = Math.min(4, 1 + Math.floor((lv / Math.max(1, maxLevels - 1)) * 3.5));
      const delay = (colIdx * 0.16 + lv * 0.085).toFixed(3);
      const cls = `b_${colIdx}_${lv}`;
      delayRules.push(`.${cls}{animation-delay:${delay}s;}`);

      towersSvg.push(
        `<g class="drop-block ${cls}">`,
        `<rect x="${tx}" y="${y}" width="${sq}" height="${sq}" rx="3" fill="${theme.squares[shadeIdx]}"/>`,
        `<rect x="${tx + sq + sqGap}" y="${y}" width="${sq}" height="${sq}" rx="3" fill="${theme.squares[shadeIdx]}"/>`,
        `</g>`
      );
    }

    // Value floating on top of the tower
    const topY = baseY - blocks * levelStep - 12;
    const numDelay = (colIdx * 0.16 + blocks * 0.085 + 0.12).toFixed(3);
    delayRules.push(`.num_${colIdx}{animation-delay:${numDelay}s;}`);

    towersSvg.push(
      `<text x="${cx}" y="${topY}" text-anchor="middle" class="mono bold tower-num num_${colIdx}" font-size="16" fill="${theme.text}">${esc(formatNumber(m.value))}</text>`,
      `<text x="${cx}" y="${baseY + 24}" text-anchor="middle" class="mono" font-size="12.5" fill="${theme.secondary}">${esc(m.label)}</text>`
    );
  });

  const css = `
    .drop-block {
      animation: blockDrop ${duration}s cubic-bezier(.22,1,.36,1) infinite both;
    }
    @keyframes blockDrop {
      0%, 1% { opacity: 0; transform: translateY(-28px); }
      7%, 85% { opacity: 1; transform: translateY(0); }
      92%, 100% { opacity: 0; transform: translateY(10px); }
    }
    .tower-num {
      animation: numPop ${duration}s ease-out infinite both;
    }
    @keyframes numPop {
      0%, 2% { opacity: 0; transform: translateY(-8px); }
      7%, 85% { opacity: 1; transform: translateY(0); }
      92%, 100% { opacity: 0; transform: translateY(4px); }
    }
    ${delayRules.join('')}
  `;

  const body = [
    cardFrame(W, H, theme),
    `<rect x="30" y="28" width="10" height="10" rx="2" fill="${theme.accent}"/>`,
    `<text x="48" y="37.5" class="mono bold" font-size="14" fill="${theme.text}">GITHUB STATS</text>`,
    `<text x="164" y="37.5" class="mono" font-size="11.5" fill="${theme.secondary}">(log scale)</text>`,
    data.isSample ? sampleBadgeSvg(W - 28, 22, theme) : `<text x="${W - 28}" y="37.5" text-anchor="end" class="mono" font-size="11.5" fill="${theme.secondary}">${esc(formatNumber(data.stats.followers))} followers</text>`,
    `<line x1="30" y1="56" x2="${W - 30}" y2="56" stroke="${theme.border}" stroke-width="1"/>`,
    towersSvg.join('\n')
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: `GitHub Stats - Commits ${data.stats.commits}, PRs ${data.stats.prs}, Issues ${data.stats.issues}, Stars ${data.stats.stars}, Repos ${data.stats.repos}`,
    css,
    body
  });
}

// ============================================================================
// CARD 5: LANGUAGES (Half width: 630 x 340, 10x10 grid = 100 squares)
// ============================================================================
function distribute100Squares(rawLanguages) {
  const valid = (rawLanguages || []).filter((l) => (l.percentage || l.size || 0) > 0);
  if (valid.length === 0) {
    return [{ name: 'No data', pct: 100 }];
  }

  const top = valid.slice(0, 4).map((l) => ({ name: l.name, val: l.size || l.percentage }));
  const rest = valid.slice(4);
  if (rest.length === 1) {
    top.push({ name: rest[0].name, val: rest[0].size || rest[0].percentage });
  } else if (rest.length > 1) {
    top.push({
      name: 'Other',
      val: rest.reduce((sum, l) => sum + (l.size || l.percentage), 0)
    });
  }

  const total = top.reduce((s, x) => s + x.val, 0);
  const exact = top.map((item) => {
    const raw = (item.val / total) * 100;
    return { name: item.name, floor: Math.floor(raw), frac: raw - Math.floor(raw) };
  });

  let remaining = 100 - exact.reduce((s, x) => s + x.floor, 0);
  const byFrac = [...exact].sort((a, b) => b.frac - a.frac);
  for (let i = 0; i < remaining; i++) {
    byFrac[i % byFrac.length].floor += 1;
  }

  // Ensure every listed language has at least 1% if count <= 100
  const result = exact.map((x) => ({ name: x.name, pct: x.floor })).filter((x) => x.pct > 0);
  return result;
}

async function renderLanguagesCard(data, theme) {
  const W = 630;
  const H = 340;
  const duration = 12;

  const palette = theme.languagePalette;

  const langs = distribute100Squares(data.languages);
  const cellColors = [];
  langs.forEach((lang, idx) => {
    const color = palette[idx % palette.length];
    for (let k = 0; k < lang.pct; k++) {
      cellColors.push(color);
    }
  });
  while (cellColors.length < 100) cellColors.push(theme.squares[0]);

  const sq = 18;
  const gap = 4;
  const step = sq + gap; // 22 -> 216x216
  const gx = 36;
  const gy = 84;

  const gridSvg = [];
  const delayRules = [];

  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const x = gx + c * step;
    const y = gy + r * step;
    // Bucket 100 squares into 25 smooth ripple steps (0s..1.9s)
    const bucket = Math.floor(i / 4);
    gridSvg.push(
      `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="3.2" fill="${theme.squares[0]}" opacity="0.4"/>`,
      `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="3.2" fill="${cellColors[i]}" class="lsq lb${bucket}"/>`
    );
  }

  for (let b = 0; b < 25; b++) {
    delayRules.push(`.lb${b}{animation-delay:${(b * 0.075).toFixed(3)}s;}`);
  }

  // Legend on the right
  const legX = 286;
  const legStartY = 104;
  const legStep = 40;
  const legendSvg = [];

  langs.forEach((lang, idx) => {
    const y = legStartY + idx * legStep;
    const color = palette[idx % palette.length];
    const delay = (0.3 + idx * 0.25).toFixed(2);
    delayRules.push(`.lg${idx}{animation-delay:${delay}s;}`);

    legendSvg.push(
      `<g class="leg-row lg${idx}">`,
      `<rect x="${legX}" y="${y - 12}" width="14" height="14" rx="3" fill="${color}"/>`,
      `<text x="${legX + 24}" y="${y}" class="mono bold" font-size="14" fill="${theme.text}">${esc(truncateText(lang.name, 15))}</text>`,
      `<text x="${W - 36}" y="${y}" text-anchor="end" class="mono bold" font-size="14" fill="${theme.secondary}">${lang.pct}%</text>`,
      `<rect x="${legX}" y="${y + 9}" width="${W - 36 - legX}" height="4" rx="2" fill="${theme.squares[0]}"/>`,
      `<rect x="${legX}" y="${y + 9}" width="${Math.max(4, Math.round(((W - 36 - legX) * lang.pct) / 100))}" height="4" rx="2" fill="${color}"/>`,
      `</g>`
    );
  });

  const css = `
    .lsq {
      transform-box: fill-box;
      transform-origin: center;
      animation: langPop ${duration}s cubic-bezier(.22,1,.36,1) infinite both;
    }
    @keyframes langPop {
      0%, 1% { opacity: 0; transform: scale(0.2); }
      6%, 85% { opacity: 1; transform: scale(1); }
      92%, 100% { opacity: 0; transform: scale(0.25); }
    }
    .leg-row {
      animation: legIn ${duration}s ease-out infinite both;
    }
    @keyframes legIn {
      0%, 2% { opacity: 0; transform: translateX(10px); }
      9%, 85% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; transform: translateX(6px); }
    }
    ${delayRules.join('')}
  `;

  const body = [
    cardFrame(W, H, theme),
    `<rect x="30" y="28" width="10" height="10" rx="2" fill="${theme.accent}"/>`,
    `<text x="48" y="37.5" class="mono bold" font-size="14" fill="${theme.text}">TOP LANGUAGES</text>`,
    `<text x="176" y="37.5" class="mono" font-size="11.5" fill="${theme.secondary}">1 sq = 1%</text>`,
    data.isSample ? sampleBadgeSvg(W - 28, 22, theme) : '',
    `<line x1="30" y1="56" x2="${W - 30}" y2="56" stroke="${theme.border}" stroke-width="1"/>`,
    gridSvg.join('\n'),
    legendSvg.join('\n')
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: `Top Languages - ${langs.map((l) => `${l.name} ${l.pct}%`).join(', ')}`,
    css,
    body
  });
}

// ============================================================================
// CARD 6: STREAK (Full width: 1280 x 316)
// ============================================================================
async function renderStreakCard(data, theme) {
  const W = 1280;
  const H = 316;
  const duration = 13.5;

  const metrics = computeStreakMetrics(data.calendar);
  const weeks = (data.calendar.weeks || []).slice(-53);
  const longestDates = metrics.longestStreak.dates;
  const longestIndexMap = new Map(longestDates.map((d, i) => [d, i]));

  const maxCount = Math.max(
    4,
    ...metrics.days.map((d) => d.contributionCount || 0)
  );

  const countToLevel = (count) => {
    if (!count || count <= 0) return 0;
    const ratio = count / maxCount;
    if (ratio <= 0.25) return 1;
    if (ratio <= 0.52) return 2;
    if (ratio <= 0.78) return 3;
    return 4;
  };

  const sq = 12;
  const gap = 3;
  const step = sq + gap; // 15 -> 53*15 - 3 = 792
  const gx = 68;
  const gy = 104;

  const baseRects = [];
  const streakRects = [];
  const monthLabels = [];
  const delayRules = [];

  let lastMonth = -1;
  weeks.forEach((week, wIdx) => {
    const x = gx + wIdx * step;
    const firstDay = week.contributionDays?.[0];
    if (firstDay) {
      const m = Number(firstDay.date.slice(5, 7)) - 1;
      if (m !== lastMonth && wIdx < weeks.length - 1) {
        monthLabels.push(
          `<text x="${x}" y="${gy - 14}" class="mono" font-size="11" fill="${theme.secondary}">${MONTHS[m]}</text>`
        );
        lastMonth = m;
      }
    }

    const waveBucket = Math.min(26, Math.floor(wIdx / 2));

    (week.contributionDays || []).forEach((day, dIdx) => {
      const row = typeof day.weekday === 'number' ? day.weekday : dIdx;
      const y = gy + row * step;
      const lvl = countToLevel(day.contributionCount);
      baseRects.push(
        `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.5" fill="${theme.squares[lvl]}" class="yr yr${waveBucket}"/>`
      );

      if (longestIndexMap.has(day.date)) {
        const sIdx = longestIndexMap.get(day.date);
        const sBucket = Math.min(31, sIdx);
        streakRects.push(
          `<rect x="${x - 1}" y="${y - 1}" width="${sq + 2}" height="${sq + 2}" rx="3" fill="${theme.accentPeak}" stroke="${theme.text}" stroke-width="1.4" class="stday sd${sBucket}"/>`
        );
      }
    });
  });

  // Year graph ripples across in ~1.6s
  for (let b = 0; b <= 26; b++) {
    delayRules.push(`.yr${b}{animation-delay:${(b * 0.055).toFixed(3)}s;}`);
  }
  // Then longest streak lights up one day at a time starting after graph finishes (~1.85s)
  const streakCount = Math.min(32, longestDates.length);
  const perDayStep = streakCount > 1 ? Math.min(0.095, 1.8 / streakCount) : 0.09;
  for (let s = 0; s < streakCount; s++) {
    delayRules.push(`.sd${s}{animation-delay:${(1.85 + s * perDayStep).toFixed(3)}s;}`);
  }

  // Right stat boxes
  const panelX = 892;
  const panelW = 352;
  const statPanels = [
    {
      title: 'TOTAL CONTRIBUTIONS',
      value: formatNumber(metrics.totalContributions),
      sub: formatDateRange(metrics.rangeStart, metrics.rangeEnd),
      highlight: false
    },
    {
      title: 'CURRENT STREAK',
      value: `${metrics.currentStreak.count} days`,
      sub: formatDateRange(metrics.currentStreak.startDate, metrics.currentStreak.endDate),
      highlight: false
    },
    {
      title: 'LONGEST STREAK',
      value: `${metrics.longestStreak.count} days`,
      sub: formatDateRange(metrics.longestStreak.startDate, metrics.longestStreak.endDate),
      highlight: true
    }
  ];

  const panelsSvg = statPanels
    .map((p, idx) => {
      const py = 74 + idx * 74;
      const borderCol = p.highlight ? theme.accent : theme.border;
      const valCol = p.highlight ? theme.accentPeak : theme.text;
      return [
        `<g class="stat-panel sp${idx}">`,
        `<rect x="${panelX}" y="${py}" width="${panelW}" height="64" rx="10" fill="${theme.surface}" stroke="${borderCol}" stroke-width="${p.highlight ? '1.5' : '1'}"/>`,
        p.highlight
          ? `<rect x="${panelX}" y="${py + 12}" width="4" height="40" rx="2" fill="${theme.accentPeak}"/>`
          : '',
        `<text x="${panelX + 18}" y="${py + 23}" class="mono bold" font-size="10.5" fill="${theme.secondary}">${esc(p.title)}</text>`,
        `<text x="${panelX + 18}" y="${py + 48}" class="mono bold" font-size="21" fill="${valCol}">${esc(p.value)}</text>`,
        `<text x="${panelX + panelW - 16}" y="${py + 46}" text-anchor="end" class="mono" font-size="11" fill="${theme.secondary}">${esc(p.sub)}</text>`,
        `</g>`
      ].join('');
    })
    .join('\n');

  const legendSquares = theme.squares
    .map(
      (col, idx) =>
        `<rect x="${108 + idx * 16}" y="232" width="12" height="12" rx="2.5" fill="${col}"/>`
    )
    .join('');

  const css = `
    .yr {
      transform-box: fill-box;
      transform-origin: center;
      animation: yearIn ${duration}s ease-out infinite both;
    }
    @keyframes yearIn {
      0%, 1% { opacity: 0; transform: scale(0.3); }
      5%, 86% { opacity: 1; transform: scale(1); }
      92%, 100% { opacity: 0; transform: scale(0.35); }
    }
    .stday {
      transform-box: fill-box;
      transform-origin: center;
      animation: streakDay ${duration}s cubic-bezier(.22,1,.36,1) infinite both;
    }
    @keyframes streakDay {
      0%, 1% { opacity: 0; transform: scale(0.3); }
      4% { opacity: 1; transform: scale(1.22); }
      7%, 85% { opacity: 1; transform: scale(1); }
      91%, 100% { opacity: 0; transform: scale(0.3); }
    }
    .stat-panel { animation: panelIn ${duration}s ease-out infinite both; }
    .sp0 { animation-delay: 0.45s; }
    .sp1 { animation-delay: 0.8s; }
    .sp2 { animation-delay: 1.5s; }
    @keyframes panelIn {
      0%, 2% { opacity: 0; transform: translateX(12px); }
      9%, 86% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; transform: translateX(6px); }
    }
    ${delayRules.join('')}
  `;

  const body = [
    cardFrame(W, H, theme),
    `<rect x="34" y="28" width="10" height="10" rx="2" fill="${theme.accent}"/>`,
    `<text x="52" y="37.5" class="mono bold" font-size="14" fill="${theme.text}">CONTRIBUTION STREAK</text>`,
    data.isSample ? sampleBadgeSvg(W - 34, 22, theme) : `<text x="${W - 34}" y="37.5" text-anchor="end" class="mono" font-size="11.5" fill="${theme.secondary}">Last 53 weeks</text>`,
    `<line x1="34" y1="56" x2="${W - 34}" y2="56" stroke="${theme.border}" stroke-width="1"/>`,
    // Day axis labels
    `<text x="34" y="${gy + step * 1 + 10}" class="mono" font-size="10.5" fill="${theme.secondary}">Mon</text>`,
    `<text x="34" y="${gy + step * 3 + 10}" class="mono" font-size="10.5" fill="${theme.secondary}">Wed</text>`,
    `<text x="34" y="${gy + step * 5 + 10}" class="mono" font-size="10.5" fill="${theme.secondary}">Fri</text>`,
    monthLabels.join('\n'),
    `<g>${baseRects.join('')}</g>`,
    `<g>${streakRects.join('')}</g>`,
    // Legend under graph
    `<text x="68" y="242" class="mono" font-size="11" fill="${theme.secondary}">Less</text>`,
    legendSquares,
    `<text x="194" y="242" class="mono" font-size="11" fill="${theme.secondary}">More</text>`,
    `<rect x="266" y="231" width="14" height="14" rx="3" fill="${theme.accentPeak}" stroke="${theme.text}" stroke-width="1.4"/>`,
    `<text x="288" y="242" class="mono" font-size="11" fill="${theme.secondary}">Longest streak (${metrics.longestStreak.count} days)</text>`,
    panelsSvg
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: `Contribution Streak - ${metrics.totalContributions} total, ${metrics.currentStreak.count} day current, ${metrics.longestStreak.count} day longest`,
    css,
    body
  });
}

// ============================================================================
// CARD 7A: PROJECTS HEADING CARD (Full width: 1280 x 84)
// ============================================================================
async function renderProjectsHeaderCard(config, theme) {
  const W = 1280;
  const H = 84;
  const duration = 11;
  const count = (config.projects || []).length;

  const decoSquares = Array.from({ length: 12 }, (_, i) => {
    const shade = theme.squares[i % 5];
    return `<rect x="${W - 36 - (12 - i) * 16}" y="35" width="12" height="12" rx="2.5" fill="${shade}" class="phsq ps${i}"/>`;
  }).join('');

  const delayRules = Array.from(
    { length: 12 },
    (_, i) => `.ps${i}{animation-delay:${(i * 0.07).toFixed(2)}s;}`
  ).join('');

  const css = `
    .phsq { transform-box: fill-box; transform-origin: center; animation: phPop ${duration}s ease-out infinite both; }
    ${delayRules}
    @keyframes phPop {
      0%, 2% { opacity: 0; transform: scale(0.2); }
      9%, 85% { opacity: 1; transform: scale(1); }
      92%, 100% { opacity: 0; transform: scale(0.25); }
    }
    .ph-title { animation: phText ${duration}s ease-out infinite both; }
    @keyframes phText {
      0%, 2% { opacity: 0; transform: translateX(-10px); }
      10%, 86% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; transform: translateX(4px); }
    }
  `;

  const body = [
    cardFrame(W, H, theme),
    `<g class="ph-title">`,
    `<rect x="36" y="34" width="14" height="14" rx="3" fill="${theme.accent}"/>`,
    `<text x="62" y="47" class="mono bold" font-size="18" fill="${theme.text}">SELECTED PROJECTS</text>`,
    `<text x="272" y="46.5" class="mono" font-size="13" fill="${theme.secondary}">// ${String(count).padStart(2, '0')} pinned repositories</text>`,
    `</g>`,
    decoSquares
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: 'Selected Projects',
    css,
    body
  });
}

// ============================================================================
// CARD 7B: PROJECT CARD (Half width: 630 x 226)
// ============================================================================
async function renderProjectCard(project, index, theme) {
  const W = 630;
  const H = 226;
  const duration = 11.5;

  const descLines = wrapLines(project.description, 54, 2);
  const tags = (project.tags || []).slice(0, 3);
  const langColor = LANG_COLORS[project.language] || theme.accent;

  // Decorative contribution pixel strip across the top of the card
  const seed = hashSeed(project.name);
  const stripCount = 26;
  const stripRects = Array.from({ length: stripCount }, (_, i) => {
    const lvl = ((seed + i * 29 + index * 17) >>> 0) % 5;
    const x = 30 + i * 22;
    return `<rect x="${x}" y="22" width="16" height="6" rx="2" fill="${theme.squares[lvl]}" class="pbar pb${i % 13}"/>`;
  }).join('');

  const stripDelays = Array.from(
    { length: 13 },
    (_, i) => `.pb${i}{animation-delay:${(i * 0.055).toFixed(3)}s;}`
  ).join('');

  // Right-aligned tag pills on the bottom row
  let tagCursorX = W - 30;
  const tagItems = [];
  for (let i = tags.length - 1; i >= 0; i--) {
    const label = truncateText(tags[i], 14);
    const pillW = Math.max(54, label.length * 7.8 + 20);
    tagCursorX -= pillW;
    tagItems.unshift(
      `<g class="ptag pt${i}">`,
      `<rect x="${tagCursorX}" y="170" width="${pillW}" height="24" rx="5" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
      `<text x="${tagCursorX + pillW / 2}" y="185.5" text-anchor="middle" class="mono" font-size="11.5" fill="${theme.secondary}">${esc(label)}</text>`,
      `</g>`
    );
    tagCursorX -= 8;
  }

  const descSvg = descLines
    .map(
      (line, idx) =>
        `<text x="30" y="${110 + idx * 24}" class="mono pbody" font-size="14" fill="${theme.secondary}">${esc(line)}</text>`
    )
    .join('\n');

  const css = `
    .pbar { transform-box: fill-box; transform-origin: center; animation: pBar ${duration}s ease-out infinite both; }
    ${stripDelays}
    @keyframes pBar {
      0%, 1% { opacity: 0; transform: scaleX(0.2); }
      7%, 85% { opacity: 1; transform: scaleX(1); }
      92%, 100% { opacity: 0; transform: scaleX(0.2); }
    }
    .phead { animation: pSlide ${duration}s ease-out infinite both; animation-delay: 0.25s; }
    .pbody { animation: pSlide ${duration}s ease-out infinite both; animation-delay: 0.45s; }
    .pfoot { animation: pSlide ${duration}s ease-out infinite both; animation-delay: 0.65s; }
    .ptag { animation: pSlide ${duration}s ease-out infinite both; }
    .pt0 { animation-delay: 0.72s; }
    .pt1 { animation-delay: 0.84s; }
    .pt2 { animation-delay: 0.96s; }
    @keyframes pSlide {
      0%, 2% { opacity: 0; transform: translateY(8px); }
      10%, 86% { opacity: 1; transform: translateY(0); }
      92%, 100% { opacity: 0; transform: translateY(4px); }
    }
  `;

  const body = [
    cardFrame(W, H, theme),
    stripRects,
    `<g class="phead">`,
    // Square repo icon
    `<rect x="30" y="54" width="22" height="22" rx="5" fill="${theme.badgeBg}" stroke="${theme.border}" stroke-width="1"/>`,
    `<rect x="36" y="60" width="10" height="10" rx="2" fill="${theme.accent}"/>`,
    `<text x="64" y="71" class="mono bold" font-size="19" fill="${theme.text}">${esc(truncateText(project.name, 28))}</text>`,
    // Crisp SVG external arrow in top-right square badge
    `<rect x="${W - 58}" y="52" width="28" height="28" rx="6" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
    `<path d="M${W - 49} 71 L${W - 39} 61 M${W - 47} 61 H${W - 39} V69" fill="none" stroke="${theme.accent}" stroke-width="1.9" stroke-linecap="square"/>`,
    `</g>`,
    descSvg,
    `<line x1="30" y1="154" x2="${W - 30}" y2="154" stroke="${theme.border}" stroke-width="1"/>`,
    `<g class="pfoot">`,
    `<rect x="30" y="176" width="11" height="11" rx="2.5" fill="${langColor}"/>`,
    `<text x="48" y="185.5" class="mono bold" font-size="12.5" fill="${theme.text}">${esc(project.language)}</text>`,
    `</g>`,
    tagItems.join('\n')
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: `${project.name} - ${project.description}`,
    css,
    body
  });
}

// ============================================================================
// CARD 8: LINK BUTTON CARD (304 x 102, 4 in a row at 23%)
// ============================================================================
async function renderLinkCard(link, index, theme) {
  const W = 304;
  const H = 102;
  const duration = 10.5;
  const baseDelay = index * 0.14;

  const statusSquares = [1, 2, 3, 4]
    .map((lvl, i) => {
      const x = W - 20 - (4 - i) * 10;
      return `<rect x="${x}" y="16" width="7" height="7" rx="1.6" fill="${theme.squares[lvl]}" class="lsq lk${i}"/>`;
    })
    .join('');

  const css = `
    .lbadge { transform-box: fill-box; transform-origin: center; animation: lPop ${duration}s cubic-bezier(.22,1,.36,1) infinite both; animation-delay: ${baseDelay.toFixed(2)}s; }
    .ltext { animation: lSlide ${duration}s ease-out infinite both; animation-delay: ${(baseDelay + 0.18).toFixed(2)}s; }
    .lsq { transform-box: fill-box; transform-origin: center; animation: lPop ${duration}s ease-out infinite both; }
    .lk0 { animation-delay: ${(baseDelay + 0.25).toFixed(2)}s; }
    .lk1 { animation-delay: ${(baseDelay + 0.35).toFixed(2)}s; }
    .lk2 { animation-delay: ${(baseDelay + 0.45).toFixed(2)}s; }
    .lk3 { animation-delay: ${(baseDelay + 0.55).toFixed(2)}s; }
    @keyframes lPop {
      0%, 2% { opacity: 0; transform: scale(0.35); }
      10%, 85% { opacity: 1; transform: scale(1); }
      92%, 100% { opacity: 0; transform: scale(0.35); }
    }
    @keyframes lSlide {
      0%, 2% { opacity: 0; transform: translateX(-8px); }
      11%, 85% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; transform: translateX(4px); }
    }
  `;

  const handleText = truncateText(link.handle || '', 26);
  const handleFontSize = handleText.length > 20 ? 10.5 : 12;

  const body = [
    cardFrame(W, H, theme),
    `<g class="lbadge">`,
    `<rect x="22" y="23" width="56" height="56" rx="12" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
    renderIconSvg(link.icon, { x: 37, y: 38, size: 26, color: theme.accent }),
    `</g>`,
    statusSquares,
    `<g class="ltext">`,
    `<text x="94" y="48" class="mono bold" font-size="16" fill="${theme.text}">${esc(link.label)}</text>`,
    `<text x="94" y="70" class="mono" font-size="${handleFontSize}" fill="${theme.secondary}">${esc(handleText)}</text>`,
    `</g>`
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: `${link.label} - ${link.handle || link.url}`,
    css,
    body
  });
}

// ============================================================================
// CARD 9: FOOTER (Full width: 1280 x 104)
// ============================================================================
async function renderFooterCard(theme) {
  const W = 1280;
  const H = 104;
  const duration = 11;

  const barCount = 24;
  const sq = 15;
  const gap = 5;
  const step = sq + gap; // 20 -> 475px wide
  const barX = 402;
  const barY = 44.5;

  const bgBar = [];
  const fillBar = [];
  const delayRules = [];

  for (let i = 0; i < barCount; i++) {
    const x = barX + i * step;
    const shadeIdx = Math.min(4, 1 + Math.floor((i / (barCount - 1)) * 3.5));
    const delay = (0.35 + i * 0.08).toFixed(3);
    delayRules.push(`.fb${i}{animation-delay:${delay}s;}`);

    bgBar.push(
      `<rect x="${x}" y="${barY}" width="${sq}" height="${sq}" rx="3" fill="${theme.squares[0]}"/>`
    );
    fillBar.push(
      `<rect x="${x}" y="${barY}" width="${sq}" height="${sq}" rx="3" fill="${theme.squares[shadeIdx]}" class="fbar fb${i}"/>`
    );
  }

  const css = `
    .fcmd { animation: fIn ${duration}s ease-out infinite both; animation-delay: 0.08s; }
    .fbar { transform-box: fill-box; transform-origin: center; animation: fSq ${duration}s cubic-bezier(.22,1,.36,1) infinite both; }
    .fdone { animation: fDone ${duration}s ease-out infinite both; animation-delay: 2.35s; }
    ${delayRules.join('')}
    @keyframes fIn {
      0%, 1% { opacity: 0; transform: translateX(-8px); }
      8%, 86% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; transform: translateX(0); }
    }
    @keyframes fSq {
      0%, 1% { opacity: 0; transform: scale(0.25); }
      5%, 86% { opacity: 1; transform: scale(1); }
      92%, 100% { opacity: 0; transform: scale(0.25); }
    }
    @keyframes fDone {
      0%, 1% { opacity: 0; transform: translateX(10px); }
      7%, 86% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; transform: translateX(4px); }
    }
  `;

  const body = [
    cardFrame(W, H, theme),
    `<g class="fcmd">`,
    `<rect x="36" y="45" width="12" height="12" rx="2.5" fill="${theme.accent}"/>`,
    `<text x="60" y="56.5" class="mono bold" font-size="16" fill="${theme.text}">$ git push origin main</text>`,
    `</g>`,
    `<g>${bgBar.join('')}</g>`,
    `<g>${fillBar.join('')}</g>`,
    `<g class="fdone">`,
    `<rect x="${W - 284}" y="42" width="18" height="18" rx="4" fill="${theme.accentPeak}"/>`,
    `<path d="M${W - 279.5} 51 L${W - 276} 54.5 L${W - 270.5} 47.5" fill="none" stroke="${theme.card}" stroke-width="2.1" stroke-linecap="square"/>`,
    `<text x="${W - 256}" y="56.5" class="mono bold" font-size="15.5" fill="${theme.text}">Everything up-to-date</text>`,
    `</g>`
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: 'git push origin main - Everything up-to-date',
    css,
    body
  });
}

// ============================================================================
// README GENERATOR
// ============================================================================
function pictureTag(name, alt, width) {
  return [
    `<picture>`,
    `  <source media="(prefers-color-scheme: dark)" srcset="./profile/cards/${name}-dark.svg">`,
    `  <source media="(prefers-color-scheme: light)" srcset="./profile/cards/${name}-light.svg">`,
    `  <img alt="${esc(alt)}" src="./profile/cards/${name}-light.svg" width="${width}">`,
    `</picture>`
  ].join('\n');
}

function linkedPictureTag(url, name, alt, width) {
  return `<a href="${esc(url)}">\n${pictureTag(name, alt, width)}\n</a>`;
}

function buildReadme(config) {
  const projects = (config.projects || []).slice(0, 4);
  const links = (config.links || []).slice(0, 4);

  const projectPair1 = projects
    .slice(0, 2)
    .map((p, i) => linkedPictureTag(p.url, `project-${i}`, `${p.name}: ${p.description}`, '49%'))
    .join('\n');

  const projectPair2 = projects
    .slice(2, 4)
    .map((p, i) => linkedPictureTag(p.url, `project-${i + 2}`, `${p.name}: ${p.description}`, '49%'))
    .join('\n');

  const linkRow = links
    .map((l, i) => linkedPictureTag(l.url, `link-${i}`, `${l.label} (${l.handle || l.url})`, '23%'))
    .join('\n');

  return [
    `<!-- Generated by profile/render.mjs — edit profile/config.json instead -->`,
    ``,
    `<p align="center">`,
    pictureTag('header', `${config.headerName} - ${config.role}, ${config.location}`, '100%'),
    `</p>`,
    ``,
    `<p align="center">`,
    pictureTag('about', `About ${config.headerName} as a git log graph`, '100%'),
    `</p>`,
    ``,
    `<p align="center">`,
    pictureTag('stack', `Tech stack: ${(config.stack || []).map((t) => t.name).join(', ')}`, '100%'),
    `</p>`,
    ``,
    `<p align="center">`,
    pictureTag('stats', `GitHub stats for @${config.username}`, '49%'),
    pictureTag('languages', `Top programming languages for @${config.username}`, '49%'),
    `</p>`,
    ``,
    `<p align="center">`,
    pictureTag('streak', `GitHub contribution calendar and streak for @${config.username}`, '100%'),
    `</p>`,
    ``,
    `<p align="center">`,
    pictureTag('projects-header', 'Selected projects heading', '100%'),
    `</p>`,
    ``,
    `<p align="center">`,
    projectPair1,
    `</p>`,
    ``,
    `<p align="center">`,
    projectPair2,
    `</p>`,
    ``,
    `<p align="center">`,
    linkRow,
    `</p>`,
    ``,
    `<p align="center">`,
    pictureTag('footer', 'git push origin main - Everything up-to-date', '100%'),
    `</p>`,
    ``
  ].join('\n');
}

// ============================================================================
// MAIN
// ============================================================================
async function loadGithubData(config) {
  try {
    const raw = await fs.readFile(DATA_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return { ...parsed, isSample: false };
  } catch {
    console.log('No profile/data/github.json found — rendering with deterministic sample data.');
    return buildSampleGithubData(config.username);
  }
}

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  const data = await loadGithubData(config);

  const photoPath = path.resolve(ROOT, config.photo || 'profile/avatar.jpg');
  const portrait = await processPortraitGrid(photoPath, 40);

  await fs.mkdir(CARDS_DIR, { recursive: true });

  const outputs = [];
  for (const mode of ['light', 'dark']) {
    const theme = getTheme(config, mode);
    const cards = [
      ['header', await renderHeaderCard(config, portrait, theme)],
      ['about', await renderAboutCard(config, theme)],
      ['stack', await renderStackCard(config, theme)],
      ['stats', await renderStatsCard(data, theme)],
      ['languages', await renderLanguagesCard(data, theme)],
      ['streak', await renderStreakCard(data, theme)],
      ['projects-header', await renderProjectsHeaderCard(config, theme)],
      ['footer', await renderFooterCard(theme)]
    ];

    const projects = (config.projects || []).slice(0, 4);
    for (let i = 0; i < projects.length; i++) {
      cards.push([`project-${i}`, await renderProjectCard(projects[i], i, theme)]);
    }

    const links = (config.links || []).slice(0, 4);
    for (let i = 0; i < links.length; i++) {
      cards.push([`link-${i}`, await renderLinkCard(links[i], i, theme)]);
    }

    for (const [name, svg] of cards) {
      const filename = `${name}-${mode}.svg`;
      await fs.writeFile(path.join(CARDS_DIR, filename), `${svg}\n`, 'utf8');
      outputs.push(filename);
    }
  }

  const readme = buildReadme(config);
  await fs.writeFile(README_PATH, readme, 'utf8');

  console.log(`Rendered ${outputs.length} SVG cards into profile/cards/ and updated README.md.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
