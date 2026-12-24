"""
Models Workshop's desk in Blender, bakes its light and exports it for the browser.

    python make-desk.py --out ../web/desk --preview /tmp/desk     quick pictures, day and night
    python make-desk.py --out ../web/desk --icons                 the laptop's icons
    python make-desk.py --out ../web/desk                         bakes and writes desk.glb

Needs Blender 5 as a Python module (pip install bpy). Everything here is modelled from scratch.
Each tool on the desk is an empty named after the tool, with its parts under it. Parts that move in
the browser are named `part_...`, and screens `screen_...`. Units are metres; the desk top is z = 0.
"""
import argparse
import json
import math
import os
import random
import sys
import time

import bpy  # Has to come first: it is what makes bmesh and mathutils importable.
import bmesh
import numpy as np
from mathutils import Matrix, Vector

ap = argparse.ArgumentParser()
ap.add_argument('--out', required=True)
ap.add_argument('--icons', action='store_true', help='only draws the small pictures for the laptop')
ap.add_argument('--preview', help='folder for quick pictures; skips the bake')
ap.add_argument('--samples', type=int, default=48)
ap.add_argument('--width', type=int, default=1120, help='preview width')
ap.add_argument('--size', type=int, default=2048, help='light map size')
ap.add_argument('--threads', type=int, default=3)
args = ap.parse_args()
os.makedirs(args.out, exist_ok=True)
random.seed(7)
started = time.time()


def say(*what):
    print(f'[{time.time() - started:.0f}s]', *what, flush=True)


rng = np.random.default_rng(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
root = scene.collection


# ---- Materials --------------------------------------------------------------------------------
def rgb(hexa):
    c = [int(hexa[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1]


def mat(name, colour, rough=0.6, metal=0.0, emit=0.0, coat=0.0, image=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = rgb(colour)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Coat Weight'].default_value = coat
    if emit:
        b.inputs['Emission Color'].default_value = rgb(colour)
        b.inputs['Emission Strength'].default_value = emit
    if image:
        t = m.node_tree.nodes.new('ShaderNodeTexImage')
        t.image = image
        m.node_tree.links.new(t.outputs['Color'], b.inputs['Base Color'])
    return m


def noise(h, w, fx, fy, power=1.6):
    """Smooth noise, stretched more along the axis with the smaller frequency."""
    ky = np.fft.fftfreq(h)[:, None] * h / fy
    kx = np.fft.rfftfreq(w)[None, :] * w / fx
    amp = 1 / (1 + (kx**2 + ky**2)) ** power
    f = amp * np.exp(2j * np.pi * rng.random(amp.shape))
    n = np.fft.irfft2(f, s=(h, w))
    return (n - n.mean()) / n.std()


def wood(name, w, h, dark, mid, pale, planks):
    """Straight planks of oiled wood, each cut from a different part of the tree."""
    out = np.zeros((h, w, 3))
    edges = np.linspace(0, h, planks + 1).astype(int)
    d, m, p = (np.array(rgb(c)[:3]) for c in (dark, mid, pale))
    for a, b in zip(edges[:-1], edges[1:]):
        ph = b - a
        y = np.linspace(0, 1, ph)[:, None]
        warp = noise(ph, w, 2.2, 1.4) * 0.16
        rings = 0.5 + 0.5 * np.sin((y * rng.uniform(5, 9) + warp * 5 + rng.uniform(0, 9)) * 2 * np.pi)
        fibre = noise(ph, w, 7, ph / 2.2, 0.9)
        pores = np.clip(noise(ph, w, 26, ph / 1.6, 0.7) - 1.5, 0, 1)
        t = np.clip(0.5 + 0.2 * (rings - 0.5) + 0.12 * fibre + rng.uniform(-0.12, 0.12), 0, 1)[..., None]
        c = np.where(t < 0.5, d + (m - d) * t * 2, m + (p - m) * (t - 0.5) * 2) * (1 - 0.45 * pores[..., None])
        seam = np.minimum(np.arange(ph), np.arange(ph)[::-1])[:, None, None]
        out[a:b] = c * np.clip(0.35 + seam / 3.0, 0, 1)
    img = bpy.data.images.new(name, w, h)
    s = np.where(out <= 0.0031308, out * 12.92, 1.055 * np.clip(out, 1e-6, 1) ** (1 / 2.4) - 0.055)
    px = np.dstack([s, np.ones((h, w))]).astype(np.float32)
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = os.path.join(args.out, f'{name}.jpg')
    img.file_format = 'JPEG'
    img.save(quality=88)
    return img


M = {
    'desk': mat('Desk', '#8a5a3a', 0.5, coat=0.15, image=wood('wood', 2048, 1024, '#3f2a1d', '#6b4a34', '#977153', 5)),
    'wall': mat('Wall', '#b9b2a4', 0.95),
    'dark': mat('Dark', '#1d1c1b', 0.55),
    'ink': mat('Ink', '#2b2a28', 0.45),
    'alu': mat('Aluminium', '#b9babb', 0.32, 0.9),
    'steel': mat('Steel', '#d6d3cd', 0.2, 1.0),
    'brass': mat('Brass', '#c79a4b', 0.28, 1.0),
    'cream': mat('Cream', '#ebe3d3', 0.55),
    'paper': mat('Paper', '#f4efe3', 0.9),
    'card': mat('Card', '#bd9264', 0.9),
    'tape': mat('Tape', '#e3cf9f', 0.35),
    'leaf': mat('Leaf', '#4c6b45', 0.6),
    'soil': mat('Soil', '#33261d', 1.0),
    'clay': mat('Clay', '#c4714c', 0.85),
    'cloth': mat('Cloth', '#33443f', 0.95),
    'accent': mat('Accent', '#ff5c39', 0.4, coat=0.3),
    'red': mat('Red', '#d92a1c', 0.22, coat=0.8),
    'glass': mat('Glass', '#dfeef0', 0.04),
    'screen': mat('Screen', '#0b0c10', 0.15),
    'glow': mat('Glow', '#ffe2b0', 0.5, emit=1.0),
    'eyes': mat('Eyes', '#9ff0e0', 0.4, emit=2.5),
}
M['glass'].node_tree.nodes['Principled BSDF'].inputs['Alpha'].default_value = 0.16
M['glass'].surface_render_method = 'BLENDED'


# ---- Shapes -----------------------------------------------------------------------------------
def finish(name, bm, material, parent=None, at=(0, 0, 0), turn=(0, 0, 0), smooth=35):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(M[material])
    me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(smooth))
    ob = bpy.data.objects.new(name, me)
    ob.location = at
    ob.rotation_euler = [math.radians(t) for t in turn]
    ob.parent = parent
    root.objects.link(ob)
    return ob


def empty(name, at=(0, 0, 0), turn=(0, 0, 0), parent=None, size=1.0):
    e = bpy.data.objects.new(name, None)
    e.location = at
    e.rotation_euler = [math.radians(t) for t in turn]
    e.scale = (size,) * 3
    e.parent = parent
    root.objects.link(e)
    return e


def outline(w, d, r, seg=8):
    r = min(r, w / 2 - 1e-5, d / 2 - 1e-5)
    pts = []
    for cx, cy, start in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for i in range(seg + 1):
            a = math.radians(start + 90 * i / seg)
            pts.append((cx * (w / 2 - r) + r * math.cos(a), cy * (d / 2 - r) + r * math.sin(a)))
    return pts


def slab(w, d, h, corner=0.01, edge=0.002, seg=8, soft=3):
    """A flat block with round corners and softened edges, sitting on z = 0."""
    bm = bmesh.new()
    pts = outline(w, d, corner, seg)
    levels = []
    prof = [(edge * (1 - math.sin(a)), edge * (1 - math.cos(a))) for a in (math.pi / 2 * i / soft for i in range(soft + 1))]
    lower = [(ins, z) for ins, z in prof]
    upper = [(ins, h - z) for ins, z in reversed(prof)]
    for ins, z in lower + upper:
        ring = outline(max(w - 2 * ins, 1e-4), max(d - 2 * ins, 1e-4), max(corner - ins, 1e-4), seg)
        levels.append([bm.verts.new((x, y, z)) for x, y in ring])
    n = len(pts)
    for a, b in zip(levels[:-1], levels[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    bm.faces.new(list(reversed(levels[0])))
    bm.faces.new(levels[-1])
    return bm


def lathe(profile, seg=48):
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r < 1e-6:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg), z)) for i in range(seg)])
    for a, b in zip(rings[:-1], rings[1:]):
        for i in range(seg):
            j = (i + 1) % seg
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1:
                bm.faces.new((a[0], b[i], b[j]))
            elif len(b) == 1:
                bm.faces.new((a[i], a[j], b[0]))
            else:
                bm.faces.new((a[i], a[j], b[j], b[i]))
    return bm


