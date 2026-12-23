"""Makes the sky and the surface textures for /physics from Poly Haven photos (all CC0, polyhaven.com/license).

    python3 -m venv v && v/bin/pip install numpy pillow opencv-python-headless
    v/bin/python scripts/physics/make-textures.py [download folder]

Writes public/physics/tex. The sky becomes two files: a small HDR one that lights the cars, and a photo to look at.
"""
import json, os, sys, urllib.request
os.environ['OPENCV_IO_ENABLE_OPENEXR'] = '1'
import cv2
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'public', 'physics', 'tex')
GET = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '.downloads')
os.makedirs(OUT, exist_ok=True)
os.makedirs(GET, exist_ok=True)

SKY = 'driving_school'
# name -> (asset, size in pixels, quality)
SURFACES = {
    'asphalt': ('asphalt_02', 1024, 72),
    'concrete': ('concrete_wall_008', 1024, 68),
    'wood': ('plywood', 512, 70),
    'planks': ('laminate_floor_02', 1024, 74),
    'plaster': ('painted_plaster_wall', 512, 66),
}


def fetch(url, name):
    path = os.path.join(GET, name)
    if not os.path.exists(path):
        req = urllib.request.Request(url, headers={'User-Agent': 'components-lab'})
        with urllib.request.urlopen(req, timeout=60) as r, open(path, 'wb') as f:
            f.write(r.read())
    return path


def files(asset):
    return json.load(open(fetch(f'https://api.polyhaven.com/files/{asset}', f'{asset}.json')))


def film(x):
    """The same curve three.js uses for the rest of the picture (ACES), so the photo matches it."""
    x = x / 0.6
    a = np.array([[0.59719, 0.35458, 0.04823], [0.07600, 0.90834, 0.01566], [0.02840, 0.13383, 0.83777]])
    b = np.array([[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]])
    v = x @ a.T
    v = (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081)
    v = np.clip(v @ b.T, 0, 1)
    return np.where(v <= 0.0031308, v * 12.92, 1.055 * np.power(np.maximum(v, 1e-8), 1 / 2.4) - 0.055)


def sky():
    url = files(SKY)['hdri']['4k']['hdr']['url']
    hdr = cv2.imread(fetch(url, f'{SKY}_4k.hdr'), cv2.IMREAD_UNCHANGED)[:, :, ::-1].astype(np.float32)
    h, w = hdr.shape[:2]
    lum = hdr @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    # The sun: the middle of the brightest spot, as a direction in three.js axes.
    small = cv2.GaussianBlur(lum, (0, 0), 4)
    y, x = np.unravel_index(np.argmax(small), small.shape)
    phi, theta = (x + 0.5) / w * 2 * np.pi, (y + 0.5) / h * np.pi
    sun = [-np.sin(theta) * np.cos(phi), np.cos(theta), -np.sin(theta) * np.sin(phi)]
    print('sun', [round(float(v), 4) for v in sun], 'height', round(90 - np.degrees(theta), 1), 'peak', float(lum.max()))
    print('sky mean', hdr[: h // 2].reshape(-1, 3).mean(0), 'ground mean', hdr[h // 2 + 200 :].reshape(-1, 3).mean(0))
    # The light: small, with the sun itself taken out, because the page has its own sun with real shadows.
    env = cv2.resize(np.minimum(hdr, 12), (512, 256), interpolation=cv2.INTER_AREA)
    cv2.imwrite(os.path.join(OUT, 'sky.hdr'), env[:, :, ::-1])
    # The photo to look at.
    look = film(hdr * 0.72)
    Image.fromarray((look * 255 + 0.5).astype(np.uint8)).save(os.path.join(OUT, 'sky.jpg'), quality=80, progressive=True)


def surface(name, asset, size, quality):
    have = files(asset)
    pick = {'color': 'Diffuse', 'normal': 'nor_gl', 'arm': 'arm'}
    for out, key in pick.items():
        if key not in have:
            print('  no', key, 'in', asset, list(have))
            continue
        url = have[key]['1k']['jpg']['url']
        im = Image.open(fetch(url, f'{asset}_{key}.jpg')).convert('RGB').resize((size, size), Image.LANCZOS)
        im.save(os.path.join(OUT, f'{name}-{out}.webp'), quality=quality if out != 'normal' else min(90, quality + 14), method=6)


sky()
for name, args in SURFACES.items():
    surface(name, *args)
for f in sorted(os.listdir(OUT)):
    print(f'{os.path.getsize(os.path.join(OUT, f)) // 1024:5d} KB', f)
