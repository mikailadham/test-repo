"""Geometry tools for make-cars.py: lofted surfaces, panels cut out of them with real shut lines, small parts,
ambient occlusion and a GLB writer. Car space is glTF's: X is the car's left, Y is up, Z is forward, in metres.
"""

import json
import math
import struct

import numpy as np
import bpy  # noqa: F401  (brings mathutils along)
import shapely
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt
from scipy.interpolate import BSpline, PchipInterpolator, RBFInterpolator
from scipy.ndimage import gaussian_filter1d
from scipy.spatial import cKDTree
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import unary_union

A = np.asarray


def unit(v):
    v = A(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def bspline(points, n=400, degree=3):
    """A smooth curve pulled towards its control points. It starts and ends on the first and last."""
    p = A(points, float)
    k = min(degree, len(p) - 1)
    t = np.concatenate([np.zeros(k), np.linspace(0, 1, len(p) - k + 1), np.ones(k)])
    return BSpline(t, p, k)(np.linspace(0, 1, n))


def arc(p):
    return np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])


def even(p, n):
    """The same curve with points at even distances."""
    a = arc(p)
    t = np.linspace(0, a[-1], n)
    return np.stack([np.interp(t, a, p[:, i]) for i in range(p.shape[1])], 1)


def mix(a, b, t):
    return a + (b - a) * t


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


# ---- surfaces ------------------------------------------------------------------------------------


class Surf:
    """A dense grid P[s, v] of points, read as a smooth surface. `side` is 1 when ds x dv points outwards."""

    def __init__(self, s, v, P, side=1, rows=()):
        self.s, self.v, self.P, self.side, self.rows = A(s, float), A(v, float), A(P, float), side, list(rows)
        ds = np.gradient(self.P, self.s, axis=0)
        dv = np.gradient(self.P, self.v, axis=1)
        self.N = unit(np.cross(ds, dv)) * side

    def _w(self, sv):
        sv = A(sv, float).reshape(-1, 2)
        s = np.clip(sv[:, 0], self.s[0], self.s[-1])
        v = np.clip(sv[:, 1], self.v[0], self.v[-1])
        i = np.clip(np.searchsorted(self.s, s) - 1, 0, len(self.s) - 2)
        j = np.clip(np.searchsorted(self.v, v) - 1, 0, len(self.v) - 2)
        a = ((s - self.s[i]) / (self.s[i + 1] - self.s[i]))[:, None]
        b = ((v - self.v[j]) / (self.v[j + 1] - self.v[j]))[:, None]
        return i, j, a, b

    def _read(self, G, sv):
        i, j, a, b = self._w(sv)
        return (G[i, j] * (1 - a) + G[i + 1, j] * a) * (1 - b) + (G[i, j + 1] * (1 - a) + G[i + 1, j + 1] * a) * b

    def at(self, sv):
        return self._read(self.P, sv), unit(self._read(self.N, sv))

    def inv(self, pts, axes, where=None):
        """Where points of a side (z, y), front (x, y) or plan (x, z) view land on the surface."""
        pts = A(pts, float).reshape(-1, 2)
        Q = self.P[:, :, axes]
        ok = np.ones(Q.shape[:2], bool) if where is None else where(self)
        ii, jj = np.nonzero(ok)
        tree = cKDTree(Q[ii, jj])
        _, k = tree.query(pts)
        sv = np.stack([self.s[ii[k]], self.v[jj[k]]], 1)
        e = 1e-3
        for _ in range(6):
            p = self.at(sv)[0][:, axes]
            a = (self.at(sv + [e, 0])[0][:, axes] - self.at(sv - [e, 0])[0][:, axes]) / (2 * e)
            b = (self.at(sv + [0, e])[0][:, axes] - self.at(sv - [0, e])[0][:, axes]) / (2 * e)
            det = a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]
            det = np.where(np.abs(det) < 1e-6, 1e9, det)
            r = pts - p
            step = np.stack([(r[:, 0] * b[:, 1] - r[:, 1] * b[:, 0]) / det, (a[:, 0] * r[:, 1] - a[:, 1] * r[:, 0]) / det], 1)
            sv = sv + np.clip(step, -0.02, 0.02)
        return sv

    def sy(self, pts):
        """(distance along the outline, height) to (s, v)."""
        pts = A(pts, float).reshape(-1, 2)
        out = []
        for s, y in pts:
            ys = self._read(self.P, np.stack([np.full(len(self.v), s), self.v], 1))[:, 1]
            top = int(np.argmax(ys)) + 1
            out.append([s, np.interp(y, np.maximum.accumulate(ys[:top]), self.v[:top])])
        return A(out)

    def front(self):
        m = A([-1, 1, 1])
        return Surf(np.r_[-self.s[::-1][:-1], self.s], self.v, np.concatenate([self.P[::-1][:-1] * m, self.P]), self.side, self.rows)

    def rear(self):
        m, S = A([-1, 1, 1]), self.s[-1]
        return Surf(np.r_[self.s - S, (S - self.s)[::-1][1:]], self.v, np.concatenate([self.P, self.P[::-1][1:] * m]), self.side, self.rows)