def tube(points, r, seg=12, closed=False):
    bm = bmesh.new()
    pts = [Vector(p) for p in points]
    n = len(pts)
    rings = []
    up = Vector((0, 0, 1))
    for i, p in enumerate(pts):
        a = pts[(i - 1) % n] if closed or i > 0 else p
        b = pts[(i + 1) % n] if closed or i < n - 1 else p
        t = (b - a).normalized()
        side = t.cross(up if abs(t.dot(up)) < 0.95 else Vector((1, 0, 0))).normalized()
        nor = side.cross(t)
        rings.append([bm.verts.new(p + r * (side * math.cos(2 * math.pi * k / seg) + nor * math.sin(2 * math.pi * k / seg))) for k in range(seg)])
    for i in range(n if closed else n - 1):
        a, b = rings[i], rings[(i + 1) % n]
        for k in range(seg):
            bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
    if not closed:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    return bm


def ring(r, thick, seg=64):
    return tube([(r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg), 0) for i in range(seg)], thick, 12, True)


def flat(w, h, name):
    """A screen: one face with its picture space filling it, standing up and facing the viewer."""
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new('UVMap')
    f = bm.faces.new([bm.verts.new(p) for p in ((-w / 2, 0, -h / 2), (w / 2, 0, -h / 2), (w / 2, 0, h / 2), (-w / 2, 0, h / 2))])
    for loop, c in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop[uv].uv = c
    return bm


# ---- The room ---------------------------------------------------------------------------------
W, D = 1.7, 0.82
room = empty('room')
top = finish('desk_top', slab(W, D, 0.04, 0.03, 0.006), 'desk', room, (0, 0, -0.04))
uv = top.data.uv_layers.new(name='UVMap')
for loop in top.data.loops:
    v = top.data.vertices[loop.vertex_index].co
    uv.data[loop.index].uv = (v.x / W + 0.5, v.y / D + 0.5)
bm = bmesh.new()
bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=1)
bm.transform(Matrix.Diagonal((2.8, 1.8, 1, 1)))
finish('wall', bm, 'wall', room, (0, 0.5, 0), (90, 0, 0))
finish('mat', slab(0.86, 0.42, 0.004, 0.02, 0.0015), 'cloth', room, (0, -0.1, 0))

# ---- Laptop -----------------------------------------------------------------------------------
lap = empty('laptop', (0, 0.05, 0.004), size=1.22)
finish('base', slab(0.33, 0.225, 0.013, 0.014, 0.003), 'alu', lap)
finish('well', slab(0.29, 0.102, 0.0012, 0.004, 0.0005), 'dark', lap, (0, 0.036, 0.0125))
finish('pad', slab(0.105, 0.066, 0.0008, 0.005, 0.0003), 'alu', lap, (0, -0.066, 0.0128))
keys = bmesh.new()
for row in range(5):
    y = 0.036 + (2 - row) * 0.0192
    widths = [1] * 14 if row < 4 else [1.3, 1.1, 1.1, 5.6, 1.1, 1.1, 1.3, 1.4]
    unit = 0.284 / sum(widths)
    x = -0.142
    for w in widths:
        k = slab(w * unit - 0.0026, 0.0166, 0.0022, 0.0022, 0.0006, 3, 1)
        me = bpy.data.meshes.new('k')
        k.to_mesh(me)
        k.free()
        me.transform(Matrix.Translation((x + w * unit / 2, y, 0.0134)))
        keys.from_mesh(me)
        bpy.data.meshes.remove(me)
        x += w * unit
finish('keys', keys, 'ink', lap)
lid = empty('part_lid', (0, 0.108, 0.0125), (-17, 0, 0), lap)
finish('shell', slab(0.33, 0.218, 0.0065, 0.013, 0.0025), 'alu', lid, (0, 0.0065, 0.112), (90, 0, 0))
finish('bezel', slab(0.322, 0.21, 0.001, 0.01, 0.0003), 'dark', lid, (0, 0.0005, 0.112), (90, 0, 0))
finish('screen_laptop', flat(0.306, 0.191, ''), 'screen', lid, (0, -0.0008, 0.114))

