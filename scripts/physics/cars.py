"""What makes each car itself: shut lines, windows, lamps, grille, wheels, trim, and where things are."""

import math

import numpy as np
from carkit import *  # noqa: F403
from carmaker import Maker, weld
from carparts import *  # noqa: F403
from shapely import affinity
from shapely.ops import unary_union


def screens(m, side=0.05, low=0.034, high=0.004, rear_low=0.034, rear_side=0.06, back=True):
    """Windscreen and rear glass as shapes on the greenhouse."""
    G = m.G
    top = G.rows[-1][0] - high
    wind = rounded(box(-0.2, low, m.gA - side, top), 0.03).intersection(box(0, 0, 9, 9))
    e = G.s[-1]
    rear = rounded(box(m.gC + rear_side, rear_low, e + 0.2, top), 0.035).intersection(box(0, 0, e, 9)) if back else Polygon()
    return wind, rear


def clash(m):
    """How far the engine's highest point stays under the bonnet, in metres."""
    V = np.concatenate([p.V for ps in m.car.parts['engine'].values() for p in ps])
    ring = Polygon(m.bonnet_ring)
    V = V[shapely.contains_xy(ring, V[:, 0], V[:, 2])]
    return float((m.bonnet.at(V[:, [0, 2]])[0][:, 1] - V[:, 1]).min())


# Paint that suits each car, for the page to start from.
COLOURS = {'coupe': ('#b3240a', None), 'saloon': ('#7f9f9b', None), 'hatch': ('#ecebe6', '#0f4f8a'), 'pickup': ('#33432f', None)}


def finish_info(m, d, name, mass, comy, eng, eng_size, lamps, tails, exhausts, extra=None):
    sp = m.spec
    V = np.concatenate(
        [p.V for n, ms in m.car.parts.items() if n != 'wheel' and not n.startswith('mirror') for ps in ms.values() for p in ps]
    )
    lo, hi = V.min(0), V.max(0)
    r3 = lambda v: [round(float(x), 3) for x in v]
    top = m.top[::-1]
    y = lambda z: float(np.interp(z, top[:, 2], top[:, 1]))
    x = lambda z: float(np.interp(z, top[:, 2], top[:, 0]))
    b = m.cowl
    info = {
        'name': name,
        'length': round(float(hi[2] - lo[2]), 3),
        'width': round(float(hi[0] - lo[0]), 3),
        'height': round(float(hi[1]), 3),
        'front': round(float(hi[2]), 3),
        'rear': round(float(lo[2]), 3),
        'clearance': round(float(d['floor_y'] - 0.03), 3),
        'wheelbase': sp['wb'],
        'trackF': sp['track'][0],
        'trackR': sp['track'][1],
        'wheelRadius': m.R,
        'wheelWidth': m.ww,
        'wheels': {k: r3(v) for k, v in m.wheels.items()},
        'mass': mass,
        'comY': comy,
        'bonnet': {'hinge': r3([0, b[0, 1], b[0, 2]]), 'latch': r3([0, m.top[0, 1], m.top[0, 2]])},
        'boot': {'hinge': r3(d['boot_hinge']), 'latch': r3(d['boot_latch'])},
        'doors': {},
        'exhausts': [r3(e) for e in exhausts],
        'engine': r3(eng),
        'engineSize': r3(eng_size),
        'headlights': [r3(lamps), r3(A(lamps) * [-1, 1, 1])],
        'taillights': [r3(tails), r3(A(tails) * [-1, 1, 1])],
        'cabin': {
            'min': r3([-d['half'], d['floor_y'], d['cabin'][1]]),
            'max': r3([d['half'], float(m.G.P[:, -1, 1].max()), d['cabin'][0]]),
        },
        'driver': r3(d['driver']),
        'paint': COLOURS[m.key][0],
    }
    if COLOURS[m.key][1]:
        info['paint2'] = COLOURS[m.key][1]
    for nm, c in zip(('door_f', 'door_r'), d['cuts'][:-1]):
        c = A(c)
        z0 = float(c[:, 0].max()) - 0.02
        for s, k in ((1, 'l'), (-1, 'r')):
            info['doors'][nm + k] = {'hinge': r3([s * (x(z0) + 0.03), 0.6 * y(z0), z0])}
    info.update(extra or {})
    m.info = info
    if clash(m) < 0.012:
        print(f'  {m.key}: the engine touches the bonnet ({clash(m):.3f} m)')


def boot_cap(m, half, z_from, lid):
    """The top of a boot lid, joined to its face without a gap."""
    ring = Polygon(m.boot_ring).buffer(0)
    p = panel(m.boot, ring, open_=lambda q: (q[:, 1] < z_from) & (np.abs(q[:, 0]) < half))
    face = panel(m.LR, m.tail(lid), open_=lambda q: q[:, 1] > m.vtop() - 0.004)
    m.car.add('boot', 'paint', weld(join(p, face)))
    m.car.add('boot', 'black', m.skin(m.boot, ring, 0.024), m.skin(m.LR, m.tail(lid), 0.03))
    m.jamb(m.boot, np.concatenate([m.boot_ring, m.boot_ring[:1]]), 0.045, 0.02, both=False)