def loft(Q, radius, bow, s, step=0.008):
    """A surface through control rows Q[s, k] with rounded corners between them and gently bowed faces."""
    Q, ns, K = A(Q, float), len(s), Q.shape[1]
    radius = np.broadcast_to(A(radius, float), (ns, K))
    bow = np.broadcast_to(A(bow, float), (ns, K - 1))
    d = np.diff(Q, axis=1)
    ln = np.linalg.norm(d, axis=2)
    u = d / np.maximum(ln, 1e-9)[:, :, None]
    cut0 = np.minimum(radius[:, :-1], ln * 0.46)
    cut1 = np.minimum(radius[:, 1:], ln * 0.46)
    cut0[:, 0], cut1[:, -1] = 0, 0
    a = Q[:, :-1] + u * cut0[:, :, None]
    b = Q[:, 1:] - u * cut1[:, :, None]
    cols, vs, v, rows = [], [], 0.0, []
    along = np.gradient(Q, s, axis=0)
    for k in range(K - 1):
        L = float(np.mean(np.linalg.norm(b[:, k] - a[:, k], axis=1)))
        n = max(3, int(L / step) + 1)
        t = np.linspace(0, 1, n)
        nrm = unit(np.cross(along[:, k] + along[:, k + 1], u[:, k]))
        seg = a[:, k, None] + (b[:, k] - a[:, k])[:, None] * t[None, :, None]
        seg = seg + nrm[:, None] * (np.sin(np.pi * t) ** 2)[None, :, None] * bow[:, k, None, None]
        cols.append(seg)
        vs.append(v + t * L)
        v += L
        if k < K - 2:
            c = Q[:, k + 1]
            float(np.mean(radius[:, k + 1]))
            L2 = float(np.mean(np.linalg.norm(c - b[:, k], axis=1) + np.linalg.norm(a[:, k + 1] - c, axis=1))) * 0.93
            m = max(5, int(L2 / 0.003) + 1)
            t = np.linspace(0, 1, m + 1)[1:-1]
            w0, w1, w2 = (1 - t) ** 2, 2 * t * (1 - t), t**2
            cols.append(b[:, k, None] * w0[None, :, None] + c[:, None] * w1[None, :, None] + a[:, k + 1, None] * w2[None, :, None])
            vs.append(v + t * L2)
            # Only a tight bend needs its own rows of points. The normals carry the soft ones.
            rows.append((v, v + L2) if L2 < 0.045 else (v + L2 / 2,) if L2 < 0.09 else ())
            v += L2
    return Surf(s, np.concatenate(vs), np.concatenate(cols, 1), 1, rows)


def cap(edge, inner, shape, nx=160, nz=200, pad=0.03, smooth_=1e-5):
    """A height field over the plan, through an edge curve, the points just inside it, and shape points."""
    pts = np.concatenate([p for p in (edge, inner, shape) if len(p)])
    pts = np.concatenate([pts, pts * [-1, 1, 1]])
    _, keep = np.unique(np.round(pts[:, [0, 2]], 3), axis=0, return_index=True)
    pts = pts[np.sort(keep)]
    f = RBFInterpolator(pts[:, [0, 2]], pts[:, 1], kernel='thin_plate_spline', smoothing=smooth_)
    x = np.linspace(pts[:, 0].min() - pad, pts[:, 0].max() + pad, nx)
    z = np.linspace(pts[:, 2].min() - pad, pts[:, 2].max() + pad, nz)
    X, Z = np.meshgrid(x, z, indexing='ij')
    Y = f(np.stack([X.ravel(), Z.ravel()], 1)).reshape(X.shape)
    return Surf(x, z, np.stack([X, Y, Z], 2), -1)


# ---- pieces: (V, N, F) ---------------------------------------------------------------------------


class Piece:
    def __init__(self, V, F, N=None, angle=38, D=None):
        self.V, self.F = A(V, float).reshape(-1, 3), A(F, int).reshape(-1, 3)
        self.N = None if N is None else A(N, float)
        if self.N is None:
            self.V, self.N, self.F = autosmooth(self.V, self.F, angle)
        self.D = np.ones(len(self.V)) if D is None else A(D, float)  # Extra shade, for the insides of shut lines.

    def move(self, t):
        self.V = self.V + A(t, float)
        return self

    def turn(self, M):
        M = A(M, float)
        self.V, self.N = self.V @ M.T, unit(self.N @ np.linalg.inv(M))
        if np.linalg.det(M) < 0:
            self.F = self.F[:, ::-1]
        return self

    def copy(self):
        return Piece(self.V.copy(), self.F.copy(), self.N.copy(), D=self.D.copy())

    def mirror(self):
        return self.copy().turn(np.diag([-1.0, 1, 1]))


def join(*pieces):
    V, N, F, D, o = [], [], [], [], 0
    for p in pieces:
        if p is None or not len(p.F):
            continue
        V.append(p.V), N.append(p.N), F.append(p.F + o), D.append(p.D)
        o += len(p.V)
    return Piece(np.concatenate(V), np.concatenate(F), np.concatenate(N), D=np.concatenate(D))


def only(p, faces):
    """Some of a piece's triangles, with just the points they use."""
    F = p.F[faces]
    use, back = np.unique(F, return_inverse=True)
    return Piece(p.V[use], back.reshape(-1, 3), p.N[use], D=p.D[use])


def rot(axis, deg):
    a, (x, y, z) = math.radians(deg), unit(axis)
    c, s, C = math.cos(a), math.sin(a), 1 - math.cos(a)
    return A(
        [
            [c + x * x * C, x * y * C - z * s, x * z * C + y * s],
            [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
            [z * x * C - y * s, z * y * C + x * s, c + z * z * C],
        ]
    )


def autosmooth(V, F, angle):
    """Smooth normals, split where faces meet at more than `angle` degrees."""
    e1, e2 = V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]
    fn = np.cross(e1, e2)
    area = np.linalg.norm(fn, axis=1)
    good = area > 1e-12
    F, fn, area = F[good], fn[good], area[good]
    un = fn / area[:, None]
    _, weld = np.unique(np.round(V, 6), axis=0, return_inverse=True)
    weld = weld.ravel()
    c_face = np.repeat(np.arange(len(F)), 3)
    c_vert = weld[F.ravel()]
    order = np.argsort(c_vert, kind='stable')
    cos = math.cos(math.radians(angle))
    N = np.zeros((len(c_face), 3))
    sv, starts = np.unique(c_vert[order], return_index=True)
    ends = np.r_[starts[1:], len(order)]
    for a, b in zip(starts, ends):
        cs = order[a:b]
        f = c_face[cs]
        near = un[f] @ un[f].T >= cos
        N[cs] = near @ fn[f]
    N = unit(N)
    key = np.concatenate([np.round(V[F.ravel()], 6), np.round(N, 2)], 1)
    _, idx, back = np.unique(key, axis=0, return_index=True, return_inverse=True)
    return V[F.ravel()][idx], N[idx], back.ravel().reshape(-1, 3)


