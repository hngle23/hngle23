import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildEmbeddedFontCss } from './lib/font.mjs';
import { renderIconSvg } from './lib/icons.mjs';
import { buildPixelNameMatrix } from './lib/pixel-font.mjs';
import {
  ANIME_SPRITES,
  PIXEL_ANIME_EYE,
  PIXEL_BLUE_ROSE,
  PIXEL_MOON,
  PIXEL_RANK_CREST
} from './lib/pixel-art.mjs';
import { processPortraitGrid } from './lib/portrait.mjs';
import { computeStreakMetrics } from './lib/metrics.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CONFIG_PATH = path.join(__dirname, 'config.json');
const DATA_PATH = path.join(__dirname, 'data', 'github.json');
const LIVE_AVATAR_PATH = path.join(__dirname, 'data', 'avatar.img');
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
  const duration = 13.5;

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

  // Right: 5x7 pixel name + ghost secondary word inside chaotic contribution scatter (49x11 grid)
  const gridCols = 49;
  const gridRows = 11;
  const sq = 13;
  const gap = 3;
  const step = sq + gap; // 16 -> 49*16 - 3 = 781
  const gOriginX = 432;
  const gOriginY = 82;

  const { matrix, colOffset, nameWidth } = buildPixelNameMatrix(
    config.headerName,
    gridCols,
    gridRows
  );

  const ghostRaw = (config.headerGhostName || config.username || 'KAISER').trim();
  const ghostBuilt = buildPixelNameMatrix(ghostRaw, gridCols, gridRows);
  const ghostMatrix = ghostBuilt.matrix;

  const seedBase = hashSeed(`${config.username}|${config.headerName}|${ghostRaw}`);
  const gridCells = [];
  const nameClipRects = [];

  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const x = gOriginX + c * step;
      const y = gOriginY + r * step;
      const randVal = ((seedBase + r * 73 + c * 137 + r * c * 31) >>> 0) % 100;
      const randLvl = randVal < 40 ? 0 : randVal < 68 ? 1 : randVal < 88 ? 2 : 3;
      const chaosLvl = randVal < 52 ? 0 : randVal < 82 ? 1 : 2;
      const wave = Math.min(11, Math.floor(((r + c) / (gridCols + gridRows - 2)) * 11));

      const inMain = matrix[r][c];
      const inGhost = ghostMatrix[r][c];

      if (inMain) {
        const colIdx = Math.max(0, c - colOffset);
        const colBucket = Math.min(23, Math.floor((colIdx / Math.max(1, nameWidth - 1)) * 23));
        // If this cell is also part of the ghost word, keep it softly lit in Act 2; otherwise dissolve into chaotic scatter
        const roleCls = inGhost ? 'nc-both' : `nc-only-${chaosLvl}`;
        gridCells.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.8" fill="${theme.squares[4]}" class="nc ${roleCls} nc${colBucket}"/>`
        );
        nameClipRects.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.8"/>`
        );
      } else if (inGhost) {
        // Ghost word cell: chaotic in Act 1, then glows legibly inside the scattered chaos in Act 2
        const gCol = Math.max(0, c - ghostBuilt.colOffset);
        const gBucket = Math.min(11, Math.floor((gCol / Math.max(1, ghostBuilt.nameWidth - 1)) * 11));
        gridCells.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.8" fill="${theme.squares[1]}" class="gh ghl${randLvl} gw${gBucket}"/>`
        );
      } else {
        // Chaotic background cell: stays subtly scattered instead of flat empty so the grid keeps its contribution-graph texture
        const restFill = chaosLvl === 0 ? theme.squares[0] : theme.squares[1];
        gridCells.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.8" fill="${restFill}" class="bgc bg${randLvl}_${chaosLvl} bgw${wave}"/>`
        );
      }
    }
  }

  // Portrait wave delays (0s..1.05s)
  const pwRules = Array.from({ length: 20 }, (_, i) => {
    const d = (i * 0.052).toFixed(3);
    return `.pw${i}{animation-delay:${d}s;}`;
  }).join('');

  // Background grid wave delays (0s..0.48s)
  const bgwRules = Array.from({ length: 12 }, (_, i) => {
    const d = (i * 0.04).toFixed(3);
    return `.bgw${i}{animation-delay:${d}s;}`;
  }).join('');

  // Ghost word left-to-right ripple delays
  const gwRules = Array.from({ length: 12 }, (_, i) => {
    const d = (i * 0.045).toFixed(3);
    return `.gw${i}{animation-delay:${d}s;}`;
  }).join('');

  // Main name column light-up delays (left-to-right sweep across columns)
  const ncRules = Array.from({ length: 24 }, (_, i) => {
    const d = (i * 0.036).toFixed(3);
    return `.nc${i}{animation-delay:${d}s;}`;
  }).join('');

  // Generate background scatter keyframes cleanly across (randLvl 0..3 x chaosLvl 0..2)
  const bgKeyframes = [];
  for (let rl = 0; rl <= 3; rl++) {
    for (let cl = 0; cl <= 2; cl++) {
      const act1Color = cl === 0 ? theme.squares[0] : theme.squares[1];
      const act2Color = theme.squares[cl];
      const act2Op = cl === 2 ? '0.62' : cl === 1 ? '0.82' : '0.92';
      bgKeyframes.push(`
        .bg${rl}_${cl} { animation: bgK${rl}_${cl} ${duration}s ease infinite both; }
        @keyframes bgK${rl}_${cl} {
          0% { opacity: 0; transform: scale(0.3); fill: ${theme.squares[rl]}; }
          4%, 11% { opacity: 1; transform: scale(1); fill: ${theme.squares[rl]}; }
          18%, 50% { opacity: ${cl === 0 ? '0.95' : '0.68'}; transform: scale(1); fill: ${act1Color}; }
          58%, 85% { opacity: ${act2Op}; transform: scale(1); fill: ${act2Color}; }
          92%, 100% { opacity: 0; transform: scale(0.35); fill: ${theme.squares[0]}; }
        }
      `);
    }
  }

  // Ghost word cell keyframes (starts chaotic -> softens while HNGLE shines -> emerges softly in Act 2 inside the chaos!)
  const ghostKeyframes = [];
  const ghostLitColor = theme.squares[3];
  for (let rl = 0; rl <= 3; rl++) {
    const act1Color = rl >= 2 ? theme.squares[1] : theme.squares[0];
    ghostKeyframes.push(`
      .ghl${rl} { animation: ghK${rl} ${duration}s ease infinite both; }
      @keyframes ghK${rl} {
        0% { opacity: 0; transform: scale(0.3); fill: ${theme.squares[rl]}; }
        4%, 11% { opacity: 1; transform: scale(1); fill: ${theme.squares[rl]}; }
        18%, 50% { opacity: 0.72; transform: scale(1); fill: ${act1Color}; }
        58% { opacity: 0.94; transform: scale(1.06); fill: ${ghostLitColor}; }
        62%, 85% { opacity: 0.88; transform: scale(1); fill: ${ghostLitColor}; }
        92%, 100% { opacity: 0; transform: scale(0.35); fill: ${theme.squares[0]}; }
      }
    `);
  }

  // Main name cells: either also in ghost word (stay softly lit in Act 2) or dissolve into chaotic scatter
  const ncOnlyKeyframes = [0, 1, 2]
    .map((cl) => {
      const act2Color = theme.squares[cl];
      const act2Op = cl === 2 ? '0.62' : cl === 1 ? '0.82' : '0.92';
      return `
        .nc-only-${cl} { animation: ncOnly${cl} ${duration}s cubic-bezier(.22,1,.36,1) infinite both; }
        @keyframes ncOnly${cl} {
          0% { opacity: 0; transform: scale(0.35); fill: ${theme.squares[1]}; }
          4%, 10% { opacity: 1; transform: scale(1); fill: ${theme.squares[2]}; }
          14% { opacity: 1; transform: scale(1.14); fill: ${theme.squares[4]}; }
          18%, 50% { opacity: 1; transform: scale(1); fill: ${theme.squares[4]}; }
          58%, 85% { opacity: ${act2Op}; transform: scale(1); fill: ${act2Color}; }
          92%, 100% { opacity: 0; transform: scale(0.35); fill: ${theme.squares[0]}; }
        }
      `;
    })
    .join('\n');

  const sheenColor = '#FFFFFF';
  const roleLines = wrapLines(config.role, 66, 2);
  const roleY = roleLines.length === 1 ? 318 : 304;

  const roleSvg = roleLines
    .map(
      (line, i) =>
        `<text x="432" y="${roleY + i * 26}" class="mono bold meta-line m1" font-size="19" fill="${theme.text}">${esc(line)}</text>`
    )
    .join('');

  const locY = roleLines.length === 1 ? 356 : 362;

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
      6%, 86% { opacity: 1; transform: scale(1); }
      92%, 100% { opacity: 0; transform: scale(0.35); }
    }

    .bgc, .gh, .nc { transform-box: fill-box; transform-origin: center; }
    ${bgKeyframes.join('\n')}
    ${ghostKeyframes.join('\n')}
    ${ncOnlyKeyframes}

    .nc-both { animation: ncBoth ${duration}s cubic-bezier(.22,1,.36,1) infinite both; }
    @keyframes ncBoth {
      0% { opacity: 0; transform: scale(0.35); fill: ${theme.squares[1]}; }
      4%, 10% { opacity: 1; transform: scale(1); fill: ${theme.squares[2]}; }
      14% { opacity: 1; transform: scale(1.14); fill: ${theme.squares[4]}; }
      18%, 50% { opacity: 1; transform: scale(1); fill: ${theme.squares[4]}; }
      58%, 85% { opacity: 0.88; transform: scale(1); fill: ${ghostLitColor}; }
      92%, 100% { opacity: 0; transform: scale(0.35); fill: ${theme.squares[0]}; }
    }

    ${bgwRules}
    ${gwRules}
    ${ncRules}

    .sheen { opacity: 0; animation: lightSweep ${duration}s ease-in-out infinite; }
    @keyframes lightSweep {
      0%, 24% { opacity: 0; transform: translateX(-220px); }
      28% { opacity: 0.72; }
      38% { opacity: 0.72; }
      42% { opacity: 0; transform: translateX(${gridRightX - gOriginX + 180}px); }
      100% { opacity: 0; transform: translateX(${gridRightX - gOriginX + 180}px); }
    }

    .meta-line { animation: metaIn ${duration}s ease-out infinite both; }
    .m1 { animation-delay: 0.6s; }
    .m2 { animation-delay: 0.85s; }
    @keyframes metaIn {
      0%, 7% { opacity: 0; transform: translateY(8px); }
      15%, 86% { opacity: 1; transform: translateY(0); }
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
    `<g>${gridCells.join('')}</g>`,
    `<g clip-path="url(#${clipId})">`,
    `<rect x="${gOriginX}" y="${gOriginY - 12}" width="170" height="${gridRows * step + 24}" fill="url(#${sheenGradId})" class="sheen"/>`,
    `</g>`,
    // Role & location
    roleSvg,
    `<g class="meta-line m2">`,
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
async function renderAboutCard(config, data, theme) {
  const W = 1280;
  const useLiveCommits = Boolean(data && Array.isArray(data.recentCommits) && data.recentCommits.length > 0);
  const commits = (useLiveCommits ? data.recentCommits : config.about || []).slice(0, 5);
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
    const hash = item.hash || shortHash(`${item.message}|${item.date}|${idx}`);
    const isHead = idx === 0;
    const msgMaxChars = isHead ? 72 : 86;
    const msg = truncateText(item.message, msgMaxChars);
    const displayDate = /^\d{4}-\d{2}-\d{2}$/.test(item.date || '')
      ? formatShortDate(item.date, true)
      : item.date;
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
      `<text x="84" y="${y + 4.5}" class="mono bold" font-size="13.5" fill="${theme.accent}">${esc(hash)}</text>`,
      refBadge,
      `<text x="${msgX}" y="${y + 4.5}" class="mono" font-size="14" fill="${theme.text}">${esc(msg)}</text>`,
      `<text x="${W - 40}" y="${y + 4.5}" text-anchor="end" class="mono" font-size="12.5" fill="${theme.secondary}">${esc(displayDate)}</text>`,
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
    `<text x="${W - 28}" y="37.5" text-anchor="end" class="mono" font-size="11.5" fill="${theme.secondary}">${esc(formatNumber(data.stats.followers))} followers</text>`,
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
    `<text x="${W - 30}" y="37.5" text-anchor="end" class="mono" font-size="11.5" fill="${theme.secondary}">${langs.length} languages</text>`,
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
// CARD 2B: FOCUS & DOMAINS (Full width: 1280 x 258)
// ============================================================================
async function renderFocusCard(config, theme) {
  const W = 1280;
  const H = 258;
  const duration = 12;
  const domains = (config.focus || []).slice(0, 3);
  if (domains.length === 0) {
    return renderFooterCard(theme);
  }

  const padX = 40;
  const gap = 20;
  const cardW = Math.floor((W - padX * 2 - gap * (domains.length - 1)) / domains.length);
  const cardH = 166;
  const cardY = 64;

  // Distinct 6x3 pixel-square matrix motifs per domain
  const motifs = [
    [
      [1, 0, 3, 2, 0, 4],
      [0, 2, 4, 3, 1, 0],
      [2, 3, 1, 4, 2, 1]
    ],
    [
      [2, 0, 4, 0, 2, 0],
      [4, 3, 2, 4, 3, 1],
      [2, 0, 4, 0, 2, 0]
    ],
    [
      [0, 1, 2, 3, 4, 3],
      [1, 2, 3, 4, 3, 2],
      [2, 3, 4, 3, 2, 1]
    ]
  ];

  const panelsSvg = [];
  const delayRules = [];

  domains.forEach((dom, idx) => {
    const x = padX + idx * (cardW + gap);
    const delay = (0.15 + idx * 0.25).toFixed(2);
    delayRules.push(`.fp${idx}{animation-delay:${delay}s;}`);

    const motif = motifs[idx % motifs.length];
    const mOriginX = x + cardW - 18 - 6 * 10;
    const mOriginY = cardY + 18;
    const matrixRects = [];
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 6; c++) {
        const lvl = motif[r][c];
        const mx = mOriginX + c * 10;
        const my = mOriginY + r * 10;
        const b = (idx * 6 + r * 2 + c) % 12;
        matrixRects.push(
          `<rect x="${mx}" y="${my}" width="7.5" height="7.5" rx="1.8" fill="${theme.squares[lvl]}" class="fmsq fm${b}"/>`
        );
      }
    }

    const itemsSvg = (dom.items || [])
      .slice(0, 3)
      .map((item, j) => {
        const iy = cardY + 92 + j * 24;
        return [
          `<rect x="${x + 20}" y="${iy - 8}" width="6" height="6" rx="1.4" fill="${theme.squares[2 + (j % 3)]}"/>`,
          `<text x="${x + 34}" y="${iy - 1}" class="mono" font-size="12.5" fill="${theme.text}">${esc(truncateText(item, 36))}</text>`
        ].join('');
      })
      .join('');

    panelsSvg.push(
      `<g class="fpanel fp${idx}">`,
      `<rect x="${x}" y="${cardY}" width="${cardW}" height="${cardH}" rx="12" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
      `<rect x="${x}" y="${cardY + 18}" width="4" height="32" rx="2" fill="${theme.accent}"/>`,
      `<text x="${x + 20}" y="${cardY + 34}" class="mono bold" font-size="15" fill="${theme.text}">${esc(dom.title)}</text>`,
      `<text x="${x + 20}" y="${cardY + 52}" class="mono" font-size="11.5" fill="${theme.secondary}">${esc(dom.subtitle || '')}</text>`,
      matrixRects.join(''),
      `<line x1="${x + 20}" y1="${cardY + 68}" x2="${x + cardW - 20}" y2="${cardY + 68}" stroke="${theme.border}" stroke-width="1"/>`,
      itemsSvg,
      `</g>`
    );
  });

  for (let b = 0; b < 12; b++) {
    delayRules.push(`.fm${b}{animation-delay:${(0.35 + b * 0.08).toFixed(2)}s;}`);
  }

  const css = `
    .fpanel { animation: fpIn ${duration}s cubic-bezier(.22,1,.36,1) infinite both; }
    .fmsq { transform-box: fill-box; transform-origin: center; animation: fmPop ${duration}s ease-out infinite both; }
    ${delayRules.join('')}
    @keyframes fpIn {
      0%, 2% { opacity: 0; transform: translateY(10px); }
      10%, 86% { opacity: 1; transform: translateY(0); }
      92%, 100% { opacity: 0; transform: translateY(5px); }
    }
    @keyframes fmPop {
      0%, 2% { opacity: 0; transform: scale(0.25); }
      8%, 85% { opacity: 1; transform: scale(1); }
      92%, 100% { opacity: 0; transform: scale(0.25); }
    }
  `;

  const body = [
    cardFrame(W, H, theme),
    `<rect x="40" y="28" width="10" height="10" rx="2" fill="${theme.accent}"/>`,
    `<text x="60" y="37.5" class="mono bold" font-size="14" fill="${theme.text}">FOCUS &amp; DOMAINS</text>`,
    `<text x="${W - 40}" y="37.5" text-anchor="end" class="mono" font-size="12" fill="${theme.secondary}">RESEARCH · BUILD · SHIP</text>`,
    panelsSvg.join('\n')
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: `Focus and Domains - ${domains.map((d) => d.title).join(', ')}`,
    css,
    body
  });
}

// ============================================================================
// CARD 6: STREAK (Full width: 1280 x 316)
// ============================================================================
const GH_LEVEL_MAP = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4
};

function buildDayLevelResolver(days) {
  const nonZero = days
    .map((d) => d.contributionCount || 0)
    .filter((c) => c > 0)
    .sort((a, b) => a - b);

  const q1 = nonZero[Math.floor(nonZero.length * 0.25)] ?? 1;
  const q2 = nonZero[Math.floor(nonZero.length * 0.5)] ?? 2;
  const q3 = nonZero[Math.floor(nonZero.length * 0.75)] ?? 4;

  return (day) => {
    const count = day.contributionCount || 0;
    if (count <= 0) return 0;
    if (day.contributionLevel && GH_LEVEL_MAP[day.contributionLevel] !== undefined) {
      return GH_LEVEL_MAP[day.contributionLevel];
    }
    if (count <= q1) return 1;
    if (count <= q2) return 2;
    if (count <= q3) return 3;
    return 4;
  };
}

async function renderStreakCard(data, theme) {
  const W = 1280;
  const H = 316;
  const duration = 13.5;

  const metrics = computeStreakMetrics(data.calendar);
  const weeks = (data.calendar.weeks || []).slice(-53);
  const longestDates = metrics.longestStreak.dates;
  const longestIndexMap = new Map(longestDates.map((d, i) => [d, i]));
  const dayToLevel = buildDayLevelResolver(metrics.days);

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
  let lastLabelX = -999;
  const firstWeekMonth = Number((weeks[0]?.contributionDays?.[0]?.date || '').slice(5, 7)) - 1;
  const thirdWeekMonth = Number((weeks[2]?.contributionDays?.[0]?.date || '').slice(5, 7)) - 1;
  const skipPartialLeadingMonth = firstWeekMonth !== thirdWeekMonth;

  weeks.forEach((week, wIdx) => {
    const x = gx + wIdx * step;
    const firstDay = week.contributionDays?.[0];
    if (firstDay) {
      const m = Number(firstDay.date.slice(5, 7)) - 1;
      if (m !== lastMonth) {
        const isSkippedLead = wIdx === 0 && skipPartialLeadingMonth;
        if (!isSkippedLead && x - lastLabelX >= 36 && wIdx < weeks.length - 1) {
          monthLabels.push(
            `<text x="${x}" y="${gy - 14}" class="mono" font-size="11" fill="${theme.secondary}">${MONTHS[m]}</text>`
          );
          lastLabelX = x;
        }
        lastMonth = m;
      }
    }

    const waveBucket = Math.min(26, Math.floor(wIdx / 2));

    (week.contributionDays || []).forEach((day, dIdx) => {
      const row = typeof day.weekday === 'number' ? day.weekday : dIdx;
      const y = gy + row * step;
      const lvl = dayToLevel(day);
      baseRects.push(
        `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.5" fill="${theme.squares[lvl]}" class="yr yr${waveBucket}"/>`
      );

      if (longestIndexMap.has(day.date)) {
        const sIdx = longestIndexMap.get(day.date);
        const sBucket = Math.min(31, sIdx);
        // Exact 12x12 geometry (zero overlap!) with a crisp inset center pixel so the streak reads cleanly
        streakRects.push(
          `<g class="stday sd${sBucket}">`,
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.5" fill="${theme.accentPeak}"/>`,
          `<rect x="${x + 3.5}" y="${y + 3.5}" width="5" height="5" rx="1.2" fill="${theme.card}" opacity="0.72"/>`,
          `</g>`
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
      value: `${metrics.currentStreak.count} ${metrics.currentStreak.count === 1 ? 'day' : 'days'}`,
      sub: formatDateRange(metrics.currentStreak.startDate, metrics.currentStreak.endDate),
      highlight: false
    },
    {
      title: 'LONGEST STREAK',
      value: `${metrics.longestStreak.count} ${metrics.longestStreak.count === 1 ? 'day' : 'days'}`,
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
      0%, 1% { opacity: 0; transform: scale(0.35); }
      4% { opacity: 1; transform: scale(1.08); }
      7%, 85% { opacity: 1; transform: scale(1); }
      91%, 100% { opacity: 0; transform: scale(0.35); }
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
    `<text x="${W - 34}" y="37.5" text-anchor="end" class="mono" font-size="11.5" fill="${theme.secondary}">Last 53 weeks</text>`,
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
    `<rect x="266" y="232" width="12" height="12" rx="2.5" fill="${theme.accentPeak}"/>`,
    `<rect x="269.5" y="235.5" width="5" height="5" rx="1.2" fill="${theme.card}" opacity="0.72"/>`,
    `<text x="286" y="242" class="mono" font-size="11" fill="${theme.secondary}">Longest streak (${metrics.longestStreak.count} days)</text>`,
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
// CARD 6B: WEEKLY RHYTHM (Half width: 630 x 304)
// ============================================================================
async function renderRhythmCard(data, theme) {
  const W = 630;
  const H = 304;
  const duration = 12;

  const dayOrder = [
    { label: 'Mon', wd: 1 },
    { label: 'Tue', wd: 2 },
    { label: 'Wed', wd: 3 },
    { label: 'Thu', wd: 4 },
    { label: 'Fri', wd: 5 },
    { label: 'Sat', wd: 6 },
    { label: 'Sun', wd: 0 }
  ];

  const totals = Array(7).fill(0);
  for (const week of data.calendar?.weeks || []) {
    for (const day of week.contributionDays || []) {
      const wd = typeof day.weekday === 'number' ? day.weekday : new Date(`${day.date}T00:00:00Z`).getUTCDay();
      totals[wd] += day.contributionCount || 0;
    }
  }

  const rows = dayOrder.map((d) => ({ label: d.label, count: totals[d.wd] }));
  const totalAll = rows.reduce((s, r) => s + r.count, 0);
  const maxDay = Math.max(1, ...rows.map((r) => r.count));
  const peakRow = rows.reduce((best, r) => (r.count > best.count ? r : best), rows[0]);

  const maxCells = 20;
  const sq = 14;
  const gap = 4;
  const step = sq + gap; // 18 -> 20*18 - 4 = 356
  const startX = 92;
  const startY = 82;
  const rowStep = 29;

  const rowsSvg = [];
  const delayRules = [];

  rows.forEach((row, rIdx) => {
    const y = startY + rIdx * rowStep;
    const isPeak = row.count === peakRow.count && row.count > 0;
    const filled =
      row.count <= 0 ? 0 : Math.max(1, Math.min(maxCells, Math.round((row.count / maxDay) * maxCells)));
    const pct = totalAll > 0 ? Math.round((row.count / totalAll) * 100) : 0;

    rowsSvg.push(
      `<text x="36" y="${y + 11.5}" class="mono ${isPeak ? 'bold' : ''}" font-size="12.5" fill="${isPeak ? theme.accentPeak : theme.secondary}">${row.label}</text>`
    );

    for (let c = 0; c < maxCells; c++) {
      const x = startX + c * step;
      rowsSvg.push(
        `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="3" fill="${theme.squares[0]}" opacity="0.5"/>`
      );
      if (c < filled) {
        const shadeIdx = isPeak
          ? Math.min(4, 2 + Math.floor((c / Math.max(1, maxCells - 1)) * 2.5))
          : Math.min(3, 1 + Math.floor((c / Math.max(1, maxCells - 1)) * 2.5));
        const bucket = Math.min(19, Math.floor((rIdx * 2 + c) * 0.75));
        rowsSvg.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="3" fill="${theme.squares[shadeIdx]}" class="rhsq rh${bucket}"/>`
        );
      }
    }

    rowsSvg.push(
      `<text x="${W - 34}" y="${y + 11.5}" text-anchor="end" class="mono ${isPeak ? 'bold' : ''}" font-size="12" fill="${isPeak ? theme.text : theme.secondary}">${formatNumber(row.count)} (${pct}%)</text>`
    );
  });

  for (let b = 0; b < 20; b++) {
    delayRules.push(`.rh${b}{animation-delay:${(b * 0.08).toFixed(2)}s;}`);
  }

  const css = `
    .rhsq {
      transform-box: fill-box;
      transform-origin: center;
      animation: rhPop ${duration}s cubic-bezier(.22,1,.36,1) infinite both;
    }
    ${delayRules.join('')}
    @keyframes rhPop {
      0%, 1% { opacity: 0; transform: scale(0.2); }
      7%, 85% { opacity: 1; transform: scale(1); }
      92%, 100% { opacity: 0; transform: scale(0.25); }
    }
  `;

  const body = [
    cardFrame(W, H, theme),
    `<rect x="30" y="28" width="10" height="10" rx="2" fill="${theme.accent}"/>`,
    `<text x="48" y="37.5" class="mono bold" font-size="14" fill="${theme.text}">WEEKLY RHYTHM</text>`,
    `<text x="${W - 30}" y="37.5" text-anchor="end" class="mono" font-size="11.5" fill="${theme.secondary}">Peak: ${peakRow.label} (${formatNumber(peakRow.count)})</text>`,
    `<line x1="30" y1="56" x2="${W - 30}" y2="56" stroke="${theme.border}" stroke-width="1"/>`,
    rowsSvg.join('\n')
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: `Weekly Coding Rhythm - Peak ${peakRow.label} with ${peakRow.count} contributions`,
    css,
    body
  });
}

// ============================================================================
// CARD 6C: MONTHLY MOMENTUM (Half width: 630 x 304)
// ============================================================================
async function renderMomentumCard(data, theme) {
  const W = 630;
  const H = 304;
  const duration = 12;

  const monthMap = new Map();
  for (const week of data.calendar?.weeks || []) {
    for (const day of week.contributionDays || []) {
      const ym = day.date.slice(0, 7);
      monthMap.set(ym, (monthMap.get(ym) || 0) + (day.contributionCount || 0));
    }
  }

  const sorted = Array.from(monthMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-12)
    .map(([ym, count]) => ({
      ym,
      label: MONTHS[Number(ym.slice(5, 7)) - 1] || ym,
      count
    }));

  const maxMonth = Math.max(1, ...sorted.map((m) => m.count));
  const peak = sorted.reduce((best, m) => (m.count > best.count ? m : best), sorted[0] || { label: '-', count: 0 });

  const maxBlocks = 10;
  const bw = 28;
  const bh = 11;
  const vStep = 14;
  const baseY = 248;
  const colStep = 47;
  const startX = 41;

  const colsSvg = [];
  const delayRules = [];

  sorted.forEach((m, idx) => {
    const x = startX + idx * colStep;
    const cx = x + bw / 2;
    const isPeak = m.count === peak.count && m.count > 0;
    const blocks =
      m.count <= 0 ? 0 : Math.max(1, Math.min(maxBlocks, Math.round((m.count / maxMonth) * maxBlocks)));

    colsSvg.push(
      `<rect x="${x}" y="${baseY + 2}" width="${bw}" height="3" rx="1.5" fill="${theme.border}"/>`
    );

    for (let lv = 0; lv < blocks; lv++) {
      const y = baseY - (lv + 1) * vStep;
      const shadeIdx = isPeak
        ? Math.min(4, 2 + Math.floor((lv / Math.max(1, maxBlocks - 1)) * 2.5))
        : Math.min(3, 1 + Math.floor((lv / Math.max(1, maxBlocks - 1)) * 2.5));
      const cls = `mm_${idx}_${lv}`;
      delayRules.push(`.${cls}{animation-delay:${(idx * 0.08 + lv * 0.06).toFixed(2)}s;}`);
      colsSvg.push(
        `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="2.8" fill="${theme.squares[shadeIdx]}" class="mmb ${cls}"/>`
      );
    }

    if (m.count > 0) {
      const numY = baseY - blocks * vStep - 8;
      colsSvg.push(
        `<text x="${cx}" y="${numY}" text-anchor="middle" class="mono ${isPeak ? 'bold' : ''} mmnum" font-size="${isPeak ? '11.5' : '10'}" fill="${isPeak ? theme.accentPeak : theme.secondary}">${m.count}</text>`
      );
    }

    colsSvg.push(
      `<text x="${cx}" y="${baseY + 22}" text-anchor="middle" class="mono ${isPeak ? 'bold' : ''}" font-size="11" fill="${isPeak ? theme.text : theme.secondary}">${m.label}</text>`
    );
  });

  const css = `
    .mmb {
      transform-box: fill-box;
      transform-origin: center;
      animation: mmRise ${duration}s cubic-bezier(.22,1,.36,1) infinite both;
    }
    .mmnum { animation: mmNum ${duration}s ease-out infinite both; animation-delay: 1.1s; }
    ${delayRules.join('')}
    @keyframes mmRise {
      0%, 1% { opacity: 0; transform: translateY(10px) scale(0.5); }
      7%, 85% { opacity: 1; transform: translateY(0) scale(1); }
      92%, 100% { opacity: 0; transform: translateY(6px) scale(0.5); }
    }
    @keyframes mmNum {
      0%, 2% { opacity: 0; }
      9%, 85% { opacity: 1; }
      92%, 100% { opacity: 0; }
    }
  `;

  const body = [
    cardFrame(W, H, theme),
    `<rect x="30" y="28" width="10" height="10" rx="2" fill="${theme.accent}"/>`,
    `<text x="48" y="37.5" class="mono bold" font-size="14" fill="${theme.text}">MONTHLY MOMENTUM</text>`,
    `<text x="${W - 30}" y="37.5" text-anchor="end" class="mono" font-size="11.5" fill="${theme.secondary}">Peak: ${peak.label} (${formatNumber(peak.count)})</text>`,
    `<line x1="30" y1="56" x2="${W - 30}" y2="56" stroke="${theme.border}" stroke-width="1"/>`,
    colsSvg.join('\n')
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: `Monthly Momentum - Peak ${peak.label} with ${peak.count} contributions`,
    css,
    body
  });
}

// ============================================================================
// ANIME CARD A: KAISER IMPACT HERO BANNER (Full width: 1280 x 264)
// ============================================================================
async function renderAnimeBannerCard(config, theme) {
  const W = 1280;
  const H = 264;
  const duration = 13;
  const anime = config.anime || {};
  const stats = (anime.stats || []).slice(0, 4);

  // Left: Pixel Blue Rose (16x18) inside showcase box
  const rSq = 9;
  const rStep = 11; // 16*11-2 = 174, 18*11-2 = 196
  const rOriginX = 50;
  const rOriginY = 34;
  const roseRects = [];

  for (let r = 0; r < PIXEL_BLUE_ROSE.length; r++) {
    for (let c = 0; c < PIXEL_BLUE_ROSE[r].length; c++) {
      const ch = PIXEL_BLUE_ROSE[r][c];
      const x = rOriginX + c * rStep;
      const y = rOriginY + r * rStep;
      if (ch === '.') {
        roseRects.push(
          `<rect x="${x}" y="${y}" width="${rSq}" height="${rSq}" rx="2" fill="${theme.squares[0]}" opacity="0.35"/>`
        );
      } else {
        const lvl = Number(ch);
        const dist = Math.hypot(c - 7.5, r - 5.5);
        const bucket = Math.min(14, Math.floor(dist * 1.1));
        roseRects.push(
          `<rect x="${x}" y="${y}" width="${rSq}" height="${rSq}" rx="2" fill="${theme.squares[lvl]}" class="rsq rs${bucket}"/>`
        );
      }
    }
  }

  // Right: Pixel Glowing Anime Eye (20x11) inside HUD frame
  const eSq = 9.5;
  const eStep = 11.5; // 20*11.5-2 = 228, 11*11.5-2 = 124.5
  const eOriginX = 998;
  const eOriginY = 58;
  const eyeRects = [];

  for (let r = 0; r < PIXEL_ANIME_EYE.length; r++) {
    for (let c = 0; c < PIXEL_ANIME_EYE[r].length; c++) {
      const ch = PIXEL_ANIME_EYE[r][c];
      const x = (eOriginX + c * eStep).toFixed(1);
      const y = (eOriginY + r * eStep).toFixed(1);
      if (ch === '.') {
        eyeRects.push(
          `<rect x="${x}" y="${y}" width="${eSq}" height="${eSq}" rx="2" fill="${theme.squares[0]}" opacity="0.3"/>`
        );
      } else {
        const lvl = Number(ch);
        const bucket = Math.min(14, Math.floor(Math.abs(c - 9.5) * 1.4));
        eyeRects.push(
          `<rect x="${x}" y="${y}" width="${eSq}" height="${eSq}" rx="2" fill="${theme.squares[lvl]}" class="esq es${bucket}"/>`
        );
      }
    }
  }

  // Center: 2x2 RPG Pixel Stat Gauges
  const statBarsSvg = [];
  const delayRules = [];
  const gaugeCells = 12;

  stats.forEach((st, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const sx = 274 + col * 340;
    const sy = 152 + row * 48;
    const filled = Math.max(1, Math.min(gaugeCells, Math.round((st.value / 100) * gaugeCells)));
    const isMax = st.value >= 95;

    statBarsSvg.push(
      `<text x="${sx}" y="${sy + 10}" class="mono bold" font-size="12" fill="${isMax ? theme.accentPeak : theme.secondary}">${esc(st.label)}</text>`,
      `<text x="${sx + 292}" y="${sy + 10}" text-anchor="end" class="mono bold" font-size="12" fill="${theme.text}">${st.value}</text>`
    );

    for (let k = 0; k < gaugeCells; k++) {
      const bx = sx + 66 + k * 16;
      statBarsSvg.push(
        `<rect x="${bx}" y="${sy - 1}" width="12" height="12" rx="2.5" fill="${theme.squares[0]}" opacity="0.55"/>`
      );
      if (k < filled) {
        const shadeIdx = isMax
          ? Math.min(4, 2 + Math.floor((k / (gaugeCells - 1)) * 2.5))
          : Math.min(3, 1 + Math.floor((k / (gaugeCells - 1)) * 2.5));
        const b = (idx * 3 + k) % 15;
        statBarsSvg.push(
          `<rect x="${bx}" y="${sy - 1}" width="12" height="12" rx="2.5" fill="${theme.squares[shadeIdx]}" class="asq as${b}"/>`
        );
      }
    }
  });

  // Subtle horizontal anime speed-lines made of elongated pixel dashes
  const speedLines = [
    { x: 274, y: 24, w: 120 },
    { x: 420, y: 24, w: 54 },
    { x: 510, y: 24, w: 180 },
    { x: 730, y: 24, w: 84 },
    { x: 840, y: 24, w: 110 }
  ]
    .map(
      (l, i) =>
        `<rect x="${l.x}" y="${l.y}" width="${l.w}" height="4" rx="2" fill="${theme.squares[1 + (i % 3)]}" class="sline sl${i}"/>`
    )
    .join('');

  for (let i = 0; i < 15; i++) {
    delayRules.push(`.rs${i}{animation-delay:${(i * 0.07).toFixed(2)}s;}`);
    delayRules.push(`.es${i}{animation-delay:${(0.45 + i * 0.06).toFixed(2)}s;}`);
    delayRules.push(`.as${i}{animation-delay:${(0.35 + i * 0.07).toFixed(2)}s;}`);
  }
  for (let i = 0; i < 5; i++) {
    delayRules.push(`.sl${i}{animation-delay:${(i * 0.12).toFixed(2)}s;}`);
  }

  const css = `
    .rsq, .esq, .asq { transform-box: fill-box; transform-origin: center; animation: apop ${duration}s cubic-bezier(.22,1,.36,1) infinite both; }
    .sline { transform-box: fill-box; transform-origin: left center; animation: sstreak ${duration}s ease-out infinite both; }
    .ahead { animation: ahIn ${duration}s ease-out infinite both; animation-delay: 0.2s; }
    ${delayRules.join('')}
    @keyframes apop {
      0%, 1% { opacity: 0; transform: scale(0.2); }
      7%, 85% { opacity: 1; transform: scale(1); }
      92%, 100% { opacity: 0; transform: scale(0.25); }
    }
    @keyframes sstreak {
      0%, 1% { opacity: 0; transform: scaleX(0.05) translateX(-18px); }
      8%, 85% { opacity: 0.85; transform: scaleX(1) translateX(0); }
      92%, 100% { opacity: 0; transform: scaleX(0.1) translateX(24px); }
    }
    @keyframes ahIn {
      0%, 2% { opacity: 0; transform: translateX(-10px); }
      9%, 86% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; transform: translateX(4px); }
    }
  `;

  const body = [
    cardFrame(W, H, theme),
    `<rect x="34" y="24" width="208" height="216" rx="12" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
    `<g>${roseRects.join('')}</g>`,
    speedLines,
    `<g class="ahead">`,
    `<rect x="274" y="42" width="332" height="24" rx="5" fill="${theme.badgeBg}" stroke="${theme.accent}" stroke-width="1"/>`,
    `<rect x="284" y="50" width="8" height="8" rx="1.8" fill="${theme.accentPeak}"/>`,
    `<text x="300" y="58" class="mono bold" font-size="11" fill="${theme.accentPeak}">${esc(anime.tag || 'BLUE ROSE · EGOIST PROTOCOL // 001')}</text>`,
    `<text x="274" y="102" class="mono bold" font-size="25" fill="${theme.text}">${esc(anime.title || `KAISER IMPACT // ${config.headerName}`)}</text>`,
    `<text x="274" y="128" class="mono" font-size="13.5" fill="${theme.secondary}">${esc(anime.subtitle || config.role)}</text>`,
    `</g>`,
    `<g>${statBarsSvg.join('')}</g>`,
    `<rect x="976" y="24" width="270" height="216" rx="12" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
    `<rect x="994" y="38" width="8" height="8" rx="1.8" fill="${theme.accent}"/>`,
    `<text x="1008" y="45.5" class="mono bold" font-size="10.5" fill="${theme.secondary}">METAVISION // ACTIVE</text>`,
    `<g>${eyeRects.join('')}</g>`,
    `<line x1="994" y1="196" x2="1228" y2="196" stroke="${theme.border}" stroke-width="1"/>`,
    `<text x="994" y="218" class="mono" font-size="11" fill="${theme.secondary}">AURA: ICE BLUE</text>`,
    `<text x="1228" y="218" text-anchor="end" class="mono bold" font-size="11" fill="${theme.accentPeak}">SYNC 100%</text>`
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: `${anime.title || 'Kaiser Impact'} - Pixel Blue Rose and Anime HUD`,
    css,
    body
  });
}

// ============================================================================
// ANIME CARD A2: ANIME UNIVERSE // PIXEL HALL OF FAME (Full width: 1280 x 396)
// ============================================================================
async function renderAnimeUniverseCard(config, theme) {
  const W = 1280;
  const H = 396;
  const duration = 12.5;
  const items = (config.anime?.universe || []).slice(0, 8);
  const cols = 4;
  const tileW = 288;
  const tileH = 144;
  const gap = 16;
  const startX = 40;
  const startY = 66;

  const tilesSvg = [];
  const delayRules = [];

  items.forEach((item, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = startX + c * (tileW + gap);
    const y = startY + r * (tileH + gap);
    const delay = (0.1 + idx * 0.14).toFixed(2);
    delayRules.push(`.au${idx}{animation-delay:${delay}s;}`);

    const sprite = ANIME_SPRITES[item.sprite] || ANIME_SPRITES.bluelock;
    const sq = 5.6;
    const step = 6.8; // 15*6.8 - 1.2 = 100.8, 13*6.8 - 1.2 = 87.2
    const boxX = x + 14;
    const boxY = y + 18;
    const boxW = 114;
    const boxH = 108;
    const sOriginX = boxX + (boxW - (15 * step - 1.2)) / 2;
    const sOriginY = boxY + (boxH - (13 * step - 1.2)) / 2;

    const spriteRects = [];
    for (let sr = 0; sr < sprite.length; sr++) {
      for (let sc = 0; sc < sprite[sr].length; sc++) {
        const ch = sprite[sr][sc];
        const sx = (sOriginX + sc * step).toFixed(1);
        const sy = (sOriginY + sr * step).toFixed(1);
        if (ch === '.') {
          spriteRects.push(
            `<rect x="${sx}" y="${sy}" width="${sq}" height="${sq}" rx="1.2" fill="${theme.squares[0]}" opacity="0.32"/>`
          );
        } else {
          const lvl = Number(ch);
          spriteRects.push(
            `<rect x="${sx}" y="${sy}" width="${sq}" height="${sq}" rx="1.2" fill="${theme.squares[lvl]}"/>`
          );
        }
      }
    }

    // Mini 4-square accent bar under subtitle
    const miniBars = [1, 2, 3, 4]
      .map(
        (lvl, k) =>
          `<rect x="${x + 142 + k * 14}" y="${y + 104}" width="10" height="6" rx="1.6" fill="${theme.squares[lvl]}"/>`
      )
      .join('');

    const subLines = wrapLines(item.sub || '', 18, 2);
    const subSvg = subLines
      .map(
        (line, li) =>
          `<text x="${x + 142}" y="${y + 68 + li * 16}" class="mono" font-size="11" fill="${theme.secondary}">${esc(line)}</text>`
      )
      .join('');

    const titleSize = (item.name || '').length > 12 ? 12.5 : 14;

    tilesSvg.push(
      `<g class="autile au${idx}">`,
      `<rect x="${x}" y="${y}" width="${tileW}" height="${tileH}" rx="12" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
      `<rect x="${boxX}" y="${boxY}" width="${boxW}" height="${boxH}" rx="9" fill="${theme.card}" stroke="${theme.border}" stroke-width="1"/>`,
      `<g>${spriteRects.join('')}</g>`,
      `<text x="${x + 142}" y="${y + 44}" class="mono bold" font-size="${titleSize}" fill="${theme.text}">${esc(truncateText(item.name, 15))}</text>`,
      subSvg,
      miniBars,
      `<text x="${x + tileW - 14}" y="${y + 111}" text-anchor="end" class="mono bold" font-size="10" fill="${theme.secondary}">#${String(idx + 1).padStart(2, '0')}</text>`,
      `</g>`
    );
  });

  const css = `
    .autile {
      transform-box: fill-box;
      transform-origin: center;
      animation: auPop ${duration}s cubic-bezier(.22,1,.36,1) infinite both;
    }
    ${delayRules.join('')}
    @keyframes auPop {
      0%, 1% { opacity: 0; transform: scale(0.86) translateY(8px); }
      8%, 85% { opacity: 1; transform: scale(1) translateY(0); }
      92%, 100% { opacity: 0; transform: scale(0.9) translateY(4px); }
    }
  `;

  const body = [
    cardFrame(W, H, theme),
    `<rect x="40" y="28" width="10" height="10" rx="2" fill="${theme.accent}"/>`,
    `<text x="60" y="37.5" class="mono bold" font-size="14" fill="${theme.text}">ANIME UNIVERSE // PIXEL HALL OF FAME</text>`,
    `<text x="${W - 40}" y="37.5" text-anchor="end" class="mono" font-size="12" fill="${theme.secondary}">${String(items.length).padStart(2, '0')} LEGENDS</text>`,
    tilesSvg.join('\n')
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: `Anime Universe - ${items.map((i) => i.name).join(', ')}`,
    css,
    body
  });
}

// ============================================================================
// ANIME CARD B: RPG QUEST LOG BOARD (Full width: 1280 x 238)
// ============================================================================
async function renderAnimeQuestsCard(config, theme) {
  const W = 1280;
  const H = 238;
  const duration = 12;
  const anime = config.anime || {};
  const quests = (anime.quests || []).slice(0, 3);

  const cSq = 9.5;
  const cStep = 11.5;
  const cOriginX = 68;
  const cOriginY = 38;
  const crestRects = [];
  for (let r = 0; r < PIXEL_RANK_CREST.length; r++) {
    for (let c = 0; c < PIXEL_RANK_CREST[r].length; c++) {
      const ch = PIXEL_RANK_CREST[r][c];
      const x = (cOriginX + c * cStep).toFixed(1);
      const y = (cOriginY + r * cStep).toFixed(1);
      if (ch === '.') {
        crestRects.push(
          `<rect x="${x}" y="${y}" width="${cSq}" height="${cSq}" rx="2" fill="${theme.squares[0]}" opacity="0.35"/>`
        );
      } else {
        const lvl = Number(ch);
        const b = (r + c) % 12;
        crestRects.push(
          `<rect x="${x}" y="${y}" width="${cSq}" height="${cSq}" rx="2" fill="${theme.squares[lvl]}" class="csq cs${b}"/>`
        );
      }
    }
  }

  const rowsSvg = [];
  const delayRules = [];
  const totalBars = 16;

  quests.forEach((q, idx) => {
    const ry = 66 + idx * 50;
    const filled = Math.max(1, Math.min(totalBars, Math.round(((q.progress || 75) / 100) * totalBars)));
    delayRules.push(`.qr${idx}{animation-delay:${(0.2 + idx * 0.22).toFixed(2)}s;}`);

    const bars = [];
    for (let k = 0; k < totalBars; k++) {
      const bx = 910 + k * 14;
      bars.push(
        `<rect x="${bx}" y="${ry + 16}" width="10.5" height="10.5" rx="2.2" fill="${theme.squares[0]}" opacity="0.55"/>`
      );
      if (k < filled) {
        const shadeIdx = Math.min(4, 1 + Math.floor((k / (totalBars - 1)) * 3.5));
        const b = (idx * 4 + k) % 16;
        bars.push(
          `<rect x="${bx}" y="${ry + 16}" width="10.5" height="10.5" rx="2.2" fill="${theme.squares[shadeIdx]}" class="qbsq qb${b}"/>`
        );
      }
    }

    rowsSvg.push(
      `<g class="qrow qr${idx}">`,
      `<rect x="256" y="${ry}" width="988" height="42" rx="10" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
      `<rect x="270" y="${ry + 10}" width="104" height="22" rx="5" fill="${theme.badgeBg}" stroke="${theme.accent}" stroke-width="1"/>`,
      `<text x="322" y="${ry + 24.5}" text-anchor="middle" class="mono bold" font-size="10.5" fill="${theme.accentPeak}">${esc(q.tag || 'QUEST')}</text>`,
      `<text x="390" y="${ry + 25.5}" class="mono bold" font-size="13.5" fill="${theme.text}">${esc(truncateText(q.title, 48))}</text>`,
      bars.join(''),
      `<text x="1226" y="${ry + 25.5}" text-anchor="end" class="mono bold" font-size="12.5" fill="${theme.accentPeak}">${esc(q.level || `${q.progress}%`)}</text>`,
      `</g>`
    );
  });

  for (let i = 0; i < 12; i++) {
    delayRules.push(`.cs${i}{animation-delay:${(i * 0.06).toFixed(2)}s;}`);
  }
  for (let i = 0; i < 16; i++) {
    delayRules.push(`.qb${i}{animation-delay:${(0.35 + i * 0.06).toFixed(2)}s;}`);
  }

  const css = `
    .csq, .qbsq { transform-box: fill-box; transform-origin: center; animation: qpop ${duration}s cubic-bezier(.22,1,.36,1) infinite both; }
    .qrow { animation: qrIn ${duration}s ease-out infinite both; }
    ${delayRules.join('')}
    @keyframes qpop {
      0%, 1% { opacity: 0; transform: scale(0.2); }
      7%, 85% { opacity: 1; transform: scale(1); }
      92%, 100% { opacity: 0; transform: scale(0.25); }
    }
    @keyframes qrIn {
      0%, 2% { opacity: 0; transform: translateX(12px); }
      9%, 86% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; transform: translateX(5px); }
    }
  `;

  const body = [
    cardFrame(W, H, theme),
    `<rect x="36" y="24" width="190" height="190" rx="12" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
    `<g>${crestRects.join('')}</g>`,
    `<text x="131" y="182" text-anchor="middle" class="mono bold" font-size="13" fill="${theme.text}">${esc(anime.rankTitle || 'RANK: S+')}</text>`,
    `<text x="131" y="200" text-anchor="middle" class="mono" font-size="10.5" fill="${theme.secondary}">${esc(anime.rankSub || 'EGOIST CLASS')}</text>`,
    `<rect x="256" y="30" width="10" height="10" rx="2" fill="${theme.accent}"/>`,
    `<text x="274" y="39.5" class="mono bold" font-size="14" fill="${theme.text}">QUEST LOG // ACTIVE OBJECTIVES</text>`,
    `<text x="${W - 36}" y="39.5" text-anchor="end" class="mono" font-size="11.5" fill="${theme.secondary}">SEASON 2026</text>`,
    rowsSvg.join('\n')
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: 'Anime Quest Log and Active Objectives',
    css,
    body
  });
}

// ============================================================================
// ANIME CARD C: LO-FI PIXEL SKYLINE SCENE (Full width: 1280 x 244)
// ============================================================================
async function renderAnimeSceneCard(config, theme) {
  const W = 1280;
  const H = 244;
  const duration = 12.5;
  const scene = config.anime?.scene || {
    label: 'LATE NIGHT CODING // 02:34 AM',
    track: 'NOW PLAYING: Lo-Fi Synth & Binary Dreams'
  };

  const cols = 75;
  const rows = 11;
  const sq = 13;
  const gap = 3;
  const step = sq + gap;
  const gx = 41;
  const gy = 36;

  const buildingProfile = [
    3, 3, 5, 5, 5, 2, 2, 4, 4, 6, 6, 6, 3, 2, 5, 5, 7, 7, 7, 7, 4, 3, 2, 5, 5,
    6, 6, 4, 4, 8, 8, 8, 5, 3, 3, 6, 6, 7, 7, 4, 2, 4, 5, 5, 3, 2, 6, 6, 7, 7,
    5, 4, 3, 5, 5, 4, 3, 2, 4, 4, 6, 6, 5, 3, 3, 5, 5, 4, 2, 3, 5, 5, 4, 3, 3
  ];

  const stars = [
    [2, 1], [16, 1], [23, 2], [29, 0], [36, 1], [42, 0], [49, 2],
    [13, 3], [21, 0], [34, 2], [45, 1], [54, 0], [60, 1], [67, 0]
  ];
  const starMap = new Map(stars.map(([c, r], i) => [`${c},${r}`, i]));

  const meteorCells = [
    [35, 1, 2], [36, 1, 3], [37, 2, 3], [38, 2, 4], [39, 3, 4]
  ];
  const meteorMap = new Map(meteorCells.map(([c, r, lvl], i) => [`${c},${r}`, { lvl, idx: i }]));

  const sceneRects = [];
  const delayRules = [];
  const seed = hashSeed(`${config.username}|skyline`);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = gx + c * step;
      const y = gy + r * step;
      const fromBottom = rows - r;
      const bHeight = buildingProfile[c % buildingProfile.length];

      const mr = r;
      const mc = c - 5;
      const moonCh =
        mr >= 0 && mr < PIXEL_MOON.length && mc >= 0 && mc < PIXEL_MOON[0].length
          ? PIXEL_MOON[mr][mc]
          : '.';

      if (moonCh !== '.') {
        const lvl = Number(moonCh);
        sceneRects.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.6" fill="${theme.squares[lvl]}" class="sc-moon"/>`
        );
        continue;
      }

      const mHit = meteorMap.get(`${c},${r}`);
      if (mHit) {
        sceneRects.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.6" fill="${theme.squares[mHit.lvl]}" class="sc-meteor sm${mHit.idx}"/>`
        );
        continue;
      }

      if (fromBottom <= bHeight) {
        const winHash = ((seed + r * 53 + c * 97) >>> 0) % 100;
        const isWindow = fromBottom < bHeight && fromBottom > 1 && winHash < 24;
        const lvl = isWindow ? (winHash < 9 ? 4 : 3) : fromBottom === bHeight ? 2 : 1;
        const b = Math.min(18, Math.floor(c / 4));
        const winCls = isWindow ? ` sc-win sw${winHash % 6}` : '';
        sceneRects.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.6" fill="${theme.squares[lvl]}" class="sc-bldg sb${b}${winCls}"/>`
        );
      } else if (starMap.has(`${c},${r}`)) {
        const sIdx = starMap.get(`${c},${r}`);
        sceneRects.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.6" fill="${theme.squares[3]}" class="sc-star st${sIdx % 6}"/>`
        );
      } else {
        sceneRects.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.6" fill="${theme.squares[0]}" opacity="0.55"/>`
        );
      }
    }
  }

  for (let b = 0; b <= 18; b++) {
    delayRules.push(`.sb${b}{animation-delay:${(b * 0.055).toFixed(3)}s;}`);
  }
  for (let i = 0; i < 6; i++) {
    delayRules.push(`.st${i}{animation-delay:${(0.3 + i * 0.25).toFixed(2)}s;}`);
    delayRules.push(`.sw${i}{animation-delay:${(0.5 + i * 0.18).toFixed(2)}s;}`);
  }
  for (let i = 0; i < 5; i++) {
    delayRules.push(`.sm${i}{animation-delay:${(1.4 + i * 0.1).toFixed(2)}s;}`);
  }

  const eqHeights = [2, 4, 3, 5, 4, 2, 5, 4, 3, 5, 4, 2, 3, 5, 3, 2];
  const eqRects = [];
  const eqOriginX = 834;
  const eqBaseY = 128;

  eqHeights.forEach((h, colIdx) => {
    const ex = eqOriginX + colIdx * 22;
    for (let lv = 0; lv < 5; lv++) {
      const ey = eqBaseY - (lv + 1) * 11;
      if (lv < h) {
        const shadeIdx = Math.min(4, 1 + Math.floor((lv / 4) * 3.5));
        eqRects.push(
          `<rect x="${ex}" y="${ey}" width="16" height="8" rx="2" fill="${theme.squares[shadeIdx]}" class="eqb eq${colIdx % 8}"/>`
        );
      } else {
        eqRects.push(
          `<rect x="${ex}" y="${ey}" width="16" height="8" rx="2" fill="${theme.squares[0]}" opacity="0.45"/>`
        );
      }
    }
  });
  for (let i = 0; i < 8; i++) {
    delayRules.push(`.eq${i}{animation-delay:${(i * 0.14).toFixed(2)}s;}`);
  }

  const css = `
    .sc-bldg, .sc-moon { transform-box: fill-box; transform-origin: center; animation: scRise ${duration}s cubic-bezier(.22,1,.36,1) infinite both; }
    .sc-moon { animation-delay: 0.25s; }
    .sc-star { transform-box: fill-box; transform-origin: center; animation: scTwinkle ${duration}s ease-in-out infinite both; }
    .sc-meteor { transform-box: fill-box; transform-origin: center; animation: scMeteor ${duration}s ease-out infinite both; }
    .eqb { transform-box: fill-box; transform-origin: bottom center; animation: eqPulse 2.2s ease-in-out infinite; }
    .sc-hud { animation: hudIn ${duration}s ease-out infinite both; animation-delay: 0.45s; }
    ${delayRules.join('')}
    @keyframes scRise {
      0%, 1% { opacity: 0; transform: translateY(10px) scale(0.4); }
      7%, 85% { opacity: 1; transform: translateY(0) scale(1); }
      92%, 100% { opacity: 0; transform: translateY(6px) scale(0.4); }
    }
    @keyframes scTwinkle {
      0%, 2% { opacity: 0; transform: scale(0.3); }
      10%, 40% { opacity: 0.95; transform: scale(1); }
      52% { opacity: 0.35; transform: scale(0.7); }
      65%, 85% { opacity: 0.95; transform: scale(1); }
      92%, 100% { opacity: 0; transform: scale(0.3); }
    }
    @keyframes scMeteor {
      0%, 12% { opacity: 0; transform: translate(-12px,-8px) scale(0.3); }
      18%, 34% { opacity: 1; transform: translate(0,0) scale(1); }
      42%, 62% { opacity: 0.18; transform: translate(0,0) scale(0.8); }
      68%, 85% { opacity: 0.92; transform: translate(0,0) scale(1); }
      92%, 100% { opacity: 0; transform: scale(0.3); }
    }
    @keyframes eqPulse {
      0%, 100% { opacity: 1; transform: scaleY(1); }
      50% { opacity: 0.45; transform: scaleY(0.55); }
    }
    @keyframes hudIn {
      0%, 2% { opacity: 0; transform: translateY(8px); }
      10%, 86% { opacity: 1; transform: translateY(0); }
      92%, 100% { opacity: 0; transform: translateY(4px); }
    }
  `;

  const body = [
    cardFrame(W, H, theme),
    `<rect x="30" y="26" width="1220" height="192" rx="12" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
    `<g>${sceneRects.join('')}</g>`,
    `<g class="sc-hud">`,
    `<rect x="814" y="42" width="416" height="126" rx="10" fill="${theme.card}" fill-opacity="0.93" stroke="${theme.accent}" stroke-width="1.2"/>`,
    `<rect x="834" y="57" width="8" height="8" rx="1.8" fill="${theme.accentPeak}"/>`,
    `<text x="850" y="65" class="mono bold" font-size="11.5" fill="${theme.accentPeak}">${esc(scene.label)}</text>`,
    `<g>${eqRects.join('')}</g>`,
    `<line x1="834" y1="138" x2="1210" y2="138" stroke="${theme.border}" stroke-width="1"/>`,
    `<text x="834" y="156" class="mono" font-size="11.5" fill="${theme.secondary}">${esc(truncateText(scene.track, 48))}</text>`,
    `</g>`
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: `${scene.label} - Pixel Anime Night Skyline`,
    css,
    body
  });
}

// ============================================================================
// CARD 7C: MANIFESTO / QUOTE BANNER (Full width: 1280 x 148)
// ============================================================================
async function renderQuoteCard(config, theme) {
  const W = 1280;
  const H = 148;
  const duration = 12;
  const quote = config.quote || {
    prompt: `${config.username}@research:~$ cat motto.txt`,
    text: '"Every system has a way in, every puzzle has a solution."',
    status: 'OPEN TO COLLAB'
  };

  const tickerCount = 44;
  const topStrip = [];
  const botStrip = [];
  const delayRules = [];
  const seed = hashSeed(quote.text);

  for (let i = 0; i < tickerCount; i++) {
    const x = 36 + i * 28;
    const lvlTop = ((seed + i * 19) >>> 0) % 5;
    const lvlBot = ((seed + (tickerCount - i) * 23) >>> 0) % 5;
    const bTop = i % 15;
    const bBot = (tickerCount - 1 - i) % 15;
    topStrip.push(
      `<rect x="${x}" y="18" width="16" height="5" rx="1.8" fill="${theme.squares[lvlTop]}" class="qtk qt${bTop}"/>`
    );
    botStrip.push(
      `<rect x="${x}" y="${H - 23}" width="16" height="5" rx="1.8" fill="${theme.squares[lvlBot]}" class="qtk qt${bBot}"/>`
    );
  }
  for (let b = 0; b < 15; b++) {
    delayRules.push(`.qt${b}{animation-delay:${(b * 0.065).toFixed(3)}s;}`);
  }

  const cleanQuote = truncateText(quote.text, 66);
  const cursorX = Math.min(W - 250, 40 + cleanQuote.length * 11.15 + 6);

  const css = `
    .qtk { transform-box: fill-box; transform-origin: center; animation: qtPop ${duration}s ease-out infinite both; }
    ${delayRules.join('')}
    @keyframes qtPop {
      0%, 1% { opacity: 0; transform: scaleX(0.2); }
      7%, 85% { opacity: 1; transform: scaleX(1); }
      92%, 100% { opacity: 0; transform: scaleX(0.2); }
    }
    .qline { animation: qIn ${duration}s ease-out infinite both; }
    .ql1 { animation-delay: 0.25s; }
    .ql2 { animation-delay: 0.55s; }
    @keyframes qIn {
      0%, 2% { opacity: 0; transform: translateX(-10px); }
      10%, 86% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; transform: translateX(4px); }
    }
    .qcursor { animation: qBlink 1.1s steps(2, start) infinite; }
    @keyframes qBlink {
      0%, 49% { opacity: 1; }
      50%, 100% { opacity: 0.15; }
    }
  `;

  const statusText = quote.status || 'OPEN TO COLLAB';
  const badgeW = Math.max(150, statusText.length * 8 + 40);
  const badgeX = W - 36 - badgeW;

  const body = [
    cardFrame(W, H, theme),
    topStrip.join(''),
    botStrip.join(''),
    `<g class="qline ql1">`,
    `<rect x="40" y="47" width="8" height="8" rx="1.8" fill="${theme.accent}"/>`,
    `<text x="56" y="55" class="mono" font-size="12.5" fill="${theme.secondary}">${esc(quote.prompt)}</text>`,
    `</g>`,
    `<g class="qline ql2">`,
    `<text x="40" y="96" class="mono bold" font-size="19" fill="${theme.text}">${esc(cleanQuote)}</text>`,
    `<rect x="${cursorX.toFixed(1)}" y="78" width="10" height="20" rx="2" fill="${theme.accentPeak}" class="qcursor"/>`,
    `</g>`,
    `<g class="qline ql2">`,
    `<rect x="${badgeX}" y="60" width="${badgeW}" height="34" rx="8" fill="${theme.badgeBg}" stroke="${theme.accent}" stroke-width="1"/>`,
    `<rect x="${badgeX + 14}" y="72.5" width="9" height="9" rx="2" fill="${theme.accentPeak}" class="qcursor"/>`,
    `<text x="${badgeX + 32}" y="81.5" class="mono bold" font-size="12" fill="${theme.text}">${esc(statusText)}</text>`,
    `</g>`
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: `${quote.text} - ${statusText}`,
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
    pictureTag('anime-banner', `${config.anime?.title || 'Kaiser Impact'} - Pixel Blue Rose and Anime HUD`, '100%'),
    `</p>`,
    ``,
    `<p align="center">`,
    pictureTag('anime-universe', 'Anime Universe Pixel Hall of Fame - Blue Lock, Naruto, Dragon Ball, Haikyuu, Conan, Doraemon, One Piece, Jujutsu Kaisen', '100%'),
    `</p>`,
    ``,
    `<p align="center">`,
    pictureTag('about', `About ${config.headerName} as a git log graph`, '100%'),
    `</p>`,
    ``,
    `<p align="center">`,
    pictureTag('focus', `Focus areas and engineering domains for ${config.headerName}`, '100%'),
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
    pictureTag('rhythm', `Weekly coding rhythm for @${config.username}`, '49%'),
    pictureTag('momentum', `Monthly contribution momentum for @${config.username}`, '49%'),
    `</p>`,
    ``,
    `<p align="center">`,
    pictureTag('anime-quests', `Anime RPG quest log for ${config.headerName}`, '100%'),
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
    pictureTag('anime-scene', `Pixel anime night skyline and lo-fi coding HUD for ${config.headerName}`, '100%'),
    `</p>`,
    ``,
    `<p align="center">`,
    pictureTag('quote', `Manifesto quote by ${config.headerName}`, '100%'),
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
async function loadGithubData() {
  try {
    const raw = await fs.readFile(DATA_PATH, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function resolvePortraitPath(config) {
  if (config.useGithubAvatar !== false) {
    try {
      await fs.access(LIVE_AVATAR_PATH);
      return LIVE_AVATAR_PATH;
    } catch {
      // Fall back to local photo when live avatar hasn't been fetched in this run
    }
  }
  return path.resolve(ROOT, config.photo || 'profile/avatar.jpg');
}

async function main() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  const data = await loadGithubData();

  const photoPath = await resolvePortraitPath(config);
  const portrait = await processPortraitGrid(photoPath, 40);

  await fs.mkdir(CARDS_DIR, { recursive: true });

  if (!data) {
    console.log(
      'No profile/data/github.json found — skipping live-data cards (stats, languages, streak, rhythm, momentum, about) so existing real GitHub data is never overwritten with fake sample data.'
    );
  }

  const outputs = [];
  for (const mode of ['light', 'dark']) {
    const theme = getTheme(config, mode);
    const cards = [
      ['header', await renderHeaderCard(config, portrait, theme)],
      ['anime-banner', await renderAnimeBannerCard(config, theme)],
      ['anime-universe', await renderAnimeUniverseCard(config, theme)],
      ['focus', await renderFocusCard(config, theme)],
      ['stack', await renderStackCard(config, theme)],
      ['anime-quests', await renderAnimeQuestsCard(config, theme)],
      ['projects-header', await renderProjectsHeaderCard(config, theme)],
      ['anime-scene', await renderAnimeSceneCard(config, theme)],
      ['quote', await renderQuoteCard(config, theme)],
      ['footer', await renderFooterCard(theme)]
    ];

    if (data) {
      cards.push(
        ['about', await renderAboutCard(config, data, theme)],
        ['stats', await renderStatsCard(data, theme)],
        ['languages', await renderLanguagesCard(data, theme)],
        ['streak', await renderStreakCard(data, theme)],
        ['rhythm', await renderRhythmCard(data, theme)],
        ['momentum', await renderMomentumCard(data, theme)]
      );
    }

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
