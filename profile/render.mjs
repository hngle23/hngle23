import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';
import { buildEmbeddedFontCss } from './lib/font.mjs';
import { getIconBrandColor, renderIconSvg } from './lib/icons.mjs';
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
  JavaScript: '#EAB308',
  Python: '#3776AB',
  PHP: '#777BB4',
  Go: '#00ADD8',
  Rust: '#DEA584',
  GLSL: '#5686A5',
  CSS: '#8B5CF6',
  HTML: '#E34C26',
  C: '#64748B',
  'C++': '#F34B7D',
  Java: '#B07219',
  Ruby: '#CC342D',
  Shell: '#22C55E',
  Swift: '#F05138',
  Kotlin: '#A97BFF'
};

const GITHUB_GREEN = {
  light: ['#E3EFF8', '#9BE9A8', '#40C463', '#30A14E', '#216E39'],
  dark: ['#122234', '#0E4429', '#006D32', '#26A641', '#39D353']
};

function hexToRgbNorm(hex) {
  const clean = (hex || '#1278DC').replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  return [r.toFixed(3), g.toFixed(3), b.toFixed(3)];
}

/**
 * Pure SVG 1.1 1D-LUT filter that maps any full-color artwork cleanly into
 * the 7-shade Kaiser Ice-Blue palette (preserving natural luminance in both light & dark modes).
 */
function buildKaiserBlueFilterDef(filterId, theme) {
  // portraitShades is ordered brightest [0] -> darkest [6]; reverse for luminance 0..1 LUT
  const ramp = [...theme.portraitShades].reverse();
  const rVals = [];
  const gVals = [];
  const bVals = [];
  for (const hex of ramp) {
    const [r, g, b] = hexToRgbNorm(hex);
    rVals.push(r);
    gVals.push(g);
    bVals.push(b);
  }
  return [
    `<filter id="${filterId}" color-interpolation-filters="sRGB">`,
    `<feColorMatrix type="saturate" values="0"/>`,
    `<feComponentTransfer>`,
    `<feFuncR type="table" tableValues="${rVals.join(' ')}"/>`,
    `<feFuncG type="table" tableValues="${gVals.join(' ')}"/>`,
    `<feFuncB type="table" tableValues="${bVals.join(' ')}"/>`,
    `</feComponentTransfer>`,
    `</filter>`
  ].join('');
}