def fix_winding(V, N, F):
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    bad = (fn * N[F].sum(1)).sum(1) < 0
    F = F.copy()
    F[bad] = F[bad][:, ::-1]
    return F


# ---- cutting panels out of a surface -------------------------------------------------------------


def polys(shape):
    if shape.is_empty:
        return []
    if isinstance(shape, Polygon):
        return [shape]
    return [g for g in shape.geoms if isinstance(g, Polygon) and g.area > 1e-5]


def rounded(poly, r):
    """Rounds the corners of a flat shape."""
    return poly.buffer(-r, quad_segs=6).buffer(2 * r, quad_segs=6).buffer(-r, quad_segs=6)


def resample(ring, step, corner=24, tight=24):
    """A closed line with even points that keeps its corners."""
    p = A(ring, float)
    if np.allclose(p[0], p[-1]):
        p = p[:-1]
    keep = np.linalg.norm(p - np.roll(p, 1, 0), axis=1) > 1e-6
    p = p[keep]
    a, b = unit(p - np.roll(p, 1, 0)), unit(np.roll(p, -1, 0) - p)
    turn = np.degrees(np.arccos(np.clip((a * b).sum(1), -1, 1)))
    c = np.nonzero(turn > corner)[0]
    if not len(c):
        c = A([0])
    out = []
    for i, k in enumerate(c):
        end = c[(i + 1) % len(c)]
        run = np.arange(k, end + 1) if end > k else np.r_[np.arange(k, len(p)), np.arange(0, end + 1)]
        q = p[run]
        # Points sit closer together where the line bends, so round corners stay round.
        ln = np.linalg.norm(np.diff(q, axis=0), axis=1)
        d = unit(np.diff(q, axis=0))
        bend = np.degrees(np.arccos(np.clip((d[1:] * d[:-1]).sum(1), -1, 1)))
        w = ln / step
        w[1:] += bend / 2 / tight
        w[:-1] += bend / 2 / tight
        a = np.concatenate([[0], np.cumsum(w)])
        t = np.linspace(0, a[-1], max(5 if len(c) == 1 else 3 if len(c) == 2 else 2, int(math.ceil(a[-1])) + 1))
        out.append(np.stack([np.interp(t, a, q[:, 0]), np.interp(t, a, q[:, 1])], 1)[:-1])
    return np.concatenate(out)


def inset(ring, d):
    """Moves a counter-clockwise ring inwards (to its left) by d."""
    a, b = unit(ring - np.roll(ring, 1, 0)), unit(np.roll(ring, -1, 0) - ring)
    na, nb = np.stack([-a[:, 1], a[:, 0]], 1), np.stack([-b[:, 1], b[:, 0]], 1)
    m = unit(na + nb)
    return ring + m * (np.minimum(1 / np.maximum((m * na).sum(1), 0.35), 2.2) * d)[:, None]


def panel(
    surf,
    shape,
    edge=0.050,
    gap=0.004,
    bevel=0.0018,
    fold=0.014,
    rows=True,
    open_=None,
    lift=0.0,
    back=0.0,
    extra=None,
    lines=None,
    regions=(),
):
    """Cuts `shape` (in the surface's own s, v) out as sheet metal: even triangles, half a shut line all round and
    an edge folded in. `open_` picks boundary points that join another panel, so they get no gap or fold.
    `lift` moves it along its normals, `back` adds an inner skin that far behind."""
    pieces = []
    for poly in polys(shape):
        if poly.area < 2e-4:
            continue
        mid = A(poly.representative_point().coords)
        e = 0.004
        ks = float(np.linalg.norm(surf.at(mid + [e, 0])[0] - surf.at(mid - [e, 0])[0])) / (2 * e)
        grid = _inside_grid(surf, poly)
        if len(grid):
            ks = float(np.median(np.linalg.norm(surf.at(grid + [e, 0])[0] - surf.at(grid - [e, 0])[0], axis=1))) / (2 * e)
            kv = float(np.median(np.linalg.norm(surf.at(grid + [0, e])[0] - surf.at(grid - [0, e])[0], axis=1))) / (2 * e)
        else:
            kv = float(np.linalg.norm(surf.at(mid + [0, e])[0] - surf.at(mid - [0, e])[0])) / (2 * e)
        k = A([max(ks, 0.05), max(kv, 0.05)])
        sp = shapely.geometry.polygon.orient(Polygon(A(poly.exterior.coords) * k, [A(h.coords) * k for h in poly.interiors]))
        rings = [resample(r.coords, edge * 1.25, tight=30) for r in (sp.exterior, *sp.interiors)]
        pieces += [_sheet(surf, sp, rings, k, edge, gap, bevel, fold, rows, open_, lift, extra, lines, regions)]
        if back:
            deep = _sheet(
                surf,
                sp,
                [resample(r, edge * 1.6) for r in rings],
                k,
                edge * 1.6,
                gap + 0.012,
                0,
                0,
                False,
                None,
                lift - back,
                None,
                None,
                (),
            )
            deep.N, deep.F = -deep.N, deep.F[:, ::-1]
            pieces.append(deep)
    if not pieces:
        return None
    out = join(*pieces)
    if len(regions):
        tag = np.concatenate([getattr(p, 'tag', np.zeros(len(p.F), int)) for p in pieces if len(p.F)])
        return [only(out, tag == i) if (tag == i).any() else None for i in range(len(regions) + 1)]
    return out