def coupe():
    m = Maker('coupe')
    car = m.car
    P = m.poly
    main = P([(0, 0.205), (0, 0.415), (0.36, 0.41), (0.45, 0.33), (0.41, 0.205)], 0.02)
    side = P([(0.55, 0.215), (0.535, 0.30), (0.62, 0.435), (0.87, 0.415), (0.84, 0.215)], 0.022)
    slit = P([(0, 0.575), (0, 0.606), (0.39, 0.603), (0.415, 0.578)], 0.006)
    lamp = P([(0.455, 0.570), (0.80, 0.578), (1.07, 0.628), (1.13, 0.676), (0.88, 0.678), (0.455, 0.632)], 0.010)
    tl = P([(0.40, 0.735), (0.40, 0.818), (0.80, 0.828), (1.00, 0.848), (1.05, 0.815), (0.92, 0.742)], 0.012, rear=True)
    diff = P([(0, 0.22), (0, 0.385), (0.60, 0.375), (0.72, 0.22)], 0.012, rear=True)
    lid = P([(0, None), (0.60, None), (0.60, 0.848), (0.375, 0.840), (0.345, 0.668), (0, 0.668)], 0.0, rear=True)
    d = {
        'arch': (0.375, 0.385),
        'cuts': [
            [(0.50, 0.862), (0.535, 0.66), (0.51, 0.42), (0.46, 0.25)],
            [(-0.72, 0.905), (-0.765, 0.70), (-0.72, 0.48), (-0.60, 0.31), (-0.52, 0.25)],
        ],
        'sill': 0.275,
        'bumper_f': P([(0, 0), (0, None), (0.435, None), (0.445, 0.60), (0.70, 0.565), (1.02, 0.60), (1.26, 0.615), (1.26, 0)]),
        'bumper_r': P([(0, 0), (0, 0.668), (0.345, 0.668), (0.375, 0.71), (0.95, 0.705), (1.36, 0.66), (1.36, 0)], rear=True),
        'holes_f': unary_union([main.buffer(1e-4), side, slit, lamp]),
        'holes_r': unary_union([diff.buffer(1e-4), tl]),
        'lid': lid,
        'flap': m.zpoly([(-1.18, 0.80), (-1.18, 0.88), (-1.32, 0.885), (-1.32, 0.805)], 0.03),
        'floor_y': 0.165,
        'well': 0.52,
        'cabin': (0.44, -1.25),
        'half': 0.66,
        'bay_front': 1.90,
        'bay_half': 0.70,
        'firewall': 0.70,
        'tank': (0, 0.24, -0.98),
        'shaft': True,
        'belt_end': m.cut([(-1.30, 0.93), (-1.31, 0.7)])[0, 0],
        'boot_hinge': [0, 0.962, -1.74],
        'boot_latch': [0, 0.70, -2.19],
        'driver': [-0.36, 0.42, -0.42],
        'exhaust': {
            'pipes': [
                [
                    (s * 0.20, 0.24, 0.95),
                    (s * 0.20, 0.16, 0.55),
                    (s * 0.14, 0.15, -0.3),
                    (s * 0.14, 0.17, -1.0),
                    (s * 0.30, 0.24, -1.45),
                    (s * 0.42, 0.28, -1.75),
                ]
                for s in (1, -1)
            ],
            'boxes': [((0.0, 0.27, -1.86), (1.10, 0.15, 0.26))],
            'tips': [(s * q, 0.30, -2.20) for s in (1, -1) for q in (0.40, 0.51)],
            'tip': 0.044,
        },
    }
    m.base(d)
    boot_cap(m, 0.585, -2.0, lid)
    wind, rear = screens(m)
    door_w = m.gpoly([(0.415, 0.897), (-0.20, 1.158), (-0.36, 1.172), (-0.68, 1.172), (-0.735, 0.925)], 0.018)
    quarter = m.gpoly([(-0.785, 0.932), (-0.735, 1.170), (-0.92, 1.150), (-1.12, 1.055), (-1.27, 0.955)], 0.018)
    m.glasshouse(
        wind,
        rear,
        [('glass_f{}', 'body', door_w), ('glass_r{}', 'body', quarter)],
        # The door has no window frame, only the strip of metal under the glass.
        frames=[('door_f{}', m.gpoly([(0.50, 0.8665), (0.435, 0.896), (-0.735, 0.926), (-0.72, 0.9015)]).difference(door_w))],
        dark=[('body', m.gpoly([(-0.715, 0.915), (-0.665, 1.176), (-0.755, 1.176), (-0.81, 0.925)]))],
    )

    # Nose.
    for g, both in ((m.nose(main), False), (side, True), (m.nose(slit), False)):
        surf = m.L if both else m.LF
        m.opening('bumper_f', surf, g, 0.09 if g.area > 0.02 else 0.03, both=both)
    m.weave('bumper_f', m.LF, m.nose(main), 0.034, 0.018)
    m.weave('bumper_f', m.L, side, 0.034, 0.03, both=True)
    blade = P([(0.60, 0.30), (0.62, 0.318), (0.86, 0.318), (0.86, 0.30)])
    m.sheet('bumper_f', 'black', m.L, blade, both=True, lift=-0.004, fold=0.03)
    m.lip('bumper_f', 0.105, 0.030, 0.10, 0.014, -1.02, 1.02)
    m.lamp_unit(lamp, 'coupe')
    # Tail.
    m.tail_unit(tl, 'coupe')
    m.opening('bumper_r', m.LR, m.tail(diff), 0.05, floor='black')
    for x in (-0.24, -0.08, 0.08, 0.24):
        car.add(
            'bumper_r',
            'black',
            block(
                (0.012, 0.13, 0.20),
                0.005,
                (x, 0.275, -2.10),
                1,
                taper=lambda V: V * [1, 1, 1] + np.c_[V[:, 0] * 0, 0.18 * (V[:, 2] + 0.1) * (V[:, 1] < 0), V[:, 0] * 0],
            ),
        )
    m.plate('bumper_r', m.LR, m.LR.sy([(0, 0.535)])[0], 0.42, 0.11)
    m.plate('bumper_f', m.LF, m.LF.sy([(0, 0.475)])[0], 0.40, 0.095)
    # Sides.
    m.handle('door_f{}', -0.60, 0.79, 0.16, 'paint')
    m.mirror(0.43, 0.895, (0.20, 0.115, 0.13), 0.085)
    s0, s1 = m.s_at(0.88), m.s_at(-0.87)
    car.both('body', 'black', m.skirt(s0, s1, 0.155, 0.022))
    wheel(car, m.R, m.ww, 'coupe')
    m.under(d)
    # Inside.
    dash(car, {'foot': m.foot, 'half': 0.64, 'dash_y': 0.862, 'dash_z': 0.18, 'floor': 0.165, 'driver': -0.36, 'depth': 0.44})
    for x in (0.36, -0.36):
        car.add('interior', 'seat', seat((x, 0.40, -0.40), 0.50, True, 25, 0.58))
        belt(car, x * 1.72, 0.42, 1.04, -0.74)
    car.add(
        'interior',
        'seat',
        block((1.16, 0.12, 0.36), 0.04, (0, 0.44, -0.98), 1, cuts=(6, 1, 2)),
        block((1.10, 0.36, 0.10), 0.04, (0, 0, 0), 1, cuts=(6, 3, 1)).turn(rot((1, 0, 0), -30)).move((0, 0.64, -1.20)),
    )
    car.add('interior', 'dash', block((1.16, 0.02, 0.36), 0.008, (0, 0.86, -1.42), 1, cuts=(6, 1, 2)))
    c = (0, 0.46, 1.20)
    engine(car, c, 'coupe', {'half': 0.62, 'front': 1.90, 'back': 0.72, 'top': 0.80, 'front_top': m.under_bonnet(1.90)})
    finish_info(
        m,
        d,
        'Street coupe',
        1420,
        0.46,
        (0, 0.50, 1.22),
        (0.62, 0.46, 0.66),
        (0.70, 0.62, 2.04),
        (0.72, 0.79, -2.12),
        [(0.45, 0.30, -2.21), (-0.45, 0.30, -2.21)],
    )
    return m


