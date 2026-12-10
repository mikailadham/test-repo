/** One flavour of the product: its label colours and the page colours that go with it. */
export interface Flavour {
  name: string;
  /** A short line under the name on the label. */
  note?: string;
  /** Main colour of the label. */
  color: string;
  /** Shapes on the label. */
  accent: string;
  /** Text on the label and on the page. */
  ink: string;
  /** The page behind the product. */
  background: string;
}

export const LABEL_WIDTH = 2048;
export const LABEL_HEIGHT = 1024;

/**
 * Draws the label art for a flavour, the whole way round the can. The middle of the canvas
 * (x = width / 2) is the front. All generated: shapes and the page's own fonts.
 */
export function drawLabel(canvas: HTMLCanvasElement, flavour: Flavour, brand: string, tagline: string) {
  const W = LABEL_WIDTH;
  const H = LABEL_HEIGHT;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const styles = getComputedStyle(document.documentElement);
  const serif = styles.getPropertyValue('--font-serif').trim() || 'Georgia, serif';
  const sans = styles.getPropertyValue('--font-sans').trim() || 'system-ui, sans-serif';

  ctx.fillStyle = flavour.color;
  ctx.fillRect(0, 0, W, H);

  // Wide diagonal bands all the way round, so the sides aren't empty.
  ctx.save();
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = flavour.ink;
  for (let x = -H; x < W + H; x += 180) {
    ctx.beginPath();
    ctx.moveTo(x, H);
    ctx.lineTo(x + 60, H);
    ctx.lineTo(x + 60 + H * 0.55, 0);
    ctx.lineTo(x + H * 0.55, 0);
    ctx.fill();
  }
  ctx.restore();

  // The front: a big sun behind the wordmark.
  const cx = W / 2;
  ctx.fillStyle = flavour.accent;
  ctx.beginPath();
  ctx.arc(cx, H * 0.44, H * 0.3, 0, Math.PI * 2);
  ctx.fill();
  // Lines through the lower half of the sun.
  ctx.fillStyle = flavour.color;
  for (let i = 0; i < 5; i++) ctx.fillRect(cx - H * 0.32, H * (0.5 + i * 0.05), H * 0.64, 10 + i * 4);

  ctx.fillStyle = flavour.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `italic 220px ${serif}`;
  ctx.fillText(brand, cx, H * 0.47);
  ctx.font = `600 58px ${sans}`;
  ctx.letterSpacing = '14px';
  ctx.fillText(flavour.name.toUpperCase(), cx, H * 0.83);
  ctx.font = `500 30px ${sans}`;
  ctx.letterSpacing = '8px';
  ctx.fillText((flavour.note ?? tagline).toUpperCase(), cx, H * 0.9);

  // A band at the top and bottom.
  ctx.fillRect(0, 0, W, 26);
  ctx.fillRect(0, H - 26, W, 26);

  // The sides: the brand running up the can.
  for (const x of [W * 0.25, W * 0.75]) {
    ctx.save();
    ctx.translate(x, H / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.font = `600 44px ${sans}`;
    ctx.letterSpacing = '18px';
    ctx.fillText(`${brand.toUpperCase()} · ${tagline.toUpperCase()}`, 0, 16);
    ctx.restore();
  }

  // The back (the edges of the canvas meet there): small print and a barcode.
  ctx.textAlign = 'left';
  ctx.letterSpacing = '2px';
  ctx.font = `500 26px ${sans}`;
  const lines = [
    '12 FL OZ · 355 ML',
    'Brewed, chilled and canned',
    'with nothing added after.',
    'Keep cold. Open slowly.',
  ];
  lines.forEach((line, i) => ctx.fillText(line, W - 330, 140 + i * 40));
  lines.forEach((line, i) => ctx.fillText(line, 50, 600 + i * 40));
  ctx.fillStyle = '#fff';
  ctx.fillRect(56, 140, 230, 150);
  ctx.fillStyle = '#111';
  let x = 70;
  for (let i = 0; i < 34; i++) {
    const w = 2 + ((i * 7) % 5);
    ctx.fillRect(x, 154, w, 110);
    x += w + 3;
  }
}