def _inside_grid(surf, poly):
    x0, y0, x1, y1 = poly.bounds
    X, Y = np.meshgrid(np.linspace(x0, x1, 14)[1:-1], np.linspace(y0, y1, 14)[1:-1])
    p = np.stack([X.ravel(), Y.ravel()], 1)
    return p[shapely.contains_xy(poly, p[:, 0], p[:, 1])]


def _sheet(surf, sp, rings, k, edge, gap, bevel, fold, rows, open_, lift, extra, lines_, regions):
    lines = []
    for r in rings:
        o = open_(r / k) if open_ else np.zeros(len(r), bool)
        g, b = np.where(o, 0, gap / 2), np.where(o, 0, bevel)
        lines.append((inset(r, g + b), inset(r, g), o))
    x0, y0, x1, y1 = sp.bounds
    # Rows of points: along every crease, and evenly in between.
    marks = []
    if rows:
        for group in surf.rows:
            for v in group:
                marks.append(v * k[1])
    if extra:
        marks += [v * k[1] for v in extra]
    marks = sorted(m for m in marks if y0 < m < y1)
    stops = [y0] + marks + [y1]
    ys = list(marks)
    for a, b in zip(stops[:-1], stops[1:]):
        n = int(round((b - a) / (edge * 0.9)))
        ys += list(np.linspace(a, b, n + 1)[1:-1]) if n > 1 else []
    pts, last, odd = [], -9, 0
    for y in sorted(ys):
        # Rows that are close together line up, so a crease stays clean.
        odd = 1 - odd if y - last > edge * 0.55 else odd
        last = y
        xs = np.arange(x0 + (edge / 2 if odd else 0), x1, edge)
        pts.append(np.stack([xs, np.full(len(xs), y)], 1))
    pts = np.concatenate(pts) if pts else np.zeros((0, 2))
    if lines_ is not None:
        # Lines pressed into the metal get their own points, on both edges of the step.
        own = []
        for ln, w in lines_:
            ln = even(A(ln) * k, max(2, int(arc(A(ln) * k)[-1] / edge) + 1))
            t = unit(np.gradient(ln, axis=0))
            side_ = np.stack([-t[:, 1], t[:, 0]], 1)
            own += [ln + side_ * q for q in (-w / 2, 0, w / 2)]
        own = np.concatenate(own)
        own = own[shapely.contains_xy(sp, own[:, 0], own[:, 1])]
        own = own[shapely.distance(shapely.points(own), sp.boundary) > edge * 0.35]
        if len(pts):
            pts = pts[cKDTree(own).query(pts)[0] > edge * 0.55]
        pts = np.concatenate([pts, own])
    flat = Polygon(lines[0][0], [l[0] for l in lines[1:]])
    if not flat.is_valid:
        flat = flat.buffer(0)
    if len(pts):
        inside = shapely.contains_xy(flat, pts[:, 0], pts[:, 1])
        pts = pts[inside]
        pts = pts[shapely.distance(shapely.points(pts), flat.boundary) > edge * 0.42]
    zones = [Polygon(A(q.exterior.coords) * k).buffer(0) for q in regions]
    marks_ = []
    for q in zones:
        cut = q.exterior.intersection(flat.buffer(edge * 0.02))
        for ln in getattr(cut, 'geoms', [cut]):
            if ln.geom_type == 'LineString' and ln.length > 1e-3:
                marks_.append(even(A(ln.coords), max(2, int(math.ceil(ln.length / edge)) + 1)))
    if marks_ and len(pts):
        pts = pts[shapely.distance(shapely.points(pts), unary_union([LineString(m) for m in marks_])) > edge * 0.4]
    P2 = [l[0] for l in lines] + [pts] + marks_
    offs = np.cumsum([0] + [len(p) for p in P2])
    edges = [(offs[i] + j, offs[i] + (j + 1) % len(l[0])) for i, l in enumerate(lines) for j in range(len(l[0]))]
    edges += [(offs[len(lines) + 1 + i] + j, offs[len(lines) + 1 + i] + j + 1) for i, m in enumerate(marks_) for j in range(len(m) - 1)]
    allp = np.concatenate(P2)
    vo, _, fo, orig, _, _ = delaunay_2d_cdt([Vector(p) for p in allp], edges, [], 0, 1e-7)
    vo = A([[v.x, v.y] for v in vo])
    F = A([f for f in fo if len(f) == 3], int)
    c = vo[F].mean(1)
    F = F[shapely.contains_xy(flat, c[:, 0], c[:, 1])]
    where = {}
    for i, o in enumerate(orig):
        for j in o:
            where[j] = i
    pos, nrm = surf.at(vo / k)
    pos = pos + nrm * lift
    V, N, Fs, D = [pos], [nrm], [F], [np.ones(len(pos))]
    mid = vo[F].mean(1)
    tag = [_zone(zones, mid)]
    o = len(pos)
    if fold or bevel:
        for i, (l2, l1, op) in enumerate(lines):
            n = len(l2)
            top = A([where[offs[i] + j] for j in range(n)])
            p1, n1 = surf.at(l1 / k)
            out = p1 - surf.at(inset(l1, 0.004) / k)[0]
            out = unit(out - n1 * (out * n1).sum(1, keepdims=True))
            p1 = p1 + n1 * lift
            rim = p1 - n1 * bevel
            low = p1 - n1 * fold
            V += [rim, rim, low]
            N += [unit(n1 + out), out, out]
            D += [np.full(n, 0.8), np.full(n, 0.35), np.full(n, 0.05)]
            j = np.arange(n)
            q = (j + 1) % n
            on = ~(op & op[q])
            j, q = j[on], q[on]
            for base in (0, 1):
                if base == 0:
                    a0, a1, b0, b1 = top[j], top[q], o + j, o + q
                else:
                    a0, a1, b0, b1 = o + n + j, o + n + q, o + 2 * n + j, o + 2 * n + q
                Fs += [np.stack([a0, b0, b1], 1), np.stack([a0, b1, a1], 1)]
                z = _zone(zones, (l2[j] + l2[q]) / 2)
                tag += [z, z]
            o += 3 * n
    V, N, F = np.concatenate(V), np.concatenate(N), np.concatenate(Fs)
    piece = Piece(V, fix_winding(V, N, F), N, D=np.concatenate(D))
    piece.tag = np.concatenate(tag)
    return piece


