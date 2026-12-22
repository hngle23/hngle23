import sharp from 'sharp';

/**
 * Loads a photo, crops cleanly to the face, converts it to a 40x40 grid,
 * separates the plain background as empty cells (-1), and quantizes foreground
 * pixels into 7 luminance shades (0 = lightest highlight .. 6 = darkest shadow/outline).
 */
export async function processPortraitGrid(photoPath, size = 40) {
  const { data, info } = await sharp(photoPath)
    .resize(size, size, {
      fit: 'cover',
      position: 'attention',
      kernel: 'lanczos3'
    })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  const total = w * h;

  const getPixel = (x, y) => {
    const idx = (y * w + x) * 4;
    return [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
  };

  const colorDist = (a, b) =>
    Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);

  const isBg = new Uint8Array(total);
  const queue = [];

  // Sample the TOP corners to identify plain/sky/masked background
  // (avoid bottom corners since portraits typically have shoulders/collars at the bottom)
  const topCorners = [getPixel(0, 0), getPixel(w - 1, 0)];
  const allCorners = [...topCorners, getPixel(0, h - 1), getPixel(w - 1, h - 1)];
  const topIsNearBlack = topCorners.every((c) => c[0] + c[1] + c[2] < 28);

  // Mark transparent pixels as background
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = getPixel(x, y);
      if (p[3] < 128) {
        isBg[y * w + x] = 1;
      }
    }
  }

  // BFS flood-fill from top & upper-side borders matching the top background color
  const visited = new Uint8Array(total);
  const matchesTopBg = (p) => {
    // Protect dark hair/outlines/suits unless the top background itself is near-black (circular mask)
    if (!topIsNearBlack && p[0] + p[1] + p[2] < 32) return false;
    return topCorners.some((c) => colorDist(p, c) < 42);
  };

  const trySeed = (x, y) => {
    const pos = y * w + x;
    if (visited[pos]) return;
    const p = getPixel(x, y);
    if (matchesTopBg(p)) {
      visited[pos] = 1;
      isBg[pos] = 1;
      queue.push([x, y, p]);
    }
  };

  for (let x = 0; x < w; x++) {
    trySeed(x, 0);
    if (topIsNearBlack) trySeed(x, h - 1);
  }
  const sideLimit = topIsNearBlack ? h : Math.floor(h * 0.72);
  for (let y = 0; y < sideLimit; y++) {
    trySeed(0, y);
    trySeed(w - 1, y);
  }

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1]
  ];

  let head = 0;
  while (head < queue.length) {
    const [cx, cy, seedColor] = queue[head++];
    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
      const npos = ny * w + nx;
      if (visited[npos]) continue;
      const np = getPixel(nx, ny);
      if (!topIsNearBlack && np[0] + np[1] + np[2] < 32) continue;
      if (colorDist(np, seedColor) < 46 || matchesTopBg(np)) {
        visited[npos] = 1;
        isBg[npos] = 1;
        queue.push([nx, ny, seedColor]);
      }
    }
  }

  // Handle circular-cropped avatars (dark outer mask on all 4 corners + pure white inner backdrop)
  const darkCornerCount = allCorners.filter((c) => c[0] + c[1] + c[2] < 28).length;
  if (darkCornerCount === 4) {
    // Clean anti-aliased 1px rim right along the circular avatar mask edge
    const cxCenter = (w - 1) / 2;
    const cyCenter = (h - 1) / 2;
    const maxR = Math.min(w, h) / 2;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const pos = y * w + x;
        if (isBg[pos]) continue;
        const dist = Math.hypot(x - cxCenter, y - cyCenter);
        if (dist > maxR - 1.15) {
          isBg[pos] = 1;
        }
      }
    }

    const whiteQueue = [];
    const whiteVisited = new Uint8Array(total);

    const isPureWhiteBackdrop = (p) => {
      const max = Math.max(p[0], p[1], p[2]);
      const min = Math.min(p[0], p[1], p[2]);
      const lum = 0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2];
      return lum > 236 && max - min < 16;
    };

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const pos = y * w + x;
        if (isBg[pos]) continue;
        const touchesBg =
          x === 0 ||
          x === w - 1 ||
          y === 0 ||
          y === h - 1 ||
          dirs.some(([dx, dy]) => {
            const nx = x + dx;
            const ny = y + dy;
            return nx >= 0 && nx < w && ny >= 0 && ny < h && isBg[ny * w + nx];
          });
        if (touchesBg && isPureWhiteBackdrop(getPixel(x, y))) {
          whiteVisited[pos] = 1;
          isBg[pos] = 1;
          whiteQueue.push([x, y]);
        }
      }
    }

    let wHead = 0;
    while (wHead < whiteQueue.length) {
      const [cx, cy] = whiteQueue[wHead++];
      for (const [dx, dy] of dirs) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
        const npos = ny * w + nx;
        if (whiteVisited[npos] || isBg[npos]) continue;
        if (isPureWhiteBackdrop(getPixel(nx, ny))) {
          whiteVisited[npos] = 1;
          isBg[npos] = 1;
          whiteQueue.push([nx, ny]);
        }
      }
    }
  }

  // Compute perceptual luminance for foreground pixels
  const fgLums = [];
  const rawLums = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    if (isBg[i]) {
      rawLums[i] = -1;
      continue;
    }
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    rawLums[i] = lum;
    fgLums.push(lum);
  }

  // Gentle percentile contrast stretch so the portrait uses all 7 shades cleanly
  fgLums.sort((a, b) => a - b);
  const pLow = fgLums[Math.floor(fgLums.length * 0.03)] ?? 0;
  const pHigh = fgLums[Math.floor(fgLums.length * 0.97)] ?? 255;
  const span = Math.max(1, pHigh - pLow);

  const toHex4 = (v) => Math.max(0, Math.min(15, Math.round(v / 17))).toString(16);

  const grid = Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => {
      const i = y * w + x;
      if (isBg[i]) return -1;
      const norm = Math.max(0, Math.min(1, (rawLums[i] - pLow) / span));
      // 0 = brightest highlight, 6 = darkest shadow/outline
      return Math.min(6, Math.max(0, Math.round((1 - norm) * 6)));
    })
  );

  const colorGrid = Array.from({ length: h }, (_, y) =>
    Array.from({ length: w }, (_, x) => {
      const i = y * w + x;
      if (isBg[i]) return null;
      const r = data[i * 4];
      const g = data[i * 4 + 1];
      const b = data[i * 4 + 2];
      return `#${toHex4(r)}${toHex4(g)}${toHex4(b)}`;
    })
  );

  return { grid, colorGrid, width: w, height: h };
}