function getLangNaturalColor(langName, theme) {
  const raw = LANG_COLORS[langName];
  if (raw) {
    if (theme.mode === 'light' && langName === 'JavaScript') return '#CA8A04';
    return raw;
  }
  const fallback =
    theme.mode === 'light'
      ? ['#059669', '#D97706', '#7C3AED', '#E11D48', '#0284C7']
      : ['#34D399', '#FBBF24', '#A78BFA', '#FB7185', '#38BDF8'];
  return fallback[hashSeed(langName || 'x') % fallback.length];
}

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
// CARD 1: HEADER (1280 x 420) — True Avatar & Green HNGLE <-> Kaiser Blue Loop
// ============================================================================
async function renderHeaderCard(config, portrait, theme) {
  const W = 1280;
  const H = 420;
  const duration = 14;
  const gh = GITHUB_GREEN[theme.mode];

  // Left: 40x40 portrait grid of rounded squares
  // Background stays empty squares; foreground builds in REAL avatar colors then sweeps into Kaiser Ice-Blue!
  const pSize = 7;
  const pGap = 1.5;
  const pStep = pSize + pGap; // 8.5 -> 40*8.5 - 1.5 = 338.5
  const pOriginX = 41;
  const pOriginY = 41;
  const bgPortraitRects = [];
  const fgPortraitWaves = Array.from({ length: 16 }, () => []);

  for (let r = 0; r < portrait.height; r++) {
    for (let c = 0; c < portrait.width; c++) {
      const shadeIdx = portrait.grid[r][c];
      const x = (pOriginX + c * pStep).toFixed(1);
      const y = (pOriginY + r * pStep).toFixed(1);
      if (shadeIdx < 0) {
        bgPortraitRects.push(`<use href="#psq" x="${x}" y="${y}" fill="${theme.squares[0]}"/>`);
      } else {
        const wave = Math.min(15, Math.floor(((r + c) / (portrait.width + portrait.height - 2)) * 16));
        const realHex = portrait.colorGrid?.[r]?.[c] || theme.portraitShades[shadeIdx];
        fgPortraitWaves[wave].push(`<use href="#psq" x="${x}" y="${y}" fill="${realHex}"/>`);
      }
    }
  }

  const fgPortraitMarkup = fgPortraitWaves
    .map((cells, i) => `<g class="pw pw${i}">${cells.join('')}</g>`)
    .join('\n');

  // Right: 5x7 pixel name + ghost secondary word inside chaotic contribution scatter (49x11 grid)
  // Act 1 (0%..46%): Classic GitHub Green contribution graph -> bright green HNGLE
  // Act 2 (50%..86%): Kaiser Ice-Blue chaotic scatter with readable ghost HNGLE23!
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
        const roleCls = inGhost ? 'nc-both' : `nc-only-${chaosLvl}`;
        gridCells.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.8" fill="${gh[4]}" class="nc ${roleCls} nc${colBucket}"/>`
        );
        nameClipRects.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.8"/>`
        );
      } else if (inGhost) {
        const gCol = Math.max(0, c - ghostBuilt.colOffset);
        const gBucket = Math.min(11, Math.floor((gCol / Math.max(1, ghostBuilt.nameWidth - 1)) * 11));
        gridCells.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.8" fill="${gh[1]}" class="gh ghl${randLvl} gw${gBucket}"/>`
        );
      } else {
        const restFill = chaosLvl === 0 ? gh[0] : gh[1];
        gridCells.push(
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.8" fill="${restFill}" class="bgc bg${randLvl}_${chaosLvl} bgw${wave}"/>`
        );
      }
    }
  }

  const pwRules = Array.from({ length: 16 }, (_, i) => `.pw${i}{animation-delay:${(i * 0.06).toFixed(3)}s;}`).join('');
  const bgwRules = Array.from({ length: 12 }, (_, i) => `.bgw${i}{animation-delay:${(i * 0.04).toFixed(3)}s;}`).join('');
  const gwRules = Array.from({ length: 12 }, (_, i) => `.gw${i}{animation-delay:${(i * 0.045).toFixed(3)}s;}`).join('');
  const ncRules = Array.from({ length: 24 }, (_, i) => `.nc${i}{animation-delay:${(i * 0.036).toFixed(3)}s;}`).join('');

  // Background cells: GitHub Green chaotic in Act 1 -> Kaiser Blue chaotic in Act 2
  const bgKeyframes = [];
  for (let rl = 0; rl <= 3; rl++) {
    for (let cl = 0; cl <= 2; cl++) {
      const act1Color = cl === 0 ? gh[0] : gh[1];
      const act2Color = theme.squares[cl];
      const act2Op = cl === 2 ? '0.65' : cl === 1 ? '0.84' : '0.94';
      bgKeyframes.push(`
        .bg${rl}_${cl} { animation: bgK${rl}_${cl} ${duration}s ease infinite both; }
        @keyframes bgK${rl}_${cl} {
          0% { opacity: 0; transform: scale(0.3); fill: ${gh[rl]}; }
          4%, 11% { opacity: 1; transform: scale(1); fill: ${gh[rl]}; }
          18%, 48% { opacity: ${cl === 0 ? '0.95' : '0.72'}; transform: scale(1); fill: ${act1Color}; }
          56%, 85% { opacity: ${act2Op}; transform: scale(1); fill: ${act2Color}; }
          92%, 100% { opacity: 0; transform: scale(0.35); fill: ${theme.squares[0]}; }
        }
      `);
    }
  }

  // Ghost word cells: GitHub Green noise in Act 1 -> glowing Kaiser Ice-Blue ghost word in Act 2
  const ghostKeyframes = [];
  const ghostLitColor = theme.squares[3];
  for (let rl = 0; rl <= 3; rl++) {
    const act1Color = rl >= 2 ? gh[1] : gh[0];
    ghostKeyframes.push(`
      .ghl${rl} { animation: ghK${rl} ${duration}s ease infinite both; }
      @keyframes ghK${rl} {
        0% { opacity: 0; transform: scale(0.3); fill: ${gh[rl]}; }
        4%, 11% { opacity: 1; transform: scale(1); fill: ${gh[rl]}; }
        18%, 48% { opacity: 0.72; transform: scale(1); fill: ${act1Color}; }
        56% { opacity: 0.96; transform: scale(1.06); fill: ${ghostLitColor}; }
        60%, 85% { opacity: 0.9; transform: scale(1); fill: ${ghostLitColor}; }
        92%, 100% { opacity: 0; transform: scale(0.35); fill: ${theme.squares[0]}; }
      }
    `);
  }

  // Main name cells: bright GitHub Green HNGLE in Act 1 -> Kaiser Ice-Blue ghost or scatter in Act 2
  const ncOnlyKeyframes = [0, 1, 2]
    .map((cl) => {
      const act2Color = theme.squares[cl];
      const act2Op = cl === 2 ? '0.65' : cl === 1 ? '0.84' : '0.94';
      return `
        .nc-only-${cl} { animation: ncOnly${cl} ${duration}s cubic-bezier(.22,1,.36,1) infinite both; }
        @keyframes ncOnly${cl} {
          0% { opacity: 0; transform: scale(0.35); fill: ${gh[1]}; }
          4%, 10% { opacity: 1; transform: scale(1); fill: ${gh[2]}; }
          14% { opacity: 1; transform: scale(1.14); fill: ${gh[4]}; }
          18%, 48% { opacity: 1; transform: scale(1); fill: ${gh[4]}; }
          56%, 85% { opacity: ${act2Op}; transform: scale(1); fill: ${act2Color}; }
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
        `<rect x="${1126 + idx * 14}" y="44" width="10" height="10" rx="2" fill="${gh[idx]}" class="leg-sq ls${idx}"/>`
    )
    .join('');

  const legendDualCss = theme.squares
    .map(
      (col, idx) =>
        `.ls${idx}{animation:lSwap${idx} ${duration}s ease infinite;}@keyframes lSwap${idx}{0%,46%{fill:${gh[idx]};}55%,88%{fill:${col};}95%,100%{fill:${gh[idx]};}}`
    )
    .join('');

  const clipId = `name-clip-${theme.mode}`;
  const sheenGradId = `sheen-grad-${theme.mode}`;
  const ptBlueFilterId = `pt-kaiser-${theme.mode}`;
  const ptSweepId = `pt-sweep-${theme.mode}`;
  const gridRightX = gOriginX + gridCols * step;

  const css = `
    .pw { animation: portraitWave ${duration}s cubic-bezier(.22,1,.36,1) infinite both; }
    ${pwRules}
    @keyframes portraitWave {
      0%, 1% { opacity: 0; transform: translateY(6px); }
      7%, 86% { opacity: 1; transform: translateY(0); }
      92%, 100% { opacity: 0; transform: translateY(3px); }
    }

    .pt-sweep-rect { transform: translateX(-360px); animation: ptBlueSweep ${duration}s ease-in-out infinite; }
    @keyframes ptBlueSweep {
      0%, 45% { transform: translateX(-360px); }
      56%, 86% { transform: translateX(0px); }
      94%, 100% { transform: translateX(360px); }
    }

    .bgc, .gh, .nc { transform-box: fill-box; transform-origin: center; }
    ${bgKeyframes.join('\n')}
    ${ghostKeyframes.join('\n')}
    ${ncOnlyKeyframes}

    .nc-both { animation: ncBoth ${duration}s cubic-bezier(.22,1,.36,1) infinite both; }
    @keyframes ncBoth {
      0% { opacity: 0; transform: scale(0.35); fill: ${gh[1]}; }
      4%, 10% { opacity: 1; transform: scale(1); fill: ${gh[2]}; }
      14% { opacity: 1; transform: scale(1.14); fill: ${gh[4]}; }
      18%, 48% { opacity: 1; transform: scale(1); fill: ${gh[4]}; }
      56%, 85% { opacity: 0.9; transform: scale(1); fill: ${ghostLitColor}; }
      92%, 100% { opacity: 0; transform: scale(0.35); fill: ${theme.squares[0]}; }
    }

    ${bgwRules}
    ${gwRules}
    ${ncRules}
    ${legendDualCss}

    .hdr-dot { animation: dotSwap ${duration}s ease infinite; }
    @keyframes dotSwap { 0%, 46% { fill: ${gh[3]}; } 55%, 88% { fill: ${theme.accent}; } 95%, 100% { fill: ${gh[3]}; } }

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
    `<rect id="psq" width="${pSize}" height="${pSize}" rx="1.6"/>`,
    `<g id="pt-fg">${fgPortraitMarkup}</g>`,
    buildKaiserBlueFilterDef(ptBlueFilterId, theme),
    `<clipPath id="${ptSweepId}"><rect x="34" y="34" width="354" height="354" class="pt-sweep-rect"/></clipPath>`,
    `<clipPath id="${clipId}">${nameClipRects.join('')}</clipPath>`,
    `<linearGradient id="${sheenGradId}" x1="0%" y1="0%" x2="100%" y2="25%">`,
    `<stop offset="0%" stop-color="${sheenColor}" stop-opacity="0"/>`,
    `<stop offset="45%" stop-color="${sheenColor}" stop-opacity="0.78"/>`,
    `<stop offset="55%" stop-color="${sheenColor}" stop-opacity="0.9"/>`,
    `<stop offset="100%" stop-color="${sheenColor}" stop-opacity="0"/>`,
    `</linearGradient>`,
    `</defs>`,
    cardFrame(W, H, theme),
    // Portrait outer frame (True original avatar colors -> Kaiser Ice-Blue sweep!)
    `<rect x="30" y="30" width="361" height="360" rx="12" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
    `<g>${bgPortraitRects.join('')}</g>`,
    `<use href="#pt-fg"/>`,
    `<g clip-path="url(#${ptSweepId})"><use href="#pt-fg" filter="url(#${ptBlueFilterId})"/></g>`,
    // Top bar above pixel grid
    `<rect x="432" y="45" width="9" height="9" rx="2" fill="${gh[3]}" class="hdr-dot"/>`,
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
    `<rect x="436" y="${locY - 8}" width="4" height="4" rx="0.8" fill="${gh[3]}" class="hdr-dot"/>`,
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
// CARD 2: ABOUT - git log --graph (1280 x dynamic) — Classic Git Colors <-> Kaiser Blue
// ============================================================================
async function renderAboutCard(config, data, theme) {
  const W = 1280;
  const useLiveCommits = Boolean(data && Array.isArray(data.recentCommits) && data.recentCommits.length > 0);
  const commits = (useLiveCommits ? data.recentCommits : config.about || []).slice(0, 5);
  const rowH = 50;
  const startY = 104;
  const H = Math.max(260, startY + commits.length * rowH + 22);
  const duration = 14;

  const gitHashCol = theme.mode === 'light' ? '#B45309' : '#FBBF24';
  const gitHeadCol = theme.mode === 'light' ? '#047857' : '#34D399';
  const gitLineCol = theme.mode === 'light' ? '#059669' : '#10B981';
  const dotColors = ['#F43F5E', '#F59E0B', '#22C55E'];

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
    const delay = (0.2 + idx * 0.32).toFixed(2);
    delayRules.push(`.cm${idx}{animation-delay:${delay}s;}`);

    const nodeSvg = isHead
      ? `<rect x="${lineX - 7}" y="${y - 7}" width="14" height="14" rx="3" fill="${gitHeadCol}" stroke="${theme.card}" stroke-width="2" class="git-head-node"/>`
      : `<rect x="${lineX - 6}" y="${y - 6}" width="12" height="12" rx="2.5" fill="${gitLineCol}" stroke="${theme.card}" stroke-width="2" class="git-sub-node"/>`;

    const refBadge = isHead
      ? [
          `<rect x="158" y="${y - 12}" width="116" height="22" rx="5" fill="${theme.badgeBg}" stroke="${gitHeadCol}" stroke-width="1" class="git-head-border"/>`,
          `<text x="216" y="${y + 3}" text-anchor="middle" class="mono bold git-head-txt" font-size="11.5" fill="${gitHeadCol}">(HEAD -&gt; main)</text>`
        ].join('')
      : '';

    const msgX = isHead ? 288 : 158;

    rowsSvg.push(
      `<g class="commit-row cm${idx}">`,
      nodeSvg,
      `<text x="84" y="${y + 4.5}" class="mono bold git-hash" font-size="13.5" fill="${gitHashCol}">${esc(hash)}</text>`,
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
      0%, 2% { stroke-dashoffset: ${lineLen}; opacity: 0.4; stroke: ${gitLineCol}; }
      18%, 46% { stroke-dashoffset: 0; opacity: 1; stroke: ${gitLineCol}; }
      55%, 86% { stroke-dashoffset: 0; opacity: 1; stroke: ${theme.accent}; }
      92%, 100% { stroke-dashoffset: ${lineLen}; opacity: 0; stroke: ${gitLineCol}; }
    }
    .commit-row { animation: commitIn ${duration}s cubic-bezier(.22,1,.36,1) infinite both; }
    ${delayRules.join('')}
    @keyframes commitIn {
      0%, 2% { opacity: 0; transform: translateX(-10px); }
      8%, 85% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; transform: translateX(6px); }
    }
    .git-hash { animation: hashSwap ${duration}s ease infinite; }
    @keyframes hashSwap { 0%, 46% { fill: ${gitHashCol}; } 55%, 88% { fill: ${theme.accent}; } 95%, 100% { fill: ${gitHashCol}; } }
    .git-head-node, .git-head-txt { animation: headSwap ${duration}s ease infinite; }
    @keyframes headSwap { 0%, 46% { fill: ${gitHeadCol}; } 55%, 88% { fill: ${theme.accentPeak}; } 95%, 100% { fill: ${gitHeadCol}; } }
    .git-head-border { animation: headBdr ${duration}s ease infinite; }
    @keyframes headBdr { 0%, 46% { stroke: ${gitHeadCol}; } 55%, 88% { stroke: ${theme.accent}; } 95%, 100% { stroke: ${gitHeadCol}; } }
    .git-sub-node { animation: subSwap ${duration}s ease infinite; }
    @keyframes subSwap { 0%, 46% { fill: ${gitLineCol}; } 55%, 88% { fill: ${theme.squares[2]}; } 95%, 100% { fill: ${gitLineCol}; } }
    .td0 { animation: tdSwap0 ${duration}s ease infinite; }
    .td1 { animation: tdSwap1 ${duration}s ease infinite; }
    .td2 { animation: tdSwap2 ${duration}s ease infinite; }
    @keyframes tdSwap0 { 0%, 46% { fill: ${dotColors[0]}; } 55%, 88% { fill: ${theme.squares[1]}; } 95%, 100% { fill: ${dotColors[0]}; } }
    @keyframes tdSwap1 { 0%, 46% { fill: ${dotColors[1]}; } 55%, 88% { fill: ${theme.squares[2]}; } 95%, 100% { fill: ${dotColors[1]}; } }
    @keyframes tdSwap2 { 0%, 46% { fill: ${dotColors[2]}; } 55%, 88% { fill: ${theme.squares[3]}; } 95%, 100% { fill: ${dotColors[2]}; } }
  `;

  const body = [
    cardFrame(W, H, theme),
    `<path d="M16 1 H${W - 16} A15 15 0 0 1 ${W - 1} 16 V53 H1 V16 A15 15 0 0 1 16 1 Z" fill="${theme.surface}"/>`,
    `<line x1="1" y1="53" x2="${W - 1}" y2="53" stroke="${theme.border}" stroke-width="1"/>`,
    `<rect x="34" y="22" width="10" height="10" rx="2" fill="${gitHeadCol}" class="git-head-node"/>`,
    `<text x="54" y="31.5" class="mono bold" font-size="13.5" fill="${theme.text}">$ git log --graph --oneline --decorate</text>`,
    `<rect x="${W - 86}" y="22" width="10" height="10" rx="2" fill="${dotColors[0]}" class="td0"/>`,
    `<rect x="${W - 68}" y="22" width="10" height="10" rx="2" fill="${dotColors[1]}" class="td1"/>`,
    `<rect x="${W - 50}" y="22" width="10" height="10" rx="2" fill="${dotColors[2]}" class="td2"/>`,
    commits.length > 1
      ? `<line x1="${lineX}" y1="${firstNodeY}" x2="${lineX}" y2="${lastNodeY}" stroke="${gitLineCol}" stroke-width="3" stroke-linecap="square" class="branch-line"/>`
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
// CARD 2B: FOCUS & DOMAINS (Full width: 1280 x 258) — Domain Colors <-> Kaiser Blue
// ============================================================================
async function renderFocusCard(config, theme) {
  const W = 1280;
  const H = 258;
  const duration = 14;
  const domains = (config.focus || []).slice(0, 3);
  if (domains.length === 0) {
    return renderFooterCard(theme);
  }

  const domainPalettes =
    theme.mode === 'light'
      ? [
          ['#F1E2DD', '#FDA4AF', '#FB7185', '#E11D48', '#9F1239'],
          ['#EDE9FE', '#C4B5FD', '#A78BFA', '#7C3AED', '#5B21B6'],
          ['#DCFCE7', '#86EFAC', '#34D399', '#059669', '#065F46']
        ]
      : [
          ['#122234', '#4C0519', '#9F1239', '#F43F5E', '#FDA4AF'],
          ['#122234', '#2E1065', '#6D28D9', '#A855F7', '#DDD6FE'],
          ['#122234', '#064E3B', '#047857', '#10B981', '#A7F3D0']
        ];

  const padX = 40;
  const gap = 20;
  const cardW = Math.floor((W - padX * 2 - gap * (domains.length - 1)) / domains.length);
  const cardH = 166;
  const cardY = 64;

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
  const colorRules = [];

  domains.forEach((dom, idx) => {
    const x = padX + idx * (cardW + gap);
    const pal = domainPalettes[idx % domainPalettes.length];
    const delay = (0.15 + idx * 0.25).toFixed(2);
    delayRules.push(`.fp${idx}{animation-delay:${delay}s;}`);

    for (let lv = 1; lv <= 4; lv++) {
      colorRules.push(
        `.fc_${idx}_${lv}{animation:fCol_${idx}_${lv} ${duration}s ease infinite both;}@keyframes fCol_${idx}_${lv}{0%,2%{opacity:0;transform:scale(0.25);fill:${pal[lv]};}9%,46%{opacity:1;transform:scale(1);fill:${pal[lv]};}55%,85%{opacity:1;transform:scale(1);fill:${theme.squares[lv]};}92%,100%{opacity:0;transform:scale(0.25);fill:${pal[lv]};}}`
      );
    }
    colorRules.push(
      `.fbar${idx}{animation:fBarSwap${idx} ${duration}s ease infinite;}@keyframes fBarSwap${idx}{0%,46%{fill:${pal[3]};}55%,88%{fill:${theme.accent};}95%,100%{fill:${pal[3]};}}`
    );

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
        if (lvl === 0) {
          matrixRects.push(
            `<rect x="${mx}" y="${my}" width="7.5" height="7.5" rx="1.8" fill="${theme.squares[0]}"/>`
          );
        } else {
          matrixRects.push(
            `<rect x="${mx}" y="${my}" width="7.5" height="7.5" rx="1.8" fill="${pal[lvl]}" class="fmsq fc_${idx}_${lvl} fm${b}"/>`
          );
        }
      }
    }

    const itemsSvg = (dom.items || [])
      .slice(0, 3)
      .map((item, j) => {
        const iy = cardY + 92 + j * 24;
        return [
          `<rect x="${x + 20}" y="${iy - 8}" width="6" height="6" rx="1.4" fill="${pal[3]}" class="fbar${idx}"/>`,
          `<text x="${x + 34}" y="${iy - 1}" class="mono" font-size="12.5" fill="${theme.text}">${esc(truncateText(item, 36))}</text>`
        ].join('');
      })
      .join('');

    panelsSvg.push(
      `<g class="fpanel fp${idx}">`,
      `<rect x="${x}" y="${cardY}" width="${cardW}" height="${cardH}" rx="12" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
      `<rect x="${x}" y="${cardY + 18}" width="4" height="32" rx="2" fill="${pal[3]}" class="fbar${idx}"/>`,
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
    .fmsq { transform-box: fill-box; transform-origin: center; }
    ${colorRules.join('\n')}
    ${delayRules.join('')}
    @keyframes fpIn {
      0%, 2% { opacity: 0; transform: translateY(10px); }
      10%, 86% { opacity: 1; transform: translateY(0); }
      92%, 100% { opacity: 0; transform: translateY(5px); }
    }
  `;

  const body = [
    cardFrame(W, H, theme),
    `<rect x="40" y="28" width="10" height="10" rx="2" fill="${domainPalettes[0][3]}" class="fbar0"/>`,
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
// CARD 3: STACK (1280 x dynamic, 8 square tiles per row) — Brand Colors <-> Kaiser Blue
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
  const duration = 14;

  const tilesSvg = [];
  const delayRules = [];
  const brandRules = [];

  tools.forEach((tool, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = startX + c * (tile + gap);
    const y = startY + r * (tile + gap);
    const delay = (idx * 0.08).toFixed(3);
    delayRules.push(`.st${idx}{animation-delay:${delay}s;}`);

    const brandColor = getIconBrandColor(tool.icon, theme.mode);
    const blueIconColor = theme.mode === 'dark' ? theme.accentPeak : theme.accent;
    const bluePipColor = theme.squares[1 + (idx % 4)];

    brandRules.push(
      `.ico${idx}{animation:icoSwap${idx} ${duration}s ease infinite;}@keyframes icoSwap${idx}{0%,46%{fill:${brandColor};}55%,88%{fill:${blueIconColor};}95%,100%{fill:${brandColor};}}`,
      `.pip${idx}{animation:pipSwap${idx} ${duration}s ease infinite;}@keyframes pipSwap${idx}{0%,46%{fill:${brandColor};}55%,88%{fill:${bluePipColor};}95%,100%{fill:${brandColor};}}`
    );

    const iconSize = 40;
    const iconX = x + (tile - iconSize) / 2;
    const iconY = y + 32;

    tilesSvg.push(
      `<g class="stack-tile st${idx}">`,
      `<rect x="${x}" y="${y}" width="${tile}" height="${tile}" rx="12" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
      `<rect x="${x + tile - 16}" y="${y + 10}" width="6" height="6" rx="1.5" fill="${brandColor}" class="pip${idx}"/>`,
      renderIconSvg(tool.icon, {
        x: iconX,
        y: iconY,
        size: iconSize,
        color: brandColor,
        className: `ico${idx}`
      }),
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
    ${brandRules.join('\n')}
    @keyframes tileFlip {
      0%, 1% { opacity: 0; transform: scaleX(0.05) scaleY(0.92); }
      7%, 85% { opacity: 1; transform: scaleX(1) scaleY(1); }
      91%, 100% { opacity: 0; transform: scaleX(0.05) scaleY(0.92); }
    }
  `;

  const body = [
    cardFrame(W, H, theme),
    `<rect x="40" y="30" width="10" height="10" rx="2" fill="${getIconBrandColor(tools[0]?.icon, theme.mode)}" class="pip0"/>`,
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
// CARD 4: STATS (Half width: 630 x 340) — Semantic Colors <-> Kaiser Blue
// ============================================================================
async function renderStatsCard(data, theme) {
  const W = 630;
  const H = 340;
  const duration = 14;

  const metricPalettes =
    theme.mode === 'light'
      ? [
          ['#86EFAC', '#4ADE80', '#22C55E', '#15803D'], // Commits (Emerald)
          ['#D8B4FE', '#C084FC', '#9333EA', '#6B21A8'], // PRs (Violet)
          ['#FDBA74', '#FB923C', '#EA580C', '#9A3412'], // Issues (Orange)
          ['#FDE047', '#FACC15', '#CA8A04', '#854D0E'], // Stars (Gold)
          ['#7DD3FC', '#38BDF8', '#0284C7', '#075985']  // Repos (Cyan)
        ]
      : [
          ['#0E4429', '#006D32', '#26A641', '#39D353'], // Commits (GitHub Green)
          ['#3B0764', '#6D28D9', '#A855F7', '#D8B4FE'], // PRs (Violet)
          ['#431407', '#9A3412', '#F97316', '#FDBA74'], // Issues (Orange)
          ['#422006', '#A16207', '#EAB308', '#FEF08A'], // Stars (Gold)
          ['#083344', '#0E7490', '#06B6D4', '#A5F3FC']  // Repos (Cyan)
        ];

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
  const towerW = sq * 2 + sqGap;
  const levelStep = 18;
  const baseY = 278;
  const colSpacing = 112;
  const startCenterX = 91;

  const towersSvg = [];
  const delayRules = [];
  const colorRules = [];

  metrics.forEach((m, colIdx) => {
    const cx = startCenterX + colIdx * colSpacing;
    const tx = cx - towerW / 2;
    const natPal = metricPalettes[colIdx];

    for (let s = 1; s <= 4; s++) {
      const natCol = natPal[s - 1];
      const blueCol = theme.squares[s];
      colorRules.push(
        `.sc_${colIdx}_${s}{animation:sSwap_${colIdx}_${s} ${duration}s ease infinite;}@keyframes sSwap_${colIdx}_${s}{0%,46%{fill:${natCol};}55%,88%{fill:${blueCol};}95%,100%{fill:${natCol};}}`
      );
    }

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

    towersSvg.push(
      `<rect x="${tx - 4}" y="${baseY + 2}" width="${towerW + 8}" height="3" rx="1.5" fill="${theme.border}"/>`
    );

    for (let lv = 0; lv < blocks; lv++) {
      const y = baseY - (lv + 1) * levelStep;
      const shadeIdx = Math.min(4, 1 + Math.floor((lv / Math.max(1, maxLevels - 1)) * 3.5));
      const delay = (colIdx * 0.16 + lv * 0.08).toFixed(3);
      const cls = `b_${colIdx}_${lv}`;
      delayRules.push(`.${cls}{animation-delay:${delay}s;}`);

      towersSvg.push(
        `<g class="drop-block ${cls}">`,
        `<rect x="${tx}" y="${y}" width="${sq}" height="${sq}" rx="3" fill="${natPal[shadeIdx - 1]}" class="sc_${colIdx}_${shadeIdx}"/>`,
        `<rect x="${tx + sq + sqGap}" y="${y}" width="${sq}" height="${sq}" rx="3" fill="${natPal[shadeIdx - 1]}" class="sc_${colIdx}_${shadeIdx}"/>`,
        `</g>`
      );
    }

    const topY = baseY - blocks * levelStep - 12;
    const numDelay = (colIdx * 0.16 + blocks * 0.08 + 0.12).toFixed(3);
    delayRules.push(`.num_${colIdx}{animation-delay:${numDelay}s;}`);

    towersSvg.push(
      `<text x="${cx}" y="${topY}" text-anchor="middle" class="mono bold tower-num num_${colIdx}" font-size="16" fill="${theme.text}">${esc(formatNumber(m.value))}</text>`,
      `<text x="${cx}" y="${baseY + 24}" text-anchor="middle" class="mono" font-size="12.5" fill="${theme.secondary}">${esc(m.label)}</text>`
    );
  });

  const css = `
    .drop-block { animation: blockDrop ${duration}s cubic-bezier(.22,1,.36,1) infinite both; }
    @keyframes blockDrop {
      0%, 1% { opacity: 0; transform: translateY(-28px); }
      7%, 85% { opacity: 1; transform: translateY(0); }
      92%, 100% { opacity: 0; transform: translateY(10px); }
    }
    .tower-num { animation: numPop ${duration}s ease-out infinite both; }
    @keyframes numPop {
      0%, 2% { opacity: 0; transform: translateY(-8px); }
      7%, 85% { opacity: 1; transform: translateY(0); }
      92%, 100% { opacity: 0; transform: translateY(4px); }
    }
    ${delayRules.join('')}
    ${colorRules.join('\n')}
  `;

  const body = [
    cardFrame(W, H, theme),
    `<rect x="30" y="28" width="10" height="10" rx="2" fill="${metricPalettes[0][2]}" class="sc_0_3"/>`,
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
// CARD 5: LANGUAGES (Half width: 630 x 340) — Real GitHub Lang Colors <-> Kaiser Blue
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

  return exact.map((x) => ({ name: x.name, pct: x.floor })).filter((x) => x.pct > 0);
}

async function renderLanguagesCard(data, theme) {
  const W = 630;
  const H = 340;
  const duration = 14;

  const bluePalette = theme.languagePalette;
  const langs = distribute100Squares(data.languages);
  const langPairs = langs.map((lang, idx) => ({
    ...lang,
    natColor: getLangNaturalColor(lang.name, theme),
    blueColor: bluePalette[idx % bluePalette.length]
  }));

  const cellLangIdx = [];
  langPairs.forEach((lang, idx) => {
    for (let k = 0; k < lang.pct; k++) {
      cellLangIdx.push(idx);
    }
  });
  while (cellLangIdx.length < 100) cellLangIdx.push(-1);

  const sq = 18;
  const gap = 4;
  const step = sq + gap;
  const gx = 36;
  const gy = 84;

  const gridSvg = [];
  const delayRules = [];
  const colorRules = [];

  langPairs.forEach((lp, idx) => {
    colorRules.push(
      `.lc${idx}{animation:lColPop${idx} ${duration}s cubic-bezier(.22,1,.36,1) infinite both;}@keyframes lColPop${idx}{0%,1%{opacity:0;transform:scale(0.2);fill:${lp.natColor};}6%,46%{opacity:1;transform:scale(1);fill:${lp.natColor};}55%,85%{opacity:1;transform:scale(1);fill:${lp.blueColor};}92%,100%{opacity:0;transform:scale(0.25);fill:${lp.natColor};}}`,
      `.lsw${idx}{animation:lSwSwap${idx} ${duration}s ease infinite;}@keyframes lSwSwap${idx}{0%,46%{fill:${lp.natColor};}55%,88%{fill:${lp.blueColor};}95%,100%{fill:${lp.natColor};}}`
    );
  });

  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const x = gx + c * step;
    const y = gy + r * step;
    const bucket = Math.floor(i / 4);
    const lIdx = cellLangIdx[i];
    const fill = lIdx >= 0 ? langPairs[lIdx].natColor : theme.squares[0];
    gridSvg.push(
      `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="3.2" fill="${theme.squares[0]}" opacity="0.4"/>`,
      `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="3.2" fill="${fill}" class="lsq ${lIdx >= 0 ? `lc${lIdx}` : ''} lb${bucket}"/>`
    );
  }

  for (let b = 0; b < 25; b++) {
    delayRules.push(`.lb${b}{animation-delay:${(b * 0.07).toFixed(3)}s;}`);
  }

  const legX = 286;
  const legStartY = 104;
  const legStep = 40;
  const legendSvg = [];

  langPairs.forEach((lang, idx) => {
    const y = legStartY + idx * legStep;
    const delay = (0.3 + idx * 0.22).toFixed(2);
    delayRules.push(`.lg${idx}{animation-delay:${delay}s;}`);

    legendSvg.push(
      `<g class="leg-row lg${idx}">`,
      `<rect x="${legX}" y="${y - 12}" width="14" height="14" rx="3" fill="${lang.natColor}" class="lsw${idx}"/>`,
      `<text x="${legX + 24}" y="${y}" class="mono bold" font-size="14" fill="${theme.text}">${esc(truncateText(lang.name, 15))}</text>`,
      `<text x="${W - 36}" y="${y}" text-anchor="end" class="mono bold" font-size="14" fill="${theme.secondary}">${lang.pct}%</text>`,
      `<rect x="${legX}" y="${y + 9}" width="${W - 36 - legX}" height="4" rx="2" fill="${theme.squares[0]}"/>`,
      `<rect x="${legX}" y="${y + 9}" width="${Math.max(4, Math.round(((W - 36 - legX) * lang.pct) / 100))}" height="4" rx="2" fill="${lang.natColor}" class="lsw${idx}"/>`,
      `</g>`
    );
  });

  const css = `
    .lsq { transform-box: fill-box; transform-origin: center; }
    .leg-row { animation: legIn ${duration}s ease-out infinite both; }
    @keyframes legIn {
      0%, 2% { opacity: 0; transform: translateX(10px); }
      9%, 85% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; transform: translateX(6px); }
    }
    ${colorRules.join('\n')}
    ${delayRules.join('')}
  `;

  const body = [
    cardFrame(W, H, theme),
    `<rect x="30" y="28" width="10" height="10" rx="2" fill="${langPairs[0]?.natColor || theme.accent}" class="lsw0"/>`,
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
// CARD 6: STREAK (Full width: 1280 x 316) — GitHub Green <-> Kaiser Blue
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
  const duration = 14;
  const gh = GITHUB_GREEN[theme.mode];

  const metrics = computeStreakMetrics(data.calendar);
  const weeks = (data.calendar.weeks || []).slice(-53);
  const longestDates = metrics.longestStreak.dates;
  const longestIndexMap = new Map(longestDates.map((d, i) => [d, i]));
  const dayToLevel = buildDayLevelResolver(metrics.days);

  const sq = 12;
  const gap = 3;
  const step = sq + gap;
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
        `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.5" fill="${gh[lvl]}" class="yr yrl${lvl} yr${waveBucket}"/>`
      );

      if (longestIndexMap.has(day.date)) {
        const sIdx = longestIndexMap.get(day.date);
        const sBucket = Math.min(31, sIdx);
        streakRects.push(
          `<g class="stday sd${sBucket}">`,
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.5" fill="${gh[4]}" class="stfill"/>`,
          `<rect x="${x + 3.5}" y="${y + 3.5}" width="5" height="5" rx="1.2" fill="${theme.card}" opacity="0.72"/>`,
          `</g>`
        );
      }
    });
  });

  for (let b = 0; b <= 26; b++) {
    delayRules.push(`.yr${b}{animation-delay:${(b * 0.05).toFixed(3)}s;}`);
  }
  const streakCount = Math.min(32, longestDates.length);
  const perDayStep = streakCount > 1 ? Math.min(0.09, 1.6 / streakCount) : 0.09;
  for (let s = 0; s < streakCount; s++) {
    delayRules.push(`.sd${s}{animation-delay:${(1.75 + s * perDayStep).toFixed(3)}s;}`);
  }

  const levelCss = [0, 1, 2, 3, 4]
    .map(
      (lv) =>
        `.yrl${lv}{animation:yearLvl${lv} ${duration}s ease-out infinite both;}@keyframes yearLvl${lv}{0%,1%{opacity:0;transform:scale(0.3);fill:${gh[lv]};}5%,46%{opacity:1;transform:scale(1);fill:${gh[lv]};}55%,86%{opacity:1;transform:scale(1);fill:${theme.squares[lv]};}92%,100%{opacity:0;transform:scale(0.35);fill:${gh[lv]};}}`
    )
    .join('\n');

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
      return [
        `<g class="stat-panel sp${idx}">`,
        `<rect x="${panelX}" y="${py}" width="${panelW}" height="64" rx="10" fill="${theme.surface}" stroke="${p.highlight ? gh[3] : theme.border}" stroke-width="${p.highlight ? '1.5' : '1'}"${p.highlight ? ' class="stbdr"' : ''}/>`,
        p.highlight
          ? `<rect x="${panelX}" y="${py + 12}" width="4" height="40" rx="2" fill="${gh[4]}" class="stfill"/>`
          : '',
        `<text x="${panelX + 18}" y="${py + 23}" class="mono bold" font-size="10.5" fill="${theme.secondary}">${esc(p.title)}</text>`,
        `<text x="${panelX + 18}" y="${py + 48}" class="mono bold${p.highlight ? ' stfill' : ''}" font-size="21" fill="${p.highlight ? gh[4] : theme.text}">${esc(p.value)}</text>`,
        `<text x="${panelX + panelW - 16}" y="${py + 46}" text-anchor="end" class="mono" font-size="11" fill="${theme.secondary}">${esc(p.sub)}</text>`,
        `</g>`
      ].join('');
    })
    .join('\n');

  const legendSquares = theme.squares
    .map(
      (col, idx) =>
        `<rect x="${108 + idx * 16}" y="232" width="12" height="12" rx="2.5" fill="${gh[idx]}" class="lgsq${idx}"/>`
    )
    .join('');

  const legendSwapCss = theme.squares
    .map(
      (col, idx) =>
        `.lgsq${idx}{animation:lgSw${idx} ${duration}s ease infinite;}@keyframes lgSw${idx}{0%,46%{fill:${gh[idx]};}55%,88%{fill:${col};}95%,100%{fill:${gh[idx]};}}`
    )
    .join('');

  const css = `
    .yr { transform-box: fill-box; transform-origin: center; }
    ${levelCss}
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
    .stfill { animation: stFillSwap ${duration}s ease infinite; }
    @keyframes stFillSwap { 0%, 46% { fill: ${gh[4]}; } 55%, 88% { fill: ${theme.accentPeak}; } 95%, 100% { fill: ${gh[4]}; } }
    .stbdr { animation: stBdrSwap ${duration}s ease infinite; }
    @keyframes stBdrSwap { 0%, 46% { stroke: ${gh[3]}; } 55%, 88% { stroke: ${theme.accent}; } 95%, 100% { stroke: ${gh[3]}; } }
    .stat-panel { animation: panelIn ${duration}s ease-out infinite both; }
    .sp0 { animation-delay: 0.45s; }
    .sp1 { animation-delay: 0.8s; }
    .sp2 { animation-delay: 1.5s; }
    @keyframes panelIn {
      0%, 2% { opacity: 0; transform: translateX(12px); }
      9%, 86% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; transform: translateX(6px); }
    }
    ${legendSwapCss}
    ${delayRules.join('')}
  `;

  const body = [
    cardFrame(W, H, theme),
    `<rect x="34" y="28" width="10" height="10" rx="2" fill="${gh[3]}" class="lgsq3"/>`,
    `<text x="52" y="37.5" class="mono bold" font-size="14" fill="${theme.text}">CONTRIBUTION STREAK</text>`,
    `<text x="${W - 34}" y="37.5" text-anchor="end" class="mono" font-size="11.5" fill="${theme.secondary}">Last 53 weeks</text>`,
    `<line x1="34" y1="56" x2="${W - 34}" y2="56" stroke="${theme.border}" stroke-width="1"/>`,
    `<text x="34" y="${gy + step * 1 + 10}" class="mono" font-size="10.5" fill="${theme.secondary}">Mon</text>`,
    `<text x="34" y="${gy + step * 3 + 10}" class="mono" font-size="10.5" fill="${theme.secondary}">Wed</text>`,
    `<text x="34" y="${gy + step * 5 + 10}" class="mono" font-size="10.5" fill="${theme.secondary}">Fri</text>`,
    monthLabels.join('\n'),
    `<g>${baseRects.join('')}</g>`,
    `<g>${streakRects.join('')}</g>`,
    `<text x="68" y="242" class="mono" font-size="11" fill="${theme.secondary}">Less</text>`,
    legendSquares,
    `<text x="194" y="242" class="mono" font-size="11" fill="${theme.secondary}">More</text>`,
    `<rect x="266" y="232" width="12" height="12" rx="2.5" fill="${gh[4]}" class="stfill"/>`,
    `<rect x="269.5" y="235.5" width="5" height="5" rx="1.2" fill="${theme.card}" opacity="0.72"/>`,
    `<text x="286" y="242" class="mono" font-size="11" fill="${theme.secondary}">Longest streak (${metrics.longestStreak.count} ${metrics.longestStreak.count === 1 ? 'day' : 'days'})</text>`,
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
// CARD 6B: WEEKLY RHYTHM (Half width: 630 x 304) — GitHub Green <-> Kaiser Blue
// ============================================================================
async function renderRhythmCard(data, theme) {
  const W = 630;
  const H = 304;
  const duration = 14;
  const gh = GITHUB_GREEN[theme.mode];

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
  const step = sq + gap;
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
      `<text x="36" y="${y + 11.5}" class="mono ${isPeak ? 'bold rhpeak' : ''}" font-size="12.5" fill="${isPeak ? gh[4] : theme.secondary}">${row.label}</text>`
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
          `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="3" fill="${gh[shadeIdx]}" class="rhsq rhl${shadeIdx} rh${bucket}"/>`
        );
      }
    }

    rowsSvg.push(
      `<text x="${W - 34}" y="${y + 11.5}" text-anchor="end" class="mono ${isPeak ? 'bold' : ''}" font-size="12" fill="${isPeak ? theme.text : theme.secondary}">${formatNumber(row.count)} (${pct}%)</text>`
    );
  });

  for (let b = 0; b < 20; b++) {
    delayRules.push(`.rh${b}{animation-delay:${(b * 0.075).toFixed(2)}s;}`);
  }

  const lvlRules = [1, 2, 3, 4]
    .map(
      (lv) =>
        `.rhl${lv}{animation:rhL${lv} ${duration}s cubic-bezier(.22,1,.36,1) infinite both;}@keyframes rhL${lv}{0%,1%{opacity:0;transform:scale(0.2);fill:${gh[lv]};}7%,46%{opacity:1;transform:scale(1);fill:${gh[lv]};}55%,85%{opacity:1;transform:scale(1);fill:${theme.squares[lv]};}92%,100%{opacity:0;transform:scale(0.25);fill:${gh[lv]};}}`
    )
    .join('\n');

  const css = `
    .rhsq { transform-box: fill-box; transform-origin: center; }
    ${lvlRules}
    .rhpeak { animation: rhpSwap ${duration}s ease infinite; }
    @keyframes rhpSwap { 0%, 46% { fill: ${gh[4]}; } 55%, 88% { fill: ${theme.accentPeak}; } 95%, 100% { fill: ${gh[4]}; } }
    ${delayRules.join('')}
  `;

  const body = [
    cardFrame(W, H, theme),
    `<rect x="30" y="28" width="10" height="10" rx="2" fill="${gh[3]}" class="rhpeak"/>`,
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
// CARD 6C: MONTHLY MOMENTUM (Half width: 630 x 304) — Warm Sunset/Emerald <-> Kaiser Blue
// ============================================================================
async function renderMomentumCard(data, theme) {
  const W = 630;
  const H = 304;
  const duration = 14;
  const nat =
    theme.mode === 'light'
      ? ['#E3EFF8', '#FDE68A', '#FBBF24', '#F59E0B', '#D97706']
      : ['#122234', '#451A03', '#B45309', '#F59E0B', '#FDE047'];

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
      delayRules.push(`.${cls}{animation-delay:${(idx * 0.075 + lv * 0.055).toFixed(2)}s;}`);
      colsSvg.push(
        `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="2.8" fill="${nat[shadeIdx]}" class="mmb mml${shadeIdx} ${cls}"/>`
      );
    }

    if (m.count > 0) {
      const numY = baseY - blocks * vStep - 8;
      colsSvg.push(
        `<text x="${cx}" y="${numY}" text-anchor="middle" class="mono ${isPeak ? 'bold mmpk' : ''} mmnum" font-size="${isPeak ? '11.5' : '10'}" fill="${isPeak ? nat[4] : theme.secondary}">${m.count}</text>`
      );
    }

    colsSvg.push(
      `<text x="${cx}" y="${baseY + 22}" text-anchor="middle" class="mono ${isPeak ? 'bold' : ''}" font-size="11" fill="${isPeak ? theme.text : theme.secondary}">${m.label}</text>`
    );
  });

  const lvlRules = [1, 2, 3, 4]
    .map(
      (lv) =>
        `.mml${lv}{animation:mmL${lv} ${duration}s cubic-bezier(.22,1,.36,1) infinite both;}@keyframes mmL${lv}{0%,1%{opacity:0;transform:translateY(10px) scale(0.5);fill:${nat[lv]};}7%,46%{opacity:1;transform:translateY(0) scale(1);fill:${nat[lv]};}55%,85%{opacity:1;transform:translateY(0) scale(1);fill:${theme.squares[lv]};}92%,100%{opacity:0;transform:translateY(6px) scale(0.5);fill:${nat[lv]};}}`
    )
    .join('\n');

  const css = `
    .mmb { transform-box: fill-box; transform-origin: center; }
    ${lvlRules}
    .mmnum { animation: mmNum ${duration}s ease-out infinite both; animation-delay: 1.1s; }
    .mmpk { animation: mmPk ${duration}s ease infinite; }
    @keyframes mmPk { 0%, 46% { fill: ${nat[4]}; } 55%, 88% { fill: ${theme.accentPeak}; } 95%, 100% { fill: ${nat[4]}; } }
    ${delayRules.join('')}
    @keyframes mmNum { 0%, 2% { opacity: 0; } 9%, 85% { opacity: 1; } 92%, 100% { opacity: 0; } }
  `;

  const body = [
    cardFrame(W, H, theme),
    `<rect x="30" y="28" width="10" height="10" rx="2" fill="${nat[3]}" class="mmpk"/>`,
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
// ANIME CARD A: KAISER IMPACT HERO BANNER (1280 x 264) — True Anime Colors <-> Kaiser Blue
// ============================================================================
async function renderAnimeBannerCard(config, theme) {
  const W = 1280;
  const H = 264;
  const duration = 14;
  const anime = config.anime || {};
  const stats = (anime.stats || []).slice(0, 4);

  // Natural rose palette (crimson petals + emerald stem/leaves!) & golden-amber Metavision eye
  const rosePetalNat =
    theme.mode === 'light'
      ? ['#E3EFF8', '#FECDD3', '#FB7185', '#E11D48', '#9F1239']
      : ['#122234', '#881337', '#E11D48', '#FB7185', '#FFE4E6'];
  const roseLeafNat =
    theme.mode === 'light'
      ? ['#E3EFF8', '#86EFAC', '#22C55E', '#15803D', '#166534']
      : ['#122234', '#065F46', '#10B981', '#34D399', '#A7F3D0'];
  const eyeNat =
    theme.mode === 'light'
      ? ['#E3EFF8', '#FDE68A', '#FBBF24', '#D97706', '#92400E']
      : ['#122234', '#713F12', '#CA8A04', '#FACC15', '#FEF9C3'];

  const rSq = 9;
  const rStep = 11;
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
        const isStem = r >= 11;
        const natCol = isStem ? roseLeafNat[lvl] : rosePetalNat[lvl];
        const clsPrefix = isStem ? `rleaf${lvl}` : `rpet${lvl}`;
        const dist = Math.hypot(c - 7.5, r - 5.5);
        const bucket = Math.min(14, Math.floor(dist * 1.1));
        roseRects.push(
          `<rect x="${x}" y="${y}" width="${rSq}" height="${rSq}" rx="2" fill="${natCol}" class="rsq ${clsPrefix} rs${bucket}"/>`
        );
      }
    }
  }

  const eSq = 9.5;
  const eStep = 11.5;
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
          `<rect x="${x}" y="${y}" width="${eSq}" height="${eSq}" rx="2" fill="${eyeNat[lvl]}" class="esq eyel${lvl} es${bucket}"/>`
        );
      }
    }
  }

  const statPalettes =
    theme.mode === 'light'
      ? [
          ['#86EFAC', '#4ADE80', '#22C55E', '#15803D'],
          ['#FDA4AF', '#FB7185', '#E11D48', '#9F1239'],
          ['#C4B5FD', '#A78BFA', '#7C3AED', '#5B21B6'],
          ['#FDE047', '#FACC15', '#CA8A04', '#854D0E']
        ]
      : [
          ['#065F46', '#059669', '#34D399', '#A7F3D0'],
          ['#881337', '#BE123C', '#FB7185', '#FFE4E6'],
          ['#4C1D95', '#7C3AED', '#A78BFA', '#EDE9FE'],
          ['#713F12', '#CA8A04', '#FACC15', '#FEF9C3']
        ];

  const statBarsSvg = [];
  const delayRules = [];
  const colorRules = [];
  const gaugeCells = 12;

  for (let lv = 1; lv <= 4; lv++) {
    colorRules.push(
      `.rpet${lv}{animation:rpK${lv} ${duration}s cubic-bezier(.22,1,.36,1) infinite both;}@keyframes rpK${lv}{0%,1%{opacity:0;transform:scale(0.2);fill:${rosePetalNat[lv]};}7%,46%{opacity:1;transform:scale(1);fill:${rosePetalNat[lv]};}55%,85%{opacity:1;transform:scale(1);fill:${theme.squares[lv]};}92%,100%{opacity:0;transform:scale(0.25);fill:${rosePetalNat[lv]};}}`,
      `.rleaf${lv}{animation:rlK${lv} ${duration}s cubic-bezier(.22,1,.36,1) infinite both;}@keyframes rlK${lv}{0%,1%{opacity:0;transform:scale(0.2);fill:${roseLeafNat[lv]};}7%,46%{opacity:1;transform:scale(1);fill:${roseLeafNat[lv]};}55%,85%{opacity:1;transform:scale(1);fill:${theme.squares[lv]};}92%,100%{opacity:0;transform:scale(0.25);fill:${roseLeafNat[lv]};}}`,
      `.eyel${lv}{animation:eyK${lv} ${duration}s cubic-bezier(.22,1,.36,1) infinite both;}@keyframes eyK${lv}{0%,1%{opacity:0;transform:scale(0.2);fill:${eyeNat[lv]};}7%,46%{opacity:1;transform:scale(1);fill:${eyeNat[lv]};}55%,85%{opacity:1;transform:scale(1);fill:${theme.squares[lv]};}92%,100%{opacity:0;transform:scale(0.25);fill:${eyeNat[lv]};}}`
    );
  }

  stats.forEach((st, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const sx = 274 + col * 340;
    const sy = 152 + row * 48;
    const filled = Math.max(1, Math.min(gaugeCells, Math.round((st.value / 100) * gaugeCells)));
    const isMax = st.value >= 95;
    const pal = statPalettes[idx % statPalettes.length];

    for (let lv = 1; lv <= 4; lv++) {
      colorRules.push(
        `.stbar_${idx}_${lv}{animation:sbK_${idx}_${lv} ${duration}s cubic-bezier(.22,1,.36,1) infinite both;}@keyframes sbK_${idx}_${lv}{0%,1%{opacity:0;transform:scale(0.2);fill:${pal[lv - 1]};}7%,46%{opacity:1;transform:scale(1);fill:${pal[lv - 1]};}55%,85%{opacity:1;transform:scale(1);fill:${theme.squares[lv]};}92%,100%{opacity:0;transform:scale(0.25);fill:${pal[lv - 1]};}}`
      );
    }

    statBarsSvg.push(
      `<text x="${sx}" y="${sy + 10}" class="mono bold${isMax ? ' gold-swap' : ''}" font-size="12" fill="${isMax ? eyeNat[4] : theme.secondary}">${esc(st.label)}</text>`,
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
          `<rect x="${bx}" y="${sy - 1}" width="12" height="12" rx="2.5" fill="${pal[shadeIdx - 1]}" class="asq stbar_${idx}_${shadeIdx} as${b}"/>`
        );
      }
    }
  });

  const speedColors = [rosePetalNat[3], eyeNat[3], roseLeafNat[3], '#A855F7', eyeNat[4]];
  const speedLines = [
    { x: 274, y: 24, w: 120 },
    { x: 420, y: 24, w: 54 },
    { x: 510, y: 24, w: 180 },
    { x: 730, y: 24, w: 84 },
    { x: 840, y: 24, w: 110 }
  ]
    .map((l, i) => {
      colorRules.push(
        `.sl${i}{animation:sstreak${i} ${duration}s ease-out infinite both;animation-delay:${(i * 0.12).toFixed(2)}s;}@keyframes sstreak${i}{0%,1%{opacity:0;transform:scaleX(0.05) translateX(-18px);fill:${speedColors[i]};}8%,46%{opacity:0.88;transform:scaleX(1) translateX(0);fill:${speedColors[i]};}55%,85%{opacity:0.88;transform:scaleX(1) translateX(0);fill:${theme.squares[1 + (i % 3)]};}92%,100%{opacity:0;transform:scaleX(0.1) translateX(24px);fill:${speedColors[i]};}}`
      );
      return `<rect x="${l.x}" y="${l.y}" width="${l.w}" height="4" rx="2" fill="${speedColors[i]}" class="sline sl${i}"/>`;
    })
    .join('');

  for (let i = 0; i < 15; i++) {
    delayRules.push(`.rs${i}{animation-delay:${(i * 0.065).toFixed(2)}s;}`);
    delayRules.push(`.es${i}{animation-delay:${(0.4 + i * 0.055).toFixed(2)}s;}`);
    delayRules.push(`.as${i}{animation-delay:${(0.32 + i * 0.065).toFixed(2)}s;}`);
  }

  const css = `
    .rsq, .esq, .asq { transform-box: fill-box; transform-origin: center; }
    .sline { transform-box: fill-box; transform-origin: left center; }
    .ahead { animation: ahIn ${duration}s ease-out infinite both; animation-delay: 0.2s; }
    .gold-swap { animation: gSwap ${duration}s ease infinite; }
    @keyframes gSwap { 0%, 46% { fill: ${eyeNat[4]}; } 55%, 88% { fill: ${theme.accentPeak}; } 95%, 100% { fill: ${eyeNat[4]}; } }
    .rose-swap { animation: rSwap ${duration}s ease infinite; }
    @keyframes rSwap { 0%, 46% { fill: ${rosePetalNat[3]}; } 55%, 88% { fill: ${theme.accentPeak}; } 95%, 100% { fill: ${rosePetalNat[3]}; } }
    .rose-bdr { animation: rBdr ${duration}s ease infinite; }
    @keyframes rBdr { 0%, 46% { stroke: ${rosePetalNat[3]}; } 55%, 88% { stroke: ${theme.accent}; } 95%, 100% { stroke: ${rosePetalNat[3]}; } }
    ${colorRules.join('\n')}
    ${delayRules.join('')}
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
    `<rect x="274" y="42" width="332" height="24" rx="5" fill="${theme.badgeBg}" stroke="${rosePetalNat[3]}" stroke-width="1" class="rose-bdr"/>`,
    `<rect x="284" y="50" width="8" height="8" rx="1.8" fill="${rosePetalNat[3]}" class="rose-swap"/>`,
    `<text x="300" y="58" class="mono bold rose-swap" font-size="11" fill="${rosePetalNat[3]}">${esc(anime.tag || 'BLUE ROSE · EGOIST PROTOCOL // 001')}</text>`,
    `<text x="274" y="102" class="mono bold" font-size="25" fill="${theme.text}">${esc(anime.title || `KAISER IMPACT // ${config.headerName}`)}</text>`,
    `<text x="274" y="128" class="mono" font-size="13.5" fill="${theme.secondary}">${esc(anime.subtitle || config.role)}</text>`,
    `</g>`,
    `<g>${statBarsSvg.join('')}</g>`,
    `<rect x="976" y="24" width="270" height="216" rx="12" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
    `<rect x="994" y="38" width="8" height="8" rx="1.8" fill="${eyeNat[3]}" class="gold-swap"/>`,
    `<text x="1008" y="45.5" class="mono bold" font-size="10.5" fill="${theme.secondary}">METAVISION // ACTIVE</text>`,
    `<g>${eyeRects.join('')}</g>`,
    `<line x1="994" y1="196" x2="1228" y2="196" stroke="${theme.border}" stroke-width="1"/>`,
    `<text x="994" y="218" class="mono" font-size="11" fill="${theme.secondary}">AURA: DUAL SYNC</text>`,
    `<text x="1228" y="218" text-anchor="end" class="mono bold gold-swap" font-size="11" fill="${eyeNat[4]}">SYNC 100%</text>`
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: `${anime.title || 'Kaiser Impact'} - Pixel Rose and Anime HUD`,
    css,
    body
  });
}

