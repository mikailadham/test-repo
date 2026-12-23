"""Things that sit on, in and under the body: wheels, seats, dash, engine, lamps, mirrors."""

import math

import numpy as np
from carkit import *  # noqa: F403


def frame(surf, sv):
    """Where a part goes on a surface: its place, and axes along, up and out."""
    p, n = surf.at([sv])
    e = 1e-3
    t = unit(surf.at([[sv[0] + e, sv[1]]])[0][0] - surf.at([[sv[0] - e, sv[1]]])[0][0])
    n = n[0]
    t = unit(t - n * (t @ n))
    return p[0], np.stack([t, np.cross(n, t), n], 1)


def set_on(piece, surf, sv, off=(0, 0, 0)):
    p, M = frame(surf, sv)
    return piece.turn(M).move(p + M @ A(off, float))


# ---- wheels --------------------------------------------------------------------------------------


def wheel(car, r, w, style, sides=40):
    """One wheel round the X axis with its face towards +X."""
    h = w / 2
    rr = {'coupe': r * 0.735, 'saloon': r * 0.62, 'hatch': r * 0.70, 'pickup': r * 0.585}[style]
    chunky = style == 'pickup'
    g = 0.012 if chunky else 0.007
    sh = 0.80 if not chunky else 0.86
    side = [
        (-h * 0.80, rr - 0.004),
        (-h * 0.93, rr + 0.010),
        (-h * 0.99, rr + (r - rr) * 0.30),
        (-h * 1.02, rr + (r - rr) * 0.55),
        (-h * 0.99, rr + (r - rr) * 0.78),
        (-h * sh - 0.012, r - 0.010),
        (-h * sh + 0.004, r - 0.003),
    ]
    tread = []
    n = 4 if not chunky else 3
    xs = np.linspace(-h * sh + 0.02, h * sh - 0.02, n + 1)
    for i in range(n):
        a, b = xs[i], xs[i + 1]
        c = 0.0045 if not chunky else 0.007
        m = (a + b) / 2
        tread += [(m - c - 0.001, r), (m - c, r - g), (m + c, r - g), (m + c + 0.001, r)]
    prof = side + tread + [(-x, y) for x, y in side[::-1]]
    k_sh = {len(side) - 2, len(side) - 1, len(side) + len(tread), len(side) + len(tread) + 1}
    lug = 0.011 if chunky else 0.003

    def blocks(a, j):
        i = np.round(a / (2 * np.pi) * sides).astype(int)
        out = np.zeros(np.broadcast(a, j).shape)
        for k in k_sh:
            out += np.where((j == k) & (i % 3 == (1 if k < 12 else 2)), -lug, 0)
        return out

    car.add('wheel', 'rubber', lathe(prof[::-1], sides, wobble=blocks, angle=32))
    # A raised ring on the sidewall, and the rim: outer lip, barrel and inner lip.
    face = h * {'coupe': 0.78, 'saloon': 0.80, 'hatch': 0.80, 'pickup': 0.62}[style]
    lip = h * 0.90
    barrel = [
        (-h * 0.84, rr + 0.004),
        (-h * 0.86, rr - 0.004),
        (-h * 0.78, rr - 0.018),
        (0, rr - 0.030),
        (face - 0.030, rr - 0.030),
        (lip - 0.018, rr - 0.014),
        (lip - 0.002, rr - 0.009),
        (lip, rr - 0.002),
        (lip - 0.006, rr + 0.006),
    ]
    if style == 'pickup':
        barrel[4:6] = [(face - 0.02, rr - 0.036), (lip - 0.012, rr - 0.030)]
    car.add('wheel', 'rim', lathe(barrel, sides, angle=40, inner=True))
    car.add('wheel', 'under', lathe([(-h * 0.84, rr - 0.012), (0, rr - 0.034), (face - 0.03, rr - 0.034)], 24))
    out = rr - 0.022
    hub = 0.062 if style != 'pickup' else 0.085
    spoke = {'coupe': _split_spokes, 'saloon': _steel_cover, 'hatch': _eight_spokes, 'pickup': _steel_wheel}[style]
    spoke(car, out, hub, face)
    # Disc, its bell, and the hub.
    d = rr - (0.035 if style in ('coupe', 'hatch') else 0.055)
    dx = min(face - 0.075, 0.03)
    car.add(
        'wheel',
        'disc',
        lathe([(dx, 0.075), (dx + 0.002, d * 0.62), (dx + 0.002, d), (dx - 0.022, d), (dx - 0.022, d * 0.6)][::-1], 32, angle=30),
    )
    car.add('wheel', 'metal', lathe([(dx + 0.028, 0.0), (dx + 0.028, 0.066), (dx, 0.078)][::-1], 20, angle=30))
    car.disc = (dx - 0.010, d)
    # Valve.
    car.add('wheel', 'black', tube([(lip - 0.03, 0, rr - 0.04), (lip - 0.006, 0, rr - 0.052)], 0.0035, 5))


