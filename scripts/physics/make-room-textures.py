"""Surface textures for the badminton hall and the feather room, from Poly Haven photos (all CC0).

    v/bin/python scripts/physics/make-room-textures.py [download folder]

Needs only Pillow. Writes public/physics/tex, next to what make-textures.py makes.
"""
import json, os, sys, urllib.request
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'public', 'physics', 'tex')
GET = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '.downloads')
os.makedirs(GET, exist_ok=True)

# name -> (asset, size in pixels, quality, which maps)
SURFACES = {
    'brick': ('painted_brick', 1024, 58, ('color', 'normal')),
    'parquet': ('herringbone_parquet', 1024, 70, ('color', 'normal', 'arm')),
}
KEYS = {'color': 'Diffuse', 'normal': 'nor_gl', 'arm': 'arm'}


def fetch(url, name):
    path = os.path.join(GET, name)
    if not os.path.exists(path):
        req = urllib.request.Request(url, headers={'User-Agent': 'components-lab'})
        with urllib.request.urlopen(req, timeout=60) as r, open(path, 'wb') as f:
            f.write(r.read())
    return path


for name, (asset, size, quality, maps) in SURFACES.items():
    have = json.load(open(fetch(f'https://api.polyhaven.com/files/{asset}', f'{asset}.json')))
    for out in maps:
        url = have[KEYS[out]]['1k']['jpg']['url']
        im = Image.open(fetch(url, f'{asset}_{KEYS[out]}.jpg')).convert('RGB').resize((size, size), Image.LANCZOS)
        if name == 'brick' and out == 'color':
            # Freshly painted, and grey: the hall gives it its colour.
            grey = im.convert('L').point(lambda v: int(178 + min(v, 190) * 0.38))
            im = Image.merge('RGB', (grey, grey, grey))
        path = os.path.join(OUT, f'{name}-{out}.webp')
        im.save(path, quality=quality + (12 if out == 'normal' else 0), method=6)
        print(f'{os.path.getsize(path) // 1024:5d} KB', os.path.basename(path))