// ============================================================================
// ANIME CARD A2: ANIME UNIVERSE // PIXEL COLLAGE — True Colors <-> Kaiser Blue Sweep
// ============================================================================
async function processCollageMosaic(imagePath, cols = 168, rows = 72) {
  const { data } = await sharp(imagePath)
    .modulate({ saturation: 1.18 })
    .sharpen({ sigma: 1.0 })
    .resize(cols, rows, { fit: 'cover', kernel: 'lanczos3' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const toHex4 = (v) => Math.max(0, Math.min(15, Math.round(v / 17))).toString(16);
  const grid = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => {
      const i = (r * cols + c) * 3;
      return `#${toHex4(data[i])}${toHex4(data[i + 1])}${toHex4(data[i + 2])}`;
    })
  );
  return { grid, cols, rows };
}

async function renderAnimeUniverseCard(config, collageMosaic, theme) {
  const W = 1280;
  const H = 630;
  const duration = 14;
  const meta = config.anime?.collage || {};

  const { grid, cols, rows } = collageMosaic;
  const step = 7.12;
  const originX = 42;
  const originY = 72;

  const waveCount = 18;
  const waves = Array.from({ length: waveCount }, () => []);
  const maxDiag = cols + rows - 2;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wIdx = Math.min(waveCount - 1, Math.floor(((r + c) / maxDiag) * waveCount));
      waves[wIdx].push(`<use href="#p" x="${c}" y="${r}" fill="${grid[r][c]}"/>`);
    }
  }

  const waveGroups = waves
    .map((cells, i) => `<g class="mw mw${i}">${cells.join('')}</g>`)
    .join('\n');

  const delayRules = Array.from(
    { length: waveCount },
    (_, i) => `.mw${i}{animation-delay:${(i * 0.075).toFixed(2)}s;}`
  ).join('');

  const blueFilterId = `col-kaiser-${theme.mode}`;
  const sweepClipId = `col-sweep-${theme.mode}`;

  const css = `
    .mw { animation: mosaicWave ${duration}s cubic-bezier(.22,1,.36,1) infinite both; }
    ${delayRules}
    @keyframes mosaicWave {
      0%, 1% { opacity: 0; transform: translateY(1.2px); }
      8%, 85% { opacity: 1; transform: translateY(0); }
      92%, 100% { opacity: 0; transform: translateY(0.6px); }
    }
    .col-sweep-rect { transform: translateX(-1240px); animation: colBlueSweep ${duration}s ease-in-out infinite; }
    @keyframes colBlueSweep {
      0%, 45% { transform: translateX(-1240px); }
      56%, 86% { transform: translateX(0px); }
      94%, 100% { transform: translateX(1240px); }
    }
    .col-dot { animation: colDot ${duration}s ease infinite; }
    @keyframes colDot { 0%, 46% { fill: #F97316; } 55%, 88% { fill: ${theme.accent}; } 95%, 100% { fill: #F97316; } }
  `;

  const caption = truncateText(
    meta.caption || 'NARUTO · DEMON SLAYER · BLEACH · DORAEMON · POKEMON · HxH · BLUE LOCK · OPM · DRAGON BALL · AOT · JJK · ONE PIECE · DEATH NOTE · MHA · HAIKYUU!! · CONAN',
    165
  );

  const body = [
    `<defs>`,
    `<rect id="p" width="0.88" height="0.88" rx="0.18"/>`,
    `<g id="col-art" transform="translate(${originX},${originY}) scale(${step})">${waveGroups}</g>`,
    buildKaiserBlueFilterDef(blueFilterId, theme),
    `<clipPath id="${sweepClipId}"><rect x="32" y="62" width="1216" height="532" class="col-sweep-rect"/></clipPath>`,
    `</defs>`,
    cardFrame(W, H, theme),
    `<rect x="34" y="28" width="10" height="10" rx="2" fill="#F97316" class="col-dot"/>`,
    `<text x="52" y="37.5" class="mono bold" font-size="14" fill="${theme.text}">${esc(meta.title || 'ANIME UNIVERSE // PIXEL COLLAGE')}</text>`,
    `<text x="${W - 34}" y="37.5" text-anchor="end" class="mono" font-size="11.5" fill="${theme.secondary}">${esc(meta.badge || `${cols}x${rows} PIXELS`)}</text>`,
    `<rect x="32" y="62" width="1216" height="532" rx="12" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
    `<use href="#col-art"/>`,
    `<g clip-path="url(#${sweepClipId})"><use href="#col-art" filter="url(#${blueFilterId})"/></g>`,
    `<text x="${W / 2}" y="614" text-anchor="middle" class="mono" font-size="9.5" fill="${theme.secondary}">${esc(caption)}</text>`
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: meta.title || 'Anime Universe Pixel Collage',
    css,
    body
  });
}

// ============================================================================
// ANIME CARD B: RPG QUEST LOG BOARD (1280 x 238) — RPG Gold/Violet/Emerald <-> Kaiser Blue
// ============================================================================
async function renderAnimeQuestsCard(config, theme) {
  const W = 1280;
  const H = 238;
  const duration = 14;
  const anime = config.anime || {};
  const quests = (anime.quests || []).slice(0, 3);

  const crestNat =
    theme.mode === 'light'
      ? ['#E3EFF8', '#FDE68A', '#F59E0B', '#D97706', '#92400E']
      : ['#122234', '#713F12', '#CA8A04', '#FACC15', '#FEF08A'];

  const questPals =
    theme.mode === 'light'
      ? [
          ['#FDE68A', '#FBBF24', '#D97706', '#92400E'], // MAIN QUEST (Gold)
          ['#DDD6FE', '#A78BFA', '#7C3AED', '#5B21B6'], // SIDE QUEST (Violet)
          ['#A7F3D0', '#34D399', '#059669', '#065F46']  // DAILY GRIND (Emerald)
        ]
      : [
          ['#713F12', '#CA8A04', '#FACC15', '#FEF08A'],
          ['#4C1D95', '#7C3AED', '#A78BFA', '#DDD6FE'],
          ['#065F46', '#059669', '#34D399', '#A7F3D0']
        ];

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
          `<rect x="${x}" y="${y}" width="${cSq}" height="${cSq}" rx="2" fill="${crestNat[lvl]}" class="csq csl${lvl} cs${b}"/>`
        );
      }
    }
  }

  const rowsSvg = [];
  const delayRules = [];
  const colorRules = [];
  const totalBars = 16;

  for (let lv = 1; lv <= 4; lv++) {
    colorRules.push(
      `.csl${lv}{animation:csL${lv} ${duration}s cubic-bezier(.22,1,.36,1) infinite both;}@keyframes csL${lv}{0%,1%{opacity:0;transform:scale(0.2);fill:${crestNat[lv]};}7%,46%{opacity:1;transform:scale(1);fill:${crestNat[lv]};}55%,85%{opacity:1;transform:scale(1);fill:${theme.squares[lv]};}92%,100%{opacity:0;transform:scale(0.25);fill:${crestNat[lv]};}}`
    );
  }

  quests.forEach((q, idx) => {
    const ry = 66 + idx * 50;
    const pal = questPals[idx % questPals.length];
    const filled = Math.max(1, Math.min(totalBars, Math.round(((q.progress || 75) / 100) * totalBars)));
    delayRules.push(`.qr${idx}{animation-delay:${(0.2 + idx * 0.2).toFixed(2)}s;}`);

    for (let lv = 1; lv <= 4; lv++) {
      colorRules.push(
        `.qbl_${idx}_${lv}{animation:qbL_${idx}_${lv} ${duration}s cubic-bezier(.22,1,.36,1) infinite both;}@keyframes qbL_${idx}_${lv}{0%,1%{opacity:0;transform:scale(0.2);fill:${pal[lv - 1]};}7%,46%{opacity:1;transform:scale(1);fill:${pal[lv - 1]};}55%,85%{opacity:1;transform:scale(1);fill:${theme.squares[lv]};}92%,100%{opacity:0;transform:scale(0.25);fill:${pal[lv - 1]};}}`
      );
    }
    colorRules.push(
      `.qtxt${idx}{animation:qtSw${idx} ${duration}s ease infinite;}@keyframes qtSw${idx}{0%,46%{fill:${pal[3]};}55%,88%{fill:${theme.accentPeak};}95%,100%{fill:${pal[3]};}}`,
      `.qbdr${idx}{animation:qbdSw${idx} ${duration}s ease infinite;}@keyframes qbdSw${idx}{0%,46%{stroke:${pal[2]};}55%,88%{stroke:${theme.accent};}95%,100%{stroke:${pal[2]};}}`
    );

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
          `<rect x="${bx}" y="${ry + 16}" width="10.5" height="10.5" rx="2.2" fill="${pal[shadeIdx - 1]}" class="qbsq qbl_${idx}_${shadeIdx} qb${b}"/>`
        );
      }
    }

    rowsSvg.push(
      `<g class="qrow qr${idx}">`,
      `<rect x="256" y="${ry}" width="988" height="42" rx="10" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
      `<rect x="270" y="${ry + 10}" width="104" height="22" rx="5" fill="${theme.badgeBg}" stroke="${pal[2]}" stroke-width="1" class="qbdr${idx}"/>`,
      `<text x="322" y="${ry + 24.5}" text-anchor="middle" class="mono bold qtxt${idx}" font-size="10.5" fill="${pal[3]}">${esc(q.tag || 'QUEST')}</text>`,
      `<text x="390" y="${ry + 25.5}" class="mono bold" font-size="13.5" fill="${theme.text}">${esc(truncateText(q.title, 48))}</text>`,
      bars.join(''),
      `<text x="1226" y="${ry + 25.5}" text-anchor="end" class="mono bold qtxt${idx}" font-size="12.5" fill="${pal[3]}">${esc(q.level || `${q.progress}%`)}</text>`,
      `</g>`
    );
  });

  for (let i = 0; i < 12; i++) {
    delayRules.push(`.cs${i}{animation-delay:${(i * 0.055).toFixed(2)}s;}`);
  }
  for (let i = 0; i < 16; i++) {
    delayRules.push(`.qb${i}{animation-delay:${(0.35 + i * 0.055).toFixed(2)}s;}`);
  }

  const css = `
    .csq, .qbsq { transform-box: fill-box; transform-origin: center; }
    .qrow { animation: qrIn ${duration}s ease-out infinite both; }
    ${colorRules.join('\n')}
    ${delayRules.join('')}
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
    `<text x="131" y="182" text-anchor="middle" class="mono bold qtxt0" font-size="13" fill="${crestNat[4]}">${esc(anime.rankTitle || 'RANK: S+')}</text>`,
    `<text x="131" y="200" text-anchor="middle" class="mono" font-size="10.5" fill="${theme.secondary}">${esc(anime.rankSub || 'EGOIST CLASS')}</text>`,
    `<rect x="256" y="30" width="10" height="10" rx="2" fill="${crestNat[3]}" class="qtxt0"/>`,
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
// ANIME CARD C: THE STARRY NIGHT PIXEL GALLERY — True Van Gogh <-> Kaiser Blue Sweep
// ============================================================================
async function processStarryNightMosaic(imagePath, cols = 100, rows = 78) {
  const { data } = await sharp(imagePath)
    .modulate({ saturation: 1.2 })
    .sharpen({ sigma: 0.9 })
    .resize(cols, rows, { fit: 'cover', kernel: 'lanczos3' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const toHex4 = (v) => Math.max(0, Math.min(15, Math.round(v / 17))).toString(16);
  const grid = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => {
      const i = (r * cols + c) * 3;
      const red = data[i];
      const green = data[i + 1];
      const blue = data[i + 2];
      const isStar = r < Math.floor(rows * 0.68) && red > 185 && green > 165 && blue < 155;
      return {
        hex: `#${toHex4(red)}${toHex4(green)}${toHex4(blue)}`,
        isStar
      };
    })
  );
  return { grid, cols, rows };
}