def _arm(path, half, depth, crown=0.004):
    """A spoke: along `path` [(x, radius)], with half widths and depth at each point. Lies along +Y."""
    P = []
    for (x, y), hw, dp in zip(path, half, depth):
        P.append(
            [
                (x - dp, y, -hw * 0.8),
                (x - 0.004, y, -hw),
                (x, y, -hw + 0.004),
                (x + crown, y, 0),
                (x, y, hw - 0.004),
                (x - 0.004, y, hw),
                (x - dp, y, hw * 0.8),
            ]
        )
    P = A(P, float)
    return grid_piece(P, 1, angle=32)


def _face_out(p):
    """Flip a piece whose faces mostly look the wrong way along X."""
    fn = np.cross(p.V[p.F[:, 1]] - p.V[p.F[:, 0]], p.V[p.F[:, 2]] - p.V[p.F[:, 0]])
    if fn[:, 0].sum() < 0:
        p.F, p.N = p.F[:, ::-1], -p.N
    return p


def _hub(car, face, hub, bolts, cap_r=0.030, dish=0.012, mat='rim'):
    car.add(
        'wheel',
        mat,
        lathe(
            [(face - 0.05, hub), (face - 0.012, hub), (face - 0.004, hub - 0.008), (face - dish, hub - 0.022), (face - dish, cap_r)][::-1],
            30,
            angle=30,
        ),
    )
    car.add(
        'wheel',
        'black',
        lathe(
            [
                (face - dish, cap_r + 0.001),
                (face - dish + 0.008, cap_r - 0.002),
                (face - dish + 0.010, cap_r - 0.008),
                (face - dish + 0.011, 0),
            ][::-1],
            20,
            angle=30,
        ),
    )
    for i in range(bolts):
        a = 2 * math.pi * (i + 0.5) / bolts
        rb = (hub - 0.022 + cap_r) / 2 + 0.004
        car.add(
            'wheel',
            'metal',
            lathe([(face - dish - 0.002, 0.0072), (face - dish + 0.009, 0.0066), (face - dish + 0.010, 0)][::-1], 6, angle=30).move(
                (0, rb * math.cos(a), rb * math.sin(a))
            ),
        )


def _split_spokes(car, out, hub, face):
    for i in range(5):
        for s in (-1, 1):
            p = _arm(
                [
                    (face - 0.006, hub - 0.012),
                    (face - 0.002, hub + 0.03),
                    (face + 0.004, (hub + out) / 2),
                    (face + 0.002, out - 0.03),
                    (face - 0.010, out + 0.012),
                ],
                [0.0125, 0.0115, 0.0105, 0.0115, 0.017],
                [0.034, 0.034, 0.028, 0.024, 0.024],
            )
            f = (p.V[:, 1] - hub) / (out - hub)
            p.V[:, 2] += s * (0.012 + 0.036 * np.clip(f, 0, 1.1))
            p = Piece(p.V, p.F, angle=32)
            car.add('wheel', 'rim', _face_out(p).turn(rot((1, 0, 0), 72 * i)))
    _hub(car, face, hub, 5)


def _eight_spokes(car, out, hub, face):
    for i in range(8):
        p = _arm(
            [
                (face - 0.006, hub - 0.012),
                (face - 0.004, hub + 0.03),
                (face - 0.004, (hub + out) / 2),
                (face - 0.004, out - 0.03),
                (face - 0.012, out + 0.012),
            ],
            [0.020, 0.0155, 0.0135, 0.0155, 0.026],
            [0.034, 0.032, 0.028, 0.024, 0.024],
            0.006,
        )
        car.add('wheel', 'rim', _face_out(p).turn(rot((1, 0, 0), 45 * i)))
    _hub(car, face, hub, 4)