def saloon():
    m = Maker('saloon')
    car, P = m.car, m.poly
    grille = P([(0, 0.565), (0, 0.690), (0.375, 0.690), (0.375, 0.565)], 0.012)
    lamp = P([(0.405, 0.560), (0.405, 0.695), (0.745, 0.697), (0.745, 0.562)], 0.008)
    amber = P([(0.757, 0.563), (0.757, 0.698), (0.895, 0.706), (0.915, 0.590)], 0.008)
    slot = P([(0, 0.265), (0, 0.345), (0.42, 0.345), (0.44, 0.265)], 0.010)
    fog = P([(0.50, 0.262), (0.50, 0.345), (0.66, 0.345), (0.67, 0.262)], 0.012)
    tl = P([(0.42, 0.640), (0.42, 0.815), (0.86, 0.820), (0.90, 0.645)], 0.008, rear=True)
    lid = P([(0, None), (0.775, None), (0.775, 0.838), (0.405, 0.832), (0.395, 0.600), (0, 0.600)], 0.0, rear=True)
    d = {
        'arch': (0.348, 0.348),
        'cuts': [
            [(0.83, 0.88), (0.845, 0.66), (0.83, 0.40), (0.80, 0.24)],
            [(-0.235, 0.91), (-0.23, 0.60), (-0.235, 0.24)],
            [(-1.20, 0.925), (-1.10, 0.76), (-0.965, 0.56), (-0.915, 0.36), (-0.90, 0.24)],
        ],
        'sill': 0.268,
        'bumper_f': P([(0, 0), (0, 0.552), (0.96, 0.552), (1.22, 0.552), (1.22, 0)]),
        'bumper_r': P([(0, 0), (0, 0.588), (0.90, 0.588), (1.45, 0.580), (1.45, 0)], rear=True),
        'holes_f': unary_union([slot.buffer(1e-4), fog, grille.buffer(1e-4), lamp, amber]),
        'holes_r': tl,
        'lid': lid,
        'flap': m.zpoly([(-1.56, 0.74), (-1.56, 0.84), (-1.70, 0.84), (-1.70, 0.74)], 0.012),
        'floor_y': 0.185,
        'well': 0.50,
        'cabin': (0.86, -1.18),
        'half': 0.68,
        'bay_front': 2.02,
        'bay_half': 0.68,
        'firewall': 1.02,
        'tank': (0, 0.25, -1.02),
        'boot_hinge': [0, 0.94, -1.56],
        'boot_latch': [0, 0.62, -2.30],
        'driver': [-0.37, 0.48, 0.02],
        'wipers': ((0.46, -0.06, 0.05), (-0.10, -0.60, 0.05)),
        'exhaust': {
            'pipes': [
                [
                    (0.08, 0.30, 1.30),
                    (0.10, 0.17, 0.95),
                    (0.05, 0.155, 0.2),
                    (0.05, 0.16, -0.9),
                    (0.30, 0.22, -1.35),
                    (0.46, 0.27, -1.75),
                    (0.50, 0.265, -2.20),
                ]
            ],
            'boxes': [((0.05, 0.165, 0.0), (0.24, 0.10, 0.42)), ((0.48, 0.28, -1.90), (0.26, 0.15, 0.42))],
            'tips': [(0.50, 0.262, -2.355)],
            'tip': 0.026,
            'r': 0.022,
        },
    }
    m.base(d)
    boot_cap(m, 0.755, -2.12, lid)
    wind, rear = screens(m, side=0.045, rear_side=0.05)
    f_win = m.gpoly([(0.775, 0.925), (0.175, 1.300), (0.08, 1.322), (-0.165, 1.330), (-0.175, 0.940)], 0.012)
    r_win = m.gpoly([(-0.275, 0.942), (-0.265, 1.330), (-0.80, 1.322), (-0.90, 1.300), (-1.075, 1.02), (-1.075, 0.955)], 0.012)
    f_door = m.gpoly([(0.880, 0.898), (0.225, 1.310), (0.10, 1.352), (-0.225, 1.362), (-0.235, 0.910)], 0.004)
    r_door = m.gpoly([(-0.235, 0.910), (-0.225, 1.362), (-0.80, 1.354), (-0.945, 1.325), (-1.19, 0.985), (-1.20, 0.925)], 0.004)
    dark = [
        ('door_f{}', m.gpoly([(-0.170, 0.925), (-0.160, 1.332), (-0.224, 1.332), (-0.233, 0.925)])),
        ('door_r{}', m.gpoly([(-0.237, 0.925), (-0.227, 1.332), (-0.270, 1.332), (-0.280, 0.925)])),
    ]
    m.glasshouse(
        wind,
        rear,
        [('glass_f{}', 'door_f{}', f_win), ('glass_r{}', 'door_r{}', r_win)],
        frames=[('door_f{}', f_door.difference(f_win)), ('door_r{}', r_door.difference(r_win))],
        dark=dark,
    )
    # A divider in the rear door window.
    q = m.gside([(-0.895, 0.95), (-0.885, 1.30)])
    car.both('door_r{}', 'black', line_on(m.G, even(q, 6), 0.022, 0.004))
    # Bright strips under the windows and round the screens.
    for a, b, node in ((0.86, -0.225, 'door_f{}'), (-0.245, -1.18, 'door_r{}')):
        s = np.linspace(m.s_at(a), m.s_at(b), 16)
        car.both(node, 'chrome', line_on(m.L, np.stack([s, np.full(16, m.vtop() - 0.026)], 1), 0.010, 0.004, step=0.07))

    # Nose: chrome-edged grille, square lamps, ambers round the corner, thick bumper with a black strip.
    m.opening('body', m.LF, m.nose(grille), 0.06)
    m.slats('body', m.LF, m.nose(grille), [0.585, 0.603, 0.621, 0.639, 0.657, 0.675], 0.010, 0.006, 0.012, 'black')
    for s in (-0.19, 0, 0.19):
        sv = m.LF.sy(np.stack([np.full(5, s), np.linspace(0.568, 0.687, 5)], 1))
        car.add('body', 'black', line_on(m.LF, sv, 0.012, 0.008, lift=-0.008))
    m.seal('body', m.LF, m.nose(grille), 0.016, 0.007, 'chrome', both=False)
    m.lamp_unit(lamp, 'saloon')
    car.both('light_f{}', 'lamp_amber', panel(m.L, amber, gap=0.004, fold=0.012))
    m.jamb(m.L, resample(amber.exterior.coords, 0.06), 0.03, 0.013)
    m.opening('bumper_f', m.LF, m.nose(slot), 0.05)
    m.slats('bumper_f', m.LF, m.nose(slot), [0.29, 0.318], 0.012, 0.006, 0.014, 'black')
    m.opening('bumper_f', m.L, fog, 0.045, both=True, floor='black')
    q, n = m.L.at(m.L.sy([(0.582, 0.303)]))
    m.bowl(q[0] - n[0] * 0.014, 0.036, 0.03, n[0], 'lens', node='bumper_f')
    strip = lambda S, a, b, y, node: car.add(
        node, 'black', line_on(S, S.sy(np.stack([np.linspace(a, b, 40), np.full(40, y)], 1)), 0.055, 0.012, step=0.08)
    )
    strip(m.LF, -1.16, 1.16, 0.445, 'bumper_f')
    strip(m.LR, -1.38, 1.38, 0.470, 'bumper_r')
    for z0, z1, node in ((0.805, -0.215, 'door_f{}'), (-0.255, -0.90, 'door_r{}')):
        sv = m.side(np.stack([np.linspace(z0, z1, 14), np.linspace(0.505, 0.510, 14)], 1))
        car.both(node, 'black', line_on(m.L, sv, 0.042, 0.010, step=0.08))
        car.both(node, 'chrome', line_on(m.L, sv + [0, 0.0], 0.008, 0.012, step=0.08))
    # Tail.
    red = tl
    cutx = lambda a, b, y0, y1: P([(a, y0), (a, y1), (b, y1), (b, y0)], rear=True)
    m.tail_unit(
        red,
        'saloon',
        [
            ('lamp_red', cutx(0.40, 0.93, 0.735, 0.85)),
            ('lamp_clear', cutx(0.40, 0.575, 0.60, 0.731)),
            ('lamp_amber', cutx(0.579, 0.93, 0.60, 0.731)),
        ],
    )
    inner = cutx(0.42, 0.575, 0.642, 0.731)
    car.both('light_r{}', 'lamp_inner', panel(m.L, inner.intersection(tl), lift=-0.010, gap=0.004, fold=0, bevel=0))
    m.plate('boot', m.LR, m.LR.sy([(0, 0.715)])[0], 0.44, 0.115)
    car.add('boot', 'chrome', line_on(m.LR, m.LR.sy(np.stack([np.linspace(-0.30, 0.30, 9), np.full(9, 0.800)], 1)), 0.028, 0.012))
    m.plate('bumper_f', m.LF, m.LF.sy([(0, 0.40)])[0], 0.44, 0.10, 0.016)
    for z, node in ((-0.10, 'door_f{}'), (-0.98, 'door_r{}')):
        m.handle(node, z, 0.775, 0.17, 'black', 'flap')
    m.mirror(0.755, 0.915, (0.185, 0.115, 0.105), 0.07)
    car.add('body', 'black', tube([(-0.5, 0.94, -1.62), (-0.5, 1.02, -1.70)], [0.006, 0.002], 5))
    wheel(car, m.R, m.ww, 'saloon', 36)
    m.under(d)
    dash(car, {'foot': m.foot, 'half': 0.66, 'dash_y': 0.905, 'dash_z': 0.62, 'floor': 0.185, 'driver': -0.37, 'depth': 0.40, 'tilt': 28})
    for x in (0.37, -0.37):
        car.add('interior', 'seat', seat((x, 0.46, 0.02), 0.50, False, 18, 0.58))
        belt(car, x * 1.68, 0.45, 1.12, -0.24)
    car.add(
        'interior',
        'seat',
        block((1.26, 0.15, 0.50), 0.05, (0, 0.44, -0.80), 1, cuts=(6, 1, 2)),
        block((1.26, 0.58, 0.12), 0.05, (0, 0, 0), 1, cuts=(6, 3, 1)).turn(rot((1, 0, 0), -20)).move((0, 0.74, -1.12)),
    )
    for x in (0.36, -0.36):
        car.add('interior', 'seat', block((0.24, 0.13, 0.08), 0.03, (x, 1.07, -1.22), 1))
    car.add('interior', 'dash', block((1.24, 0.02, 0.34), 0.008, (0, 0.925, -1.33), 1, cuts=(6, 1, 1)))
    c = (0.04, 0.50, 1.42)
    engine(car, c, 'saloon', {'half': 0.62, 'front': 2.02, 'back': 1.04, 'top': 0.80, 'front_top': m.under_bonnet(2.02)})
    finish_info(m, d, 'Family saloon', 1310, 0.50, c, (0.60, 0.46, 0.58), (0.58, 0.63, 2.14), (0.66, 0.73, -2.29), [(0.50, 0.262, -2.37)])
    return m


