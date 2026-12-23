"""Cuts the panels of a car out of its surfaces and puts in everything that all four share."""

import math

import numpy as np
from carkit import *  # noqa: F403
from carparts import *  # noqa: F403
from carparts import _up
from carshape import Shape
from shapely import affinity
from shapely.ops import unary_union
from specs import SPECS, wheels


def without(ring, drop):
    """A closed line with one stretch left out, as an open line."""
    keep = ~drop(ring)
    if keep.all():
        return ring
    start = next(i for i in range(len(ring)) if keep[i] and not keep[i - 1])
    ring, keep = np.roll(ring, -start, 0), np.roll(keep, -start)
    return ring[: int(np.argmin(keep))] if not keep.all() else ring


class Maker(Shape):
    def __init__(self, key):
        self.key = key
        super().__init__(SPECS[key]())
        self.car = Car(key)
        self.wheels = wheels(self.spec)
        self.all = box(0, 0, self.S, self.vtop())
        self.R, self.ww = self.spec['wheel']
        self.zf, self.zr = self.spec['wb'] / 2, -self.spec['wb'] / 2

    # ---- shapes on the lower body, in (s, v) ----

    def v(self, s, y):
        return self.L.sy([(s, y)])[0, 1] if y is not None else self.vtop()

    def poly(self, pts, r=0.0, n=8, rear=False):
        """A shape from (distance from the middle, height) points on the nose or the tail. Height None is the top edge."""
        P = []
        pts = [((self.S - s) if rear else s, y) for s, y in pts]
        for (s0, y0), (s1, y1) in zip(pts, pts[1:] + pts[:1]):
            if y0 is None and y1 is None:
                P.append((s0, self.vtop()))
                continue
            t0 = self.L.at([[s0, self.vtop()]])[0][0, 1]
            t1 = self.L.at([[s1, self.vtop()]])[0][0, 1]
            a, b = t0 if y0 is None else y0, t1 if y1 is None else y1
            for t in np.linspace(0, 1, n, endpoint=False):
                if t == 0 and y0 is None:
                    P.append((s0, self.vtop()))
                else:
                    P.append((s0 + (s1 - s0) * t, self.v(s0 + (s1 - s0) * t, a + (b - a) * t)))
        g = Polygon(P).buffer(0)
        if not r:
            return g
        # Round it together with its other half, so nothing pinches in the middle.
        for mid, keep in ((0.0, box(0, -9, 99, 9)), (self.S, box(-99, -9, self.S, 9))):
            if abs((g.bounds[0] if mid == 0 else g.bounds[2]) - mid) < 1e-6:
                g = unary_union([g, affinity.scale(g, -1, 1, origin=(mid, 0))]).buffer(1e-5)
                return rounded(g, r).intersection(keep)
        return rounded(g, r)

    def zpoly(self, pts, r=0.0, n=8):
        """A shape from (z, y) points in the side view."""
        q = A(pts, float)
        d = np.concatenate([q[i] + (q[(i + 1) % len(q)] - q[i]) * np.linspace(0, 1, n, endpoint=False)[:, None] for i in range(len(q))])
        g = Polygon(self.side(d)).buffer(0)
        return rounded(g, r) if r else g

    def gpoly(self, pts, r=0.0, n=10):
        q = A(pts, float)
        d = np.concatenate([q[i] + (q[(i + 1) % len(q)] - q[i]) * np.linspace(0, 1, n, endpoint=False)[:, None] for i in range(len(q))])
        g = Polygon(self.gside(d)).buffer(0)
        return rounded(g, r) if r else g

    def ahead(self, cut):
        return Polygon([(-9, 9), (cut[0, 0], 9), *cut, (cut[-1, 0], -9), (-9, -9)])

    def behind(self, cut):
        return Polygon([(cut[0, 0], 9), (99, 9), (99, -9), (cut[-1, 0], -9), *cut[::-1]])

    def above(self, y, s0=0.0, s1=None):
        s = np.linspace(s0, self.S if s1 is None else s1, 60)
        ys = y(s) if callable(y) else np.full(len(s), y)
        v = [self.v(a, b) for a, b in zip(s, ys)]
        return Polygon([*zip(s, v), (s[-1], 9), (s[0], 9)])

    def arch(self, z, r, y=None):
        """The wheel opening, open at the bottom."""
        y = self.R if y is None else y
        a = np.linspace(-0.35, math.pi + 0.35, 60)
        p = np.stack([z + r * np.cos(a), y + r * np.sin(a)], 1)
        ylow = 0.20 if self.key != 'pickup' else 0.45
        p = p[p[:, 1] > ylow]
        sv = self.side(p)
        return Polygon([(sv[0, 0], -9), *sv, (sv[-1, 0], -9)]).buffer(0)

    def nose(self, g):
        """A shape on the left half, joined with its mirror image over the middle, for the nose surface."""
        return unary_union([g, affinity.scale(g, -1, 1, origin=(0, 0))]).buffer(1e-6).buffer(-1e-6)

    def tail(self, g):
        g = affinity.translate(g, -self.S)
        return self.nose(g)

    # ---- metal ----

    bands = ('paint2', 'black')

    def sheet(self, node, mat, surf, shape, inner=None, inner_mat='black', both=False, regions=(), **k):
        put = self.car.both if both else self.car.add
        p = panel(surf, shape, regions=regions, **k)
        for q, m in zip(p, (mat, *self.bands)) if len(regions) else ((p, mat),):
            put(node, m, q)
        if inner:
            put(node, inner_mat, self.skin(surf, shape, inner))

    def sheet_zones(self, node, surf, shape, zones, **k):
        """Like `sheet`, for zones that come in left and right pairs."""
        p = panel(surf, shape, regions=zones, **k)
        for i, q in enumerate(p if len(zones) else [p]):
            self.car.add(node, 'paint' if i == 0 else self.bands[(i - 1) // 2], q)

    def foot(self, x):
        """Where the windscreen meets the body, this far from the middle."""
        k = self.G.s <= self.gA
        return float(np.interp(x, self.G.P[k, 0, 0], self.G.P[k, 0, 2]))

    def under_bonnet(self, z):
        return float(self.bonnet.at([[0.0, z - 0.06]])[0][0, 1]) - 0.045

    def skin(self, surf, shape, depth, edge=0.15, shy=0.012):
        q = shape.buffer(-shy)
        p = panel(surf, q, edge=edge, gap=0, bevel=0, fold=0, rows=False, lift=-depth)
        if p is not None:
            p.N, p.F = -p.N, p.F[:, ::-1]
        return p

    def jamb(self, surf, sv, width=0.05, depth=0.016, both=True, mat='black', node='body'):
        q = line_on(surf, sv, width, lift=-depth, step=0.12)
        (self.car.both if both else self.car.add)(node, mat, q)

    def seal(self, node, surf, shape, width=0.018, height=0.004, mat='black', both=True, lift=0.0):
        for g in polys(shape):
            ring = resample(g.exterior.coords, 0.085, tight=17)
            ring = np.concatenate([ring, ring[:1]])
            (self.car.both if both else self.car.add)(node, mat, line_on(surf, ring, width, height, lift=lift, step=0.085, closed=True))

    def opening(self, node, surf, shape, depth, mat='black', floor='engine_dark', both=False, direction=None, edge=0.09, shrink=1.0):
        """Walls and a dark back plate behind a hole."""
        put = self.car.both if both else self.car.add
        for g in polys(shape):
            w, low = pocket(surf, g.exterior.coords, depth, direction, start=0.004, shrink=shrink)
            put(node, mat, w)
            if floor:
                p, n = surf.at([g.representative_point().coords[0]])
                put(node, floor, fan(low, n[0]))

    def slats(self, node, surf, shape, ys, width=0.02, height=0.006, depth=0.02, mat='black', both=False, rear=False):
        put = self.car.both if both else self.car.add
        for g in polys(shape):
            for y in ys:
                s0, _, s1, _ = g.bounds
                s = np.linspace(s0, s1, 24)
                sv = surf.sy(np.stack([s, np.full(24, y)], 1))
                hit = LineString(sv).intersection(g.buffer(0.004))
                for ln in getattr(hit, 'geoms', [hit]):
                    if ln.length > 0.02 and ln.geom_type == 'LineString':
                        put(node, mat, line_on(surf, A(ln.coords), width, height, lift=-depth, step=0.13))

    def weave(self, node, surf, shape, pitch=0.035, depth=0.02, width=0.006, mat='black', both=False, ratio=0.6):
        """A diamond mesh."""
        put = self.car.both if both else self.car.add
        for g in polys(shape):
            x0, y0, x1, y1 = g.bounds
            h = y1 - y0
            for d in (1, -1):
                for c in np.arange(x0 - h / ratio, x1 + h / ratio, pitch):
                    a = (c, y0 if d > 0 else y1)
                    b = (c + h / ratio, y1 if d > 0 else y0)
                    hit = LineString([a, b]).intersection(g.buffer(0.004))
                    for ln in getattr(hit, 'geoms', [hit]):
                        if ln.geom_type == 'LineString' and ln.length > 0.01:
                            put(node, mat, line_on(surf, A(ln.coords), width, 0.0, lift=-depth - (0.003 if d > 0 else 0), step=0.2))

    # ---- shared build ----

    def base(self, d):
        """Everything the four have in common. `d` holds the shut lines and shapes of this one."""
        car, L, _G = self.car, self.L, self.G
        top = self.vtop()
        self.side_z = d.get('side_bands', [])
        self.arch_f, self.arch_r = self.arch(self.zf, d['arch'][0]), self.arch(self.zr, d['arch'][1])
        arches = unary_union([self.arch_f, self.arch_r])
        holes_f, holes_r = d.get('holes_f', Polygon()), d.get('holes_r', Polygon())

        # Doors.
        cuts = [self.cut(c) for c in d['cuts']]
        sill = self.above(d['sill'])
        door_all = Polygon()
        names = ['door_f{}', 'door_r{}'][: len(cuts) - 1]
        for i, nm in enumerate(names):
            g = (
                self.behind(cuts[i])
                .intersection(self.ahead(cuts[i + 1]))
                .intersection(sill)
                .intersection(self.all)
                .difference(arches.buffer(0.012 if i else 0))
            )
            g = max(polys(g), key=lambda q: q.area)
            # Round corners at the bottom, sharp ones at the window line.
            g = rounded(g, 0.035).union(g.intersection(box(0, top - 0.16, self.S, 9))).buffer(1e-5)
            door_all = door_all.union(g)
            self._door(nm, g)
            self.jamb(L, without(resample(g.exterior.coords, 0.08), lambda q: q[:, 1] > top - 0.02), 0.05, 0.018)
        # Bumpers.
        bf, br = d['bumper_f'], d['bumper_r']
        front = bf.intersection(self.all).difference(arches).difference(holes_f)
        self.sheet('bumper_f', d.get('bumper_mat', 'paint'), self.LF, self.nose(front), **d.get('bumper_k', {}))
        rear = br.intersection(self.all).difference(arches).difference(holes_r)
        self.sheet('bumper_r', d.get('bumper_mat', 'paint'), self.LR, self.tail(rear), **d.get('bumper_k', {}))
        # Boot, as far as it comes down the tail.
        lid = d.get('lid', Polygon())
        flap = d.get('flap', Polygon())
        rest = self.all.difference(unary_union([door_all, bf, br, arches, holes_f, holes_r, lid, flap, d.get('cutouts', Polygon())]))
        rest = MultiPolygon([q for q in polys(rest) if q.area > 0.002])
        # Nose and tail cross the middle, so the shell is made in two halves that meet under the doors.
        cut_s = self.s_at(0.0)
        for surf, part, away, at in (
            (self.LF, self.nose(rest.intersection(box(0, -1, cut_s, 9))), 1, cut_s),
            (self.LR, self.tail(rest.intersection(box(cut_s, -1, self.S, 9))), -1, self.S - cut_s),
        ):
            part = MultiPolygon([q for q in polys(part) if q.area > 0.002])
            zones = [
                affinity.scale(z if away > 0 else affinity.translate(z, -self.S), k, 1, origin=(0, 0)) for z in self.side_z for k in (1, -1)
            ]
            self.sheet_zones('body', surf, part, zones, open_=lambda q, at=at: np.abs(np.abs(q[:, 0]) - at) < 0.002)
            self.car.add('body', 'black', self.skin(surf, part, 0.028))
        if not flap.is_empty:
            self.sheet('body', 'paint', L, flap, both=False, fold=0.008)
            self.jamb(L, resample(flap.exterior.coords, 0.05), 0.03, 0.009, both=False)
        self.door_all = door_all
        for surf, g in ((self.LF, self.nose(front)), (self.LR, self.tail(rear))):
            self.jamb(surf, resample(max(polys(g), key=lambda q: q.area).exterior.coords, 0.10), 0.05, 0.018, both=False)

        # Bonnet and roof.
        bon = Polygon(self.bonnet_ring).buffer(0)
        bon = bon.difference(d.get('bonnet_holes', Polygon()))
        self.sheet(
            'bonnet',
            'paint',
            self.bonnet,
            bon,
            inner=0.022,
            lines=getattr(self.bonnet, 'lines', None),
            regions=self.top_bands(self.bonnet_ring) if self.side_z else (),
        )
        edge = np.concatenate([self.bonnet_ring, self.bonnet_ring[:1]])
        self.jamb(self.bonnet, edge, 0.045, 0.020, both=False)
        self.roof_panel(d)
        self.liners(d)
        self.cowl_panel(d)
        self.floor(d)
        # Seal along the doors' tops.
        ends = (
            [float(np.interp(-self.spec['green']['zA'], -self.top[:, 2], L.s)) + 0.01]
            + [c[0, 0] for c in cuts]
            + [d.get('belt_end', cuts[-1][0, 0])]
        )
        for a, b, node in zip(ends, ends[1:], ['body', *names, 'body']):
            if b - a > 0.03:
                path = np.stack([np.linspace(a + 0.002, b - 0.002, 24), np.full(24, top - 0.006)], 1)
                car.both(node, 'black', line_on(L, path, 0.020, 0.007, step=0.06))

    def _door(self, nm, g):
        self.sheet(nm, 'paint', self.L, g, both=True, regions=self.side_z)
        self.car.both(nm, 'dash', self.skin(self.L, g, 0.062, edge=0.13, shy=0.02))
        # Armrest, handle and speaker on the inside.
        x0, y0, x1, y1 = g.bounds
        c = [(x0 + x1) / 2, y0 + (y1 - y0) * 0.70]
        w = (x1 - x0) * 0.55
        q = line_on(self.L, np.stack([np.linspace(c[0] - w / 2, c[0] + w / 2, 6), np.full(6, c[1])], 1), 0.05, 0.0, lift=-0.095)
        q.N, q.F = -q.N, q.F[:, ::-1]
        self.car.both(nm, 'black', q)

    def roof_panel(self, d):
        ring = Polygon(self.roof_ring).buffer(0)
        self.sheet(
            'body',
            'paint',
            self.roof,
            ring,
            gap=0.003,
            fold=0.008,
            inner=0.022,
            inner_mat='seat',
            regions=self.top_bands(self.roof_ring) if self.side_z else (),
        )
        self.jamb(self.G, np.stack([self.G.s[::6], np.full(len(self.G.s[::6]), self.G.v[-1] - 0.002)], 1), 0.03, 0.007)

    def glasshouse(self, wind, rear, sides, frames=(), dark=(), wmat='black', rear_node='body'):
        """Windows cut out of the greenhouse. `sides` is [(glass node, body or door node, shape)], `frames` door frames."""
        car, G = self.car, self.G
        full = box(0, 0, G.s[-1], G.v[-1])
        holes = [wind, rear] + [s[2] for s in sides]
        # A door's frame goes right down to the door, or a strip of body would stay behind without it.
        down = []
        for node, shape in frames:
            foot = shape.intersection(box(-9, -1, 99, 0.05)).bounds
            down.append((node, unary_union([shape, box(foot[0], 0, foot[2], 0.03).difference(unary_union(holes))]).buffer(1e-5)))
        frames = down
        fr = unary_union([f[1] for f in frames]) if frames else Polygon()
        shell = full.difference(
            unary_union([h for h in holes if not h.is_empty] + [fr] + list(self.gcuts if hasattr(self, 'gcuts') else []))
        )
        front = MultiPolygon([q for q in polys(shell) if q.area > 0.0006])
        k = {'gap': 0.0, 'bevel': 0.0, 'fold': 0.012}
        # One half, mirrored. The middle of both screens has a seam at most, which the seals cover.
        car.both('body', 'paint', panel(G, front, open_=lambda q: (q[:, 0] < 0.004) | (q[:, 0] > G.s[-1] - 0.004), edge=0.056, **k))
        car.both('body', 'seat', self.skin(G, front, 0.022, edge=0.14, shy=0.004))
        for node, shape in frames:
            car.both(node, 'paint', panel(G, shape, gap=0.004, fold=0.012, edge=0.06))
            car.both(node, 'black', self.skin(G, shape, 0.03, edge=0.14, shy=0.004))
            self.jamb(
                G, without(resample(max(polys(shape), key=lambda q: q.area).exterior.coords, 0.07), lambda q: q[:, 1] < 0.06), 0.03, 0.014
            )
        for node, shape in dark:
            car.both(node, 'black', panel(G, shape, gap=0.002, fold=0.006, lift=0.0015))
        kg = {'gap': 0, 'bevel': 0, 'fold': 0, 'lift': -0.005, 'edge': 0.085, 'rows': False}
        car.add('glass_f', 'glass', panel(self.GF, self.nose(wind), **kg))
        self.seal('body', self.GF, self.nose(wind), 0.022, 0.0025, both=False)
        if not rear.is_empty:
            g = affinity.translate(rear, -G.s[-1])
            car.add('glass_r', 'glass', panel(self.GR, self.nose(g), **kg))
            self.seal(rear_node, self.GR, self.nose(g), 0.022, 0.0025, both=False)
        for node, owner, shape in sides:
            car.both(node, 'glass', panel(G, shape, **kg))
            self.seal(owner, G, shape, 0.017, 0.004, wmat)

    def liners(self, d):
        """Wheel wells with depth."""
        for z, r in ((self.zf, d['arch'][0]), (self.zr, d['arch'][1])):
            a = np.linspace(-0.30, math.pi + 0.30, 22)
            ylow = d['floor_y'] - 0.01
            edge = np.stack([z + r * np.cos(a), np.maximum(self.R + r * np.sin(a), ylow)], 1)
            p, n = self.L.at(self.side(edge))
            start = p - n * 0.013
            inx = d['well']
            rows = [start]
            for t in (0.12, 0.45, 1.0):
                q = start.copy()
                q[:, 0] = start[:, 0] + (inx - start[:, 0]) * t
                k = 1 + 0.05 * min(1, t * 6)
                q[:, 2] = z + (start[:, 2] - z) * k
                q[:, 1] = np.maximum(self.R + (start[:, 1] - self.R) * k, ylow)
                rows.append(q)
            P = np.stack(rows, 1)
            g = grid_piece(P, 1, 50)
            fn = np.cross(g.V[g.F[:, 1]] - g.V[g.F[:, 0]], g.V[g.F[:, 2]] - g.V[g.F[:, 0]])
            c = A([0, self.R, z])
            if (((g.V[g.F].mean(1) - c) * [0, 1, 1]) * fn).sum() > 0:
                g.F, g.N = g.F[:, ::-1], -g.N
            self.car.both('body', 'under', g)
            ring = rows[-1]
            self.car.both('body', 'under', fan(ring, (1, 0, 0)))

    def cowl_panel(self, d):
        """The black panel between bonnet and windscreen, with the wipers."""
        G = self.GF
        w = np.linspace(-1, 1, 23)
        cz = self.cowl
        half = cz[-1, 0]
        x = w * half
        back_y = np.interp(np.abs(x), cz[:, 0], cz[:, 1]) - 0.018
        back_z = np.interp(np.abs(x), cz[:, 0], cz[:, 2]) + 0.03
        sA = self.gA
        foot = G.at(
            np.stack([np.interp(np.abs(x), self.G.P[:, 0, 0][self.G.s <= sA], self.G.s[self.G.s <= sA]) * np.sign(x), np.zeros(23)], 1)
        )[0]
        P = []
        for i in range(23):
            a = A([x[i], back_y[i] - 0.03, back_z[i]])
            b = A([x[i], back_y[i], back_z[i] - 0.02])
            c = foot[i] + [0, 0.002, 0.004]
            P.append([a, b, b + (c - b) * 0.5 - [0, 0.012, 0], c])
        self.car.add('body', 'black', _up(grid_piece(A(P), 1, 40)))
        for k, (x0, x1, up) in enumerate(d.get('wipers', ((0.40, -0.12, 0.05), (-0.14, -0.62, 0.05)))):
            s0 = np.interp(abs(x0), self.G.P[:, 0, 0][self.G.s <= sA], self.G.s[self.G.s <= sA]) * np.sign(x0)
            s1 = np.interp(abs(x1), self.G.P[:, 0, 0][self.G.s <= sA], self.G.s[self.G.s <= sA]) * np.sign(x1)
            sv = np.stack([np.linspace(s0, s1, 9), 0.035 + up * np.linspace(0, 1, 9)], 1)
            p, n = G.at(sv)
            self.car.add('body', 'black', tube(p + n * 0.010, 0.0055, 5))
            base = G.at([[s0, 0.0]])[0][0] + [0, -0.004, 0.02]
            mid = p[5] + n[5] * 0.022
            self.car.add(
                'body',
                'black',
                tube(A([base, (base + mid) / 2 + [0, 0.012, 0.012], mid]), [0.008, 0.007, 0.0045], 6),
                lathe([(0, 0.014), (0.016, 0.012), (0.018, 0)], 10, 'y').move(base - [0, 0.008, 0]),
            )

    def floor(self, d):
        """Floor, firewall, bay walls and inner skins, so there is something behind every gap."""
        car = self.car
        y = d['floor_y']
        o = self.outline
        half = Polygon([(0, o[0, 1])] + [tuple(p) for p in o[::12]] + [(0, o[-1, 1])]).buffer(-0.10)
        flat = unary_union([half, affinity.scale(half, -1, 1, origin=(0, 0))]).buffer(0.002)
        for w in (self.zf, self.zr):
            for s in (1, -1):
                r = d['arch'][0] + 0.03
                flat = flat.difference(box(min(s * d['well'], s * 1.2), w - r, max(s * d['well'], s * 1.2), w + r))
        tail_z = self.zr - d['arch'][1] - 0.02
        end = flat.intersection(box(-2, -9, 2, tail_z))
        flat = max(polys(flat.intersection(box(-2, tail_z, 2, d['bay_front'] + 0.02))), key=lambda q: q.area)
        y_end = float(self.L.P[-1, 0, 1]) + 0.012
        car.add('body', 'under', extrude(max(polys(end), key=lambda q: q.area), 0.012, 0.003, axes=(0, 2, 1), at=(0, y_end, 0), step=0.16))
        car.add('body', 'under', extrude(flat, 0.02, 0.004, axes=(0, 2, 1), at=(0, y, 0), step=0.14))
        zc = self.cowl[-1, 2] - 0.02
        ytop = self.cowl[-1, 1] - 0.03
        zcab = d['cabin'][0]
        hw = d['half']
        car.add(
            'interior',
            'seat',
            block((hw * 2, 0.03, zcab - d['cabin'][1]), 0.01, (0, y + 0.035, (zcab + d['cabin'][1]) / 2), 1, cuts=(6, 1, 8)),
        )
        # Firewall: up from the floor, then back to the foot of the windscreen.
        zfw = d.get('firewall', zc)
        w = np.linspace(-hw - 0.04, hw + 0.04, 9)
        P = A(
            [
                [
                    (a, y, zcab),
                    (a, y + 0.22, zfw - 0.02),
                    (a, y + 0.30, zfw),
                    (a, ytop - 0.03, zfw),
                    (a, ytop - 0.012, zfw - 0.02 + (zc - zfw) * 0.5),
                ]
                for a in w
            ]
        )
        for side in (1, -1):
            g = grid_piece(P, side, 40)
            car.add('body', 'paint' if g.N[:, 2].mean() > 0 else 'black', g)
        # Bay walls with strut towers.
        nose = d['bay_front']
        bay = d['bay_half']
        np.linspace(0, 1, 5)
        zs = np.linspace(zfw, nose, 12)
        P = []
        for z in zs:
            t = np.interp(z, self.top[::-1][:, 2], self.top[::-1][:, 1])
            tx = np.interp(z, self.top[::-1][:, 2], self.top[::-1][:, 0])
            tower = math.exp(-(((z - self.zf + 0.02) / 0.17) ** 4))
            xin = min(bay, tx - 0.03) - 0.11 * tower
            row = [
                (xin + 0.02, y + 0.02),
                (xin + 0.01, y + 0.22),
                (xin, t - 0.16),
                (xin + 0.012, t - 0.075),
                (min(tx - 0.01, xin + 0.16), t - 0.045),
                (tx + 0.005, t - 0.024),
            ]
            P.append([(a, b, z) for a, b in row])
        g = grid_piece(A(P), 1, 40)
        if g.N[:, 0].mean() > 0:
            g.F, g.N = g.F[:, ::-1], -g.N
        car.both('body', 'paint', g)
        zz = self.zf - 0.02
        car.both(
            'body',
            'metal',
            lathe([(0, 0.062), (0.012, 0.060), (0.014, 0.022), (0.03, 0.020), (0.034, 0)], 16, 'y').move(
                (min(bay, 0.72) - 0.045, np.interp(zz, self.top[::-1][:, 2], self.top[::-1][:, 1]) - 0.055, zz)
            ),
        )
        # Slam panel behind the nose.
        np.interp(nose, self.top[::-1][:, 2], self.top[::-1][:, 1])
        xb = min(np.interp(nose, self.top[::-1][:, 2], self.top[::-1][:, 0]), bay) - 0.02
        car.add(
            'body',
            'black',
            block(
                (xb * 2, 0.05, 0.09),
                0.012,
                (0, 0, 0),
                1,
                cuts=(10, 1, 1),
                taper=lambda V: (
                    V + np.c_[V[:, 0] * 0, self.bonnet.at(np.c_[V[:, 0], np.full(len(V), nose)])[0][:, 1] - 0.070, np.full(len(V), nose)]
                ),
            ),
            block((xb * 1.7, 0.10, 0.06), 0.012, (0, y + 0.14, nose), 1, cuts=(8, 1, 1)),
        )
        # Wheel-side sills inside, and the rear bulkhead.
        car.both(
            'body',
            'black',
            block((0.10, 0.10, zcab - d['cabin'][1] + 0.1), 0.02, (hw + 0.02, y + 0.07, (zcab + d['cabin'][1]) / 2), 1, cuts=(1, 1, 6)),
        )

    def under(self, d):
        """Exhaust, axles, tank, arms."""
        car, y = self.car, d['floor_y']
        n = 'under'
        ex = d['exhaust']
        for i, path in enumerate(ex['pipes']):
            car.add(n, 'metal', tube(bspline(path, 18), ex.get('r', 0.028), 7))
        for b in ex['boxes']:
            car.add(n, 'metal', block(b[1], min(b[1][1], b[1][0]) * 0.42, b[0], 3))
        for t in ex['tips']:
            r = ex.get('tip', 0.042)
            L_ = 0.13
            car.add(
                n,
                'chrome',
                lathe([(0, r * 0.96), (L_ - 0.004, r), (L_, r - 0.003), (L_ - 0.004, r - 0.006)], 20, 'z')
                .turn(np.diag([1.0, 1, -1]))
                .move((t[0], t[1], t[2] + L_)),
            )
            car.add(
                n,
                'engine_dark',
                lathe([(0.02, r - 0.006), (L_ - 0.004, r - 0.006)], 20, 'z', inner=True)
                .turn(np.diag([1.0, 1, -1]))
                .move((t[0], t[1], t[2] + L_)),
                fan(
                    [
                        (t[0] + (r - 0.006) * math.cos(q), t[1] + (r - 0.006) * math.sin(q), t[2] + 0.06)
                        for q in np.linspace(0, 6.283, 14, endpoint=False)
                    ],
                    (0, 0, -1),
                ),
            )
        tr = self.spec['track']
        for z, t in ((self.zf, tr[0] / 2), (self.zr, tr[1] / 2)):
            inn = t - self.ww / 2 + 0.03
            if d.get('live_axle') and z < 0:
                car.add(n, 'under', tube([(-inn, self.R, z), (inn, self.R, z)], 0.045, 10), egg((0.30, 0.28, 0.32), (0, self.R, z), (8, 8)))
                for s in (1, -1):
                    P = [(s * 0.50, self.R + 0.10 - 0.07 * math.cos(q * 3), z + 0.62 * q) for q in np.linspace(-1, 1, 9)]
                    car.add(n, 'under', tube(P, 0.032, 4, squash=0.35, up=(0, 1, 0)))
            else:
                car.add(n, 'under', tube([(-inn, self.R - 0.02, z), (inn, self.R - 0.02, z)], 0.018, 7))
                for s in (1, -1):
                    for dz in (0.17, -0.13):
                        car.add(n, 'under', tube([(s * inn, self.R - 0.12, z), (s * (inn - 0.36), y + 0.02, z + dz)], [0.022, 0.028], 6))
                    car.add(
                        n,
                        'metal',
                        tube([(s * (inn - 0.02), self.R - 0.02, z), (s * (inn - 0.10), self.R + 0.30, z - 0.02)], [0.026, 0.024], 8),
                    )
                    c = [
                        (
                            s * (inn - 0.05) + 0.055 * math.cos(q) - s * 0.012 * q / 6,
                            self.R + 0.05 + q * 0.0125,
                            z - 0.01 + 0.055 * math.sin(q),
                        )
                        for q in np.linspace(0, 6.283 * 3.5, 24)
                    ]
                    car.add(n, 'caliper' if self.key in ('coupe', 'hatch') else 'under', tube(c, 0.0065, 3))
            car.add(n, 'under', block((0.62, 0.07, 0.16), 0.02, (0, y + 0.0, z + 0.03), 1))
            for s in (1, -1):
                car.add(
                    n,
                    'under',
                    lathe([(-0.05, 0.07), (0.02, 0.085), (0.03, 0.05), (0.03, 0)], 14)
                    .turn(np.diag([float(s), 1, 1]))
                    .move((s * (inn - 0.02), self.R, z)),
                )
        car.add(n, 'under', block((0.62, 0.16, 0.36), 0.05, d['tank'], 2))
        if d.get('shaft'):
            car.add(
                n,
                'under',
                tube([(0, y - 0.03, self.zf - 0.35), (0, self.R - 0.02 if d.get('live_axle') else y - 0.01, self.zr + 0.12)], 0.036, 9),
            )
        for i, (w, t) in enumerate(self.wheels.items()):
            caliper(car, 'brake_' + w, t, 1 if w.endswith('l') else -1, self.key in ('coupe', 'hatch'))

    # ---- lamps and details ----

    def bowl(self, at, r, depth, direction=(0, 0, 1), bulb=True, node='light_f{}', mat='lamp_inner'):
        """A round reflector with a bulb, facing `direction`."""
        n = 3
        prof = [(-depth * (1 - (k / n) ** 2), r * k / n) for k in range(0, n + 1)] + [(0.006, r * 1.04), (0.0, r * 1.10)]
        p = lathe(prof, 14, 'z')
        fn = np.cross(p.V[p.F[:, 1]] - p.V[p.F[:, 0]], p.V[p.F[:, 2]] - p.V[p.F[:, 0]])
        if fn[:, 2].sum() < 0:
            p.F, p.N = p.F[:, ::-1], -p.N
        z = unit(direction)
        x = unit(np.cross([0, 1, 0], z))
        M = np.stack([x, np.cross(z, x), z], 1)
        self.car.both(node, mat, p.turn(M).move(at))
        if bulb:
            self.car.both(
                node,
                'lamp_clear' if bulb == 'lens' else 'lamp_inner',
                egg((r * (1.25 if bulb == 'lens' else 0.42),) * 2 + (r * 0.7,), (0, 0, -depth * 0.35), (5, 4)).turn(M).move(at),
            )

    def lens(self, node, shape, mat='lamp_clear', lift=0.0, surf=None, both=True, **k):
        (self.car.both if both else self.car.add)(
            node, mat, panel(surf or self.L, shape, gap=0.004, bevel=0.002, fold=0.010, lift=lift, edge=0.05, **k)
        )

    def handle(self, node, z, y, w=0.17, mat='paint', style='bar'):
        sv = self.side([(z, y)])[0]
        self.car.both(node, 'black', set_on(egg((w * 0.72, 0.05, 0.012), n=(10, 4), power=3.5), self.L, sv, (0, 0, -0.002)))
        if style == 'bar':
            P = A([(-w / 2, 0, 0.004), (-w / 2 + 0.018, 0, 0.026), (0, 0, 0.032), (w / 2 - 0.018, 0, 0.026), (w / 2, 0, 0.004)])
            self.car.both(node, mat, set_on(tube(bspline(P, 11), 0.0115, 8, squash=1.15), self.L, sv))
        else:
            self.car.both(node, mat, set_on(block((w * 0.78, 0.030, 0.012), 0.005, seg=1), self.L, sv, (0, 0.004, 0.003)))
        self.car.both(node, 'chrome', set_on(lathe([(0, 0.010), (0.004, 0.009), (0.005, 0)], 12, 'z'), self.L, sv, (w * 0.72, 0, 0)))

    def mirror(self, z, y, size, out=0.10, mat='paint', stalk='black', tilt=0):
        sv = self.side([(z, y)])[0]
        p, _ = self.L.at([sv])
        base = p[0] + [-0.02, 0.01, 0]
        w, h, d = size
        c = base + A([out + w / 2, 0.055 + h * 0.4, -0.02])

        def shape(V):
            V = V.copy()
            front = np.clip(V[:, 2] / (d / 2), -1, 1)
            k = 1 - 0.30 * smooth((front + 0.2) / 1.2)
            V[:, 1] = V[:, 1] * k
            V[:, 0] = V[:, 0] * (1 - 0.16 * smooth((front + 0.2) / 1.2))
            V[:, 1] += V[:, 0] * 0.10
            V[:, 2] -= 0.10 * (V[:, 0] + w / 2)
            return V

        self.car.both('mirror_{}', mat, block((w, h, d), min(h, d) * 0.40, (0, 0, 0), 2, taper=shape, cuts=(2, 1, 1)).move(c))
        g = block(
            (w * 0.80, h * 0.72, 0.006),
            0.003,
            (0, 0, 0),
            1,
            taper=lambda V: np.c_[V[:, 0], V[:, 1] + V[:, 0] * 0.10, V[:, 2] - 0.10 * (V[:, 0] + w / 2) - d / 2 - 0.001],
        )
        self.car.both(
            'mirror_{}',
            'black',
            block(
                (w * 0.88, h * 0.82, 0.008),
                0.003,
                (0, 0, 0),
                1,
                taper=lambda V: np.c_[V[:, 0], V[:, 1] + V[:, 0] * 0.10, V[:, 2] - 0.10 * (V[:, 0] + w / 2) - d / 2 + 0.001],
            ).move(c),
        )
        self.car.both('mirror_{}', 'chrome', g.move(c))
        self.car.both(
            'mirror_{}',
            stalk,
            tube(A([base, base + [out * 0.6, 0.03, 0], c + [-w * 0.30, -h * 0.26, 0]]), [0.026, 0.019, 0.022], 8, squash=0.7),
            egg((0.03, 0.055, 0.11), base + [0.012, 0.0, 0], (6, 6), 3),
        )

    def plate(self, node, surf, sv, w=0.40, h=0.11, off=0.012):
        self.car.add(node, 'black', set_on(block((w + 0.02, h + 0.02, 0.008), 0.003, seg=1), surf, sv, (0, 0, off - 0.005)))
        self.car.add(node, 'plate', set_on(block((w, h, 0.008), 0.003, seg=1), surf, sv, (0, 0, off)))

    def lip(self, node, y, out, inn, t, s0, s1, mat='black', rear=False, step=0.08):
        """A flat blade that follows the outline low down: splitters, skirts."""
        s = np.linspace(s0, s1, max(4, int(abs(s1 - s0) / step)))
        S = self.LR if rear else self.LF
        o = S.at(np.stack([s, np.full(len(s), S.v[1])], 1))
        w = S.at(S.sy(np.stack([s, np.full(len(s), y + 0.03)], 1)))[0]
        n = unit(o[1] * [1, 0, 1])
        P = []
        for i in range(len(s)):
            e = w[i] * [1, 0, 1] + [0, y, 0]
            P.append(
                [
                    e - n[i] * inn,
                    e - n[i] * inn + [0, t, 0],
                    e + n[i] * (out - 0.004) + [0, t, 0],
                    e + n[i] * out + [0, t * 0.5, 0],
                    e + n[i] * (out - 0.004),
                    e - n[i] * inn,
                ]
            )
        g = grid_piece(A(P), 1, 40)
        self.car.add(node, mat, self.outwards(g, A(P)))
        for q, sg in ((P[0], -1), (P[-1], 1)):
            d = unit(A(P[-1]).mean(0) - A(P[-2]).mean(0)) if sg > 0 else unit(A(P[0]).mean(0) - A(P[1]).mean(0))
            self.car.add(node, mat, fan(A(q)[:-1], d))

    @staticmethod
    def outwards(g, P):
        c = P.mean(1)
        _, k = cKDTree(c).query(g.V[g.F].mean(1))
        fn = np.cross(g.V[g.F[:, 1]] - g.V[g.F[:, 0]], g.V[g.F[:, 2]] - g.V[g.F[:, 0]])
        if ((g.V[g.F].mean(1) - c[k]) * fn).sum() < 0:
            g.F, g.N = g.F[:, ::-1], -g.N
        return g


def weld(piece, tol=0.004, angle=50):
    """Evens out the normals where two sheets meet without a gap."""
    tree = cKDTree(piece.V)
    c = math.cos(math.radians(angle))
    N = piece.N.copy()
    for a, b in tree.query_pairs(tol):
        if piece.N[a] @ piece.N[b] > c:
            N[a] += piece.N[b]
            N[b] += piece.N[a]
    piece.N = unit(N)
    return piece


def lamp_unit(self, lamp, style):
    """A headlight: clear cover, dark housing, and what shines inside."""
    car, L = self.car, self.L
    node = 'light_f{}'
    self.lens(node, lamp, 'lamp_clear')
    deep = {'coupe': 0.07, 'hatch': 0.075}.get(style, 0.05)
    w, low = pocket(L, lamp.exterior.coords, deep, None, start=0.006, shrink=0.94)
    car.both(node, 'black', w)
    p, n = L.at([lamp.representative_point().coords[0]])
    car.both(node, 'black', fan(low, n[0]))
    if style == 'coupe':
        for s, y, r in ((0.56, 0.603, 0.026), (0.70, 0.611, 0.026), (0.84, 0.626, 0.023)):
            sv = self.L.sy([(s, y)])
            q, nn = L.at(sv)
            self.bowl(q[0] - nn[0] * 0.030 - [0, 0, 0.004], r, 0.03, unit(nn[0] * 0.5 + A([0, -0.1, 0.9])), 'lens')
        s = np.linspace(0.47, 1.09, 14)
        ylow = np.interp(s, [0.455, 0.80, 1.07, 1.13], [0.570, 0.578, 0.628, 0.676]) + 0.009
        path, nn = L.at(L.sy(np.stack([s, ylow], 1)))
        car.both(node, 'lamp_inner', tube(path - nn * 0.012, 0.0055, 6))
    elif style in ('saloon', 'pickup'):
        # A square reflector with a bulb in the middle.
        x0, y0, x1, y1 = lamp.bounds
        P = []
        for u in np.linspace(0.05, 0.95, 9):
            row = []
            for w_ in np.linspace(0.06, 0.94, 7):
                q, nn = L.at([(x0 + (x1 - x0) * u, y0 + (y1 - y0) * w_)])
                r = min(1, math.hypot((u - 0.5) * 1.7, (w_ - 0.5) * 1.5))
                row.append(q[0] - nn[0] * (0.010 + 0.040 * (1 - r * r)))
            P.append(row)
        g = grid_piece(A(P), 1, 60)
        if (g.N @ n[0]).mean() < 0:
            g.F, g.N = g.F[:, ::-1], -g.N
        car.both(node, 'lamp_inner', g)
        q, nn = L.at([((x0 + x1) / 2, (y0 + y1) / 2)])
        car.both(node, 'chrome', egg((0.034, 0.034, 0.05), q[0] - nn[0] * 0.034, (5, 5)))
        # Ribs in the glass.
        for u in np.linspace(0.12, 0.88, 7):
            sv = np.stack([np.full(3, x0 + (x1 - x0) * u), np.linspace(y0 + 0.012, y1 - 0.012, 3)], 1)
            car.both(node, 'lamp_clear', line_on(L, sv, 0.012, 0.0, lift=-0.005, step=0.2))
    elif style == 'hatch':
        for s, y, r in ((0.575, 0.655, 0.056), (0.735, 0.668, 0.050)):
            q, nn = L.at(L.sy([(s, y)]))
            self.bowl(q[0] - nn[0] * 0.026, r, 0.045, unit(nn[0] * 0.4 + A([0, 0, 0.8])), 'lens')
        q, nn = L.at(L.sy([(0.875, 0.695)]))
        self.bowl(q[0] - nn[0] * 0.022, 0.028, 0.02, unit(nn[0]), True, mat='lamp_amber')
    return low


def tail_unit(self, shape, style, parts=None):
    """A tail light in coloured pieces with a dark tray behind."""
    node = 'light_r{}'
    x0, _, x1, _ = shape.bounds
    if style == 'coupe':
        # A smoked housing with two red bars and a small amber one.
        self.lens(node, shape, 'black', lift=-0.004)
        mid = lambda g, n=18: A(
            [
                (q, np.mean(LineString([(q, -1), (q, 2)]).intersection(g).xy[1]))
                for q in np.linspace(g.bounds[0] + 0.012, g.bounds[2] - 0.012, n)
            ]
        )
        core = max(polys(shape.buffer(-0.010)), key=lambda q: q.area)
        c = mid(core)
        for dv, w_, mat in ((0.016, 0.022, 'lamp_red'), (-0.017, 0.022, 'lamp_red')):
            line = c + [0, dv]
            line = line[shapely.contains_xy(shape.buffer(-0.012), line[:, 0], line[:, 1])]
            if len(line) > 2:
                self.car.both(node, mat, line_on(self.L, line, w_, 0.007, lift=-0.003, step=0.045))
    else:
        for mat, part in parts:
            self.lens(node, part.intersection(shape), mat, lift=0.001)
    self.jamb(self.L, resample(max(polys(shape), key=lambda q: q.area).exterior.coords, 0.06), 0.03, 0.012)


def skirt(self, s0, s1, y, out, h=0.055, mat=None):
    """A sill blade between the wheels."""
    s = np.linspace(s0, s1, 22)
    w = self.L.at(self.L.sy(np.stack([s, np.full(22, y + 0.05)], 1)))[0]
    P = []
    for i in range(22):
        t = i / 21
        k = min(1, min(t, 1 - t) / 0.08 + 0.15)
        x, z = w[i, 0], w[i, 2]
        P.append(
            [
                (x - 0.10, y, z),
                (x - 0.03, y + h, z),
                (x + out * k * 0.6, y + h - 0.012, z),
                (x + out * k, y + h * 0.4, z),
                (x + out * k - 0.004, y, z),
                (x - 0.10, y, z),
            ]
        )
    g = grid_piece(A(P), 1, 40)
    return self.outwards(g, A(P))


Maker.lamp_unit, Maker.tail_unit, Maker.skirt = lamp_unit, tail_unit, skirt


def wide_arch(self, z, r, width, out, mat='black'):
    """A flare bolted on round a wheel opening."""
    a = np.linspace(-0.20, math.pi + 0.20, 34)
    low = 0.20 if self.key != 'pickup' else 0.47
    P = []
    for q in a:
        c, sn = math.cos(q), math.sin(q)
        y0 = self.R + r * sn
        if y0 < low:
            continue
        k = smooth((y0 - low) / 0.10) * 0.5 + 0.5
        i, o = self.side([(z + (r - 0.004) * c, y0)])[0], self.side([(z + (r + width * k) * c, self.R + (r + width * k) * sn)])[0]
        (pi, po), (ni, no) = self.L.at([i, o])
        m_ = pi + (po - pi) * 0.35
        P.append([pi - ni * 0.03, pi + ni * out * k * 0.8, m_ + ni * out * k, po + no * 0.004, po - no * 0.006])
    g = grid_piece(A(P), 1, 36)
    n = self.L.at(self.side([(z, self.R + r + 0.02)]))[1][0]
    if (g.N @ n).mean() < 0:
        g.F, g.N = g.F[:, ::-1], -g.N
    self.car.both('body', mat, g)
    for i in range(3, len(P) - 3, 6):
        q = A(P[i])
        c = q[2] * 0.35 + q[3] * 0.65
        self.car.both('body', 'metal', lathe([(0, 0.007), (0.004, 0.006), (0.005, 0)], 6).move(c + [0.004, 0, 0]))


def side_bands(self):
    """The bands of colour along the sides, as shapes on the lower body. Made up for this car."""
    a = self.zpoly([(1.30, 0.84), (1.02, 0.84), (0.20, 0.30), (0.02, 0.20), (0.34, 0.20), (0.55, 0.30)])
    b = self.zpoly([(0.94, 0.845), (0.86, 0.845), (0.02, 0.30), (-0.16, 0.20), (-0.06, 0.20), (0.10, 0.30)])
    return [a, b]


def top_bands(self, ring):
    """And their run over the bonnet and roof."""
    z0, z1 = Polygon(ring).bounds[1] - 1, Polygon(ring).bounds[3] + 1
    return [box(-0.30, z0, -0.02, z1), box(0.02, z0, 0.075, z1)]


def wing(self):
    """The spoiler over the tailgate."""
    y, z = float(self.G.P[-1, -1, 1]), float(self.G.P[-1, -1, 2])
    P = []
    for x in np.linspace(-0.56, 0.56, 19):
        t = abs(x) / 0.56
        b = 0.030 * t**3
        c = 0.25 - 0.04 * t**2
        yy = y - 0.024 * t**2
        ring = [
            (z + 0.055, yy + 0.004),
            (z - 0.03, yy + 0.030),
            (z - c * 0.6, yy + 0.046 - b),
            (z - c, yy + 0.064 - b),
            (z - c - 0.006, yy + 0.056 - b),
            (z - c * 0.6, yy + 0.022 - b),
            (z - 0.06, yy - 0.006 - b * 0.4),
            (z + 0.02, yy - 0.014),
        ]
        P.append([(x, a, q) for q, a in ring + ring[:1]])
    g = grid_piece(A(P), 1, 40)
    self.car.add('spoiler', 'paint', self.outwards(g, A(P)))
    for q, s in ((P[0], -1), (P[-1], 1)):
        self.car.add('spoiler', 'paint', fan(A(q)[:-1], (s, 0, 0)))
        A(q)
        shape = Polygon(
            [
                (z + 0.02, y - 0.03),
                (z - 0.05, y + 0.02),
                (z - 0.215, y + 0.048),
                (z - 0.225, y + 0.012),
                (z - 0.14, y - 0.05),
                (z - 0.05, y - 0.05),
            ]
        )
        self.car.add('spoiler', 'black', extrude(shape, 0.012, 0.003, axes=(2, 1, 0), at=(s * 0.566, 0, 0)))
    self.car.add('spoiler', 'lamp_red', block((0.30, 0.012, 0.008), 0.003, (0, y + 0.047, z - 0.248), 1))


def bed(self, d, lid):
    """The load bed with walls, floor ribs, tubs over the wheels and a tailgate that has thickness."""
    car = self.car
    z0, z1 = -0.735, -2.575
    top = self.top
    y1 = 1.150
    yf = 0.790
    xw = 0.765
    # Floor with ribs.
    xs, zs = [], np.linspace(z0, z1, 8)
    n = 12
    for i in range(n):
        a = -xw + 2 * xw * i / n
        w = 2 * xw / n
        xs += [(a, 0), (a + w * 0.30, 0), (a + w * 0.42, 0.016), (a + w * 0.88, 0.016)]
    xs.append((xw, 0))
    P = A([[(x, yf + h, z) for z in zs] for x, h in xs])
    car.add('body', 'paint', _up(grid_piece(P, 1, 25)))
    rail_x = lambda z: float(np.interp(-z, -top[:, 2], top[:, 0]))
    ys = np.linspace(yf, y1, 6)
    P = A(
        [[(xw + 0.012 * (k / 5), y, z) for k, y in enumerate(ys)] + [(rail_x(z) - 0.004, y1 + 0.030, z)] for z in np.linspace(z0, z1, 18)]
    )
    g = grid_piece(P, 1, 40)
    if g.N[:, 0].mean() > 0:
        g.F, g.N = g.F[:, ::-1], -g.N
    car.both('body', 'paint', g)
    s = np.linspace(self.s_at(z0), self.s_at(z1 + 0.02), 24)
    car.both('body', 'black', line_on(self.L, np.stack([s, np.full(24, self.vtop() - 0.020)], 1), 0.062, 0.008, step=0.09))
    # Front wall, and the gap behind the cab.
    for z, side in ((z0, -1), (z0 + 0.035, 1)):
        P = A([[(x, y, z) for y in np.linspace(0.50, y1 + 0.02, 6)] for x in np.linspace(-0.80, 0.80, 9)])
        g = grid_piece(P, 1, 40)
        if g.N[:, 2].mean() * side < 0:
            g.F, g.N = g.F[:, ::-1], -g.N
        car.add('body', 'paint', g)
    car.add('body', 'paint', block((1.62, 0.030, 0.05), 0.008, (0, y1 + 0.022, z0 + 0.018), 1, cuts=(10, 1, 1)))
    P = A([[(x, y, -0.640) for y in np.linspace(0.46, 1.17, 6)] for x in np.linspace(-0.82, 0.82, 9)])
    g = grid_piece(P, 1, 40)
    if g.N[:, 2].mean() > 0:
        g.F, g.N = g.F[:, ::-1], -g.N
    car.add('body', 'paint', g)
    # Tubs.
    car.both('body', 'paint', block((0.25, 0.20, 0.86), 0.05, (0.655, yf + 0.08, self.zr), 2, cuts=(1, 1, 6)))
    # Tailgate.
    face = panel(self.LR, self.tail(lid))
    car.add('boot', 'paint', face)
    P = A([[(x, y, -2.572) for y in np.linspace(0.80, 1.165, 6)] for x in np.linspace(-0.685, 0.685, 18)])
    g = grid_piece(P, 1, 40)
    if g.N[:, 2].mean() < 0:
        g.F, g.N = g.F[:, ::-1], -g.N
    car.add('boot', 'paint', g)
    for x0 in (-0.44, 0, 0.44):
        car.add('boot', 'paint', block((0.36, 0.22, 0.012), 0.006, (x0, 0.98, -2.568), 1, cuts=(2, 1, 1)))
    car.add('boot', 'black', block((1.38, 0.022, 0.062), 0.008, (0, 1.178, -2.600), 1, cuts=(10, 1, 1)))
    car.both('body', 'paint', block((0.09, 0.40, 0.04), 0.01, (0.775, 0.97, -2.550), 1, cuts=(1, 4, 1)))


Maker.wide_arch, Maker.side_bands, Maker.top_bands, Maker.wing, Maker.bed = wide_arch, side_bands, top_bands, wing, bed