def _zone(zones, p):
    out = np.zeros(len(p), int)
    for i, q in enumerate(zones):
        out[shapely.contains_xy(q, p[:, 0], p[:, 1])] = i + 1
    return out


def line_on(surf, sv, width, height=0.0, lift=0.0, step=0.05, closed=False, thick=0.006):
    """A flat or raised strip that follows a line on a surface: seals, trims, jambs behind shut lines."""
    sv = A(sv, float)
    p0 = surf.at(sv)[0]
    n = max(2, int(math.ceil(arc(p0)[-1] / step)) + 1)
    a = arc(p0)
    t = np.linspace(0, a[-1], n)
    q = np.stack([np.interp(t, a, sv[:, i]) for i in range(2)], 1)
    P, N = surf.at(q)
    T = np.gradient(P, axis=0) if not closed else np.roll(P, -1, 0) - np.roll(P, 1, 0)
    if closed:
        T[0] = T[-1] = P[1] - P[-2]
    B = unit(np.cross(unit(T), N))
    w, h = width / 2, height
    prof = [(-w, lift - thick), (-w * 0.72, lift + h), (w * 0.72, lift + h), (w, lift - thick)] if h else [(-w, lift), (w, lift)]
    rows = [P + B * x + N * y for x, y in prof]
    m = len(rows)
    V = np.stack(rows, 1).reshape(-1, 3)
    F = []
    for i in range(n - 1):
        for j in range(m - 1):
            a0, b0 = i * m + j, (i + 1) * m + j
            F += [(a0, a0 + 1, b0 + 1), (a0, b0 + 1, b0)]
    F = A(F)
    if (np.cross(V[F[0][1]] - V[F[0][0]], V[F[0][2]] - V[F[0][0]]) @ (N[0] if not h else -B[0])) < 0:
        F = F[:, ::-1]
    return Piece(V, F, angle=30 if h else 60)


def pocket(surf, ring, depth, direction=None, start=0.0, shrink=1.0, step=0.05):
    """Walls going in from an opening. Returns the walls and the ring at the bottom."""
    p, n = surf.at(resample(ring, step))
    d = -n if direction is None else np.broadcast_to(unit(direction), p.shape)
    top = p - n * start
    low = top + d * depth
    mid = low.mean(0)
    low = mid + (low - mid) * shrink
    k = len(p)
    V = np.concatenate([top, low])
    i = np.arange(k)
    j = (i + 1) % k
    F = np.concatenate([np.stack([i, j, j + k], 1), np.stack([i, j + k, i + k], 1)])
    c = top.mean(0)
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    if ((c - V[F].mean(1)) * fn).sum() < 0:
        F = F[:, ::-1]
    return Piece(V, F), low


def fan(ring, up):
    """Fills a nearly flat ring, facing `up`."""
    ring = A(ring)
    c = ring.mean(0)
    n = unit(up)
    x = unit(ring[0] - c - n * ((ring[0] - c) @ n))
    y = np.cross(n, x)
    q = np.stack([(ring - c) @ x, (ring - c) @ y], 1)
    k = len(q)
    _, _, f, _, _, _ = delaunay_2d_cdt([Vector(p) for p in q], [(i, (i + 1) % k) for i in range(k)], [], 1, 1e-7)
    F = A([t for t in f if len(t) == 3 and max(t) < k])
    fn = np.cross(ring[F[:, 1]] - ring[F[:, 0]], ring[F[:, 2]] - ring[F[:, 0]])
    F[(fn @ n) < 0] = F[(fn @ n) < 0][:, ::-1]
    return Piece(ring, F)


# ---- small parts ---------------------------------------------------------------------------------


def tube(path, r, sides=8, caps=True, closed=False, squash=1.0, up=(0, 1, 0)):
    """A round bar along a path. `r` can change along it."""
    P = A(path, float)
    n = len(P)
    r = np.broadcast_to(A(r, float), (n,))
    T = unit(np.roll(P, -1, 0) - np.roll(P, 1, 0)) if closed else unit(np.gradient(P, axis=0))
    ref = A(up, float)
    U = np.zeros_like(P)
    u = ref - T[0] * (ref @ T[0])
    if np.linalg.norm(u) < 1e-3:
        u = np.cross(T[0], [1, 0.3, 0])
    for i in range(n):
        u = unit(u - T[i] * (u @ T[i]))
        U[i] = u
    W = np.cross(T, U)
    a = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    V = (P[:, None] + (U[:, None] * np.cos(a)[None, :, None] * squash + W[:, None] * np.sin(a)[None, :, None]) * r[:, None, None]).reshape(
        -1, 3
    )
    F = []
    for i in range(n if closed else n - 1):
        for j in range(sides):
            a0, a1 = i * sides + j, i * sides + (j + 1) % sides
            b0, b1 = ((i + 1) % n) * sides + j, ((i + 1) % n) * sides + (j + 1) % sides
            F += [(a0, a1, b1), (a0, b1, b0)]
    if caps and not closed:
        V = np.concatenate([V, P[:1], P[-1:]])
        for j in range(sides):
            F += [(n * sides, (j + 1) % sides, j), (n * sides + 1, (n - 1) * sides + j, (n - 1) * sides + (j + 1) % sides)]
    F = A(F)
    return Piece(V, F if _outward(V, F, P) else F[:, ::-1], angle=62 if sides > 5 else 80)


