import * as simpleIcons from 'simple-icons';

// Build slug -> { path, hex } lookup once
const slugMap = new Map();
for (const value of Object.values(simpleIcons)) {
  if (value && typeof value === 'object' && value.slug && value.path) {
    slugMap.set(value.slug.toLowerCase(), {
      path: value.path,
      hex: value.hex ? `#${value.hex}` : null
    });
  }
}

const FALLBACK_BRAND_COLORS = {
  linkedin: '#0A66C2',
  email: '#EA4335',
  mail: '#EA4335',
  website: '#10B981',
  default: '#38BDF8'
};

// Simple crisp geometric line icons (24x24 viewBox) for logos absent from simple-icons
const FALLBACK_LINE_ICONS = {
  linkedin: [
    '<rect x="3" y="3" width="18" height="18" rx="3" fill="none" stroke="CURRENT" stroke-width="1.9"/>',
    '<line x1="8" y1="10.5" x2="8" y2="16.5" stroke="CURRENT" stroke-width="1.9" stroke-linecap="square"/>',
    '<rect x="7" y="6.8" width="2" height="2" rx="0.4" fill="CURRENT"/>',
    '<path d="M12 16.5V10.5M12 12.6C12 11 13.1 10.3 14.4 10.3C15.8 10.3 16.5 11.2 16.5 12.8V16.5" fill="none" stroke="CURRENT" stroke-width="1.9" stroke-linecap="square"/>'
  ].join(''),
  email: [
    '<rect x="2.5" y="5" width="19" height="14" rx="2.5" fill="none" stroke="CURRENT" stroke-width="1.9"/>',
    '<path d="M3.5 6.5L12 13L20.5 6.5" fill="none" stroke="CURRENT" stroke-width="1.9" stroke-linejoin="miter"/>'
  ].join(''),
  mail: [
    '<rect x="2.5" y="5" width="19" height="14" rx="2.5" fill="none" stroke="CURRENT" stroke-width="1.9"/>',
    '<path d="M3.5 6.5L12 13L20.5 6.5" fill="none" stroke="CURRENT" stroke-width="1.9" stroke-linejoin="miter"/>'
  ].join(''),
  website: [
    '<circle cx="12" cy="12" r="9" fill="none" stroke="CURRENT" stroke-width="1.9"/>',
    '<path d="M3 12H21M12 3C14.8 5.8 14.8 18.2 12 21M12 3C9.2 5.8 9.2 18.2 12 21" fill="none" stroke="CURRENT" stroke-width="1.7"/>'
  ].join(''),
  default: [
    '<rect x="3" y="3" width="18" height="18" rx="3" fill="none" stroke="CURRENT" stroke-width="1.9"/>',
    '<path d="M9 9L6.5 12L9 15M15 9L17.5 12L15 15M13 8.5L11 15.5" fill="none" stroke="CURRENT" stroke-width="1.8" stroke-linecap="square"/>'
  ].join('')
};

const ALIASES = {
  nextjs: 'nextdotjs',
  nodejs: 'nodedotjs',
  threejs: 'threedotjs',
  tailwind: 'tailwindcss',
  postgres: 'postgresql',
  actions: 'githubactions',
  github_actions: 'githubactions',
  aws: 'amazonaws',
  vscode: 'visualstudiocode'
};

function relativeLum(hex) {
  const clean = (hex || '').replace('#', '');
  if (clean.length !== 6) return 128;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Returns a readable official brand color for the given icon slug in light or dark mode.
 */
export function getIconBrandColor(slug, mode = 'dark') {
  const normalized = (slug || '').toLowerCase().trim();
  const resolved = ALIASES[normalized] || normalized;
  const entry = slugMap.get(resolved);
  const raw = entry?.hex || FALLBACK_BRAND_COLORS[resolved] || FALLBACK_BRAND_COLORS.default;
  const lum = relativeLum(raw);

  // Keep very dark brand logos (e.g. Next.js, GitHub, Prisma) crisp in dark mode,
  // and very bright yellow/white logos legible in light mode
  if (mode === 'dark' && lum < 42) return '#E2E8F0';
  if (mode === 'light' && lum > 215) return '#C28B00';
  return raw;
}

/**
 * Returns an SVG <g> snippet positioned at (x, y) and scaled to `size`x`size`.
 * Pass `className` to animate fill/stroke colors via CSS keyframes.
 */
export function renderIconSvg(slug, { x, y, size, color, className = '' }) {
  const normalized = (slug || '').toLowerCase().trim();
  const resolved = ALIASES[normalized] || normalized;
  const scale = (size / 24).toFixed(4);
  const entry = slugMap.get(resolved);
  const clsAttr = className ? ` class="${className}"` : '';

  if (entry?.path) {
    return `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${scale})"><path d="${entry.path}" fill="${color}"${clsAttr}/></g>`;
  }

  const fallback = FALLBACK_LINE_ICONS[resolved] || FALLBACK_LINE_ICONS.default;
  const colored = fallback.replaceAll('CURRENT', color);
  return `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${scale})"${clsAttr}>${colored}</g>`;
}
