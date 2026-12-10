// Generates the abstract demo artwork in src/assets/demo/ (12 square covers, 5 wide heroes).
// Deterministic: the same seed always gives the same images. Run with `npm run images`.
import sharp from 'sharp';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../src/assets/demo/', import.meta.url));

function rng(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PALETTES = [
  ['#1b1a3a', '#ff6b4a', '#ffd166', '#f1ede6'],
  ['#0e3b43', '#f2c14e', '#f78154', '#4d9078'],
  ['#2b1d2f', '#e86a92', '#f7e8a4', '#6ec3c1'],
  ['#f1ede6', '#1f1f1f', '#ff5c39', '#3a6ea5'],
  ['#122620', '#d6a77a', '#f4ebd0', '#b68d40'],
  ['#3d0c11', '#f4a261', '#e9c46a', '#2a9d8f'],
  ['#0b132b', '#5bc0be', '#f2f4f3', '#fca311'],
  ['#e9e4d8', '#264653', '#e76f51', '#2a9d8f'],
  ['#1a1423', '#ff9f1c', '#cbf3f0', '#2ec4b6'],
  ['#252422', '#eb5e28', '#fffcf2', '#ccc5b9'],
  ['#14213d', '#e5e5e5', '#fca311', '#9b2226'],
  ['#283618', '#fefae0', '#dda15e', '#bc6c25'],
];

const grain = (w, h, opacity = 0.09) => `
  <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch"/>
  <feColorMatrix type="saturate" values="0"/></filter>
  <rect width="${w}" height="${h}" filter="url(#grain)" opacity="${opacity}"/>`;

const STYLES = {
  sun(S, [bg, a, b], r) {
    const cx = S * (0.35 + r() * 0.3);
    const cy = S * (0.4 + r() * 0.15);
    const rad = S * (0.22 + r() * 0.1);
    let stripes = '';
    for (let i = 0; i < 6; i++) {
      const y = cy + rad * 0.1 + i * rad * 0.18;
      stripes += `<rect x="0" y="${y}" width="${S}" height="${4 + i * 3.5}" fill="${bg}"/>`;
    }
    return `<rect width="${S}" height="${S}" fill="${bg}"/>
      <circle cx="${cx}" cy="${cy}" r="${rad}" fill="${a}"/>${stripes}
      <rect x="0" y="${S * 0.78}" width="${S}" height="${S * 0.22}" fill="${b}" opacity="0.9"/>`;
  },
  rings(S, [bg, a, b, c], r) {
    const cx = S * (0.2 + r() * 0.6);
    const cy = S * (0.2 + r() * 0.6);
    let out = `<rect width="${S}" height="${S}" fill="${bg}"/>`;
    const cols = [a, b, c];
    for (let i = 14; i > 0; i--) {
      out += `<circle cx="${cx}" cy="${cy}" r="${i * S * 0.055}" fill="${cols[i % 3]}"/>`;
    }
    return out;
  },
  halftone(S, [bg, a, b], r) {
    const fx = S * (0.3 + r() * 0.4);
    const fy = S * (0.3 + r() * 0.4);
    const step = S / 22;
    let out = `<rect width="${S}" height="${S}" fill="${bg}"/>`;
    for (let y = step / 2; y < S; y += step) {
      for (let x = step / 2; x < S; x += step) {
        const d = Math.hypot(x - fx, y - fy) / S;
        const rad = Math.max(0, step * 0.48 * (1 - d * 1.6));
        if (rad > 0.6) out += `<circle cx="${x}" cy="${y}" r="${rad}" fill="${d < 0.2 ? b : a}"/>`;
      }
    }
    return out;
  },
  blobs(S, [bg, a, b, c], r) {
    let out = `<filter id="blur"><feGaussianBlur stdDeviation="${S * 0.09}"/></filter>
      <rect width="${S}" height="${S}" fill="${bg}"/><g filter="url(#blur)">`;
    for (const col of [a, b, c, a]) {
      out += `<circle cx="${S * r()}" cy="${S * r()}" r="${S * (0.18 + r() * 0.2)}" fill="${col}"/>`;
    }
    return out + '</g>';
  },
  bars(S, [bg, a, b, c], r) {
    let out = `<rect width="${S}" height="${S}" fill="${bg}"/>`;
    const n = 9;
    const w = S / n;
    const cols = [a, b, c];
    for (let i = 0; i < n; i++) {
      const h = S * (0.2 + r() * 0.65);
      out += `<rect x="${i * w + w * 0.12}" y="${S - h}" width="${w * 0.76}" height="${h}" rx="${w * 0.38}" fill="${cols[i % 3]}"/>`;
    }
    return out;
  },
  waves(S, [bg, a, b, c], r) {
    let out = `<rect width="${S}" height="${S}" fill="${bg}"/>`;
    const cols = [a, b, c];
    const amp = S * (0.03 + r() * 0.04);
    const freq = 1.5 + r() * 2;
    for (let i = 0; i < 7; i++) {
      const y0 = S * (0.25 + i * 0.11);
      let d = `M0 ${S}L0 ${y0}`;
      for (let x = 0; x <= S; x += S / 40) {
        d += `L${x} ${y0 + Math.sin((x / S) * Math.PI * 2 * freq + i * 0.8) * amp}`;
      }
      d += `L${S} ${S}Z`;
      out += `<path d="${d}" fill="${cols[i % 3]}"/>`;
    }
    return out;
  },
};

function cover(i) {
  const S = 1000;
  const r = rng(1000 + i * 77);
  const palette = PALETTES[i % PALETTES.length];
  const style = Object.values(STYLES)[i % 6];
  const label = `No. ${String(i + 1).padStart(2, '0')}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
    ${style(S, palette, r)}
    <text x="48" y="${S - 48}" font-family="DejaVu Sans Mono, monospace" font-size="30" fill="${palette[3]}" opacity="0.85">${label}</text>
    ${grain(S, S)}
  </svg>`;
}

function landscape() {
  const W = 1600;
  const H = 1000;
  const r = rng(42);
  let ridges = '';
  const layers = ['#3a2a4a', '#2a1f38', '#1c1528', '#100c18'];
  layers.forEach((fill, li) => {
    let y = H * (0.55 + li * 0.1);
    let d = `M0 ${H}L0 ${y}`;
    for (let x = 0; x <= W; x += 20) {
      y += (r() - 0.5) * 38 - (li % 2 ? 0.3 : -0.3);
      y = Math.min(Math.max(y, H * (0.42 + li * 0.08)), H * (0.8 + li * 0.05));
      d += `L${x} ${y}`;
    }
    ridges += `<path d="${d}L${W} ${H}Z" fill="${fill}"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#0b0a1a"/><stop offset="0.55" stop-color="#5a2a55"/><stop offset="0.75" stop-color="#ff7a45"/>
      </linearGradient>
      <radialGradient id="glow"><stop offset="0" stop-color="#ffe2a8" stop-opacity="0.9"/><stop offset="1" stop-color="#ff7a45" stop-opacity="0"/></radialGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#sky)"/>
    <circle cx="${W * 0.62}" cy="${H * 0.5}" r="${H * 0.42}" fill="url(#glow)"/>
    <circle cx="${W * 0.62}" cy="${H * 0.5}" r="${H * 0.16}" fill="#fff1d0"/>
    ${ridges}
    ${grain(W, H, 0.07)}
  </svg>`;
}

function mesh() {
  const W = 1600;
  const H = 1000;
  const r = rng(7);
  const cols = ['#ff5c39', '#ffd166', '#6ec3c1', '#e86a92', '#3a6ea5'];
  let blobs = '';
  for (let i = 0; i < 7; i++) {
    blobs += `<circle cx="${W * r()}" cy="${H * r()}" r="${H * (0.15 + r() * 0.25)}" fill="${cols[i % cols.length]}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <filter id="blur"><feGaussianBlur stdDeviation="110"/></filter>
    <rect width="${W}" height="${H}" fill="#0f0f0e"/>
    <g filter="url(#blur)">${blobs}</g>
    ${grain(W, H, 0.08)}
  </svg>`;
}

function dunes() {
  const W = 1600;
  const H = 1000;
  const r = rng(311);
  const fills = ['#f2b880', '#e8955c', '#c96a3c', '#9c4a2c', '#5e2a1d'];
  let layers = '';
  fills.forEach((fill, li) => {
    const base = H * (0.42 + li * 0.12);
    const amp = 40 + li * 16;
    const phase = r() * Math.PI * 2;
    const freq = 1.2 + r() * 1.4;
    let d = `M0 ${H}`;
    for (let x = 0; x <= W; x += 16) {
      const t = x / W;
      const y =
        base + Math.sin(t * Math.PI * freq + phase) * amp + Math.sin(t * Math.PI * freq * 3.1 + phase) * amp * 0.25;
      d += `L${x} ${y.toFixed(1)}`;
    }
    layers += `<path d="${d}L${W} ${H}Z" fill="${fill}"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3f6e8c"/><stop offset="0.6" stop-color="#f6d6a8"/>
    </linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#sky)"/>
    <circle cx="${W * 0.28}" cy="${H * 0.3}" r="${H * 0.07}" fill="#fff4dc"/>
    ${layers}
    ${grain(W, H, 0.07)}
  </svg>`;
}

function city() {
  const W = 1600;
  const H = 1000;
  const r = rng(97);
  let buildings = '';
  let x = -20;
  while (x < W) {
    const w = 70 + r() * 130;
    const h = H * (0.25 + r() * 0.5);
    const y = H - h;
    const shade = ['#141a2e', '#1b2340', '#222b4d'][Math.floor(r() * 3)];
    buildings += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${shade}"/>`;
    for (let wy = y + 18; wy < H - 20; wy += 26) {
      for (let wx = x + 12; wx < x + w - 18; wx += 22) {
        if (r() < 0.38) {
          const lit = r() < 0.7 ? '#ffd27a' : '#7fd3ff';
          buildings += `<rect x="${wx.toFixed(1)}" y="${wy.toFixed(1)}" width="10" height="14" fill="${lit}" opacity="${(0.55 + r() * 0.45).toFixed(2)}"/>`;
        }
      }
    }
    x += w + 6 + r() * 16;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#070814"/><stop offset="0.7" stop-color="#2a1d4a"/><stop offset="1" stop-color="#6b2f5c"/>
    </linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#sky)"/>
    <circle cx="${W * 0.78}" cy="${H * 0.18}" r="${H * 0.05}" fill="#f4efe0" opacity="0.9"/>
    ${buildings}
    ${grain(W, H, 0.06)}
  </svg>`;
}

/** The same buildings as city(), drawn as a blueprint: for reveal effects that need two matching images. */
function cityBlueprint() {
  const W = 1600;
  const H = 1000;
  const r = rng(97); // same seed and same draws as city(), so every building lines up
  let lines = '';
  let x = -20;
  while (x < W) {
    const w = 70 + r() * 130;
    const h = H * (0.25 + r() * 0.5);
    const y = H - h;
    r(); // shade, unused here
    lines += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="#0d3a7a" fill-opacity="0.55" stroke="#bfe3ff" stroke-width="2"/>`;
    // Floor lines instead of windows.
    for (let wy = y + 18; wy < H - 20; wy += 26) {
      lines += `<line x1="${x.toFixed(1)}" y1="${wy.toFixed(1)}" x2="${(x + w).toFixed(1)}" y2="${wy.toFixed(1)}" stroke="#7fbfff" stroke-opacity="0.35" stroke-width="1"/>`;
      for (let wx = x + 12; wx < x + w - 18; wx += 22) {
        if (r() < 0.38) (r(), r()); // keep the draws in step with city()
      }
    }
    // A height mark on some buildings.
    if (h > H * 0.45) {
      lines += `<text x="${(x + 8).toFixed(1)}" y="${(y - 10).toFixed(1)}" font-family="DejaVu Sans Mono, monospace" font-size="16" fill="#cfe9ff">${Math.round(h / 3)} m</text>`;
    }
    x += w + 6 + r() * 16;
  }
  let grid = '';
  for (let gx = 0; gx <= W; gx += 40)
    grid += `<line x1="${gx}" y1="0" x2="${gx}" y2="${H}" stroke="#ffffff" stroke-opacity="${gx % 200 ? 0.06 : 0.14}"/>`;
  for (let gy = 0; gy <= H; gy += 40)
    grid += `<line x1="0" y1="${gy}" x2="${W}" y2="${gy}" stroke="#ffffff" stroke-opacity="${gy % 200 ? 0.06 : 0.14}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <rect width="${W}" height="${H}" fill="#0a2a5c"/>
    ${grid}
    <circle cx="${W * 0.78}" cy="${H * 0.18}" r="${H * 0.05}" fill="none" stroke="#bfe3ff" stroke-width="2" stroke-dasharray="6 6"/>
    ${lines}
    <text x="48" y="${H - 40}" font-family="DejaVu Sans Mono, monospace" font-size="22" fill="#cfe9ff" opacity="0.9">SECTION A–A · SCALE 1:500</text>
    ${grain(W, H, 0.05)}
  </svg>`;
}

function ocean() {
  const W = 1600;
  const H = 1000;
  const r = rng(523);
  const fills = ['#7fc8c4', '#4fa3a5', '#2e7f8a', '#1d5d6e', '#123f52', '#0b2a3a'];
  let waves = '';
  fills.forEach((fill, li) => {
    const base = H * (0.45 + li * 0.1);
    const amp = 10 + li * 7;
    const freq = 6 + r() * 6;
    const phase = r() * Math.PI * 2;
    let d = `M0 ${H}`;
    for (let x = 0; x <= W; x += 10) {
      const y = base + Math.sin((x / W) * Math.PI * freq + phase) * amp;
      d += `L${x} ${y.toFixed(1)}`;
    }
    waves += `<path d="${d}L${W} ${H}Z" fill="${fill}"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f7e3c3"/><stop offset="0.5" stop-color="#f3a683"/>
    </linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#sky)"/>
    <circle cx="${W * 0.5}" cy="${H * 0.44}" r="${H * 0.12}" fill="#ff7b54"/>
    ${waves}
    ${grain(W, H, 0.07)}
  </svg>`;
}

async function write(name, svg) {
  await sharp(Buffer.from(svg))
    .jpeg({ quality: 86, mozjpeg: true })
    .toFile(OUT + name);
  console.log('wrote', name);
}

await mkdir(OUT, { recursive: true });
for (let i = 0; i < 12; i++) await write(`cover-${String(i + 1).padStart(2, '0')}.jpg`, cover(i));
await write('hero-landscape.jpg', landscape());
await write('hero-mesh.jpg', mesh());
await write('hero-dunes.jpg', dunes());
await write('hero-city.jpg', city());
await write('hero-blueprint.jpg', cityBlueprint());
await write('hero-ocean.jpg', ocean());