def _outward(V, F, P):
    c = V[F].mean(1)
    _, k = cKDTree(P).query(c)
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    return ((c - P[k]) * fn).sum() > 0


def lathe(profile, sides=32, axis='x', angle=35, wobble=None, inner=False):
    """Spins a profile of (along, radius) points round an axis. `inner` shows the inside instead."""
    p = A(profile, float)
    a = np.linspace(0, 2 * np.pi, sides, endpoint=False)
    m = len(p)
    al, r = p[:, 0], p[:, 1]
    R = r[None] + (wobble(a[:, None], np.arange(m)[None]) if wobble else 0)
    c, s = np.cos(a)[:, None], np.sin(a)[:, None]
    X = np.stack([np.broadcast_to(al, (sides, m)), R * c, R * s], 2).reshape(-1, 3)
    F = []
    for i in range(sides):
        k = (i + 1) % sides
        for j in range(m - 1):
            a0, a1, b0, b1 = i * m + j, i * m + j + 1, k * m + j, k * m + j + 1
            if r[j] > 1e-6:
                F.append((a0, b0, a1))
            if r[j + 1] > 1e-6:
                F.append((a1, b0, b1))
    F = A(F)
    fn = np.cross(X[F[:, 1]] - X[F[:, 0]], X[F[:, 2]] - X[F[:, 0]])
    out = ((X[F].mean(1) - A([al.mean(), 0, 0])) * fn).sum() > 0
    piece = Piece(X, F if out != inner else F[:, ::-1], angle=angle)
    if axis == 'y':
        piece.turn(A([[0, 1, 0], [1, 0, 0], [0, 0, 1]]) @ np.diag([1, 1, 1]))
    if axis == 'z':
        piece.turn(A([[0, 0, 1], [0, 1, 0], [1, 0, 0]]))
    return piece


def block(size, r=0.01, at=(0, 0, 0), seg=1, taper=None, cuts=(1, 1, 1)):
    """A box with rounded edges. `taper(V)` can bend it before it moves into place."""
    h = A(size, float) / 2
    r = min(r, *(h * 0.98))
    axes = []
    for i in range(3):
        t = np.linspace(0, np.pi / 2, seg + 1)
        lo = -h[i] + r - r * np.cos(t)
        inner = np.linspace(-h[i] + r, h[i] - r, cuts[i] + 1)[1:-1]
        axes.append(np.concatenate([lo, inner, -lo[::-1]]))
    V, F, o = [], [], 0
    for ax in range(3):
        u, w = (ax + 1) % 3, (ax + 2) % 3
        gu, gw = axes[u], axes[w]
        for sgn in (-1, 1):
            U, W = np.meshgrid(gu, gw, indexing='ij')
            p = np.zeros(U.shape + (3,))
            p[..., u], p[..., w], p[..., ax] = U, W, sgn * h[ax]
            p = p.reshape(-1, 3)
            nu, nw = len(gu), len(gw)
            i = (np.arange(nu - 1)[:, None] * nw + np.arange(nw - 1)[None]).ravel()
            f = np.concatenate([np.stack([i, i + nw, i + nw + 1], 1), np.stack([i, i + nw + 1, i + 1], 1)])
            F.append((f if sgn > 0 else f[:, ::-1]) + o)
            V.append(p)
            o += len(p)
    V, F = np.concatenate(V), np.concatenate(F)
    # Pull the edges round.
    core = np.clip(V, -h + r, h - r)
    d = V - core
    # Points on the faces' borders sit on the box; push them to the rounded shape.
    ln = np.linalg.norm(d, axis=1, keepdims=True)
    V = np.where(ln > 1e-9, core + d / np.maximum(ln, 1e-9) * r, V)
    if taper is not None:
        V = taper(V)
    return Piece(V, F, angle=40).move(at)


def brick(size, at=(0, 0, 0)):
    """A plain box, for slats and ribs."""
    h = A(size, float) / 2
    V = A([[x, y, z] for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)]) * h
    F = [(0, 1, 3), (0, 3, 2), (4, 6, 7), (4, 7, 5), (0, 4, 5), (0, 5, 1), (2, 3, 7), (2, 7, 6), (0, 2, 6), (0, 6, 4), (1, 5, 7), (1, 7, 3)]
    return Piece(V, F, angle=20).move(at)


