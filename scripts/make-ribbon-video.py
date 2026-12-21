"""Make the video ribbon's loop from the lab's own generated artwork.

A 1600 x 400 strip, 10 s, 24 fps, that tiles seamlessly left to right and loops seamlessly in time:
four square scenes cut from the hero images (sea at sunset, dunes, mountains at dusk, the city at
night), blended into one panorama that pans one full width per loop; big serif words drift over it
at twice the speed; a soft band of light sweeps through and the colour warms and cools.

Run from the repo: python3 -I scripts/make-ribbon-video.py  (needs numpy, Pillow and ffmpeg)
"""
import os
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

REPO = sys.argv[1] if len(sys.argv) > 1 else os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(REPO, 'public/media/video-ribbon')
os.makedirs(OUT, exist_ok=True)
W, H = 1600, 400
FPS = 24
SECONDS = 10
N = FPS * SECONDS
TILE = 400
OVER = 60  # each scene reaches this far into its neighbours, for a soft blend

# (file, crop left edge in the image scaled to 640 x 400)
SCENES = [
    ('hero-ocean.jpg', 120),
    ('hero-dunes.jpg', 60),
    ('hero-landscape.jpg', 186),
    ('hero-city.jpg', 180),
]


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def panorama():
    acc = np.zeros((H, W, 3), np.float32)
    wsum = np.zeros((H, W, 1), np.float32)
    xs = np.arange(-OVER, TILE + OVER)
    weight = smoothstep(-OVER, OVER, xs) * (1 - smoothstep(TILE - OVER, TILE + OVER, xs))
    for i, (name, left) in enumerate(SCENES):
        img = Image.open(os.path.join(REPO, 'src/assets/demo', name)).convert('RGB').resize((640, 400), Image.LANCZOS)
        a = np.asarray(img, np.float32)
        cols = np.clip(np.arange(left - OVER, left + TILE + OVER), 0, 639)
        part = a[:, cols, :]
        dest = (i * TILE + xs) % W
        acc[:, dest, :] += part * weight[None, :, None]
        wsum[:, dest, :] += weight[None, :, None]
    return acc / np.maximum(wsum, 1e-6)


def type_layer():
    """White serif words with a soft shadow, on a strip that tiles every W pixels."""
    font = ImageFont.truetype(
        os.path.join(REPO, 'node_modules/@fontsource/instrument-serif/files/instrument-serif-latin-400-italic.woff2'),
        124,
    )
    words = ['slow tide', 'night swim']
    layer = Image.new('L', (W * 2, H), 0)
    d = ImageDraw.Draw(layer)
    widths = [d.textbbox((0, 0), w, font=font)[2] for w in words]
    gap = (W - sum(widths)) / len(words)
    x = gap / 2
    for w, ww in zip(words, widths):
        d.text((x, 118), w, font=font, fill=255)
        x += ww + gap
    a = np.asarray(layer, np.float32) / 255
    a = np.clip(a[:, :W] + a[:, W:], 0, 1)  # fold the overflow back to the start, so it tiles
    shadow = np.asarray(
        Image.fromarray((a * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(10)), np.float32
    ) / 255
    return a, shadow


def main():
    pano = panorama()
    text, shadow = type_layer()
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    enc = []
    mp4 = os.path.join(OUT, 'reel.mp4')
    webm = os.path.join(OUT, 'reel.webm')
    raw = os.path.join(OUT, '.reel.rgb')
    frames = []
    for f in range(N):
        t = f / N  # 0..1, loops
        # The panorama pans one full width per loop, the words twice as fast.
        shift = t * W
        cols = (np.arange(W) + shift) % W
        c0 = np.floor(cols).astype(int)
        c1 = (c0 + 1) % W
        fr = (cols - c0)[None, :, None]
        img = pano[:, c0] * (1 - fr) + pano[:, c1] * fr
        tcols = (np.arange(W) + shift * 2) % W
        t0 = np.floor(tcols).astype(int)
        t1 = (t0 + 1) % W
        tf = (tcols - t0)[None, :]
        a = text[:, t0] * (1 - tf) + text[:, t1] * tf
        s = shadow[:, t0] * (1 - tf) + shadow[:, t1] * tf
        # Colour: warmer, then cooler, then back.
        warm = np.sin(t * 2 * np.pi)
        grade = np.array([1 + 0.07 * warm, 1.0, 1 - 0.08 * warm], np.float32)
        img = img * grade
        # A soft diagonal band of light sweeping through twice a loop.
        band_x = ((t * 2) % 1) * (W + 900) - 450
        d = (xx + (yy - H / 2) * 0.6) - band_x
        img = img + 70 * np.exp(-(d / 150) ** 2)[..., None]
        # The words: a shadow, then the letters.
        img = img * (1 - 0.35 * s[..., None])
        img = img * (1 - 0.88 * a[..., None]) + 248 * 0.88 * a[..., None]
        frames.append(np.clip(img, 0, 255).astype(np.uint8))
    with open(raw, 'wb') as fh:
        for fr_ in frames:
            fh.write(fr_.tobytes())
    Image.fromarray(frames[0]).save(os.path.join(OUT, 'poster.webp'), quality=82, method=6)
    common = ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}',
              '-r', str(FPS), '-i', raw, '-an']
    subprocess.run(['ffmpeg', *common, '-c:v', 'libx264', '-preset', 'veryslow', '-crf', '27', '-pix_fmt', 'yuv420p',
                    '-profile:v', 'high', '-g', str(FPS * 2), '-movflags', '+faststart', mp4], check=True)
    subprocess.run(['ffmpeg', *common, '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '46', '-row-mt', '1',
                    '-deadline', 'good', '-cpu-used', '1', '-g', str(FPS * 2), '-pix_fmt', 'yuv420p', webm], check=True)
    os.remove(raw)
    for p in (mp4, webm, os.path.join(OUT, 'poster.webp')):
        print(os.path.basename(p), os.path.getsize(p))


if __name__ == '__main__':
    main()