def hatch():
    m = Maker('hatch')
    car, P = m.car, m.poly
    G = m.G
    lamp = P([(0.46, 0.590), (0.475, 0.715), (0.78, 0.730), (0.955, 0.745), (0.965, 0.690), (0.80, 0.605)], 0.022)
    slit = P([(0, 0.625), (0, 0.700), (0.415, 0.697), (0.405, 0.625)], 0.010)
    main = P([(0, 0.225), (0, 0.475), (0.40, 0.475), (0.47, 0.375), (0.42, 0.225)], 0.018)
    side = P([(0.55, 0.255), (0.545, 0.41), (0.76, 0.425), (0.78, 0.265)], 0.020)
    tl = P([(0.545, 0.640), (0.545, 0.920), (0.735, 0.926), (0.800, 0.870), (0.830, 0.660)], 0.016, rear=True)
    lid = P([(0, None), (0.525, None), (0.525, 0.60), (0.50, 0.555), (0, 0.555)], 0.0, rear=True)
    d = {
        'arch': (0.368, 0.368),
        'cuts': [
            [(0.735, 0.885), (0.76, 0.68), (0.74, 0.42), (0.70, 0.24)],
            [(-0.55, 0.94), (-0.58, 0.74), (-0.56, 0.50), (-0.50, 0.34), (-0.46, 0.24)],
        ],
        'sill': 0.262,
        'bumper_f': P([(0, 0), (0, None), (0.43, None), (0.44, 0.59), (0.70, 0.575), (0.95, 0.600), (1.12, 0.600), (1.12, 0)]),
        'bumper_r': P([(0, 0), (0, 0.545), (0.55, 0.545), (0.56, 0.628), (0.83, 0.628), (1.08, 0.600), (1.08, 0)], rear=True),
        'holes_f': unary_union([main.buffer(1e-4), side, slit.buffer(1e-4), lamp]),
        'holes_r': tl,
        'lid': lid,
        'flap': m.zpoly([(-1.30, 0.80), (-1.30, 0.89), (-1.42, 0.89), (-1.42, 0.80)], 0.03),
        'floor_y': 0.175,
        'well': 0.50,
        'cabin': (0.82, -1.10),
        'half': 0.68,
        'bay_front': 1.80,
        'bay_half': 0.68,
        'firewall': 1.00,
        'tank': (0, 0.25, -0.95),
        'boot_hinge': [0, 1.40, -1.50],
        'boot_latch': [0, 0.58, -1.89],
        'driver': [-0.36, 0.44, -0.02],
        'exhaust': {
            'pipes': [
                [(0.05, 0.30, 1.20), (0.06, 0.165, 0.85), (0.04, 0.15, 0.2), (0.04, 0.16, -0.9), (0.25, 0.22, -1.25), (0.42, 0.28, -1.55)]
            ],
            'boxes': [((0.04, 0.16, 0.05), (0.20, 0.09, 0.36)), ((0.42, 0.28, -1.64), (0.34, 0.17, 0.28))],
            'tips': [(0.44, 0.275, -1.945)],
            'tip': 0.052,
        },
    }
    # Bonnet vents.
    vent = lambda s: Polygon([(s * 0.12, 1.30), (s * 0.30, 1.27), (s * 0.28, 1.42), (s * 0.13, 1.45)]).buffer(-0.012).buffer(0.012)
    vents = [vent(1), vent(-1)]
    d['bonnet_holes'] = unary_union(vents)
    # A wide and a thin band in two colours, slashed down the doors and run over the top.
    d['side_bands'] = m.side_bands()
    # The tailgate: the back of the greenhouse with its glass, and the panel under it.
    e = G.s[-1]
    top_v = G.rows[-1][0]
    gate = box(m.gC + 0.045, 0.0, e, top_v + 0.012)
    m.gcuts = [gate]
    d['belt_end'] = m.s_at(-1.50)
    m.base(d)
    wind, _ = screens(m, back=False)
    back = rounded(box(m.gC + 0.115, 0.055, e + 0.2, top_v - 0.045), 0.05).intersection(box(0, 0, e, 9))
    door_w = m.gpoly([(0.680, 0.925), (0.160, 1.300), (0.06, 1.334), (-0.475, 1.336), (-0.515, 0.955)], 0.022)
    quarter = m.gpoly([(-0.60, 0.962), (-0.565, 1.336), (-1.12, 1.326), (-1.30, 1.18), (-1.335, 0.985)], 0.035)
    frame_ = m.gpoly([(0.810, 0.895), (0.225, 1.322), (0.09, 1.366), (-0.520, 1.370), (-0.55, 0.935)], 0.006)
    m.glasshouse(
        wind,
        Polygon(),
        [('glass_f{}', 'door_f{}', door_w), ('glass_r{}', 'body', quarter)],
        frames=[('door_f{}', frame_.difference(door_w))],
        dark=[('body', m.gpoly([(-0.553, 0.945), (-0.523, 1.338), (-0.562, 1.338), (-0.597, 0.945)]))],
    )
    shape = m.nose(affinity.translate(gate.difference(back), -e))
    lidp = m.tail(lid)
    a = panel(m.GR, shape, open_=lambda q: (q[:, 1] < 0.004) & (np.abs(q[:, 0]) < 0.6))
    b = panel(m.LR, lidp, open_=lambda q: q[:, 1] > m.vtop() - 0.004)
    car.add('boot', 'paint', weld(join(a, b)))
    car.add('boot', 'black', m.skin(m.GR, shape, 0.03, edge=0.09, shy=0.004), m.skin(m.LR, lidp, 0.035))
    m.jamb(m.GR, resample(max(polys(shape), key=lambda q: q.area).exterior.coords, 0.09), 0.045, 0.018, both=False)
    g = m.nose(affinity.translate(back, -e))
    car.add('glass_r', 'glass', panel(m.GR, g, gap=0, bevel=0, fold=0, lift=-0.005, edge=0.075, rows=False))
    m.seal('boot', m.GR, g, 0.030, 0.004, both=False)
    p, n = m.GR.at([(0.0, 0.05), (0.18, 0.085), (0.36, 0.11)])
    car.add(
        'boot',
        'black',
        tube(p + n * 0.012, 0.006, 5),
        lathe([(0, 0.016), (0.02, 0.013), (0.022, 0)], 10, 'z').turn(np.diag([1.0, 1, -1])).move(p[0]),
    )

    # Roof spoiler.
    m.wing()
    # Vents with slats.
    for v in vents:
        w, low = pocket(m.bonnet, v.exterior.coords, 0.035, None, 0.004)
        car.add('bonnet', 'black', w, fan(low, (0, 1, 0)))
        for z in (1.315, 1.35, 1.385, 1.42):
            hit = LineString([(-1, z), (1, z)]).intersection(v)
            if hit.length > 0.03:
                car.add('bonnet', 'black', line_on(m.bonnet, A(hit.coords), 0.024, 0.003, lift=-0.006))
    # Nose.
    for g, both in ((m.nose(main), False), (side, True), (m.nose(slit), False)):
        m.opening('bumper_f', m.L if both else m.LF, g, 0.08 if g.area > 0.03 else 0.04, both=both)
    m.weave('bumper_f', m.LF, m.nose(main), 0.036, 0.018)
    m.slats('bumper_f', m.LF, m.nose(slit), [0.645, 0.663, 0.681], 0.010, 0.006, 0.012, 'black')
    q, n = m.L.at(m.L.sy([(0.665, 0.342)]))
    m.bowl(q[0] - n[0] * 0.030, 0.052, 0.035, n[0] + [0, 0, 0.6], 'lens', node='bumper_f')
    m.lip('bumper_f', 0.120, 0.028, 0.10, 0.014, -0.98, 0.98)
    m.lamp_unit(lamp, 'hatch')
    cx = lambda y0, y1: P([(0.5, y0), (0.5, y1), (0.9, y1), (0.9, y0)], rear=True)
    m.tail_unit(tl, 'hatch', [('lamp_red', cx(0.795, 0.96)), ('lamp_amber', cx(0.722, 0.792)), ('lamp_red', cx(0.60, 0.719))])
    m.plate('boot', m.LR, m.LR.sy([(0, 0.70)])[0], 0.44, 0.11)
    car.add('boot', 'black', line_on(m.LR, m.LR.sy(np.stack([np.linspace(-0.26, 0.26, 8), np.full(8, 0.785)], 1)), 0.030, 0.012))
    diff = P([(0, 0.262), (0, 0.36), (0.55, 0.36), (0.62, 0.262)], 0.012, rear=True)
    car.add('bumper_r', 'black', panel(m.LR, m.tail(diff), lift=0.004, gap=0, fold=0.006))
    m.handle('door_f{}', -0.43, 0.805, 0.16, 'paint')
    m.mirror(0.665, 0.905, (0.19, 0.12, 0.12), 0.075)
    # Wide arches bolted on, with mud flaps behind the wheels.
    for z, r in ((m.zf, 0.368), (m.zr, 0.368)):
        m.wide_arch(z, r, 0.052, 0.020)
    for z in (m.zf - 0.395, m.zr - 0.385):
        car.both('body', 'rubber', block((0.23, 0.27, 0.007), 0.002, (0.755, 0.205, z), 1, cuts=(2, 3, 1)))
    s0, s1 = m.s_at(0.84), m.s_at(-0.84)
    car.both('body', 'black', m.skirt(s0, s1, 0.160, 0.026))
    # Four spot lights on a bar.
    zz = 2.03
    bar = bspline(
        [(-0.60, 0.545, zz - 0.13), (-0.45, 0.55, zz - 0.02), (0, 0.55, zz + 0.01), (0.45, 0.55, zz - 0.02), (0.60, 0.545, zz - 0.13)], 18
    )
    car.add('spots', 'black', tube(bar, 0.012, 8))
    for x in (0.135, 0.385, -0.135, -0.385):
        at = A([x, 0.665, zz + 0.045 - 0.10 * x * x])
        car.add(
            'spots',
            'black',
            lathe(
                [
                    (-0.085, 0.0),
                    (-0.083, 0.030),
                    (-0.060, 0.070),
                    (-0.030, 0.092),
                    (0.010, 0.098),
                    (0.016, 0.096),
                    (0.016, 0.089),
                    (0.006, 0.088),
                ],
                18,
                'z',
            ).move(at),
            tube([at - [0, 0.09, 0.03], at - [0, 0.12, 0.04]], 0.010, 6),
        )
        car.add(
            'spots', 'lamp_inner', lathe([(-0.045 * (1 - (k / 4) ** 2), 0.088 * k / 4) for k in range(5)], 18, 'z', inner=True).move(at)
        )
        car.add('spots', 'lamp_clear', lathe([(0.012, 0.0), (0.011, 0.045), (0.006, 0.088)], 18, 'z').move(at))
        car.add('spots', 'lamp_inner', egg((0.03, 0.03, 0.04), at - [0, 0, 0.022], (4, 4)))
    # Tow eyes.
    car.add(
        'bumper_f',
        'caliper',
        tube(
            A([(0.30 + 0.026 * math.cos(q), 0.20 + 0.026 * math.sin(q), 2.0) for q in np.linspace(0, 6.283, 12, endpoint=False)]),
            0.007,
            5,
            closed=True,
            up=(0, 0, 1),
        ),
    )
    wheel(car, m.R, m.ww, 'hatch')
    m.under(d)
    dash(car, {'foot': m.foot, 'half': 0.66, 'dash_y': 0.925, 'dash_z': 0.58, 'floor': 0.175, 'driver': -0.36, 'depth': 0.42, 'tilt': 22})
    for x in (0.36, -0.36):
        car.add('interior', 'seat', seat((x, 0.42, -0.02), 0.50, True, 16, 0.66))
        belt(car, x * 1.70, 0.44, 1.14, -0.55)
    # A roll cage instead of rear seats.
    hoop = lambda z, w, h: bspline(
        [
            (-w, 0.22, z),
            (-w, 0.8, z),
            (-w * 0.93, h, z),
            (-w * 0.6, h + 0.06, z),
            (w * 0.6, h + 0.06, z),
            (w * 0.93, h, z),
            (w, 0.8, z),
            (w, 0.22, z),
        ],
        22,
    )
    car.add('interior', 'metal', tube(hoop(-0.42, 0.62, 1.24), 0.020, 7))
    for s in (1, -1):
        car.add(
            'interior',
            'metal',
            tube([(s * 0.52, 1.28, -0.42), (s * 0.52, 0.50, -1.25)], 0.018, 7),
            tube([(s * 0.52, 1.29, -0.42), (s * 0.50, 1.31, 0.10), (s * 0.60, 0.94, 0.66)], 0.018, 7),
        )
    car.add('interior', 'metal', tube([(0.56, 1.22, -0.43), (-0.60, 0.42, -0.43)], 0.018, 7))
    car.add('interior', 'dash', block((1.20, 0.03, 0.70), 0.01, (0, 0.46, -1.35), 1, cuts=(6, 1, 3)))
    c = (0.02, 0.50, 1.34)
    engine(car, c, 'hatch', {'half': 0.62, 'front': 1.80, 'back': 1.02, 'top': 0.83, 'front_top': m.under_bonnet(1.80)})
    finish_info(m, d, 'Rally hatch', 1180, 0.48, c, (0.60, 0.46, 0.60), (0.64, 0.66, 1.86), (0.69, 0.78, -1.80), [(0.44, 0.275, -1.96)])
    return m