async function renderAnimeSceneCard(config, starryMosaic, theme) {
  const W = 1280;
  const H = 560;
  const duration = 14;
  const scene = config.anime?.scene || {};

  const { grid, cols, rows } = starryMosaic;
  const step = 6.32;
  const originX = 42;
  const originY = 34;

  const waveCount = 16;
  const waves = Array.from({ length: waveCount }, () => []);
  const starLayers = Array.from({ length: 4 }, () => []);
  const maxDiag = cols + rows - 2;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = grid[r][c];
      if (cell.isStar) {
        const sIdx = (r * 3 + c) % 4;
        starLayers[sIdx].push(`<use href="#sp" x="${c}" y="${r}" fill="${cell.hex}"/>`);
      } else {
        const wIdx = Math.min(waveCount - 1, Math.floor(((r + c) / maxDiag) * waveCount));
        waves[wIdx].push(`<use href="#sp" x="${c}" y="${r}" fill="${cell.hex}"/>`);
      }
    }
  }

  const waveGroups = waves
    .map((cells, i) => `<g class="snw snw${i}">${cells.join('')}</g>`)
    .join('\n');
  const starGroups = starLayers
    .map((cells, i) => `<g class="snstar sns${i}">${cells.join('')}</g>`)
    .join('\n');

  const delayRules = [];
  for (let i = 0; i < waveCount; i++) {
    delayRules.push(`.snw${i}{animation-delay:${(i * 0.08).toFixed(3)}s;}`);
  }
  for (let i = 0; i < 4; i++) {
    delayRules.push(`.sns${i}{animation-delay:${(0.8 + i * 0.45).toFixed(2)}s;}`);
  }

  const rx = 708;
  const rw = 538;

  const vgPalette = ['#0d1b3e', '#1c3f87', '#2d68b8', '#65a3d8', '#d6e6f2', '#f2d15b', '#e8a838'];
  const eqNat = ['#1c3f87', '#2d68b8', '#e8a838', '#f2d15b'];
  const swatchesSvg = vgPalette
    .map(
      (col, i) =>
        `<rect x="${rx + 28 + i * 26}" y="138" width="18" height="18" rx="4" fill="${col}" stroke="${theme.border}" stroke-width="0.8"/>`
    )
    .join('');

  const eqHeights = [2, 4, 3, 5, 4, 2, 5, 4, 3, 5, 4, 2, 3, 5, 3, 2];
  const eqRects = [];
  const eqOriginX = rx + 46;
  const eqBaseY = 456;

  eqHeights.forEach((h, colIdx) => {
    const ex = eqOriginX + colIdx * 28;
    for (let lv = 0; lv < 5; lv++) {
      const ey = eqBaseY - (lv + 1) * 12;
      if (lv < h) {
        const shadeIdx = Math.min(4, 1 + Math.floor((lv / 4) * 3.5));
        eqRects.push(
          `<rect x="${ex}" y="${ey}" width="20" height="9" rx="2.2" fill="${eqNat[shadeIdx - 1]}" class="eqb eql${shadeIdx} eq${colIdx % 8}"/>`
        );
      } else {
        eqRects.push(
          `<rect x="${ex}" y="${ey}" width="20" height="9" rx="2.2" fill="${theme.squares[0]}" opacity="0.45"/>`
        );
      }
    }
  });
  for (let i = 0; i < 8; i++) {
    delayRules.push(`.eq${i}{animation-delay:${(i * 0.14).toFixed(2)}s;}`);
  }

  const eqSwapCss = [1, 2, 3, 4]
    .map(
      (lv) =>
        `.eql${lv}{animation:eqL${lv} ${duration}s ease-in-out infinite;}@keyframes eqL${lv}{0%,46%{fill:${eqNat[lv - 1]};transform:scaleY(1);}23%{transform:scaleY(0.6);}55%,88%{fill:${theme.squares[lv]};transform:scaleY(1);}72%{transform:scaleY(0.6);}95%,100%{fill:${eqNat[lv - 1]};transform:scaleY(1);}}`
    )
    .join('\n');

  const progSquares = Array.from({ length: 28 }, (_, i) => {
    const px = rx + 46 + i * 16;
    const filled = i < 19;
    return `<rect x="${px}" y="494" width="11" height="5" rx="1.5" fill="${filled ? (i > 15 ? '#f2d15b' : '#e8a838') : theme.squares[0]}"${filled ? ' class="sngold"' : ''}/>`;
  }).join('');

  const quoteLines = wrapLines(scene.quote || '"I dream my painting, and I paint my dream."', 38, 2);
  const quoteSvg = quoteLines
    .map(
      (line, i) =>
        `<text x="${rx + 46}" y="${234 + i * 24}" class="mono bold" font-size="14.5" fill="${theme.text}">${esc(line)}</text>`
    )
    .join('');

  const snFilterId = `sn-kaiser-${theme.mode}`;
  const snSweepId = `sn-sweep-${theme.mode}`;

  const css = `
    .snw { animation: snWave ${duration}s cubic-bezier(.22,1,.36,1) infinite both; }
    .snstar { animation: snTwinkle ${duration}s ease-in-out infinite both; }
    .sn-sweep-rect { transform: translateX(-660px); animation: snBlueSweep ${duration}s ease-in-out infinite; }
    @keyframes snBlueSweep {
      0%, 45% { transform: translateX(-660px); }
      56%, 86% { transform: translateX(0px); }
      94%, 100% { transform: translateX(660px); }
    }
    .eqb { transform-box: fill-box; transform-origin: bottom center; }
    ${eqSwapCss}
    .sngold { animation: snGoldSwap ${duration}s ease infinite; }
    @keyframes snGoldSwap { 0%, 46% { fill: #f2d15b; } 55%, 88% { fill: ${theme.accentPeak}; } 95%, 100% { fill: #f2d15b; } }
    .snbdr { animation: snBdrSwap ${duration}s ease infinite; }
    @keyframes snBdrSwap { 0%, 46% { stroke: #e8a838; } 55%, 88% { stroke: ${theme.accent}; } 95%, 100% { stroke: #e8a838; } }
    .snhud { animation: hudIn ${duration}s ease-out infinite both; animation-delay: 0.35s; }
    ${delayRules.join('')}
    @keyframes snWave {
      0%, 1% { opacity: 0; transform: translateY(1.3px); }
      8%, 85% { opacity: 1; transform: translateY(0); }
      92%, 100% { opacity: 0; transform: translateY(0.6px); }
    }
    @keyframes snTwinkle {
      0%, 2% { opacity: 0; }
      10%, 36% { opacity: 1; }
      48% { opacity: 0.45; }
      62%, 85% { opacity: 1; }
      92%, 100% { opacity: 0; }
    }
    @keyframes hudIn {
      0%, 2% { opacity: 0; transform: translateX(10px); }
      10%, 86% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; transform: translateX(4px); }
    }
  `;

  const body = [
    `<defs>`,
    `<rect id="sp" width="0.88" height="0.88" rx="0.18"/>`,
    `<g id="sn-art" transform="translate(${originX},${originY}) scale(${step})">${waveGroups}${starGroups}</g>`,
    buildKaiserBlueFilterDef(snFilterId, theme),
    `<clipPath id="${snSweepId}"><rect x="32" y="24" width="652" height="512" class="sn-sweep-rect"/></clipPath>`,
    `</defs>`,
    cardFrame(W, H, theme),
    `<rect x="32" y="24" width="652" height="512" rx="12" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
    `<use href="#sn-art"/>`,
    `<g clip-path="url(#${snSweepId})"><use href="#sn-art" filter="url(#${snFilterId})"/></g>`,
    `<g class="snhud">`,
    `<rect x="${rx}" y="24" width="${rw}" height="512" rx="12" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
    `<rect x="${rx + 28}" y="52" width="10" height="10" rx="2" fill="#f2d15b" class="sngold"/>`,
    `<text x="${rx + 46}" y="61.5" class="mono bold" font-size="12" fill="${theme.secondary}">PIXEL ART GALLERY // ${cols}x${rows}</text>`,
    `<text x="${rx + 28}" y="98" class="mono bold" font-size="24" fill="${theme.text}">${esc(scene.title || 'THE STARRY NIGHT')}</text>`,
    `<text x="${rx + 28}" y="122" class="mono" font-size="13" fill="${theme.secondary}">${esc(scene.artist || 'Vincent van Gogh · 1889')}</text>`,
    swatchesSvg,
    `<text x="${rx + rw - 28}" y="151" text-anchor="end" class="mono" font-size="10.5" fill="${theme.secondary}">OIL ON CANVAS</text>`,
    `<rect x="${rx + 28}" y="186" width="${rw - 56}" height="122" rx="10" fill="${theme.card}" stroke="${theme.border}" stroke-width="1"/>`,
    `<rect x="${rx + 28}" y="204" width="4" height="86" rx="2" fill="#f2d15b" class="sngold"/>`,
    quoteSvg,
    `<text x="${rx + 46}" y="290" class="mono" font-size="11.5" fill="${theme.secondary}">-- Vincent van Gogh, Saint-Remy-de-Provence</text>`,
    `<rect x="${rx + 28}" y="330" width="${rw - 56}" height="184" rx="10" fill="${theme.card}" stroke="#e8a838" stroke-width="1.2" class="snbdr"/>`,
    `<rect x="${rx + 46}" y="350" width="8" height="8" rx="1.8" fill="#f2d15b" class="sngold"/>`,
    `<text x="${rx + 62}" y="358" class="mono bold sngold" font-size="11.5" fill="#f2d15b">${esc(scene.label || 'LATE NIGHT CODING // 02:34 AM')}</text>`,
    `<g>${eqRects.join('')}</g>`,
    `<text x="${rx + 46}" y="480" class="mono" font-size="11.5" fill="${theme.secondary}">${esc(truncateText(scene.track || 'NOW PLAYING: Lo-Fi Synth & Binary Dreams', 48))}</text>`,
    progSquares,
    `</g>`
  ].join('\n');

  return wrapSvg({
    width: W,
    height: H,
    title: `${scene.title || 'The Starry Night'} - Pixel Art Gallery and Lo-Fi Coding HUD`,
    css,
    body
  });
}