def extrude(shape, depth, bevel=0.003, axes=(0, 1, 2), at=(0, 0, 0), step=0.05, back=True):
    """A flat shape with thickness, for example a bracket or a letterless plate. Lies in axes[0], axes[1]."""
    out = []
    for poly in polys(shape):
        poly = shapely.geometry.polygon.orient(poly)
        rings = [resample(poly.exterior.coords, step)] + [resample(h.coords, step) for h in poly.interiors]
        inn = [inset(r, bevel) for r in rings]
        off = np.cumsum([0] + [len(r) for r in inn])
        allp = np.concatenate(inn)
        edges = [(off[i] + j, off[i] + (j + 1) % len(r)) for i, r in enumerate(inn) for j in range(len(r))]
        vo, _, fo, orig, _, _ = delaunay_2d_cdt([Vector(p) for p in allp], edges, [], 0, 1e-7)
        vo = A([[v.x, v.y] for v in vo])
        F = A([f for f in fo if len(f) == 3], int)
        c = vo[F].mean(1)
        pi = Polygon(inn[0], inn[1:])
        F = F[shapely.contains_xy(pi if pi.is_valid else pi.buffer(0), c[:, 0], c[:, 1])]
        a, b = vo[F[:, 1]] - vo[F[:, 0]], vo[F[:, 2]] - vo[F[:, 0]]
        fn = a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]
        F[fn < 0] = F[fn < 0][:, ::-1]
        h = depth / 2
        V = [np.c_[vo, np.full(len(vo), h)], np.c_[vo, np.full(len(vo), -h)]]
        Fs = [F, F[:, ::-1] + len(vo)] if back else [F]
        o = 2 * len(vo)
        for r, q in zip(rings, inn):
            n = len(r)
            lv = [np.c_[q, np.full(n, h)], np.c_[r, np.full(n, h - bevel)], np.c_[r, np.full(n, -h + bevel)], np.c_[q, np.full(n, -h)]]
            V += lv
            i = np.arange(n)
            j = (i + 1) % n
            for a in range(3 if back else 2):
                a0, b0 = o + a * n, o + (a + 1) * n
                Fs += [np.stack([a0 + i, b0 + i, b0 + j], 1), np.stack([a0 + i, b0 + j, a0 + j], 1)]
            o += 4 * n
        V, F = np.concatenate(V), np.concatenate(Fs)
        W = np.zeros_like(V)
        for i, ax in enumerate(axes):
            W[:, ax] = V[:, i]
        if np.linalg.det(np.eye(3)[list(axes)]) < 0:
            F = F[:, ::-1]
        out.append(Piece(W, F, angle=30).move(at))
    return join(*out)


def grid_piece(P, side=1, angle=40):
    """A plain sheet from a grid of points."""
    P = A(P, float)
    n, m = P.shape[:2]
    i = (np.arange(n - 1)[:, None] * m + np.arange(m - 1)[None]).ravel()
    F = np.concatenate([np.stack([i, i + m, i + m + 1], 1), np.stack([i, i + m + 1, i + 1], 1)])
    return Piece(P.reshape(-1, 3), F if side > 0 else F[:, ::-1], angle=angle)


def egg(size, at=(0, 0, 0), n=(10, 8), power=2.4):
    """A rounded lump, squarer than a ball as `power` goes up."""
    a = np.linspace(0, 2 * np.pi, n[0] * 2, endpoint=False)
    b = np.linspace(-np.pi / 2, np.pi / 2, n[1] + 1)
    f = lambda t: np.sign(t) * np.abs(t) ** (2 / power)
    V = np.stack(
        [
            f(np.cos(b))[:, None] * f(np.cos(a))[None],
            np.repeat(f(np.sin(b))[:, None], len(a), 1),
            f(np.cos(b))[:, None] * f(np.sin(a))[None],
        ],
        2,
    )
    m = len(a)
    F = []
    for i in range(len(b) - 1):
        for j in range(m):
            p, q = i * m + j, i * m + (j + 1) % m
            F += [(p, p + m, q + m), (p, q + m, q)]
    return Piece((V * A(size) / 2).reshape(-1, 3), A(F), angle=60).move(at)


# ---- the car as a set of named meshes ------------------------------------------------------------


class Car:
    def __init__(self, name):
        self.name, self.parts, self.info = name, {}, {'name': name}

    def add(self, node, mat, *pieces):
        for p in pieces:
            if p is not None and len(p.F):
                self.parts.setdefault(node, {}).setdefault(mat, []).append(p)

    def both(self, node, mat, *pieces):
        """The same part on the left and, mirrored, on the right. `{}` in the name takes l or r."""
        for p in pieces:
            self.add(node.replace('{}', 'l'), mat, p)
            self.add(node.replace('{}', 'r'), mat, p.mirror())

    def finish(self):
        self.mesh = {n: {m: join(*ps) for m, ps in mats.items()} for n, mats in self.parts.items()}
        return self

    def tris(self, node=None):
        return sum(len(p.F) for n, ms in self.mesh.items() if node in (None, n) for p in ms.values())

    def bake(self, wheels, rays=40, reach=0.55):
        """Ambient occlusion per point, with every panel and wheel in place."""
        see = ('glass', 'lamp_clear')
        V, F, o = [], [], 0

        def put(p, t=None, flip=False):
            nonlocal o
            v = p.V * [-1, 1, 1] if flip else p.V
            V.append(v if t is None else v + A(t))
            F.append(p.F + o)
            o += len(v)

        for n, ms in self.mesh.items():
            for m, p in ms.items():
                if m in see:
                    continue
                if n == 'wheel':
                    for w, t in wheels.items():
                        put(p, t, w.endswith('r'))
                else:
                    put(p)
        body = BVHTree.FromPolygons(np.concatenate(V).tolist(), np.concatenate(F).tolist())
        V, F, o = [], [], 0
        for m, p in self.mesh['wheel'].items():
            put(p)
        wheel = BVHTree.FromPolygons(np.concatenate(V).tolist(), np.concatenate(F).tolist())
        rng = np.random.default_rng(3)
        g = (np.arange(rays) + 0.5) / rays
        ph = np.arange(rays) * 2.399963
        local = np.stack([np.sqrt(g) * np.cos(ph), np.sqrt(g) * np.sin(ph), np.sqrt(1 - g)], 1)
        for n, ms in self.mesh.items():
            tree = wheel if n == 'wheel' else body
            for m, p in ms.items():
                key = np.round(np.concatenate([p.V, p.N * 0.05], 1), 3)
                _, idx, back = np.unique(key, axis=0, return_index=True, return_inverse=True)
                ao = np.ones(len(idx))
                for a, i in enumerate(idx):
                    nn = p.N[i]
                    t = unit(np.cross(nn, [0.3, 1, 0.2] if abs(nn[1]) < 0.9 else [1, 0, 0.1]))
                    b = np.cross(nn, t)
                    c, s = math.cos(r := rng.random() * 6.283), math.sin(r)
                    t, b = t * c + b * s, b * c - t * s
                    start = Vector(p.V[i] + nn * (0.004 if n == 'wheel' else 0.013))
                    hit = 0.0
                    far = 0.14 if n == 'wheel' else reach
                    for d in local @ np.stack([t, b, nn]):
                        dist = tree.ray_cast(start, Vector(d), far)[3]
                        if dist is not None:
                            hit += 1 - (dist / far) ** 1.5 * 0.9
                    ao[a] = 1 - hit / rays
                p.C = np.round(np.clip(np.clip(ao, 0, 1) ** 0.8, 0.03, 1)[back.ravel()] * p.D * 40) / 40
        return self

    def save(self, path, order):
        write_glb(path, self.mesh, order)