# ---- Notebook and pen: rambling to prompt ------------------------------------------------------
nb = empty('ramble', (-0.41, -0.16, 0.004), (0, 0, 14), size=1.15)
finish('back', slab(0.15, 0.21, 0.003, 0.008, 0.001), 'accent', nb)
finish('pages', slab(0.143, 0.202, 0.013, 0.005, 0.0004), 'paper', nb, (0.0015, 0, 0.003))
cover = empty('part_cover', (-0.075, 0, 0.016), parent=nb)
finish('front', slab(0.15, 0.21, 0.003, 0.008, 0.001), 'accent', cover, (0.075, 0, 0))
finish('label', slab(0.072, 0.04, 0.0006, 0.004, 0.0002), 'paper', cover, (0.075, 0.045, 0.003))
for i in range(2):
    finish('line', slab(0.05 - i * 0.016, 0.0028, 0.0003, 0.001, 0.0001, 3, 1), 'ink', cover, (0.075 - i * 0.008, 0.051 - i * 0.012, 0.0036))
finish('spine', tube([(-0.075, -0.103, 0.0095), (-0.075, 0.103, 0.0095)], 0.0096, 16), 'accent', nb)
finish('ribbon', slab(0.006, 0.05, 0.0006, 0.001, 0.0002, 3, 1), 'cream', nb, (0.03, -0.124, 0.006), (4, 0, 6))
pen = empty('part_pen', (0.112, -0.004, 0.0062), (0, 0, -9), nb)
finish('barrel', lathe([(0, 0), (0.0012, 0.001), (0.0016, 0.008), (0.0058, 0.026), (0.006, 0.11), (0.0062, 0.112), (0.0062, 0.146), (0.0045, 0.151), (0, 0.152)], 32), 'ink', pen, (0, -0.076, 0), (-90, 0, 0))
finish('band', lathe([(0.0063, 0), (0.0066, 0.0006), (0.0066, 0.0034), (0.0063, 0.004)], 32), 'brass', pen, (0, 0.034, 0), (-90, 0, 0))
finish('clip', slab(0.003, 0.034, 0.0014, 0.0014, 0.0004, 4, 1), 'brass', pen, (0, 0.056, 0.0062))

# ---- Paint swatches: taste test ----------------------------------------------------------------
sw = empty('taste-test', (0.4, -0.25, 0.004), (0, 0, -4), size=1.2)
fan = ['#e8432e', '#f08a3c', '#f2c14e', '#5fa777', '#3d7ea6', '#55509b', '#d98aa8']
for i, c in enumerate(fan):
    M[f'paint{i}'] = mat(f'Paint{i}', c, 0.35, coat=0.4)
    arm = empty(f'part_swatch{i}', (0, 0, 0.0014 * i), (0, 0, 48 - i * 16), sw)
    finish('card', slab(0.042, 0.15, 0.0011, 0.004, 0.0003, 5, 1), 'paper', arm, (0, 0.062, 0))
    finish('paint', slab(0.042, 0.108, 0.0003, 0.004, 0.0001, 5, 1), f'paint{i}', arm, (0, 0.083, 0.001))
finish('rivet', lathe([(0.0055, 0), (0.0055, 0.0125), (0.004, 0.014), (0, 0.0143)], 24), 'brass', sw)

# ---- Magnifying glass: roast my site -----------------------------------------------------------
mg = empty('roast', (-0.625, -0.15, 0.0), (0, 0, -34), size=1.2)
lens = empty('part_lens', (0, 0, 0.0085), parent=mg)
finish('rim', ring(0.045, 0.0046), 'brass', lens)
finish('glass', lathe([(0, 0.004), (0.02, 0.0034), (0.0425, 0), (0.02, -0.0034), (0, -0.004)], 48), 'glass', lens)
finish('neck', tube([(0, -0.048, 0), (0, -0.066, 0)], 0.0042, 16), 'brass', lens)
finish('handle', lathe([(0, 0), (0.0062, 0.001), (0.0074, 0.012), (0.0092, 0.05), (0.0084, 0.078), (0.006, 0.086), (0, 0.088)], 32), 'dark', lens, (0, -0.064, 0), (90, 0, 0))

# ---- Big red button: bug button ----------------------------------------------------------------
bb = empty('bug-button', (0.68, -0.17, 0), (0, 0, -10), size=1.2)
finish('box', slab(0.112, 0.112, 0.034, 0.018, 0.006), 'cream', bb)
finish('collar', lathe([(0.043, 0), (0.043, 0.005), (0.041, 0.007), (0.036, 0.007), (0.036, 0)], 64), 'steel', bb, (0, 0, 0.034))
dome = empty('part_dome', (0, 0, 0.036), parent=bb)
finish('dome', lathe([(0.0345, 0), (0.0345, 0.012), (0.0325, 0.0175), (0.026, 0.0225), (0.014, 0.0255), (0, 0.0262)], 64), 'red', dome)
bug = empty('bug', (0, 0, 0.0252), parent=dome)
for x, y, rx, ry in ((0, -0.002, 0.0062, 0.0085), (0, 0.0085, 0.0038, 0.0034)):
    o = finish('body', lathe([(1, 0), (0.9, 0.0012), (0.5, 0.0019), (0, 0.0021)], 32), 'cream', bug, (x, y, 0))
    o.scale = (rx, ry, 1)
for side in (-1, 1):
    for y, dy in ((0.003, 0.0035), (-0.002, 0), (-0.007, -0.0035)):
        finish('leg', tube([(side * 0.004, y, 0.0004), (side * 0.0125, y + dy, -0.0006)], 0.0008, 8), 'cream', bug)

# ---- Robot toy: your Claude skill ---------------------------------------------------------------
rb = empty('my-skill', (0.585, 0.13, 0), (0, 0, -20), size=1.25)
for side in (-1, 1):
    finish('foot', slab(0.026, 0.04, 0.014, 0.01, 0.004), 'ink', rb, (side * 0.019, -0.003, 0))