def pickup():
    m = Maker('pickup')
    car, P = m.car, m.poly
    grille = P([(0, 0.785), (0, 1.000), (0.47, 1.000), (0.47, 0.785)], 0.016)
    lamp = P([(0.50, 0.790), (0.50, 0.998), (0.76, 1.000), (0.76, 0.792)], 0.014)
    amber = P([(0.772, 0.795), (0.772, 1.000), (0.875, 1.008), (0.890, 0.810)], 0.012)
    slot = P([(0, 0.485), (0, 0.575), (0.46, 0.575), (0.50, 0.485)], 0.012)
    tl = P([(0.715, 0.800), (0.715, 1.115), (0.845, 1.115), (0.880, 1.09), (0.880, 0.815)], 0.012, rear=True)
    lid = P([(0, None), (0.695, None), (0.695, 0.790), (0, 0.790)], 0.0, rear=True)
    split = m.cut([(-0.685, 1.17), (-0.685, 0.44)])
    gap = LineString(split).buffer(0.010, cap_style='flat')
    d = {
        'arch': (0.455, 0.455),
        'cuts': [[(0.80, 1.15), (0.825, 0.92), (0.82, 0.66), (0.80, 0.48)], [(-0.50, 1.18), (-0.505, 0.80), (-0.50, 0.48)]],
        'sill': 0.525,
        'bumper_f': P([(0, 0), (0, 0.770), (0.92, 0.770), (1.18, 0.770), (1.18, 0)]),
        'bumper_mat': 'black',
        'bumper_r': P([(0, 0), (0, 0.690), (0.90, 0.690), (0.92, 0), (0.5, 0)], rear=True),
        'holes_f': unary_union([slot.buffer(1e-4), grille.buffer(1e-4), lamp, amber]),
        'holes_r': tl,
        'lid': lid,
        'cutouts': gap,
        'flap': m.zpoly([(-0.90, 0.92), (-0.90, 1.04), (-1.04, 1.04), (-1.04, 0.92)], 0.02),
        'floor_y': 0.44,
        'well': 0.50,
        'cabin': (0.84, -0.58),
        'half': 0.70,
        'bay_front': 2.20,
        'bay_half': 0.70,
        'firewall': 0.98,
        'tank': (0.36, 0.46, -0.55),
        'shaft': True,
        'live_axle': True,
        'belt_end': m.cut([(-0.60, 1.18), (-0.60, 0.9)])[0, 0],
        'boot_hinge': [0, 0.80, -2.62],
        'boot_latch': [0, 1.17, -2.62],
        'driver': [-0.38, 0.86, 0.02],
        'exhaust': {
            'pipes': [
                [
                    (0.12, 0.60, 1.40),
                    (0.20, 0.43, 0.95),
                    (0.20, 0.41, 0.0),
                    (0.22, 0.42, -0.95),
                    (0.42, 0.56, -1.30),
                    (0.46, 0.60, -1.60),
                    (0.52, 0.50, -2.1),
                    (0.56, 0.47, -2.45),
                ]
            ],
            'boxes': [((0.20, 0.42, -0.25), (0.24, 0.13, 0.52))],
            'tips': [(0.56, 0.468, -2.60)],
            'tip': 0.034,
        },
    }
    m.base(d)
    m.bed(d, lid)
    wind, rear = screens(m, side=0.045, rear_low=0.10, rear_side=0.10)
    win = m.gpoly([(0.745, 1.200), (0.275, 1.615), (0.18, 1.650), (-0.42, 1.652), (-0.455, 1.205)], 0.020)
    fr = m.gpoly([(0.850, 1.165), (0.325, 1.632), (0.22, 1.684), (-0.475, 1.688), (-0.50, 1.180)], 0.006)
    m.glasshouse(wind, rear, [('glass_f{}', 'door_f{}', win)], frames=[('door_f{}', fr.difference(win))])
    # Nose.
    m.opening('body', m.LF, m.nose(grille), 0.07)
    m.slats('body', m.LF, m.nose(grille), [0.835, 0.893, 0.951], 0.034, 0.012, 0.004, 'paint')
    m.weave('body', m.LF, m.nose(grille), 0.045, 0.030)
    m.seal('body', m.LF, m.nose(grille), 0.024, 0.010, 'black', both=False)
    m.lamp_unit(lamp, 'pickup')
    car.both('light_f{}', 'lamp_amber', panel(m.L, amber, gap=0.004, fold=0.012))
    m.jamb(m.L, resample(amber.exterior.coords, 0.06), 0.03, 0.013)
    m.opening('bumper_f', m.LF, m.nose(slot), 0.05)
    # Tail.
    cy = lambda y0, y1: P([(0.6, y0), (0.6, y1), (1.0, y1), (1.0, y0)], rear=True)
    m.tail_unit(tl, 'pickup', [('lamp_red', cy(0.965, 1.13)), ('lamp_amber', cy(0.885, 0.962)), ('lamp_red', cy(0.78, 0.882))])
    m.plate('bumper_r', m.LR, m.LR.sy([(0, 0.625)])[0], 0.40, 0.10)
    m.plate('bumper_f', m.LF, m.LF.sy([(0, 0.670)])[0], 0.42, 0.11)
    car.add('boot', 'black', set_on(block((0.20, 0.055, 0.014), 0.005), m.LR, m.LR.sy([(0, 1.06)])[0], (0, 0, 0.004)))
    m.handle('door_f{}', -0.38, 1.045, 0.18, 'black', 'flap')
    m.mirror(0.70, 1.185, (0.19, 0.20, 0.10), 0.095, 'black')
    for z in (m.zf, m.zr):
        m.wide_arch(z, 0.455, 0.060, 0.022, 'black')
    # Side steps.
    for s in (1, -1):
        car.add(
            'under',
            'black',
            tube([(s * 0.80, 0.46, 0.86), (s * 0.90, 0.415, 0.74), (s * 0.90, 0.415, -0.76), (s * 0.80, 0.46, -0.88)], 0.032, 8),
        )
        for z in (0.55, -0.55):
            car.add('under', 'black', tube([(s * 0.90, 0.415, z), (s * 0.62, 0.45, z)], 0.016, 6))
    # Bull bar and roll bar.
    zb = 2.50
    U = bspline(
        [
            (-0.44, 0.52, 2.30),
            (-0.44, 0.55, zb - 0.02),
            (-0.44, 0.75, zb),
            (-0.43, 1.02, zb - 0.02),
            (-0.34, 1.09, zb - 0.02),
            (0.34, 1.09, zb - 0.02),
            (0.43, 1.02, zb - 0.02),
            (0.44, 0.75, zb),
            (0.44, 0.55, zb - 0.02),
            (0.44, 0.52, 2.30),
        ],
        34,
    )
    car.add('bullbar', 'black', tube(U, 0.030, 9))
    low = bspline(
        [
            (-0.80, 0.70, 2.20),
            (-0.80, 0.70, 2.36),
            (-0.60, 0.70, zb - 0.01),
            (-0.3, 0.70, zb),
            (0.3, 0.70, zb),
            (0.60, 0.70, zb - 0.01),
            (0.80, 0.70, 2.36),
            (0.80, 0.70, 2.20),
        ],
        26,
    )
    car.add('bullbar', 'black', tube(low, 0.026, 8), tube([(-0.44, 0.89, zb - 0.005), (0.44, 0.89, zb - 0.005)], 0.022, 8))
    for x in (0.24, -0.24):
        at = A([x, 0.80, zb + 0.03])
        car.add(
            'bullbar',
            'black',
            lathe([(-0.07, 0.0), (-0.066, 0.035), (-0.03, 0.074), (0.008, 0.080), (0.014, 0.078), (0.014, 0.072)], 16, 'z').move(at),
        )
        car.add(
            'bullbar', 'lamp_inner', lathe([(-0.035 * (1 - (k / 3) ** 2), 0.072 * k / 3) for k in range(4)], 16, 'z', inner=True).move(at)
        )
        car.add('bullbar', 'lamp_clear', lathe([(0.012, 0.0), (0.006, 0.072)], 16, 'z').move(at))
    zr = -0.86
    hoop = lambda z, w, h: bspline(
        [
            (-w, 1.16, z),
            (-w, 1.45, z),
            (-w * 0.95, h - 0.04, z),
            (-w * 0.75, h, z),
            (w * 0.75, h, z),
            (w * 0.95, h - 0.04, z),
            (w, 1.45, z),
            (w, 1.16, z),
        ],
        24,
    )
    car.add('rollbar', 'black', tube(hoop(zr, 0.76, 1.72), 0.034, 9), tube(hoop(zr - 0.20, 0.76, 1.70), 0.028, 8))
    for s in (1, -1):
        car.add(
            'rollbar',
            'black',
            tube([(s * 0.75, 1.52, zr - 0.20), (s * 0.78, 1.19, zr - 0.78)], 0.026, 8),
            block((0.10, 0.03, 1.0), 0.008, (s * 0.80, 1.195, zr - 0.38), 1, cuts=(1, 1, 5)),
        )
        car.add('rollbar', 'black', tube([(s * 0.40, 1.717, zr), (s * 0.40, 1.70, zr - 0.20)], 0.018, 6))
    wheel(car, m.R, m.ww, 'pickup', 54)
    m.under(d)
    dash(car, {'foot': m.foot, 'half': 0.68, 'dash_y': 1.180, 'dash_z': 0.62, 'floor': 0.46, 'driver': -0.38, 'depth': 0.40, 'tilt': 30})
    for x in (0.38, -0.38):
        car.add('interior', 'seat', seat((x, 0.80, 0.02), 0.52, False, 12, 0.58))
        belt(car, x * 1.68, 0.70, 1.46, -0.46)
    c = (0, 0.80, 1.52)
    engine(car, c, 'pickup', {'half': 0.62, 'front': 2.20, 'back': 1.02, 'top': 1.10, 'front_top': m.under_bonnet(2.20)})
    finish_info(m, d, 'Work pickup', 1980, 0.78, c, (0.64, 0.54, 0.70), (0.63, 0.90, 2.33), (0.80, 0.96, -2.60), [(0.56, 0.468, -2.61)])
    return m


BUILD = {'coupe': coupe, 'saloon': saloon, 'hatch': hatch, 'pickup': pickup}


def build(key):
    return BUILD[key]()