def write_glb(path, mesh, order):
    bin_, views, acc, meshes, nodes, mats, names = bytearray(), [], [], [], [], [], {}

    def put(a, target, kind, ctype, norm=False, bounds=False):
        while len(bin_) % 4:
            bin_.append(0)
        views.append({'buffer': 0, 'byteOffset': len(bin_), 'byteLength': a.nbytes, 'target': target})
        bin_.extend(a.tobytes())
        d = {'bufferView': len(views) - 1, 'componentType': ctype, 'count': len(a) if kind != 'SCALAR' else a.size, 'type': kind}
        if norm:
            d['normalized'] = True
        if bounds:
            d['min'], d['max'] = a.min(0).tolist(), a.max(0).tolist()
        acc.append(d)
        return len(acc) - 1

    for n in sorted(mesh, key=lambda n: order.index(n) if n in order else 99):
        prims = []
        for m, p in mesh[n].items():
            if m not in names:
                names[m] = len(mats)
                col, metal, rough, extra = LOOK[m]
                mat = {
                    'name': m,
                    'pbrMetallicRoughness': {
                        'baseColorFactor': [*col, extra.get('alpha', 1)],
                        'metallicFactor': metal,
                        'roughnessFactor': rough,
                    },
                }
                if 'alpha' in extra:
                    mat['alphaMode'] = 'BLEND'
                if 'both' in extra:
                    mat['doubleSided'] = True
                mats.append(mat)
            c = np.repeat(p.C[:, None], 3, 1).astype('<f4') if hasattr(p, 'C') else np.ones((len(p.V), 3), '<f4')
            prims.append(
                {
                    'attributes': {
                        'POSITION': put(p.V.astype('<f4'), 34962, 'VEC3', 5126, bounds=True),
                        'NORMAL': put(unit(p.N).astype('<f4'), 34962, 'VEC3', 5126),
                        'COLOR_0': put(c, 34962, 'VEC3', 5126),
                    },
                    'indices': put(p.F.astype('<u4').ravel(), 34963, 'SCALAR', 5125),
                    'material': names[m],
                }
            )
        meshes.append({'name': n, 'primitives': prims})
        nodes.append({'name': n, 'mesh': len(meshes) - 1})
    while len(bin_) % 4:
        bin_.append(0)
    doc = {
        'asset': {'version': '2.0', 'generator': 'make-cars.py'},
        'scene': 0,
        'scenes': [{'nodes': list(range(len(nodes)))}],
        'nodes': nodes,
        'meshes': meshes,
        'materials': mats,
        'accessors': acc,
        'bufferViews': views,
        'buffers': [{'byteLength': len(bin_)}],
    }
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(bin_)))
        f.write(struct.pack('<II', len(js), 0x4E4F534A) + js)
        f.write(struct.pack('<II', len(bin_), 0x004E4942) + bytes(bin_))


# Plain looks, so the files also open well on their own. The page swaps in its own materials by name.
LOOK = {
    'paint': ((0.62, 0.09, 0.02), 0.0, 0.32, {}),
    'paint2': ((0.03, 0.12, 0.35), 0.0, 0.35, {}),
    'glass': ((0.03, 0.04, 0.04), 0.0, 0.04, {'alpha': 0.42, 'both': 1}),
    'black': ((0.018, 0.018, 0.019), 0.0, 0.55, {}),
    'chrome': ((0.78, 0.78, 0.78), 1.0, 0.12, {}),
    'rubber': ((0.022, 0.022, 0.023), 0.0, 0.88, {}),
    'rim': ((0.5, 0.51, 0.53), 0.9, 0.28, {}),
    'disc': ((0.42, 0.42, 0.43), 1.0, 0.35, {}),
    'caliper': ((0.5, 0.03, 0.02), 0.0, 0.4, {}),
    'lamp_clear': ((0.9, 0.93, 0.95), 0.0, 0.03, {'alpha': 0.22, 'both': 1}),
    'lamp_red': ((0.42, 0.006, 0.01), 0.0, 0.12, {}),
    'lamp_amber': ((0.7, 0.2, 0.01), 0.0, 0.15, {}),
    'lamp_inner': ((0.72, 0.73, 0.74), 0.9, 0.16, {}),
    'seat': ((0.045, 0.043, 0.042), 0.0, 0.8, {}),
    'dash': ((0.03, 0.03, 0.031), 0.0, 0.7, {}),
    'metal': ((0.5, 0.5, 0.5), 0.9, 0.42, {}),
    'engine_dark': ((0.06, 0.06, 0.065), 0.5, 0.55, {}),
    'under': ((0.035, 0.035, 0.036), 0.1, 0.8, {}),
    'plate': ((0.75, 0.75, 0.72), 0.0, 0.45, {}),
}
