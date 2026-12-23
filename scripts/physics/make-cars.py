"""Makes the four cars for /physics: public/physics/cars/{coupe,saloon,hatch,pickup}.glb and cars.json.

    pip install bpy numpy scipy shapely      (bpy for its geometry tools)
    npm install @gltf-transform/cli          (anywhere; point GLTF_TRANSFORM at its cli.js to skip npx)
    python scripts/physics/make-cars.py [coupe saloon hatch pickup] [--out folder] [--raw]

All designs are made up. The numbers are in specs.py, the big surfaces in carshape.py, wheels, seats and engines in
carparts.py, the panel cutting in carmaker.py, and what makes each car itself in cars.py.
"""

import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import carkit  # noqa: F401  (loads bpy first)
import numpy as np
from cars import build
from specs import SPECS

ORDER = 'body bonnet boot door_fl door_fr door_rl door_rr bumper_f bumper_r mirror_l mirror_r glass_f glass_r glass_fl glass_fr glass_rl glass_rr light_fl light_fr light_rl light_rr interior engine under'.split()

if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    out = Path(sys.argv[sys.argv.index('--out') + 1]) if '--out' in sys.argv else Path(__file__).parents[2] / 'public/physics/cars'
    args = [a for a in args if a in SPECS] or list(SPECS)
    out.mkdir(parents=True, exist_ok=True)
    for key in args:
        t = time.time()
        m = build(key)
        car = m.car.finish()
        if '--fast' in sys.argv:
            for ms in car.mesh.values():
                for p in ms.values():
                    p.C = np.ones(len(p.V))
        else:
            car.bake(m.wheels)
        with tempfile.TemporaryDirectory() as tmp:
            raw, small = Path(tmp) / 'raw.glb', Path(tmp) / 'small.glb'
            car.save(raw, ORDER)
            if '--raw' in sys.argv:
                small = raw
            else:
                cli = os.environ.get('GLTF_TRANSFORM')
                run = ['node', cli] if cli else ['npx', '--yes', '@gltf-transform/cli']
                subprocess.run(
                    [*run, 'meshopt', str(raw), str(small), '--level', 'high', '--quantize-position', '13'],
                    check=True,
                    stdout=subprocess.DEVNULL,
                )
            data = small.read_bytes()
            (out / f'{key}.glb.new').write_bytes(data)
            os.replace(out / f'{key}.glb.new', out / f'{key}.glb')
        info = {**m.info, 'tris': car.tris(), 'bytes': len(data)}
        path = out / 'cars.json'
        every = json.loads(path.read_text()) if path.exists() else {}
        every[key] = info
        every = {k: every[k] for k in SPECS if k in every}
        (out / 'cars.json.new').write_text(json.dumps(every, indent=1) + '\n')
        os.replace(out / 'cars.json.new', path)
        parts = ' '.join(f'{n}:{car.tris(n)}' for n in car.mesh)
        print(f'{key}: {car.tris()} triangles, {len(data) // 1024} KB, {time.time() - t:.0f} s\n  {parts}')