finish('body', slab(0.066, 0.05, 0.05, 0.02, 0.008), 'cream', rb, (0, 0, 0.012))
finish('badge', lathe([(0.0095, 0), (0.0095, 0.002), (0.008, 0.003), (0, 0.003)], 32), 'accent', rb, (0, -0.0245, 0.037), (90, 0, 0))
for side in (-1, 1):
    arm = empty(f'part_arm{"L" if side < 0 else "R"}', (side * 0.036, 0, 0.05), (0, side * -14, 0), rb)
    finish('arm', slab(0.012, 0.016, 0.036, 0.006, 0.004), 'ink', arm, (side * 0.003, 0, -0.034))
    finish('hand', lathe([(0, -0.0085), (0.006, -0.006), (0.0085, 0), (0.006, 0.006), (0, 0.0085)], 24), 'cream', arm, (side * 0.003, 0, -0.038))
head = empty('part_head', (0, 0, 0.064), (0, 0, 6), rb)
finish('neck', lathe([(0.013, -0.004), (0.013, 0.004)], 24), 'steel', head)
finish('skull', slab(0.086, 0.062, 0.058, 0.022, 0.01), 'cream', head, (0, 0, 0.003))
finish('face', slab(0.068, 0.036, 0.004, 0.014, 0.0015), 'screen', head, (0, -0.0295, 0.033), (90, 0, 0))
for side in (-1, 1):
    finish('eye', slab(0.0085, 0.0135, 0.0012, 0.0042, 0.0004), 'eyes', head, (side * 0.0145, -0.0333, 0.034), (90, 0, 0))
    finish('ear', lathe([(0.011, 0), (0.011, 0.005), (0.008, 0.007), (0, 0.007)], 32), 'accent', head, (side * 0.042, 0, 0.032), (0, side * 90, 0))
finish('stalk', tube([(0, 0, 0.06), (0.002, 0, 0.082)], 0.0014, 10), 'steel', head)
finish('bulb', lathe([(0, -0.006), (0.0042, -0.0042), (0.006, 0), (0.0042, 0.0042), (0, 0.006)], 24), 'accent', head, (0.002, 0, 0.086))

# ---- Phone on a stand: reel catcher -------------------------------------------------------------
ph = empty('reels', (0.37, 0.09, 0), (0, 0, -16), size=1.2)
finish('foot', slab(0.07, 0.07, 0.005, 0.014, 0.002), 'alu', ph)
finish('post', slab(0.034, 0.004, 0.085, 0.002, 0.001, 3, 1), 'alu', ph, (0, 0.018, 0.002), (-14, 0, 0))
finish('lip', slab(0.05, 0.018, 0.004, 0.004, 0.0015), 'alu', ph, (0, -0.006, 0.014), (-14, 0, 0))
phone = empty('part_phone', (0, 0.002, 0.018), (-14, 0, 0), ph)
finish('case', slab(0.074, 0.154, 0.0078, 0.0115, 0.0028), 'ink', phone, (0, 0.0038, 0.077), (90, 0, 0))
finish('screen_phone', flat(0.069, 0.149, ''), 'screen', phone, (0, -0.0043, 0.077))

# ---- Desk lamp: night shift ---------------------------------------------------------------------
lp = empty('night-shift', (-0.64, 0.2, 0), (0, 0, 24), size=1.2)
finish('foot', lathe([(0, 0), (0.062, 0), (0.064, 0.002), (0.064, 0.012), (0.06, 0.016), (0.012, 0.018), (0.01, 0.024), (0, 0.024)], 64), 'ink', lp)
A, B, C = Vector((0, 0, 0.022)), Vector((-0.07, 0.01, 0.2)), Vector((0.1, -0.03, 0.33))
for off in (-0.007, 0.007):
    finish('arm', tube([A + Vector((0, off, 0)), B + Vector((0, off, 0))], 0.0032, 12), 'ink', lp)
    finish('arm', tube([B + Vector((0, off, 0)), C + Vector((0, off, 0))], 0.0032, 12), 'ink', lp)
for p in (A, B, C):
    finish('joint', lathe([(0, -0.013), (0.008, -0.013), (0.009, -0.012), (0.009, 0.012), (0.008, 0.013), (0, 0.013)], 32), 'brass', lp, p, (90, 0, 0))
shade = empty('part_shade', C, (0, 26, 0), lp)
finish('shade', lathe([(0.0, 0.012), (0.017, 0.012), (0.021, 0.008), (0.022, -0.012), (0.062, -0.064), (0.0605, -0.0645), (0.0205, -0.013), (0, -0.01)], 64), 'accent', shade)
finish('part_bulb', lathe([(0, -0.016), (0.009, -0.018), (0.019, -0.032), (0.02, -0.042), (0.013, -0.052), (0, -0.056)], 32), 'glow', shade)

# ---- Parcel: skill pack -------------------------------------------------------------------------
pc = empty('skill-pack', (-0.35, 0.22, 0), (0, 0, -9), size=1.15)
finish('box', slab(0.19, 0.14, 0.105, 0.003, 0.0015, 4, 2), 'card', pc)
flaps = empty('part_flaps', (0, 0, 0.105), parent=pc)
finish('seam', slab(0.19, 0.0016, 0.0006, 0.0006, 0.0002, 2, 1), 'ink', flaps)
finish('tape', slab(0.192, 0.034, 0.0007, 0.001, 0.0002, 3, 1), 'tape', flaps, (0, 0, 0.0002))
for side in (-1, 1):
    finish('tape_end', slab(0.034, 0.034, 0.0007, 0.001, 0.0002, 3, 1), 'tape', pc, (side * 0.0952 - (0.0007 if side < 0 else 0), 0, 0.0885), (0, 90, 0))
finish('label', slab(0.07, 0.045, 0.0006, 0.003, 0.0002, 4, 1), 'paper', pc, (0.042, -0.0702, 0.05), (90, 0, 0))
finish('stamp', slab(0.014, 0.017, 0.0004, 0.001, 0.0001, 3, 1), 'accent', pc, (0.066, -0.0708, 0.061), (90, 0, 0))
for i in range(3):
    finish('line', slab(0.03 - i * 0.006, 0.0022, 0.0003, 0.001, 0.0001, 3, 1), 'ink', pc, (0.027 - i * 0.003, -0.0708, 0.05 - i * 0.007), (90, 0, 0))

# ---- Paper bin: bloat finder ---------------------------------------------------------------------
# It stands half on the mat and half on the wood, so it leans forward a touch.
crumple = np.random.default_rng(11)  # Its own dice, so the wood and the plant stay as they were.