def _disc_with_holes(R, r0, holes, hr, x_of, sides=48, squash=1.0):
    shape = Point(0, 0).buffer(R, quad_segs=sides // 4)
    if r0:
        shape = shape.difference(Point(0, 0).buffer(r0, quad_segs=8))
    for i in range(holes[0]):
        a = 2 * math.pi * (i + holes[1]) / holes[0]
        h = shapely.affinity.scale(Point(0, 0).buffer(hr, quad_segs=4), squash, 1)
        shape = shape.difference(
            shapely.affinity.translate(
                shapely.affinity.rotate(h, math.degrees(a), origin=(0, 0)), holes[2] * math.cos(a), holes[2] * math.sin(a)
            )
        )
    p = extrude(shape, 0.006, 0.0015, axes=(1, 2, 0), step=0.034, back=False)
    p.V[:, 0] += x_of(np.hypot(p.V[:, 1], p.V[:, 2]))
    return Piece(p.V, p.F, angle=30)


def _steel_cover(car, out, hub, face):
    """A plain 90s wheel trim with fourteen slots."""
    R = out + 0.008
    p = _disc_with_holes(
        R,
        0.0,
        (14, 0.0, R * 0.76),
        R * 0.115,
        lambda r: face - 0.002 - 0.016 * smooth((r / R - 0.80) / 0.2) - 0.010 * smooth((0.50 - r / R) / 0.2),
        squash=1.25,
    )
    car.add('wheel', 'rim', p)
    car.add('wheel', 'black', _face_out(lathe([(face - 0.045, R - 0.006), (face - 0.045, 0.05)][::-1], 28)))
    car.add(
        'wheel',
        'chrome',
        lathe([(face - 0.010, 0.036), (face - 0.003, 0.034), (face - 0.001, 0.028), (face - 0.001, 0)][::-1], 20, angle=30),
    )


def _steel_wheel(car, out, hub, face):
    p = _disc_with_holes(
        out + 0.004,
        0.0,
        (8, 0.5, out * 0.74),
        out * 0.105,
        lambda r: face - 0.02 + 0.026 * smooth((r / out - 0.35) / 0.25) - 0.030 * smooth((r / out - 0.86) / 0.14),
        squash=1.15,
    )
    car.add('wheel', 'rim', p)
    x = face - 0.02
    car.add('wheel', 'black', lathe([(x, 0.052), (x + 0.040, 0.047), (x + 0.044, 0.040), (x + 0.044, 0)][::-1], 22, angle=30))
    for i in range(6):
        a = 2 * math.pi * i / 6
        car.add(
            'wheel',
            'chrome',
            lathe([(x - 0.002, 0.011), (x + 0.016, 0.0095), (x + 0.018, 0)][::-1], 6, angle=30).move(
                (0, 0.070 * math.cos(a), 0.070 * math.sin(a))
            ),
        )


def caliper(car, node, at, side, big):
    """A brake calliper over the top rear of the disc. It stays put while the wheel turns."""
    dx, d = car.disc
    a0, a1 = math.radians(20), math.radians(74 if big else 62)
    n = 7
    P = []
    ro, ri = d + 0.012, d - (0.062 if big else 0.05)
    for a in np.linspace(a0, a1, n):
        e = 0.008 if abs(a - (a0 + a1) / 2) > (a1 - a0) / 2.05 else 0
        x0, x1 = dx - 0.036 + e, dx + 0.036 - e
        ring = [
            (x0, ri + 0.004),
            (x0, ro - 0.012),
            (x0 + 0.012, ro),
            (x1 - 0.012, ro),
            (x1, ro - 0.012),
            (x1, ri + 0.004),
            (x1 - 0.006, ri),
            (x0 + 0.006, ri),
        ]
        P.append([(x, r * math.sin(a), -r * math.cos(a)) for x, r in ring + ring[:1]])
    p = grid_piece(A(P), 1, 35)
    c = A(P).reshape(-1, 3).mean(0)
    fn = np.cross(p.V[p.F[:, 1]] - p.V[p.F[:, 0]], p.V[p.F[:, 2]] - p.V[p.F[:, 0]])
    if ((p.V[p.F].mean(1) - c) * fn).sum() < 0:
        p.F, p.N = p.F[:, ::-1], -p.N
    ends = [fan(A(q)[:-1], s) for q, s in ((P[0], A(P[0]).mean(0) - A(P[1]).mean(0)), (P[-1], A(P[-1]).mean(0) - A(P[-2]).mean(0)))]
    q = join(p, *ends)
    if side < 0:
        q = q.mirror()
    car.add(node, 'caliper', q.move(at))


# ---- inside --------------------------------------------------------------------------------------


def seat(at, w=0.50, sporty=False, lean=22, h=0.62, head=True, mat='seat'):
    """A front seat, facing +Z. `at` is the middle of the cushion's top."""
    out = []
    ws = 0.055 if sporty else 0.035

    def cushion(V):
        V = V.copy()
        t = np.clip(np.abs(V[:, 0]) / (w / 2), 0, 1)
        V[:, 1] += ws * smooth((t - 0.55) / 0.35) * (V[:, 1] > 0)
        V[:, 1] += 0.03 * smooth((V[:, 2] + 0.05) / 0.3)
        return V

    out.append(block((w, 0.13, 0.52), 0.045, seg=1, taper=cushion, cuts=(6, 1, 3)).move((0, -0.05, 0.02)))

    def back(V):
        V = V.copy()
        t = np.clip(np.abs(V[:, 0]) / (w / 2), 0, 1)
        y = (V[:, 1] + h / 2) / h
        V[:, 2] += ws * 1.2 * smooth((t - 0.5) / 0.4) * (V[:, 2] > 0) * (1 - 0.5 * y)
        V[:, 0] *= 1 - 0.20 * smooth((y - 0.55) / 0.45) + 0.03 * np.sin(y * 3.1)
        V[:, 2] += -0.02 * np.sin(np.pi * y)
        return V

    b = block((w, h, 0.12), 0.045, seg=1, taper=back, cuts=(6, 5, 1)).move((0, h / 2, 0))
    if head and not sporty:
        b = join(
            b,
            block((0.26, 0.17, 0.09), 0.035, (0, h + 0.13, 0.01), 1, cuts=(2, 1, 1)),
            tube([(-0.06, h - 0.02, 0), (-0.06, h + 0.08, 0)], 0.006, 6),
            tube([(0.06, h - 0.02, 0), (0.06, h + 0.08, 0)], 0.006, 6),
        )
    if head and sporty:
        b = join(
            b,
            block(
                (0.24, 0.22, 0.085),
                0.035,
                (0, h + 0.075, 0.012),
                1,
                cuts=(2, 1, 1),
                taper=lambda V: V * [1, 1, 1] - np.c_[V[:, 0] * np.clip(V[:, 1] / 0.11, 0, 1) * 0.2, V[:, 0] * 0, V[:, 0] * 0],
            ),
        )
    out.append(b.turn(rot((1, 0, 0), -lean)).move((0, -0.02, -0.26)))
    return join(*out).move(at)


def dash(car, cab):
    """Dash, binnacle, screen, vents, console and steering wheel. `cab` has the numbers."""
    x, y, z, low = cab['half'], cab['dash_y'], cab['dash_z'], cab['floor'] + 0.05
    d = cab.get('depth', 0.42)
    prof = [
        (z + d, y - 0.10),
        (z + d, y - 0.022),
        (z + d * 0.55, y - 0.010),
        (z + 0.101, y - 0.002),
        (z + 0.03, y - 0.008),
        (z, y - 0.035),
        (z + 0.005, y - 0.09),
        (z + 0.03, y - 0.13),
        (z + 0.035, y - 0.24),
        (z + 0.09, y - 0.31),
        (z + 0.16, y - 0.33),
    ]
    xs = np.linspace(-x, x, 17)
    # The far edge follows the foot of the windscreen.
    foot = cab['foot']
    P = []
    for a in xs:
        k = (foot(abs(a)) - 0.012 - z) / d
        P.append(
            [(a, b - 0.012 * (a / x) ** 2, z + (c - z) * (k if c > z + 0.1 else 1) + 0.02 * (a / x) ** 2 * (c < z + 0.1)) for c, b in prof]
        )
    P = A(P)
    car.add('interior', 'dash', _up(grid_piece(P, 1, 30)))
    dx = cab['driver']
    # Binnacle over the dials.
    P = []
    for a in np.linspace(-1, 1, 11):
        r = max(0, 1 - a**4) ** 0.5
        P.append(
            [
                (dx + a * 0.165, y - 0.02 + 0.062 * r * k, z + q)
                for q, k in ((0.20, 0.0), (0.16, 0.75), (0.08, 1.0), (0.005, 1.0), (0.0, 0.86), (0.035, 0.82))
            ]
        )
    car.add('interior', 'dash', _up(grid_piece(A(P), 1, 40)))
    for k in (-1, 1):
        car.add(
            'interior',
            'black',
            lathe([(0, 0.045), (0.006, 0.046), (0.008, 0.042), (0.002, 0.040), (0.002, 0)][::-1], 20, 'z')
            .turn(np.diag([1.0, 1, -1]))
            .move((dx + k * 0.062, y - 0.018, z + 0.035)),
        )
    car.add('interior', 'black', block((0.26, 0.10, 0.012), 0.006, (0, y - 0.085, z + 0.004), 1))
    for k in (-1, -0.36, 0.36, 1):
        vx = k * (x - 0.10)
        car.add('interior', 'black', block((0.11, 0.05, 0.014), 0.006, (vx, y - 0.068, z + 0.012), 1))
        for q in (-0.014, 0, 0.014):
            car.add('interior', 'dash', brick((0.10, 0.003, 0.016), (vx, y - 0.068 + q, z + 0.008)))
    for k in (-0.05, 0, 0.05):
        car.add(
            'interior',
            'black',
            lathe([(0, 0.017), (0.014, 0.015), (0.016, 0.012), (0.016, 0)][::-1], 14, 'z')
            .turn(np.diag([1.0, 1, -1]))
            .move((k, y - 0.185, z + 0.032)),
        )
    # Tunnel, gear lever, handbrake.
    car.add('interior', 'dash', block((0.20, 0.20, 0.95), 0.03, (0, low + 0.09, z - 0.34), 2))
    car.add(
        'interior',
        'black',
        tube([(0, low + 0.18, z - 0.14), (0, low + 0.30, z - 0.17)], 0.007, 8),
        egg((0.042, 0.05, 0.042), (0, low + 0.32, z - 0.175), (6, 6)),
    )
    car.add('interior', 'black', tube([(0.045, low + 0.19, z - 0.55), (0.045, low + 0.23, z - 0.33)], 0.012, 8))
    # Steering wheel.
    c, tilt = A([dx, y - 0.075, z - 0.15]), rot((1, 0, 0), cab.get('tilt', 24))
    a = np.linspace(0, 2 * np.pi, 24, endpoint=False)
    ring = np.stack([np.cos(a) * 0.178, np.sin(a) * 0.178, a * 0], 1)
    car.add('interior', 'black', tube(ring, 0.0145, 6, closed=True, up=(0, 0, 1)).turn(tilt).move(c))
    car.add('interior', 'dash', block((0.15, 0.115, 0.045), 0.02, (0, -0.005, -0.004), 2).turn(tilt).move(c))
    for q in ([(0.06, 0.01, 0), (0.17, 0.012, 0)], [(-0.06, 0.01, 0), (-0.17, 0.012, 0)], [(0, -0.05, 0), (0, -0.17, 0)]):
        car.add('interior', 'dash', tube(q, 0.017, 6, squash=0.45, up=(0, 0, 1)).turn(tilt).move(c))
    car.add('interior', 'black', tube([c + tilt @ A([0, 0, 0.02]), c + tilt @ A([0, 0, 0.26])], 0.028, 10))
    for k in (-1, 1):
        car.add('interior', 'black', tube([c + tilt @ A([0.03 * k, 0.01, 0.055]), c + tilt @ A([0.15 * k, 0.03, 0.05])], 0.0065, 6))
    # Pedals.
    for k, wd in ((-0.10, 0.05), (0.0, 0.06), (0.10, 0.04)):
        car.add(
            'interior',
            'metal',
            block((wd, 0.07, 0.012), 0.004, (0, 0, 0), 1).turn(rot((1, 0, 0), -35)).move((dx + k, low + 0.10, z + 0.12)),
        )


def _up(p):
    fn = np.cross(p.V[p.F[:, 1]] - p.V[p.F[:, 0]], p.V[p.F[:, 2]] - p.V[p.F[:, 0]])
    if fn[:, 1].sum() < 0:
        p.F, p.N = p.F[:, ::-1], -p.N
    return p


def belt(car, x, y0, y1, z):
    s = 1 if x > 0 else -1
    P = A([(x, y1, z + 0.02), (x - s * 0.012, (y0 + y1) / 2 + 0.1, z + 0.01), (x - s * 0.01, y0, z)])
    car.add('interior', 'black', tube(P, 0.022, 4, squash=0.12, up=(1, 0, 0)))


# ---- engine --------------------------------------------------------------------------------------


def engine(car, c, style, bay):
    """An engine centred on c = (x, y, z) in a bay {half, front, back, top}."""
    cx, cy, cz = c
    n = 'engine'
    deep = {'coupe': 'v', 'saloon': 'cross', 'hatch': 'cross', 'pickup': 'v'}[style]
    top = bay['top'] - 0.055
    if deep == 'v':
        L = 0.52 if style == 'coupe' else 0.56
        car.add(
            n,
            'engine_dark',
            block((0.30, 0.30, L), 0.03, (cx, cy - 0.10, cz), 1),
            block((0.22, 0.10, L * 0.9), 0.03, (cx, cy - 0.28, cz), 1),
        )
        for s in (-1, 1):
            M = rot((0, 0, 1), -s * 40)
            car.add(n, 'metal', block((0.17, 0.16, L * 0.96), 0.015, (0, 0, 0), 1).turn(M).move((cx + s * 0.165, cy + 0.045, cz)))
            car.add(
                n,
                'caliper' if style == 'coupe' else 'engine_dark',
                block((0.145, 0.055, L * 0.95), 0.02, (0, 0, 0), 2, cuts=(1, 1, 4)).turn(M).move((cx + s * 0.235, cy + 0.125, cz)),
            )
            for k in range(4):
                z = cz + (k - 1.5) * L * 0.23
                car.add(
                    n, 'black', lathe([(0, 0.016), (0.022, 0.014), (0.024, 0)][::-1], 8, 'y').turn(M).move((cx + s * 0.252, cy + 0.150, z))
                )
                car.add(
                    n,
                    'black',
                    tube(
                        bspline(
                            [
                                (cx + s * 0.255, cy + 0.17, z),
                                (cx + s * 0.25, cy + 0.215, z + 0.01),
                                (cx + s * 0.17, cy + 0.20, z + 0.03),
                                (cx + s * 0.12, cy + 0.15, cz - L * 0.42),
                            ],
                            6,
                        ),
                        0.0055,
                        3,
                    ),
                )
                # Exhaust runners.
                car.add(
                    n,
                    'metal',
                    tube(
                        bspline(
                            [
                                (cx + s * 0.24, cy - 0.01, z),
                                (cx + s * 0.32, cy - 0.03, z),
                                (cx + s * 0.33, cy - 0.14, z - 0.03),
                                (cx + s * 0.30, cy - 0.24, cz - 0.20),
                            ],
                            6,
                        ),
                        0.021,
                        6,
                    ),
                )
        # Intake: plenum with runners to both sides, throttle and filter box.
        py = min(cy + 0.21, top - 0.05)
        car.add(n, 'metal', block((0.17, 0.085, L * 0.82), 0.032, (cx, py, cz + 0.01), 2, cuts=(1, 1, 2)))
        for k in range(4):
            z = cz + (k - 1.5) * L * 0.2
            for s in (-1, 1):
                car.add(
                    n,
                    'metal',
                    tube(
                        bspline(
                            [
                                (cx + s * 0.05, py + 0.01, z),
                                (cx + s * 0.13, py + 0.005, z),
                                (cx + s * 0.15, py - 0.07, z),
                                (cx + s * 0.11, py - 0.12, z),
                            ],
                            5,
                        ),
                        0.021,
                        6,
                    ),
                )
        for k in range(5):
            car.add(n, 'metal', brick((0.12, 0.006, 0.008), (cx, py + 0.045, cz + (k - 2) * L * 0.14)))
        car.add(
            n,
            'black',
            tube(
                bspline(
                    [
                        (cx, py, cz + L * 0.4),
                        (cx + 0.02, py + 0.005, cz + L * 0.62),
                        (cx + 0.14, py, cz + L * 0.80),
                        (cx + 0.30, py - 0.03, cz + L * 0.78),
                    ],
                    9,
                ),
                0.042,
                9,
            ),
        )
        box_at = (cx + min(0.40, bay['half'] - 0.16), py - 0.05, cz + L * 0.70)
        zf = cz + L / 2
    else:
        W = 0.50
        car.add(
            n,
            'engine_dark',
            block((W, 0.28, 0.24), 0.025, (cx, cy - 0.10, cz), 1),
            block((W * 0.92, 0.10, 0.20), 0.03, (cx, cy - 0.28, cz), 1),
        )
        car.add(n, 'metal', block((W * 0.98, 0.13, 0.22), 0.012, (cx, cy + 0.10, cz), 1))
        hot = style == 'hatch'
        car.add(n, 'caliper' if hot else 'engine_dark', block((W * 0.96, 0.05, 0.19), 0.018, (cx, cy + 0.185, cz), 2, cuts=(4, 1, 1)))
        for k in range(5):
            car.add(n, 'engine_dark' if not hot else 'metal', brick((0.010, 0.006, 0.14), (cx + (k - 2) * 0.085, cy + 0.212, cz)))
        car.add(
            n,
            'black',
            lathe([(0, 0.030), (0.020, 0.028), (0.024, 0.020), (0.024, 0)][::-1], 14, 'y').move((cx + 0.17, cy + 0.208, cz + 0.05)),
        )
        for k in range(4):
            x = cx + (k - 1.5) * 0.11
            car.add(
                n,
                'metal',
                tube(
                    bspline(
                        [(x, cy + 0.11, cz - 0.10), (x, cy + 0.13, cz - 0.20), (x, cy + 0.06, cz - 0.27), (x, cy - 0.02, cz - 0.24)], 6
                    ),
                    0.020,
                    6,
                ),
            )
            car.add(
                n,
                'metal',
                tube(
                    bspline(
                        [
                            (x, cy + 0.06, cz + 0.10),
                            (x, cy + 0.05, cz + 0.17),
                            (cx + (x - cx) * 0.7, cy - 0.06, cz + 0.19),
                            (cx + (x - cx) * 0.25, cy - 0.20, cz + 0.17),
                        ],
                        6,
                    ),
                    0.019,
                    6,
                ),
            )
            car.add(
                n,
                'black',
                tube(
                    bspline(
                        [
                            (x, cy + 0.21, cz),
                            (x, cy + 0.235, cz - 0.02),
                            (x - 0.02, cy + 0.225, cz - 0.09),
                            (cx - 0.24, cy + 0.17, cz - 0.12),
                        ],
                        6,
                    ),
                    0.0055,
                    3,
                ),
            )
        car.add(n, 'metal', tube([(cx - 0.21, cy + 0.0, cz - 0.24), (cx + 0.21, cy + 0.0, cz - 0.24)], 0.038, 10))
        # Heat shield over the exhaust.
        P = A(
            [
                [(cx + a, cy + 0.03 + 0.085 * math.sin(t), cz + 0.15 + 0.065 * math.cos(t)) for t in np.linspace(-0.6, 1.9, 6)]
                for a in (-0.2, -0.07, 0.07, 0.2)
            ]
        )
        car.add(n, 'metal', _out_z(grid_piece(P, 1, 40)))
        car.add(
            n,
            'black',
            tube(
                bspline(
                    [
                        (cx + 0.21, cy + 0.0, cz - 0.24),
                        (cx + 0.34, cy + 0.06, cz - 0.22),
                        (cx + 0.40, cy + 0.12, cz - 0.06),
                        (cx + 0.42, cy + 0.12, cz + 0.05),
                    ],
                    10,
                ),
                0.036,
                10,
            ),
        )
        if hot:
            # Turbo and its pipe.
            t = A([cx - 0.10, cy - 0.10, cz + 0.24])
            car.add(
                n,
                'metal',
                tube(
                    t + A([(0.055 * math.cos(q), 0.055 * math.sin(q), 0) for q in np.linspace(0, 5.6, 14)]),
                    np.linspace(0.034, 0.022, 14),
                    8,
                ),
                lathe([(-0.05, 0.05), (0.05, 0.05), (0.06, 0.03), (0.06, 0)][::-1], 14, 'z').move(t),
            )
            car.add(
                n,
                'metal',
                tube(
                    bspline([t + [0.06, 0.0, 0.02], t + [0.22, 0.05, 0.04], t + [0.36, 0.18, 0.0], (cx + 0.34, cy + 0.16, cz - 0.10)], 10),
                    0.028,
                    9,
                ),
            )
        box_at = (cx + min(0.45, bay['half'] - 0.14), cy + 0.08, cz + 0.12)
        zf = cz + 0.12
    # Pulleys and belt.
    ax = 'z' if deep == 'v' else 'x'
    pts = [(0, -0.17, 0.075), (-0.11, -0.02, 0.05), (0.12, 0.0, 0.045), (0.0, 0.07, 0.055)]
    for px, py_, pr in pts:
        prof = [(0, pr), (0.012, pr), (0.012, pr - 0.012), (0.018, pr - 0.02), (0.018, 0)][::-1]
        if ax == 'z':
            car.add(n, 'metal', lathe(prof, 18, 'z').move((cx + px, cy + py_, zf + 0.02)))
        else:
            car.add(n, 'metal', lathe(prof, 18, 'x').turn(np.diag([-1.0, 1, 1])).move((cx - 0.27, cy + py_, cz + px)))
    hull = MultiPolygon([Point(px, py_).buffer(pr + 0.003, quad_segs=5) for px, py_, pr in pts]).convex_hull
    ring = resample(hull.exterior.coords, 0.06, 60)
    if ax == 'z':
        q = np.c_[ring[:, 0] + cx, ring[:, 1] + cy, np.full(len(ring), zf + 0.026)]
        car.add(n, 'rubber', tube(q, 0.008, 4, closed=True, up=(0, 0, 1), squash=1.3))
    else:
        q = np.c_[np.full(len(ring), cx - 0.276), ring[:, 1] + cy, ring[:, 0] + cz]
        car.add(n, 'rubber', tube(q, 0.008, 4, closed=True, up=(1, 0, 0), squash=1.3))
    # Air box, battery, bottles, radiator with fan and hoses.
    car.add(
        n,
        'black',
        block((0.20, 0.17, 0.22), 0.02, box_at, 1),
        block((0.21, 0.02, 0.23), 0.008, (box_at[0], box_at[1] + 0.03, box_at[2]), 1),
    )
    bx = -(bay['half'] - 0.14)
    by = min(top - 0.11, cy + 0.08)
    car.add(n, 'black', block((0.17, 0.17, 0.24), 0.008, (bx, by, bay['back'] + 0.20), 1))
    car.add(n, 'engine_dark', block((0.174, 0.02, 0.244), 0.005, (bx, by + 0.085, bay['back'] + 0.20), 1))
    for k, m in ((-0.07, 'caliper'), (0.07, 'metal')):
        car.add(n, m, lathe([(0, 0.012), (0.018, 0.010), (0.020, 0)][::-1], 8, 'y').move((bx + 0.04, by + 0.094, bay['back'] + 0.20 + k)))
    car.add(n, 'plate', egg((0.14, 0.15, 0.16), (bx + 0.01, by - 0.01, bay['front'] - 0.30), (6, 6), 4))
    car.add(n, 'black', lathe([(0, 0.026), (0.018, 0.026), (0.020, 0)][::-1], 10, 'y').move((bx + 0.01, by + 0.06, bay['front'] - 0.30)))
    rz = bay['front'] - 0.06
    rtop = bay.get('front_top', bay['top'] - 0.065)
    rh = min(0.44, rtop - 0.235)
    ry = rtop - 0.025 - rh / 2
    rw = min(0.66, bay['half'] * 1.25)
    car.add(n, 'engine_dark', block((rw, rh, 0.035), 0.004, (0, ry, rz), 1))
    car.add(
        n,
        'black',
        block((rw + 0.02, 0.05, 0.06), 0.012, (0, ry + rh / 2, rz), 1),
        block((rw + 0.02, 0.05, 0.06), 0.012, (0, ry - rh / 2, rz), 1),
    )
    car.add(
        n,
        'black',
        tube(
            [(0.17 * math.cos(q), ry + 0.17 * math.sin(q), rz - 0.04) for q in np.linspace(0, 2 * np.pi, 16, endpoint=False)],
            0.012,
            4,
            closed=True,
            up=(0, 0, 1),
        ),
    )
    for k in range(6):
        b = brick((0.05, 0.13, 0.006), (0, 0.10, 0)).turn(rot((0, 1, 0), 28)).turn(rot((0, 0, 1), 60 * k))
        car.add(n, 'black', b.move((0, ry, rz - 0.05)))
    car.add(n, 'black', lathe([(0, 0.045), (0.03, 0.04), (0.035, 0)][::-1], 12, 'z').turn(np.diag([1.0, 1, -1])).move((0, ry, rz - 0.035)))
    car.add(
        n,
        'rubber',
        tube(
            bspline(
                [
                    (rw * 0.35, ry + rh * 0.42, rz - 0.02),
                    (rw * 0.35, ry + rh * 0.45, rz - 0.14),
                    (cx + 0.12, cy + 0.10, zf + 0.12),
                    (cx + 0.08, cy + 0.06, zf + 0.0),
                ],
                7,
            ),
            0.019,
            6,
        ),
    )
    car.add(
        n,
        'rubber',
        tube(
            bspline(
                [
                    (-rw * 0.35, ry - rh * 0.38, rz - 0.02),
                    (-rw * 0.35, ry - rh * 0.3, rz - 0.12),
                    (cx - 0.14, cy - 0.14, zf + 0.10),
                    (cx - 0.10, cy - 0.12, zf + 0.0),
                ],
                7,
            ),
            0.019,
            6,
        ),
    )


def _out_z(p):
    fn = np.cross(p.V[p.F[:, 1]] - p.V[p.F[:, 0]], p.V[p.F[:, 2]] - p.V[p.F[:, 0]])
    if fn[:, 2].sum() < 0:
        p.F, p.N = p.F[:, ::-1], -p.N
    return p