// ============================================================================
// CARD 7C: MANIFESTO / QUOTE BANNER (1280 x 148) — Emerald Terminal <-> Kaiser Blue
// ============================================================================
async function renderQuoteCard(config, theme) {
  const W = 1280;
  const H = 148;
  const duration = 14;
  const gh = GITHUB_GREEN[theme.mode];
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
      `<rect x="${x}" y="18" width="16" height="5" rx="1.8" fill="${gh[lvlTop]}" class="qtk qtl${lvlTop} qt${bTop}"/>`
    );
    botStrip.push(
      `<rect x="${x}" y="${H - 23}" width="16" height="5" rx="1.8" fill="${gh[lvlBot]}" class="qtk qtl${lvlBot} qt${bBot}"/>`
    );
  }
  for (let b = 0; b < 15; b++) {
    delayRules.push(`.qt${b}{animation-delay:${(b * 0.06).toFixed(3)}s;}`);
  }

  const tkCss = [0, 1, 2, 3, 4]
    .map(
      (lv) =>
        `.qtl${lv}{animation:qtL${lv} ${duration}s ease-out infinite both;}@keyframes qtL${lv}{0%,1%{opacity:0;transform:scaleX(0.2);fill:${gh[lv]};}7%,46%{opacity:1;transform:scaleX(1);fill:${gh[lv]};}55%,85%{opacity:1;transform:scaleX(1);fill:${theme.squares[lv]};}92%,100%{opacity:0;transform:scaleX(0.2);fill:${gh[lv]};}}`
    )
    .join('\n');

  const cleanQuote = truncateText(quote.text, 66);
  const cursorX = Math.min(W - 250, 40 + cleanQuote.length * 11.15 + 6);

  const css = `
    .qtk { transform-box: fill-box; transform-origin: center; }
    ${tkCss}
    ${delayRules.join('')}
    .qline { animation: qIn ${duration}s ease-out infinite both; }
    .ql1 { animation-delay: 0.25s; }
    .ql2 { animation-delay: 0.55s; }
    @keyframes qIn {
      0%, 2% { opacity: 0; transform: translateX(-10px); }
      10%, 86% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; transform: translateX(4px); }
    }
    .qcursor { animation: qBlink ${duration}s ease infinite; }
    @keyframes qBlink {
      0%, 10%, 20%, 30%, 40% { opacity: 1; fill: ${gh[4]}; }
      5%, 15%, 25%, 35%, 45% { opacity: 0.2; fill: ${gh[4]}; }
      55%, 65%, 75%, 85% { opacity: 1; fill: ${theme.accentPeak}; }
      60%, 70%, 80%, 90%, 100% { opacity: 0.2; fill: ${theme.accentPeak}; }
    }
    .qacc { animation: qAcc ${duration}s ease infinite; }
    @keyframes qAcc { 0%, 46% { fill: ${gh[3]}; } 55%, 88% { fill: ${theme.accent}; } 95%, 100% { fill: ${gh[3]}; } }
    .qbdr { animation: qBdr ${duration}s ease infinite; }
    @keyframes qBdr { 0%, 46% { stroke: ${gh[3]}; } 55%, 88% { stroke: ${theme.accent}; } 95%, 100% { stroke: ${gh[3]}; } }
  `;

  const statusText = quote.status || 'OPEN TO COLLAB';
  const badgeW = Math.max(150, statusText.length * 8 + 40);
  const badgeX = W - 36 - badgeW;

  const body = [
    cardFrame(W, H, theme),
    topStrip.join(''),
    botStrip.join(''),
    `<g class="qline ql1">`,
    `<rect x="40" y="47" width="8" height="8" rx="1.8" fill="${gh[3]}" class="qacc"/>`,
    `<text x="56" y="55" class="mono" font-size="12.5" fill="${theme.secondary}">${esc(quote.prompt)}</text>`,
    `</g>`,
    `<g class="qline ql2">`,
    `<text x="40" y="96" class="mono bold" font-size="19" fill="${theme.text}">${esc(cleanQuote)}</text>`,
    `<rect x="${cursorX.toFixed(1)}" y="78" width="10" height="20" rx="2" fill="${gh[4]}" class="qcursor"/>`,
    `</g>`,
    `<g class="qline ql2">`,
    `<rect x="${badgeX}" y="60" width="${badgeW}" height="34" rx="8" fill="${theme.badgeBg}" stroke="${gh[3]}" stroke-width="1" class="qbdr"/>`,
    `<rect x="${badgeX + 14}" y="72.5" width="9" height="9" rx="2" fill="${gh[4]}" class="qcursor"/>`,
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
// CARD 7A: PROJECTS HEADING CARD (1280 x 84) — Multi-Lang Spectrum <-> Kaiser Blue
// ============================================================================
async function renderProjectsHeaderCard(config, theme) {
  const W = 1280;
  const H = 84;
  const duration = 14;
  const count = (config.projects || []).length;
  const rainbow = ['#3776AB', '#E34C26', '#EAB308', '#8B5CF6', '#22C55E'];

  const decoSquares = Array.from({ length: 12 }, (_, i) => {
    const nat = rainbow[i % rainbow.length];
    return `<rect x="${W - 36 - (12 - i) * 16}" y="35" width="12" height="12" rx="2.5" fill="${nat}" class="phsq phl${i % 5} ps${i}"/>`;
  }).join('');

  const delayRules = Array.from(
    { length: 12 },
    (_, i) => `.ps${i}{animation-delay:${(i * 0.065).toFixed(2)}s;}`
  ).join('');

  const lvlRules = [0, 1, 2, 3, 4]
    .map(
      (lv) =>
        `.phl${lv}{animation:phL${lv} ${duration}s ease-out infinite both;}@keyframes phL${lv}{0%,2%{opacity:0;transform:scale(0.2);fill:${rainbow[lv]};}9%,46%{opacity:1;transform:scale(1);fill:${rainbow[lv]};}55%,85%{opacity:1;transform:scale(1);fill:${theme.squares[lv]};}92%,100%{opacity:0;transform:scale(0.25);fill:${rainbow[lv]};}}`
    )
    .join('\n');

  const css = `
    .phsq { transform-box: fill-box; transform-origin: center; }
    ${lvlRules}
    ${delayRules}
    .ph-title { animation: phText ${duration}s ease-out infinite both; }
    @keyframes phText {
      0%, 2% { opacity: 0; transform: translateX(-10px); }
      10%, 86% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; transform: translateX(4px); }
    }
    .ph-dot { animation: phDot ${duration}s ease infinite; }
    @keyframes phDot { 0%, 46% { fill: #EAB308; } 55%, 88% { fill: ${theme.accent}; } 95%, 100% { fill: #EAB308; } }
  `;

  const body = [
    cardFrame(W, H, theme),
    `<g class="ph-title">`,
    `<rect x="36" y="34" width="14" height="14" rx="3" fill="#EAB308" class="ph-dot"/>`,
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
// CARD 7B: PROJECT CARD (630 x 226) — Real Language Accent <-> Kaiser Blue
// ============================================================================
async function renderProjectCard(project, index, theme) {
  const W = 630;
  const H = 226;
  const duration = 14;

  const descLines = wrapLines(project.description, 54, 2);
  const tags = (project.tags || []).slice(0, 3);
  const langColor = getLangNaturalColor(project.language, theme);

  const seed = hashSeed(project.name);
  const stripCount = 26;
  const stripRects = Array.from({ length: stripCount }, (_, i) => {
    const lvl = ((seed + i * 29 + index * 17) >>> 0) % 5;
    const x = 30 + i * 22;
    const useNat = lvl >= 2;
    return `<rect x="${x}" y="22" width="16" height="6" rx="2" fill="${useNat ? langColor : theme.squares[lvl]}" class="pbar pbl${lvl} pb${i % 13}"/>`;
  }).join('');

  const stripDelays = Array.from(
    { length: 13 },
    (_, i) => `.pb${i}{animation-delay:${(i * 0.05).toFixed(3)}s;}`
  ).join('');

  const stripColors = [0, 1, 2, 3, 4]
    .map((lv) => {
      const nat = lv >= 2 ? langColor : theme.squares[lv];
      const op = lv === 2 ? '0.45' : lv === 3 ? '0.78' : '1';
      return `.pbl${lv}{animation:pbL${lv} ${duration}s ease-out infinite both;}@keyframes pbL${lv}{0%,1%{opacity:0;transform:scaleX(0.2);fill:${nat};}7%,46%{opacity:${op};transform:scaleX(1);fill:${nat};}55%,85%{opacity:1;transform:scaleX(1);fill:${theme.squares[lv]};}92%,100%{opacity:0;transform:scaleX(0.2);fill:${nat};}}`;
    })
    .join('\n');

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
    .pbar { transform-box: fill-box; transform-origin: center; }
    ${stripColors}
    ${stripDelays}
    .pacc { animation: pAcc ${duration}s ease infinite; }
    @keyframes pAcc { 0%, 46% { fill: ${langColor}; } 55%, 88% { fill: ${theme.accent}; } 95%, 100% { fill: ${langColor}; } }
    .parr { animation: pArr ${duration}s ease infinite; }
    @keyframes pArr { 0%, 46% { stroke: ${langColor}; } 55%, 88% { stroke: ${theme.accent}; } 95%, 100% { stroke: ${langColor}; } }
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
    `<rect x="30" y="54" width="22" height="22" rx="5" fill="${theme.badgeBg}" stroke="${theme.border}" stroke-width="1"/>`,
    `<rect x="36" y="60" width="10" height="10" rx="2" fill="${langColor}" class="pacc"/>`,
    `<text x="64" y="71" class="mono bold" font-size="19" fill="${theme.text}">${esc(truncateText(project.name, 28))}</text>`,
    `<rect x="${W - 58}" y="52" width="28" height="28" rx="6" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>`,
    `<path d="M${W - 49} 71 L${W - 39} 61 M${W - 47} 61 H${W - 39} V69" fill="none" stroke="${langColor}" stroke-width="1.9" stroke-linecap="square" class="parr"/>`,
    `</g>`,
    descSvg,
    `<line x1="30" y1="154" x2="${W - 30}" y2="154" stroke="${theme.border}" stroke-width="1"/>`,
    `<g class="pfoot">`,
    `<rect x="30" y="176" width="11" height="11" rx="2.5" fill="${langColor}" class="pacc"/>`,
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
// CARD 8: LINK BUTTON CARD (304 x 102) — Brand Color <-> Kaiser Blue
// ============================================================================
async function renderLinkCard(link, index, theme) {
  const W = 304;
  const H = 102;
  const duration = 14;
  const baseDelay = index * 0.14;
  const brandColor = getIconBrandColor(link.icon, theme.mode);

  const statusSquares = [1, 2, 3, 4]
    .map((lvl, i) => {
      const x = W - 20 - (4 - i) * 10;
      const op = [0.32, 0.55, 0.8, 1][i];
      return `<rect x="${x}" y="16" width="7" height="7" rx="1.6" fill="${brandColor}" class="lsq lsl${lvl} lk${i}" data-op="${op}"/>`;
    })
    .join('');

  const sqSwapCss = [1, 2, 3, 4]
    .map((lvl, i) => {
      const op = [0.35, 0.58, 0.82, 1][i];
      return `.lsl${lvl}{animation:lsL${lvl} ${duration}s ease-out infinite both;}@keyframes lsL${lvl}{0%,2%{opacity:0;transform:scale(0.35);fill:${brandColor};}10%,46%{opacity:${op};transform:scale(1);fill:${brandColor};}55%,85%{opacity:1;transform:scale(1);fill:${theme.squares[lvl]};}92%,100%{opacity:0;transform:scale(0.35);fill:${brandColor};}}`;
    })
    .join('\n');

  const css = `
    .lbadge { transform-box: fill-box; transform-origin: center; animation: lPop ${duration}s cubic-bezier(.22,1,.36,1) infinite both; animation-delay: ${baseDelay.toFixed(2)}s; }
    .ltext { animation: lSlide ${duration}s ease-out infinite both; animation-delay: ${(baseDelay + 0.18).toFixed(2)}s; }
    .lsq { transform-box: fill-box; transform-origin: center; }
    ${sqSwapCss}
    .lk0 { animation-delay: ${(baseDelay + 0.25).toFixed(2)}s; }
    .lk1 { animation-delay: ${(baseDelay + 0.35).toFixed(2)}s; }
    .lk2 { animation-delay: ${(baseDelay + 0.45).toFixed(2)}s; }
    .lk3 { animation-delay: ${(baseDelay + 0.55).toFixed(2)}s; }
    .lic [fill]:not([fill="none"]), path.lic { animation: lFill ${duration}s ease infinite; }
    .lic [stroke] { animation: lStroke ${duration}s ease infinite; }
    @keyframes lFill { 0%, 46% { fill: ${brandColor}; } 55%, 88% { fill: ${theme.accent}; } 95%, 100% { fill: ${brandColor}; } }
    @keyframes lStroke { 0%, 46% { stroke: ${brandColor}; } 55%, 88% { stroke: ${theme.accent}; } 95%, 100% { stroke: ${brandColor}; } }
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
    renderIconSvg(link.icon, {
      x: 37,
      y: 38,
      size: 26,
      color: brandColor,
      className: 'lic'
    }),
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
// CARD 9: FOOTER (1280 x 104) — Git Emerald Green <-> Kaiser Blue
// ============================================================================
async function renderFooterCard(theme) {
  const W = 1280;
  const H = 104;
  const duration = 14;
  const gh = GITHUB_GREEN[theme.mode];

  const barCount = 24;
  const sq = 15;
  const gap = 5;
  const step = sq + gap;
  const barX = 402;
  const barY = 44.5;

  const bgBar = [];
  const fillBar = [];
  const delayRules = [];

  for (let i = 0; i < barCount; i++) {
    const x = barX + i * step;
    const shadeIdx = Math.min(4, 1 + Math.floor((i / (barCount - 1)) * 3.5));
    const delay = (0.3 + i * 0.075).toFixed(3);
    delayRules.push(`.fb${i}{animation-delay:${delay}s;}`);

    bgBar.push(
      `<rect x="${x}" y="${barY}" width="${sq}" height="${sq}" rx="3" fill="${theme.squares[0]}"/>`
    );
    fillBar.push(
      `<rect x="${x}" y="${barY}" width="${sq}" height="${sq}" rx="3" fill="${gh[shadeIdx]}" class="fbar fbl${shadeIdx} fb${i}"/>`
    );
  }

  const fblCss = [1, 2, 3, 4]
    .map(
      (lv) =>
        `.fbl${lv}{animation:fbL${lv} ${duration}s cubic-bezier(.22,1,.36,1) infinite both;}@keyframes fbL${lv}{0%,1%{opacity:0;transform:scale(0.25);fill:${gh[lv]};}5%,46%{opacity:1;transform:scale(1);fill:${gh[lv]};}55%,86%{opacity:1;transform:scale(1);fill:${theme.squares[lv]};}92%,100%{opacity:0;transform:scale(0.25);fill:${gh[lv]};}}`
    )
    .join('\n');

  const css = `
    .fcmd { animation: fIn ${duration}s ease-out infinite both; animation-delay: 0.08s; }
    .fbar { transform-box: fill-box; transform-origin: center; }
    ${fblCss}
    .fdone { animation: fDone ${duration}s ease-out infinite both; animation-delay: 2.15s; }
    .fdot { animation: fDot ${duration}s ease infinite; }
    @keyframes fDot { 0%, 46% { fill: ${gh[4]}; } 55%, 88% { fill: ${theme.accentPeak}; } 95%, 100% { fill: ${gh[4]}; } }
    ${delayRules.join('')}
    @keyframes fIn {
      0%, 1% { opacity: 0; transform: translateX(-8px); }
      8%, 86% { opacity: 1; transform: translateX(0); }
      92%, 100% { opacity: 0; transform: translateX(0); }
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
    `<rect x="36" y="45" width="12" height="12" rx="2.5" fill="${gh[3]}" class="fdot"/>`,
    `<text x="60" y="56.5" class="mono bold" font-size="16" fill="${theme.text}">$ git push origin main</text>`,
    `</g>`,
    `<g>${bgBar.join('')}</g>`,
    `<g>${fillBar.join('')}</g>`,
    `<g class="fdone">`,
    `<rect x="${W - 284}" y="42" width="18" height="18" rx="4" fill="${gh[4]}" class="fdot"/>`,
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

  const collagePath = path.resolve(ROOT, config.anime?.collage?.image || 'profile/anime-collage.jpg');
  const collageMosaic = await processCollageMosaic(collagePath, 168, 72);

  const starryPath = path.resolve(ROOT, config.anime?.scene?.image || 'profile/starry-night.jpg');
  const starryMosaic = await processStarryNightMosaic(starryPath, 100, 78);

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
      ['anime-universe', await renderAnimeUniverseCard(config, collageMosaic, theme)],
      ['focus', await renderFocusCard(config, theme)],
      ['stack', await renderStackCard(config, theme)],
      ['anime-quests', await renderAnimeQuestsCard(config, theme)],
      ['projects-header', await renderProjectsHeaderCard(config, theme)],
      ['anime-scene', await renderAnimeSceneCard(config, starryMosaic, theme)],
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
