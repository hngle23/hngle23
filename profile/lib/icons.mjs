import * as simpleIcons from 'simple-icons';

// Build slug -> icon path lookup once
const slugMap = new Map();
for (const value of Object.values(simpleIcons)) {
  if (value && typeof value === 'object' && value.slug && value.path) {
    slugMap.set(value.slug.toLowerCase(), value.path);
  }
}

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

/**
 * Returns an SVG <g> snippet positioned at (x, y) and scaled to `size`x`size`.
 */
export function renderIconSvg(slug, { x, y, size, color }) {
  const normalized = (slug || '').toLowerCase().trim();
  const resolved = ALIASES[normalized] || normalized;
  const scale = (size / 24).toFixed(4);
  const siPath = slugMap.get(resolved);

  if (siPath) {
    return `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${scale})"><path d="${siPath}" fill="${color}"/></g>`;
  }

  const fallback = FALLBACK_LINE_ICONS[resolved] || FALLBACK_LINE_ICONS.default;
  const colored = fallback.replaceAll('CURRENT', color);
  return `<g transform="translate(${x.toFixed(1)},${y.toFixed(1)}) scale(${scale})">${colored}</g>`;
}
