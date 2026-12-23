"""The big surfaces of a car: a lower body wrapped round a plan outline, a greenhouse on top of it, and the bonnet,
roof and boot as caps in between. Everything else is cut out of these.
"""

import numpy as np
from carkit import *  # noqa: F403


class Shape:
    def __init__(self, spec):
        self.spec = spec
        self.lower()
        self.greenhouse()
        self.caps()

    # ---- lower body ----

    def lower(self):
        sp = self.spec
        o = bspline(sp['outline'], 3000)
        L = arc(o)[-1]
        n = int(L / 0.009)
        o = even(o, n)
        s = np.linspace(0, L, n)
        self.outline, self.S = o, L
        t = np.gradient(o, axis=0)
        nrm = unit(np.stack([-t[:, 1], t[:, 0]], 1))
        nrm[0], nrm[-1] = (0, 1), (0, -1)
        self._os = s
        st, D, Y, R = [], [], [], []
        for where, pts, *r in sp['sections']:
            st.append(self.s_at(where))
            D.append([p[0] for p in pts])
            Y.append([p[1] for p in pts])
            R.append(r[0] if r else sp['radii'])
        order = np.argsort(st)
        st, D, Y, R = A(st)[order], A(D)[order], A(Y)[order], A(R)[order]
        f = lambda M, sig: gaussian_filter1d(PchipInterpolator(st, M)(np.clip(s, st[0], st[-1])), sig, axis=0, mode='nearest')
        D, Y, R = f(D, 7), f(Y, 7), np.maximum(f(R, 7), 0)
        Q = np.zeros((n, D.shape[1], 3))
        Q[:, :, 0] = o[:, None, 0] + nrm[:, None, 0] * D
        Q[:, :, 2] = o[:, None, 1] + nrm[:, None, 1] * D
        Q[:, :, 1] = Y
        # Close to the middle the corners must not cross it.
        Q[:, :, 0] = np.maximum(Q[:, :, 0], 0)
        Q[0, :, 0] = Q[-1, :, 0] = 0
        S = loft(Q, R, sp.get('bow', 0.006), s)
        self.L = self.flares(S, nrm)
        self.LF, self.LR = self.L.front(), self.L.rear()
        self.top = self.L.P[:, -1]

    def flares(self, S, nrm):
        P = S.P.copy()
        for zw, R, amount, width, *more in self.spec['flares']:
            yw = self.spec['wheel'][0] if not more else more[0]
            r = np.hypot(P[:, :, 2] - zw, P[:, :, 1] - yw)
            t = np.clip((r - R) / width, 0, 1)
            a = amount * (1 - t) ** 2 * (1 + 2 * t)
            side = (np.abs(nrm[:, 0]) > 0.3)[:, None]
            up = smooth((self.spec['crest'](P[:, :, 2]) - P[:, :, 1]) / 0.09)
            a = a * side * up
            P[:, :, 0] += nrm[:, None, 0] * a
            P[:, :, 2] += nrm[:, None, 1] * a
        return Surf(S.s, S.v, P, S.side, S.rows)

    def s_at(self, where):
        """('f', x) and ('r', x) are places on the nose and tail, a number is a z on the side."""
        o, s = self.outline, self._os
        mid = int(np.argmax(o[:, 0]))
        if isinstance(where, tuple):
            part = slice(0, mid) if where[0] == 'f' else slice(mid, None)
            x, ss = o[part, 0], s[part]
            return float(np.interp(where[1], x, ss) if where[0] == 'f' else np.interp(-where[1], -x, ss))
        return float(np.interp(-where, -o[:, 1], s))

    def side(self, pts):
        """(z, y) in the side view to (s, v) on the lower body."""
        return self.L.inv(pts, [2, 1], lambda S: (np.abs(S.N[:, :, 0]) > 0.12) & (S.v[None, :] < S.v[-1] - 0.01))

    def vtop(self):
        return float(self.L.v[-1])

    def cut(self, zy):
        """A shut line down the side, from the top edge to the bottom one, as (s, v)."""
        zy = A(zy, float)
        zy = zy[np.argsort(-zy[:, 1])]
        sv = self.side(even(bspline(zy, 200), 40))
        zt = self.L.at(sv[:1])[0][0, 2]
        s_top = float(np.interp(-zt, -self.top[:, 2], self.L.s))
        return np.concatenate([[[s_top, self.vtop() + 0.01]], [[s_top, self.vtop() - 0.02]], sv, [[sv[-1, 0], -0.01]]])

    # ---- greenhouse ----

    def greenhouse(self):
        g = self.spec['green']
        top = self.top
        zA, zC = g['zA'], g['zC']
        k = np.nonzero((top[:, 2] <= zA) & (top[:, 2] >= zC) & (top[:, 0] > 0.3))[0]
        side_b = top[k]
        xA, yA = side_b[0, 0], side_b[0, 1]
        xC, yC = side_b[-1, 0], side_b[-1, 1]
        t = np.linspace(0, 1, 120)

        def across(centre, corner, sag, lift=2.0):
            (yc, zc), (xk, yk, zk) = centre, corner
            return np.stack([xk * t, yc + (yk - yc) * t**lift, zc + (zk - zc) * t**sag], 1)

        side_t = bspline(g['rail'], 400)
        b0 = across(g['ws_base'], (xA, yA, zA), g.get('ws_sag', 2.4))
        t0 = across(g['ws_top'], side_t[0], g.get('ws_sag_top', 2.6))
        b2 = across(g['rs_base'], (xC, yC, zC), g.get('rs_sag', 2.6))[::-1]
        if g.get('rear_on_body'):
            b2 = top[k[-1] :]
        t2 = across(g['rs_top'], side_t[-1], g.get('rs_sag_top', 2.6))[::-1]
        B, T, s, marks, at = [], [], [], [], 0.0
        for b, tt in ((b0, t0), (side_b, side_t), (b2, t2)):
            ln = (arc(b)[-1] + arc(tt)[-1]) / 2
            n = int(ln / 0.009) + 2
            B.append(even(b, n)), T.append(even(tt, n)), s.append(at + np.linspace(0, ln, n))
            at += ln
            marks.append(at)
        self.gA, self.gC = marks[0], marks[1]
        s = np.concatenate([s[0], s[1][1:], s[2][1:]])
        B = np.concatenate([B[0], B[1][1:], B[2][1:]])
        T = np.concatenate([T[0], T[1][1:], T[2][1:]])

        def soften(P, sig):
            Q = np.concatenate([(P[::-1] * [-1, 1, 1])[:-1], P, (P[::-1] * [-1, 1, 1])[1:]])
            Q = gaussian_filter1d(Q, sig, axis=0)[len(P) - 1 : 2 * len(P) - 1]
            Q[0, 0] = Q[-1, 0] = 0
            return Q

        B2, T = soften(B, g.get('soft_b', 2.4)), soften(T, g.get('soft_t', 7.0))
        # Keep the foot of the side exactly on the body.
        w = smooth((np.minimum(s - self.gA, self.gC - s)) / 0.10)[:, None]
        B = B2 * (1 - w) + B * w
        tan = np.gradient(T, s, axis=0)
        inn = unit(np.stack([tan[:, 2], np.zeros(len(s)), -tan[:, 0]], 1))
        inn = np.where(((A([0, 0, (T[0, 2] + T[-1, 2]) / 2]) - T) * inn).sum(1, keepdims=True) < 0, -inn, inn)
        tb = np.gradient(B, s, axis=0)
        inb = unit(np.stack([tb[:, 2], np.zeros(len(s)), -tb[:, 0]], 1))
        inb = np.where((inb * inn).sum(1, keepdims=True) < 0, -inb, inb)
        # Turn the inner edge gently at the corners, or it would fold over itself there.
        full = np.concatenate([(inn[::-1] * [-1, 1, 1])[:-1], inn, (inn[::-1] * [-1, 1, 1])[1:]])
        inn = unit(gaussian_filter1d(full, 9, axis=0)[len(s) - 1 : 2 * len(s) - 1])
        inn[0] = inb[0] = (0, 0, -1)
        inn[-1] = inb[-1] = (0, 0, 1)
        reach = np.interp(
            s,
            [0, self.gA - 0.2, self.gA, self.gA + 0.25, self.gC - 0.25, self.gC, self.gC + 0.2, s[-1]],
            g.get('lip', [0.055, 0.055, 0.034, 0.075, 0.075, 0.034, 0.055, 0.055]),
        )
        reach = gaussian_filter1d(reach, 5)[:, None]
        rise = np.interp(
            s,
            [0, self.gA - 0.1, self.gA, self.gA + 0.25, self.gC - 0.25, self.gC, self.gC + 0.1, s[-1]],
            g.get('rise', [0.010, 0.008, 0.004, 0.022, 0.022, 0.003, 0.005, 0.006]),
        )[:, None]
        Q = np.stack([B, B + inb * g.get('foot', 0.012), T, T + inn * reach + A([0, 1, 0]) * rise], 1)
        Q[0, :, 0] = Q[-1, :, 0] = 0
        r = np.zeros((len(s), 4))
        r[:, 1] = g.get('knee', 0.014)
        r[:, 2] = np.interp(
            s, [0, self.gA, self.gA + 0.15, self.gC - 0.15, self.gC, s[-1]], g.get('edge_r', [0.03, 0.05, 0.06, 0.06, 0.05, 0.03])
        )
        bow = np.zeros((len(s), 3))
        bow[:, 1] = np.interp(
            s, [0, self.gA, self.gA + 0.2, self.gC - 0.2, self.gC, s[-1]], g.get('bow', [0.02, 0.012, 0.014, 0.014, 0.012, 0.018])
        )
        self.G = loft(Q, r, bow, s)
        self.GF, self.GR = self.G.front(), self.G.rear()
        self.gv = self.G.rows

    def gside(self, pts):
        return self.G.inv(
            pts, [2, 1], lambda S: (np.abs(S.N[:, :, 0]) > 0.35) & (S.s[:, None] > self.gA - 0.12) & (S.s[:, None] < self.gC + 0.12)
        )

    # ---- caps ----

    def edge_with_slope(self, S, idx, d=0.035):
        e = S.P[idx, -1]
        dv = unit(S.P[idx, -1] - S.P[idx, -5])
        return e, e + dv * d

    def caps(self):
        sp = self.spec
        # Roof
        G = self.G
        idx = np.linspace(0, len(G.s) - 1, 90).astype(int)
        e, i = self.edge_with_slope(G, idx, 0.04)
        # The slope of the corners would pull the roof into little peaks, so leave it out there.
        near = np.minimum(np.abs(G.s[idx] - self.gA), np.abs(G.s[idx] - self.gC)) < 0.07
        self.roof = cap(e, i[~near], A(sp['roof_line']), smooth_=2e-4)
        ring = G.P[:, -1][:, [0, 2]]
        self.roof_ring = np.concatenate([ring, (ring * [-1, 1])[::-1][1:-1]])
        # Bonnet: from the nose, up both wings, to the line in front of the windscreen.
        L, top = self.L, self.top
        b = sp['bonnet']
        zc = b['corner']
        n = int(np.interp(-zc, -top[:, 2], np.arange(len(top))))
        idx = np.linspace(0, n, 60).astype(int)
        e, i = self.edge_with_slope(L, idx, b.get('slope', 0.035))
        xk, yk, zk = top[n]
        t = np.linspace(0, 1, 40)
        self.cowl = np.stack(
            [xk * t, b['rear'][0] + (yk - b['rear'][0]) * t**2, b['rear'][1] + (zk - b['rear'][1]) * t ** b.get('sag', 2.4)], 1
        )
        self.bonnet = cap(e, i, np.concatenate([A(b['line']), self.cowl[::4]]), smooth_=2e-5)
        if 'form' in b:
            self.bonnet = b['form'](self.bonnet)
        ring = np.concatenate([top[: n + 1][:, [0, 2]], self.cowl[::-1][1:][:, [0, 2]]])
        self.bonnet_ring = np.concatenate([ring, (ring * [-1, 1])[::-1][1:-1]])
        self.n_cowl = n
        # Boot
        if 'boot' in sp:
            b = sp['boot']
            zc = sp['green']['zC']
            m = int(np.interp(-zc, -top[:, 2], np.arange(len(top)))) + 2
            idx = np.linspace(m, len(top) - 1, 60).astype(int)
            e, i = self.edge_with_slope(L, idx, b.get('slope', 0.035))
            k = np.nonzero(G.s >= self.gC)[0]
            foot = G.P[k, 0]
            self.boot = cap(e, i, np.concatenate([A(b['line']), foot[::6]]), smooth_=2e-5)
            if 'form' in b:
                self.boot = b['form'](self.boot)
            ring = np.concatenate([foot[::-1][:, [0, 2]], top[m:][:, [0, 2]]])
            self.boot_ring = np.concatenate([ring, (ring * [-1, 1])[::-1][1:-1]])
            self.n_boot = m