def own_space(o, place):
    """Lays a part out for the light picture by hand, in metres. Blender would cut these into hundreds of crumbs."""
    me = o.data
    me.uv_layers.new(name='UVMap')
    space = me.uv_layers.new(name='Own').uv
    for p in me.polygons:
        for i, xy in zip(p.loop_indices, place(list(p.vertices))):
            space[i].vector = xy


def paper_ball(r, parent, at, detail=2):
    """A crumpled sheet: a ball pushed in from a few sides, then folded into sharp little creases."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=1)
    sides = crumple.normal(size=(9, 3))
    sides /= np.linalg.norm(sides, axis=1)[:, None]
    depth = crumple.uniform(0.72, 0.9, 9)
    folds = crumple.normal(size=(7, 3)) * 0.8
    shift = crumple.uniform(0, 1, 7)
    smooth = np.array([v.co for v in bm.verts])
    for v in bm.verts:
        p = np.array(v.co)
        crease = np.abs((folds @ p + shift) % 1 - 0.5).mean() * 2  # Sharp ridges and valleys, at every angle.
        for n, d in zip(sides, depth):
            p -= n * max(0, p @ n - d) * 0.8
        v.co = Vector(p * r * (0.55 + 0.9 * crease + crumple.uniform(-0.09, 0.09)))
    o = finish('ball', bm, 'paper', parent, at, tuple(crumple.uniform(0, 360, 3)), smooth=12)

    def six_sides(corners):
        c = smooth[corners]
        side = int(np.abs(c.mean(axis=0)).argmax())
        sign = 1 if c.mean(axis=0)[side] > 0 else -1
        a, b = (k for k in range(3) if k != side)
        # Far enough apart that no two sides touch.
        return [((v[a] / abs(v[side]) + 4 * side) * r, (v[b] / abs(v[side]) + 4 * sign) * r) for v in c]

    own_space(o, six_sides)
    return o


bn = empty('bloat', (0.125, -0.337, 0.0018), (2, 0, 0), size=1.05)
LOW, HIGH, TALL, WIRE = 0.044, 0.061, 0.13, 0.00125
finish('base', lathe([(0, 0), (LOW, 0), (LOW + 0.0015, 0.0015), (LOW + 0.0015, 0.005), (LOW, 0.0065), (0, 0.0065)], 32), 'ink', bn)
wires = bmesh.new()
for i in range(30):
    a = 2 * math.pi * i / 30
    wire = tube([(r * math.cos(a), r * math.sin(a), z) for r, z in ((LOW, 0.004), (HIGH, TALL))], WIRE, 3)
    bmesh.ops.delete(wire, geom=[f for f in wire.faces if len(f.verts) == 3], context='FACES_ONLY')  # The ends are never seen.
    me = bpy.data.meshes.new('w')
    wire.to_mesh(me)
    wire.free()
    wires.from_mesh(me)
    bpy.data.meshes.remove(me)
mesh_wires = finish('wire', wires, 'ink', bn, smooth=180)


def strip(corners):
    around = [v % 3 for v in corners]
    if {0, 2} <= set(around):
        around = [k or 3 for k in around]
    return [(k * WIRE * 1.8, v % 6 // 3 * TALL) for k, v in zip(around, corners)]


own_space(mesh_wires, strip)
for z, thick, round_ in ((0.045, 0.0011, 5), (0.088, 0.0011, 5), (TALL, 0.0026, 8)):
    r = LOW + (HIGH - LOW) * (z - 0.004) / (TALL - 0.004)
    path = [(r * math.cos(2 * math.pi * i / 48), r * math.sin(2 * math.pi * i / 48), 0) for i in range(48)]
    finish('hoop', tube(path, thick, round_, True), 'ink', bn, (0, 0, z), smooth=80)
for r, x, y, z in (
    (0.023, -0.018, -0.014, 0.027), (0.022, 0.021, -0.008, 0.026), (0.023, 0.0, 0.021, 0.028),
    (0.024, 0.017, 0.016, 0.062), (0.025, -0.022, 0.006, 0.064), (0.023, 0.012, -0.024, 0.065),
):
    paper_ball(r, bn, (x, y, z))
for r, x, y, z in ((0.027, -0.024, 0.017, 0.106), (0.028, 0.025, 0.004, 0.104), (0.023, -0.012, -0.026, 0.1)):
    paper_ball(r, bn, (x, y, z), 3)
loose = empty('part_ball', (-0.092, -0.012, 0), parent=bn)
last = paper_ball(0.022, loose, (0, 0, 0), 3)
turn = last.rotation_euler.to_matrix()
loose.location.z = -0.0016 - min((turn @ v.co).z for v in last.data.vertices)  # Resting on the wood.

# ---- Things that make it a desk, not a menu -----------------------------------------------------
mug = empty('mug', (0.25, 0.27, 0), (0, 0, 30), parent=room)
finish('cup', lathe([(0, 0), (0.034, 0), (0.038, 0.004), (0.04, 0.088), (0.0385, 0.09), (0.037, 0.088), (0.035, 0.008), (0, 0.007)], 48), 'cream', mug)
finish('coffee', lathe([(0, 0.074), (0.0368, 0.074)], 48), 'soil', mug)
finish('handle', tube([(0.038 + 0.026 * math.sin(math.pi * i / 14), 0, 0.045 + 0.027 * math.cos(math.pi * i / 14)) for i in range(15)], 0.0048, 12), 'cream', mug)
pot = empty('plant', (0.75, 0.31, 0), parent=room)
finish('pot', lathe([(0, 0), (0.044, 0), (0.047, 0.003), (0.058, 0.08), (0.062, 0.082), (0.062, 0.096), (0.055, 0.096), (0.053, 0.082), (0, 0.082)], 48), 'clay', pot)
finish('soil', lathe([(0, 0.088), (0.0545, 0.086)], 32), 'soil', pot)
leaves = bmesh.new()
for i in range(15):
    a = i * 2.39996
    lean = 0.25 + 0.75 * (i / 14)
    L = 0.2 + 0.07 * random.random() - 0.05 * lean
    prev = None
    for s in range(11):
        t = s / 10
        w = 0.021 * math.sin(math.pi * min(1, t * 0.93 + 0.07)) ** 0.8 * (1 - 0.2 * t)
        out = lean * L * t * (0.35 + 0.75 * t)
        z = 0.085 + L * t * (1 - 0.42 * lean * t)
        c = Vector((math.cos(a) * (0.012 + out), math.sin(a) * (0.012 + out), z))
        side = Vector((-math.sin(a), math.cos(a), 0)) * w
        row = [leaves.verts.new(c + side + Vector((0, 0, w * 0.35))), leaves.verts.new(c), leaves.verts.new(c - side + Vector((0, 0, w * 0.35)))]
        if prev:
            leaves.faces.new((prev[0], prev[1], row[1], row[0]))
            leaves.faces.new((prev[1], prev[2], row[2], row[1]))
        prev = row
plant = finish('leaves', leaves, 'leaf', pot, smooth=80)
solid = plant.modifiers.new('thick', 'SOLIDIFY')
solid.thickness = 0.0012

# ---- Light --------------------------------------------------------------------------------------
world = bpy.data.worlds.new('World')
scene.world = world
world.use_nodes = True
sky = world.node_tree.nodes['Background']


def lamp(name, kind, energy, colour, at, aim, **more):
    d = bpy.data.lights.new(name, kind)
    d.energy = energy
    d.color = rgb(colour)[:3]
    for k, v in more.items():
        setattr(d, k, v)
    o = bpy.data.objects.new(name, d)
    o.location = at
    o.rotation_euler = (Vector(aim) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    root.objects.link(o)
    return o


sun = lamp('sun', 'SUN', 5.2, '#ffd9ad', (-2.2, -1.1, 1.9), (0, 0.05, 0), angle=math.radians(1.6))
fill = lamp('window', 'AREA', 21, '#cfe0f5', (-1.9, -1.0, 1.5), (0, 0, 0), size=1.4)
soft = lamp('room', 'AREA', 7, '#fff1de', (0.8, -1.6, 1.9), (0, 0, 0), size=2.2)
bpy.context.view_layer.update()
bulb = shade.matrix_world @ Vector((0, 0, -0.045))
aim = shade.matrix_world @ Vector((0, 0, -1))
spot = lamp('lamp', 'SPOT', 34, '#ffb765', bulb, aim, spot_size=math.radians(136), spot_blend=0.8, shadow_soft_size=0.02)
moon = lamp('moon', 'AREA', 15, '#7f9cff', (-1.9, -1.0, 1.5), (0, 0, 0), size=1.4)
glow = lamp('laptop_glow', 'AREA', 1.1, '#bcd3ff', (0, 0.12, 0.17), (0, -0.4, 0.02), size=0.3)

# The window: bars that break the sun into panes across the desk.
bars = []
frame = empty('window_frame', (-1.32, -0.66, 1.14), tuple(math.degrees(a) for a in sun.rotation_euler))
for i in range(-2, 3):
    bars.append(finish('bar', slab(0.05, 1.5, 0.03, 0.002, 0.001, 2, 1), 'ink', frame, (i * 0.34, 0, 0)))
    bars.append(finish('bar', slab(1.6, 0.05, 0.03, 0.002, 0.001, 2, 1), 'ink', frame, (0, i * 0.34, 0)))


def set_light(night):
    for o, on in ((sun, not night), (fill, not night), (soft, not night), (spot, night), (moon, night), (glow, night)):
        o.hide_render = not on
    sky.inputs[0].default_value = rgb('#2c3a62' if night else '#dfe6ee')
    sky.inputs[1].default_value = 0.75 if night else 0.5
    M['glow'].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = 22 if night else 0


scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = args.samples
scene.cycles.use_denoising = True
scene.render.threads_mode = 'FIXED'
scene.render.threads = args.threads
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'

if args.icons:
    cog = bmesh.new()
    pts = []
    for i in range(10):
        for a, r in ((-0.42, 0.041), (-0.27, 0.054), (0.27, 0.054), (0.42, 0.041)):
            t = (i + a / 1.25) / 10 * 2 * math.pi
            pts.append((r * math.cos(t), r * math.sin(t)))
    hole = [(0.02 * math.cos(2 * math.pi * (i + 0.5) / 40), 0.02 * math.sin(2 * math.pi * (i + 0.5) / 40)) for i in range(40)]
    out_lo, out_hi, in_lo, in_hi = ([cog.verts.new((x, y, z)) for x, y in ps] for ps, z in ((pts, 0), (pts, 0.02), (hole, 0), (hole, 0.02)))
    for i in range(40):
        j = (i + 1) % 40
        for quad in ((out_lo[i], out_lo[j], out_hi[j], out_hi[i]), (in_lo[j], in_lo[i], in_hi[i], in_hi[j]), (out_hi[i], out_hi[j], in_hi[j], in_hi[i]), (out_lo[j], out_lo[i], in_lo[i], in_lo[j])):
            cog.faces.new(quad)
    setup = empty('setup', (0, 0, 0), (0, 0, 9))
    finish('cog', cog, 'steel', setup)
    set_light(False)
    for b in bars:
        b.hide_render = True
    sky.inputs[1].default_value = 0.7
    sun.data.energy = 2.6
    scene.render.film_transparent = True
    scene.render.resolution_x = scene.render.resolution_y = 256
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    root.objects.link(cam)
    scene.camera = cam
    groups = [o for o in root.objects if o.type == 'EMPTY' and not o.parent and o.name not in ('room', 'window_frame', 'laptop')]
    for group in groups:
        group.rotation_euler.z = {'night-shift': 0.3, 'reels': -0.45, 'my-skill': -0.35, 'skill-pack': -0.55}.get(group.name, group.rotation_euler.z)
    bpy.context.view_layer.update()
    cam.rotation_euler = (math.radians(52), 0, 0)
    turn = cam.rotation_euler.to_matrix()
    for group in groups:
        mine = [o for o in group.children_recursive if o.type == 'MESH']
        for o in root.objects:
            if o.type == 'MESH':
                o.hide_render = o not in mine
        seen = np.array([turn.transposed() @ (o.matrix_world @ v.co) for o in mine for v in o.data.vertices])
        lo, hi = seen.min(axis=0), seen.max(axis=0)
        cam.data.ortho_scale = max(hi[0] - lo[0], hi[1] - lo[1]) * 1.12
        cam.location = turn @ Vector(((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, hi[2] + 0.5))
        scene.render.filepath = os.path.join(args.out, f'icon-{group.name}.png')
        bpy.ops.render.render(write_still=True)
    os.remove(os.path.join(args.out, 'wood.jpg'))
    print('icons written')
    sys.exit(0)

if args.preview:
    os.makedirs(args.preview, exist_ok=True)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    root.objects.link(cam)
    scene.camera = cam
    cam.data.sensor_fit = 'VERTICAL'
    cam.data.angle = math.radians(30)
    cam.location = (0, -1.62, 1.02)
    cam.rotation_euler = (Vector((0, 0.03, 0.06)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
    for b in bars:
        b.visible_camera = False
    scene.render.resolution_x, scene.render.resolution_y = args.width, round(args.width * 0.59)
    for night in (False, True):
        set_light(night)
        scene.render.filepath = os.path.join(args.preview, 'night.png' if night else 'day.png')
        bpy.ops.render.render(write_still=True)
    print('previews written')
    sys.exit(0)


# ---- Bake ---------------------------------------------------------------------------------------
# Every surface gets its own spot in one shared light picture. The browser blends the day picture
# into the night one, so shadows and bounced light look right without working them out live.
NO_LIGHT = {'Screen', 'Glass', 'Glow', 'Eyes'}
WEIGHT = {'wall': 0.27, 'desk_top': 1.0, 'mat': 0.9, 'keys': 0.55, 'wire': 2.0, 'ball': 1.0}

meshes = [o for o in root.objects if o.type == 'MESH' and o not in bars]
bpy.context.view_layer.update()
graph = bpy.context.evaluated_depsgraph_get()
for o in meshes:
    if o.modifiers:
        done = bpy.data.meshes.new_from_object(o.evaluated_get(graph))
        o.modifiers.clear()
        o.data = done
    if not o.data.uv_layers:
        o.data.uv_layers.new(name='UVMap')
    # Faces resting on the desk are never seen.
    if not any(n.name.startswith('part_') for n in [o, *([o.parent] if o.parent else [])]):
        bm = bmesh.new()
        bm.from_mesh(o.data)
        turn = o.matrix_world.to_3x3()
        hidden = [f for f in bm.faces if (turn @ f.normal).normalized().z < -0.99 and (o.matrix_world @ f.calc_center_median()).z < 0.0052]
        bmesh.ops.delete(bm, geom=hidden, context='FACES')
        bm.to_mesh(o.data)
        bm.free()

lit = [o for o in meshes if o.data.materials[0].name not in NO_LIGHT]
slots = list({o.data.materials[0] for o in lit})
whole = bmesh.new()
weight = []
for o in lit:
    me = o.data.copy()
    if 'Own' in me.uv_layers:
        me.uv_layers.remove(me.uv_layers['Own'])
    me.transform(o.matrix_world)
    before = len(whole.faces)
    whole.from_mesh(me)
    whole.faces.ensure_lookup_table()
    for f in whole.faces[before:]:
        f.material_index = slots.index(o.data.materials[0])
        weight.append(WEIGHT.get(o.name.split('.')[0], 1.5))
    bpy.data.meshes.remove(me)
me = bpy.data.meshes.new('whole')
whole.to_mesh(me)
whole.free()
for m in slots:
    me.materials.append(m)
joined = bpy.data.objects.new('whole', me)
root.objects.link(joined)
layer = me.uv_layers.new(name='Light')
me.uv_layers.active = layer
layer.active_render = True

# Blender stretches a layout to suit the picture that is selected in the material, so select none.
for m in slots:
    m.node_tree.nodes.active = m.node_tree.nodes['Principled BSDF']
bpy.context.view_layer.objects.active = joined
joined.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0, correct_aspect=False)
bpy.ops.object.mode_set(mode='OBJECT')
layer = me.uv_layers['Light']
uv = np.empty(len(me.loops) * 2, np.float32)
layer.uv.foreach_get('vector', uv)
counts = np.empty(len(me.polygons), np.int32)
me.polygons.foreach_get('loop_total', counts)
# Parts laid out by hand keep their own layout, at the size Blender gave everything else.
first = lit.index(top)
n = sum(len(o.data.loops) for o in lit[:first])
flat_top = max(top.data.polygons, key=lambda p: p.area)
corner = [top.data.vertices[top.data.loops[i].vertex_index].co for i in flat_top.loop_indices]
seen = [Vector(uv[2 * (n + i) : 2 * (n + i) + 2]) for i in flat_top.loop_indices]
half = len(corner) // 2
per_metre = (seen[0] - seen[half]).length / (corner[0] - corner[half]).length
at = 0
for o in lit:
    n = len(o.data.loops) * 2
    if 'Own' in o.data.uv_layers:
        by_hand = np.empty(n, np.float32)
        o.data.uv_layers['Own'].uv.foreach_get('vector', by_hand)
        uv[at : at + n] = by_hand * per_metre * o.matrix_world.to_scale().x
        o.data.uv_layers.remove(o.data.uv_layers['Own'])
    at += n
uv *= np.repeat(np.array(weight, np.float32), counts * 2)
layer.uv.foreach_set('vector', uv)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT')
say('unfolded')
bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=0.002, shape_method='CONCAVE')
bpy.ops.object.mode_set(mode='OBJECT')
layer = me.uv_layers['Light']
layer.uv.foreach_get('vector', uv)
say(f'surfaces {len(me.polygons)}, light space {uv.min():.3f} to {uv.max():.3f}')

# Hand each part its piece of the shared light space back.
at = 0
for o in lit:
    n = len(o.data.loops) * 2
    own = o.data.uv_layers.new(name='Light')
    own.uv.foreach_set('vector', uv[at : at + n])
    at += n
assert at == len(uv)

for o in meshes:
    o.hide_render = o in lit or o.data.materials[0].name != 'Screen'
shiny = {}
for m in slots:
    b = m.node_tree.nodes['Principled BSDF']
    shiny[m] = (b.inputs['Metallic'].default_value, b.inputs['Coat Weight'].default_value)
    b.inputs['Metallic'].default_value = b.inputs['Coat Weight'].default_value = 0
light = {}


# Photographs the baked picture on a glowing sheet, one pixel to one pixel, so that the renderer's own
# grain filter runs on it. (Blender's compositor could do this too, but it wants a graphics card.)
sheet_mat = bpy.data.materials.new('sheet')
sheet_mat.use_nodes = True
nodes, links = sheet_mat.node_tree.nodes, sheet_mat.node_tree.links
nodes.clear()
sheet_tex, sheet_glow, sheet_out = (nodes.new(k) for k in ('ShaderNodeTexImage', 'ShaderNodeEmission', 'ShaderNodeOutputMaterial'))
sheet_tex.interpolation = 'Closest'
links.new(sheet_tex.outputs['Color'], sheet_glow.inputs['Color'])
links.new(sheet_glow.outputs[0], sheet_out.inputs['Surface'])
bm = bmesh.new()
bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5, calc_uvs=False)
sheet_uv = bm.loops.layers.uv.new('UVMap')
for f in bm.faces:
    for loop in f.loops:
        loop[sheet_uv].uv = (loop.vert.co.x + 0.5, loop.vert.co.y + 0.5)
sheet_mesh = bpy.data.meshes.new('sheet')
bm.to_mesh(sheet_mesh)
bm.free()
sheet_mesh.materials.append(sheet_mat)
sheet = bpy.data.objects.new('sheet', sheet_mesh)
sheet.location.z = -60
sheet.hide_render = True
root.objects.link(sheet)
sheet_cam = bpy.data.objects.new('sheet_cam', bpy.data.cameras.new('sheet_cam'))
sheet_cam.data.type = 'ORTHO'
sheet_cam.data.ortho_scale = 1
sheet_cam.location.z = -59
root.objects.link(sheet_cam)
scene.camera = sheet_cam


def clean(img):
    sheet_tex.image = img
    r = scene.render
    r.resolution_x = r.resolution_y = args.size
    r.image_settings.file_format = 'OPEN_EXR'
    r.image_settings.color_depth = '32'
    r.filepath = os.path.join(args.out, 'clean.exr')
    c = scene.cycles
    before = (c.samples, c.pixel_filter_type, c.denoising_input_passes, c.max_bounces)
    c.samples, c.pixel_filter_type, c.denoising_input_passes, c.max_bounces = 1, 'BOX', 'RGB', 0
    c.filter_width = 0.01
    seen = [o for o in root.objects if not o.hide_render]
    for o in seen:
        o.hide_render = True
    sheet.hide_render = False
    bpy.ops.render.render(write_still=True)
    sheet.hide_render = True
    for o in seen:
        o.hide_render = False
    c.samples, c.pixel_filter_type, c.denoising_input_passes, c.max_bounces = before
    done = bpy.data.images.load(r.filepath)
    px = np.empty(args.size * args.size * 4, np.float32)
    done.pixels.foreach_get(px)
    os.remove(r.filepath)
    return px


for night in (False, True):
    set_light(night)
    name = 'night' if night else 'day'
    img = bpy.data.images.new(f'light-{name}', args.size, args.size, float_buffer=True, alpha=False)
    for m in slots:
        t = m.node_tree.nodes.get('bake') or m.node_tree.nodes.new('ShaderNodeTexImage')
        t.name = 'bake'
        t.image = img
        m.node_tree.nodes.active = t
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'}, margin=6, margin_type='EXTEND', use_clear=True, uv_layer='Light')
    raw = np.empty(args.size * args.size * 4, np.float32)
    img.pixels.foreach_get(raw)
    img.pixels.foreach_set(raw)  # Marks the picture as changed, so the filter sees the bake.
    img.update()
    px = clean(img)
    say(f'grain {np.abs(np.diff(raw.reshape(args.size, -1, 4)[..., 0], axis=0)).mean():.4f} to {np.abs(np.diff(px.reshape(args.size, -1, 4)[..., 0], axis=0)).mean():.4f}')
    px = px.reshape(args.size, args.size, 4)[..., :3]
    top_value = float(np.percentile(px.max(axis=2), 99.8))
    code = np.clip(px / top_value, 0, 1) ** (1 / 2.2)
    code = np.clip(code + (rng.random(code.shape) - 0.5) / 255, 0, 1)
    out = bpy.data.images.new(f'out-{name}', args.size, args.size, alpha=False)
    out.colorspace_settings.name = 'Non-Color'
    out.pixels.foreach_set(np.dstack([code, np.ones(code.shape[:2])]).astype(np.float32).ravel())
    out.filepath_raw = os.path.join(args.out, f'light-{name}.jpg')
    out.file_format = 'JPEG'
    out.save(quality=93)
    light[name] = round(top_value, 4)
    say(f'{name} baked, brightest {top_value:.2f}')

for m, (metal, coat) in shiny.items():
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Metallic'].default_value, b.inputs['Coat Weight'].default_value = metal, coat
    m.node_tree.nodes.remove(m.node_tree.nodes['bake'])
with open(os.path.join(args.out, 'light.json'), 'w') as f:
    json.dump({'max': light}, f)
    f.write('\n')


# The first page and the inside of the cover are dark while the notebook is shut. They borrow the
# light of the cover's outside, which is where they end up when it opens.
def top_faces(o, sign):
    turn = o.matrix_world.to_3x3()
    return [p for p in o.data.polygons if sign * (turn @ p.normal).normalized().z > 0.9 and len(p.vertices) > 8]


front = next(o for o in cover.children if o.name.startswith('front'))
pages = next(o for o in nb.children if o.name.startswith('pages'))
outside = max(top_faces(front, 1), key=lambda p: p.area)
own = front.data.uv_layers['Light'].uv
spot_xy = np.array([front.data.vertices[front.data.loops[i].vertex_index].co[:2] for i in outside.loop_indices])
spot_uv = np.array([own[i].vector for i in outside.loop_indices])
fit = np.linalg.lstsq(np.c_[spot_xy, np.ones(len(spot_xy))], spot_uv, rcond=None)[0]
for o, sign in ((front, -1), (pages, 1)):
    space = o.data.uv_layers['Light'].uv
    for p in top_faces(o, sign):
        for i in p.loop_indices:
            x, y, _ = o.data.vertices[o.data.loops[i].vertex_index].co
            # The lower half only: the upper half is dark where the label covers it.
            space[i].vector = np.array([x * 0.96, y * 0.54 - 0.042, 1]) @ fit

bpy.data.objects.remove(joined)
for o in [*bars, *(o for o in root.objects if o.type in ('LIGHT', 'CAMERA')), frame, sheet]:
    bpy.data.objects.remove(o)
M['glow'].node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = 1
for o in root.objects:
    o.hide_render = False
bpy.ops.export_scene.gltf(filepath=os.path.join(args.out, 'desk.glb'), export_format='GLB', export_apply=True, export_yup=True, export_cameras=False, export_lights=False, export_animations=False, export_image_format='AUTO', export_tangents=False)
os.remove(os.path.join(args.out, 'wood.jpg'))
say('desk.glb', os.path.getsize(os.path.join(args.out, 'desk.glb')) // 1024, 'KB')
