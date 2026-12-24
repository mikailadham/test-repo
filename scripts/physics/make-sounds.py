#!/usr/bin/env python3
"""Makes every sound on /physics and writes its credit.

    python3 scripts/physics/make-sounds.py --packs FOLDER [name ...]

Needs numpy, scipy and ffmpeg. With no names it makes them all. Names can be prefixes: "hit coupe".

Engines, engine damage, badminton and the feather room are made from scratch in code. Crashes and breaking things
are real recordings (all CC0) layered with thumps, buckling metal and debris made here. FOLDER holds those
recordings, unpacked from OpenGameArt into these folders:

    brk/  https://opengameart.org/content/75-cc0-breaking-falling-hit-sfx
    sfx/  https://opengameart.org/content/100-cc0-sfx
    bang/ https://opengameart.org/content/25-cc0-bang-firework-sfx
    car/  https://opengameart.org/content/car-sound-effects-pack-low-quality

The same input always gives the same sound: each one seeds its own random numbers from its name.
"""
import argparse
import json
import os
import subprocess
import sys
import zlib

import numpy as np
from scipy import signal

SR = 44100
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
LIB = os.path.join(ROOT, 'public', 'sound', 'lib', 'physics')
CREDITS = os.path.join(ROOT, 'public', 'sound', 'credits', 'physics.json')
OGA = 'https://opengameart.org/content/'
PACKS = {
    'brk': ('rubberduck', OGA + '75-cc0-breaking-falling-hit-sfx'),
    'sfx': ('rubberduck', OGA + '100-cc0-sfx'),
    'bang': ('rubberduck', OGA + '25-cc0-bang-firework-sfx'),
    'car': ('GGBotNet', OGA + 'car-sound-effects-pack-low-quality'),
}
SOUNDS = {}
rng = np.random.default_rng(0)
used = []  # packs the current sound took recordings from
packs_dir = ''


# ---- tools --------------------------------------------------------------------------------------------------


def T(dur):
    return np.arange(int(dur * SR)) / SR


def noise(n):
    return rng.standard_normal(n)


def band(x, lo=None, hi=None, order=2):
    if lo and hi:
        sos = signal.butter(order, [lo, min(hi, SR * 0.49)], 'band', fs=SR, output='sos')
    elif lo:
        sos = signal.butter(order, lo, 'high', fs=SR, output='sos')
    else:
        sos = signal.butter(order, min(hi, SR * 0.49), 'low', fs=SR, output='sos')
    return signal.sosfilt(sos, x)


def unit(x):
    return x / (np.abs(x).max() + 1e-12)


def drive(x, k):
    """Soft saturation. Also gives low thumps overtones, so a phone speaker can play them."""
    return np.tanh(unit(x) * k) / np.tanh(k)


def mix(dur, *layers):
    """Layers are (sound, start in s, gain)."""
    out = np.zeros(int(dur * SR))
    for a, at, g in layers:
        i = int(at * SR)
        n = min(len(a), len(out) - i)
        if n > 0:
            out[i : i + n] += a[:n] * g
    return out


def fade(x, fin=0.0, fout=0.02):
    x = x.copy()
    if fin:
        n = min(len(x), int(fin * SR))
        x[:n] *= np.linspace(0, 1, n)
    n = min(len(x), int(fout * SR))
    x[-n:] *= np.cos(np.linspace(0, np.pi / 2, n)) ** 2
    return x


def hit(dur, contact, modes):
    """Struck object: modes (Hz, decay s, gain), hit by something in contact for `contact` seconds.
    A longer contact is a softer hammer and leaves out the high modes."""
    t = T(dur)
    y = np.zeros(len(t))
    for f, d, g in modes:
        y += g * np.exp(-t / d) * np.sin(2 * np.pi * f * t + rng.uniform(0, 0.6))
    n = max(2, int(contact * SR))
    h = np.sin(np.pi * np.arange(n) / n)
    return unit(signal.fftconvolve(y, h / h.sum())[: len(t)])


def thump(dur, f0, f1, fall=0.03, decay=0.12, k=2.0):
    """A deep blow whose pitch drops from f0 to f1."""
    t = T(dur)
    f = f1 + (f0 - f1) * np.exp(-t / fall)
    y = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / decay) * np.minimum(1, t / 0.002)
    return drive(y, k)


def sheet_modes(lo, hi, n, decay, tilt=0.5):
    """Uneven resonances of bent sheet metal."""
    f = np.exp(rng.uniform(np.log(lo), np.log(hi), n))
    return [(x, decay * (lo / x) ** 0.35 * rng.uniform(0.6, 1.4), (lo / x) ** tilt * rng.uniform(0.4, 1)) for x in f]


def buckle(dur, count, shape, lo=140, hi=3800, decay=0.035, kinds=14, spread=1.3):
    """Metal folding: many small snaps, each ringing the sheet. `shape` maps 0..1 to how busy it is."""
    n = int(dur * SR)
    out = np.zeros(n + SR)
    grid = np.linspace(0, 1, 512)
    p = np.maximum(1e-6, np.array([shape(x) for x in grid]))
    at = np.interp(rng.uniform(0, 1, count), np.cumsum(p) / p.sum(), grid)
    bank = [hit(0.25, rng.uniform(0.0002, 0.0022), sheet_modes(lo, hi, 9, decay)) for _ in range(kinds)]
    for x in at:
        a = min(3.5, rng.pareto(spread) + 0.12) * shape(x) ** 0.7
        i = int(x * n)
        s = bank[rng.integers(kinds)]
        out[i : i + len(s)] += s * a * rng.choice([-1, 1])
    return unit(out[:n])


def scatter(dur, sounds, count, start=0.0, decay=0.4, rate=(0.8, 1.3)):
    """Debris: pieces landing, thinning out over time."""
    out = np.zeros(int(dur * SR))
    for _ in range(count):
        at = start + rng.exponential(decay)
        if at >= dur - 0.03:
            continue
        s = speed(sounds[rng.integers(len(sounds))], rng.uniform(*rate))
        g = rng.uniform(0.35, 1) * np.exp(-(at - start) / (decay * 1.6))
        i = int(at * SR)
        n = min(len(s), len(out) - i)
        out[i : i + n] += s[:n] * g
    return out


def speed(x, r):
    if abs(r - 1) < 1e-3:
        return x
    n = int(len(x) / r)
    return np.interp(np.arange(n) * r, np.arange(len(x)), band(x, hi=SR * 0.45 / r) if r > 1.05 else x)


def rec(name, r=1.0, dur=None, start=0.0, fout=0.03):
    """A recording, cut to where it starts and levelled. `name` is pack/file without the extension."""
    pack, file = name.split('/')
    if pack not in used:
        used.append(pack)
    if pack == 'brk':
        file = 'bfh1_' + file
    raw = subprocess.run(
        ['ffmpeg', '-v', 'error', '-i', os.path.join(packs_dir, pack, file + '.ogg'), '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-'],
        check=True,
        capture_output=True,
    ).stdout
    a = np.frombuffer(raw, dtype=np.float32).astype(float)
    loud = np.abs(a) > 0.06 * np.abs(a).max()
    a = a[max(0, int(np.argmax(loud)) - 40) :]
    a = a[int(start * SR) :]
    a = speed(a, r)
    if dur:
        a = a[: int(dur * SR)]
    return fade(unit(a), 0.0008, min(fout, len(a) / SR / 3))


def room(x, tail, wet, bright=5000, pre=0.012, first=6, spread=0.05):
    """A room around the sound: a few early echoes, then a fading wash."""
    n = int(tail * 3 * SR)
    t = np.arange(n) / SR
    ir = band(noise(n), 180, bright) * np.exp(-t / (tail / 2.3)) * np.minimum(1, t / 0.02) * 0.05
    for _ in range(first):
        ir[int((pre + rng.exponential(spread)) * SR) % n] += rng.uniform(0.2, 0.6) * rng.choice([-1, 1])
    y = signal.fftconvolve(np.concatenate([x, np.zeros(n)]), ir)[: len(x) + n]
    y = band(y, 120, bright)
    return np.concatenate([x, np.zeros(n)]) + y * wet * np.abs(x).max() / (np.abs(y).max() + 1e-9)


EDGES = (0, 120, 400, 2000, 5000, SR / 2)
MIDDLES = (60, 220, 900, 3200, 9000)


def shares(x):
    """How much of the sound's energy is in each band of EDGES, in per cent."""
    p = np.abs(np.fft.rfft(x)) ** 2
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.array([100 * p[(f >= a) & (f < b)].sum() for a, b in zip(EDGES, EDGES[1:])]) / p.sum()


def balance(x, want, loop):
    """A smooth EQ that gives the bands these shares. The numbers for crashes come from recordings of real ones."""
    n = len(x)
    y = x if loop else np.concatenate([np.zeros(2048), x, np.zeros(2048)])
    f = np.maximum(np.fft.rfftfreq(len(y), 1 / SR), 1)
    want = np.maximum(np.array(want, float), 0.05)
    gains = np.zeros(5)
    spec = np.fft.rfft(y)
    for _ in range(12):
        now = np.maximum(shares(np.fft.irfft(spec * eq(f, gains), len(y))), 1e-4)
        gains = np.clip(gains + 6 * np.log10(want / want.sum() * 100 / now), -26, 26)
    y = np.fft.irfft(spec * eq(f, gains), len(y))
    return y if loop else y[2048 : 2048 + n]


def eq(f, gains):
    return 10 ** (np.interp(np.log(f), np.log(MIDDLES), gains) / 20)


# ---- loops are made on a circle, so the end runs into the start ---------------------------------------------


def circ(x, h):
    """Filter a loop by a frequency response h(f) (may be complex)."""
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(np.fft.rfft(x) * h(f), len(x))


def bell(center, width, gain=1.0):
    """Smooth band around `center`; width in octaves."""
    return lambda f: gain * np.exp(-0.5 * (np.log2(np.maximum(f, 1) / center) / width) ** 2)


def lp(fc, order=2):
    return lambda f: 1 / np.sqrt(1 + (f / fc) ** (2 * order))


def hp(fc, order=2):
    return lambda f: 1 / np.sqrt(1 + (fc / np.maximum(f, 0.01)) ** (2 * order))


def ringing(modes):
    """Frequency response of a set of resonances (Hz, decay s, gain)."""

    def h(f):
        out = np.zeros(len(f), complex)
        for f0, d, g in modes:
            w0, s = 2 * np.pi * f0, 1 / d
            w = 2 * np.pi * f
            out += g * (2 * s * 1j * w) / (w0**2 - w**2 + 2 * s * 1j * w)
        return out

    return h


def slow(n, hz, depth):
    """A slow random swell around 1, looping."""
    x = circ(noise(n), lp(hz, 3))
    return np.maximum(0.05, 1 + depth * x / (x.std() + 1e-12))


def add_at(out, s, i, g=1.0):
    idx = (int(i) + np.arange(len(s))) % len(out)
    np.add.at(out, idx, s * g)


# ---- engines ------------------------------------------------------------------------------------------------


def engine(rpm, seconds, fire, *, pulse_ms, jitter, rough, pipes, body, breath, clatter=None, knock=None, whine=None, growl=1.5, top=6000, floor=35):
    """One four-stroke engine as a seamless loop at exactly `rpm`.

    fire: (crank degree in 0..720, pipe index, strength) for each cylinder, in firing order
    pulse_ms: how long each exhaust pulse lasts. jitter: how uneven the timing is, as a share of a cycle.
    rough: how uneven the strength is. pipes: (echo ms, reflection, gain) for each exhaust pipe.
    body: resonances of the silencer and the car. breath: (Hz, octaves, gain) of the gas rushing out.
    clatter: (gain, Hz) valve gear. knock: (gain, resonances) diesel combustion. whine: (cycles per rev, gain) turbo.
    """
    cycle = 120.0 / rpm
    k = max(4, round(seconds / cycle))
    n = int(round(k * cycle * SR))
    per = n / k
    out = np.zeros(n)
    rush = np.zeros(n)
    bangs = np.zeros(n)
    m = int(pulse_ms * 6e-3 * SR)
    t = np.arange(m) / SR * 1000
    p = (t / (pulse_ms * 0.22)) * np.exp(1 - t / (pulse_ms * 0.22)) - 0.55 * (t / pulse_ms) * np.exp(1 - t / pulse_ms)
    trains = [np.zeros(n) for _ in pipes]
    drift = np.cumsum(rng.normal(0, 1, k))
    drift = (drift - np.linspace(0, drift[-1], k)) * jitter * 0.25
    for c in range(k):
        miss = 1 - rough * 1.5 * (rng.random() < 0.12)
        for deg, pipe, power in fire:
            i = (c + deg / 720 + drift[c] + rng.normal(0, jitter)) * per
            g = power * miss * (1 + rng.normal(0, rough))
            add_at(trains[pipe], p, i, g)
            bangs[int(i) % n] += g
            rush[int(i) % n] += g
    for x, (echo, back, gain) in zip(trains, pipes):
        d = echo / 1000
        # Pressure runs down the pipe, turns over at the open end and comes back, a little duller each time.
        y = circ(x, lambda f: 1 / (1 + back * lp(1400, 1)(f) * np.exp(-2j * np.pi * f * d)))
        out += y * gain
    out = circ(out, hp(floor, 2))
    out = out / out.std()
    e = circ(rush, lambda f: 1 / (1 + 1j * f / (90 / pulse_ms)))
    e = np.maximum(0, e - e.min())
    e /= e.mean()
    f0, w, g = breath
    air = circ(noise(n), bell(f0, w))
    out = np.tanh(out * growl * 0.5) / 0.5 + g * air / air.std() * e
    out = out + circ(out, ringing(body))
    if knock:
        g, modes = knock
        hard = circ(bangs, ringing(modes))
        out += g * hard / hard.std()
    if clatter:
        g, f = clatter
        ticks = np.zeros(n)
        for c in range(k):
            for deg, _, _ in fire:
                for off in (250, 470):  # exhaust valve, inlet valve
                    ticks[int((c + ((deg + off) % 720) / 720) * per + rng.normal(0, 12)) % n] += rng.uniform(0.5, 1)
        y = circ(ticks, ringing([(f, 0.0016, 1), (f * 1.63, 0.0011, 0.7), (f * 0.52, 0.002, 0.5)]))
        out += g * y / y.std()
    if whine:
        per_rev, g = whine
        cycles = round(per_rev * 2 * k)
        ph = 2 * np.pi * cycles * np.arange(n) / n
        wob = circ(noise(n), lp(9, 2))
        out += g * np.sin(ph + 0.5 * wob / wob.std())
    return circ(out, lp(top, 2))


# Crank angles. A cross-plane V8 fires every 90 degrees, but each side's exhaust gets them unevenly: that's the burble.
V8 = [(0, 0, 1), (90, 1, 0.92), (180, 1, 1.02), (270, 0, 0.95), (360, 1, 0.98), (450, 0, 1.03), (540, 0, 0.9), (630, 1, 0.97)]
FOUR = [(0, 0, 1), (180, 0, 0.93), (360, 0, 1.04), (540, 0, 0.96)]


def coupe(rpm):
    x = rpm / 7000
    return engine(
        rpm, 2.0 if rpm < 1200 else 1.5, V8, pulse_ms=5.2 - 3.9 * x, jitter=0.0045 * (1 - x) + 0.0008, rough=0.16 * (1 - x) + 0.04,
        pipes=[(13.5, 0.55, 1.0), (15.2, 0.5, 0.72)], body=[(118, 0.014, 1.0), (240, 0.008, 0.9), (690, 0.0026, 1.0), (1240, 0.0018, 0.9)],
        breath=(700 + 1300 * x, 1.0, 0.12 + 0.2 * x), clatter=(0.06 + 0.05 * x, 3600), growl=1.5 + 1.9 * x, top=3200 + 5200 * x,
    )


def saloon(rpm):
    x = rpm / 6000
    tired = [(a, p, g * w) for (a, p, g), w in zip(FOUR, (1, 0.96, 0.62, 1.0))]  # one weak cylinder
    return engine(
        rpm, 2.1 if rpm < 1200 else 1.5, tired, pulse_ms=6.0 - 3.4 * x, jitter=0.007 * (1 - x) + 0.0012, rough=0.2 * (1 - x) + 0.06,
        pipes=[(18.5, 0.42, 1.0)], body=[(165, 0.012, 0.9), (420, 0.006, 0.8), (980, 0.003, 0.5)],
        breath=(1100 + 900 * x, 1.1, 0.16 + 0.16 * x), clatter=(0.22 + 0.1 * x, 3000), growl=1.1 + 0.5 * x, top=2600 + 3600 * x,
    )


def hatch(rpm):
    x = rpm / 7200
    uneven = [(a, p, g * w) for (a, p, g), w in zip(FOUR, (1, 0.84, 1.08, 0.9))]
    return engine(
        rpm, 1.9 if rpm < 1200 else 1.4, uneven, pulse_ms=4.2 - 3.3 * x, jitter=0.0035 * (1 - x) + 0.0007, rough=0.12 * (1 - x) + 0.03,
        pipes=[(9.4, 0.66, 1.0)], body=[(205, 0.009, 0.9), (760, 0.0022, 1.3), (1350, 0.0016, 1.4), (2300, 0.001, 1.0)],
        breath=(1500 + 1700 * x, 0.9, 0.12 + 0.26 * x), clatter=(0.07 + 0.05 * x, 4300), whine=(26.5, 0.03 + 0.12 * x * x),
        growl=1.7 + 2.6 * x, top=4200 + 6200 * x,
    )


def pickup(rpm):
    x = rpm / 4200
    return engine(
        rpm, 2.1 if rpm < 1000 else 1.6, FOUR, pulse_ms=9.0 - 5.0 * x, jitter=0.004 * (1 - x) + 0.001, rough=0.13 * (1 - x) + 0.05,
        pipes=[(21.0, 0.5, 1.0)], body=[(88, 0.03, 1.5), (190, 0.016, 1.0), (430, 0.007, 0.5)],
        breath=(600 + 700 * x, 1.0, 0.12 + 0.14 * x), knock=(0.62 - 0.2 * x, [(1150, 0.0024, 1), (1900, 0.0018, 0.9), (2950, 0.0012, 0.7), (560, 0.003, 0.5)]),
        whine=(31.0, 0.02 + 0.1 * x), growl=1.3 + 0.4 * x, top=4200 + 1800 * x, floor=28,
    )


def tame(x, most=0.15):
    """Keeps any single note of an engine loop from taking over and turning it into a beep."""
    spec = np.fft.rfft(x)
    p = np.abs(spec) ** 2
    q = p.copy()
    for _ in range(30):
        q = np.minimum(q, most * q.sum())
    return np.fft.irfft(spec * np.sqrt(q / np.maximum(p, 1e-30)), len(x))


def make_engines():
    # The last two are the balance of the sound at the lowest and highest speed.
    cars = [
        (coupe, (900, 2500, 4500, 7000), 'V8 sports car engine', (40, 38, 18, 3, 1), (6, 34, 45, 12, 3)),
        (saloon, (800, 2200, 4000, 6000), 'tired four-cylinder car engine', (30, 38, 24, 7, 1), (3, 25, 52, 16, 4)),
        (hatch, (900, 2500, 4500, 7200), 'turbocharged four-cylinder car engine', (25, 42, 26, 6, 1), (3, 22, 50, 19, 6)),
        (pickup, (700, 1600, 2800, 4200), 'big slow diesel engine', (36, 30, 22, 10, 2), (10, 35, 38, 14, 3)),
    ]
    for car, speeds, what, slow_mix, fast_mix in cars:
        for r in speeds:
            u = (r - speeds[0]) / (speeds[-1] - speeds[0])
            bands = [a + (b - a) * u for a, b in zip(slow_mix, fast_mix)]
            SOUNDS[f'{car.__name__}-{r}'] = dict(
                make=lambda car=car, r=r: car(r), what=f'{what} at {r} rpm, loop', loop=True, level=-17 if r > 1200 else -19, bands=bands, engine=True
            )


def sound(name, what, level=-12, loop=False, rate=96, takes=0, bands=None):
    def deco(fn):
        if takes:
            for i in range(1, takes + 1):
                SOUNDS[f'{name}-{i}'] = dict(make=lambda i=i: fn(i), what=what, loop=loop, level=level, rate=rate, bands=bands)
        else:
            SOUNDS[name] = dict(make=fn, what=what, loop=loop, level=level, rate=rate, bands=bands)
        return fn

    return deco


# ---- car hits -----------------------------------------------------------------------------------------------


@sound('hit-soft', 'dull knock on a car panel', level=-15, takes=3, bands=(34, 46, 18, 1.6, 0.4))
def hit_soft(i):
    r = [('sfx/door_close_04', 0.95), ('brk/metal_hit_05', 0.85), ('sfx/metal_03', 0.72)][i - 1]
    panel = hit(0.3, 0.006, [(92 + 9 * i, 0.05, 1), (171 + 14 * i, 0.035, 0.7), (288, 0.022, 0.4), (455, 0.014, 0.2)])
    y = mix(0.32, (panel, 0, 0.8), (band(rec(*r, dur=0.25), hi=1500), 0.001, 0.75))
    return fade(band(y, 55, 1700), 0, 0.12)


@sound('hit-mid', 'car panel crunching in', level=-12, takes=3, bands=(16, 25, 40, 13, 6))
def hit_mid(i):
    a = [('brk/metal_hit_04', 0.8), ('brk/metal_hit_03', 0.78), ('brk/metal_hit_02', 0.75)][i - 1]
    b = [('brk/misc_03', 0.8), ('brk/misc_01', 0.75), ('brk/breaking_03', 0.7)][i - 1]
    c = [('brk/metal_falling_04', 0.8), ('brk/metal_falling_05', 0.75), ('sfx/tools_02', 0.7)][i - 1]
    fold = buckle(0.34, 46, lambda x: np.exp(-x * 4.5), lo=230, hi=3200, decay=0.022)
    y = mix(
        0.78, (thump(0.3, 135, 68, 0.02, 0.07), 0, 0.75), (rec(*a), 0, 0.8), (rec(*b), 0.012, 0.6), (fold, 0.004, 0.6),
        (rec(*c), 0.21 + 0.03 * i, 0.16),
    )
    return fade(band(y, 45, 7500), 0, 0.2)


@sound('hit-hard', 'big car crash: a deep blow, tearing metal and falling pieces', level=-9, takes=4, bands=(34, 20, 32, 10, 4))
def hit_hard(i):
    blow = [('sfx/slam_02', 0.62), ('sfx/slam_03', 0.6), ('sfx/metal_09', 0.6), ('sfx/metal_08', 0.62)][i - 1]
    slam = [('sfx/slam_07', 0.72), ('sfx/slam_01', 0.66), ('sfx/slam_05', 0.62), ('sfx/slam_06', 0.66)][i - 1]
    crash = [('brk/breaking_01', 0.62), ('brk/falling_04', 0.7), ('brk/falling_01', 0.66), ('brk/misc_02', 0.62)][i - 1]
    iron = [('sfx/metal_12', 0.72), ('brk/metal_falling_01', 0.66), ('sfx/metal_12', 0.6), ('brk/metal_falling_02', 0.62)][i - 1]
    fold = buckle(0.85, 150, lambda x: np.exp(-x * 5) + 0.06, lo=110, hi=3000, decay=0.04)
    # Tearing: rough noise dragged through the sheet's resonances, sliding down as it gives way.
    n = int(0.6 * SR)
    t = np.arange(n) / SR
    rip = noise(n) * (0.5 + 0.5 * signal.sawtooth(2 * np.pi * np.cumsum(170 - 150 * t) / SR)) * np.exp(-t / 0.2) * np.minimum(1, t / 0.03)
    rip = unit(sum(band(rip, f, f * 1.25) * g for f, g in ((420, 1), (840, 0.9), (1500, 0.7), (2600, 0.45))))
    bits = [rec(f'brk/{x}', 0.85) for x in ('metal_falling_03', 'metal_falling_05', 'glass_falling_03', 'metal_hit_06', 'glass_hit_01')]
    deep = thump(0.7, 118, 38, 0.05, 0.2, 3.0)
    metal = mix(
        2.1, (rec(*blow), 0, 0.85), (rec(*slam), 0.006, 0.7), (rec(*crash), 0.02, 0.7), (fold, 0.01, 1), (rip, 0.05 + 0.02 * i, 0.55), (rec(*iron), 0.16, 0.5),
    )
    metal = drive(metal, 3) * (0.2 + 0.8 * np.exp(-T(2.1) / 0.24))  # most of it in the first quarter second
    y = mix(2.1, (deep, 0, 0.8), (thump(0.4, 210, 85, 0.02, 0.06, 2.5), 0, 0.5), (metal, 0, 1), (scatter(2.1, bits, 15, 0.3, 0.45, (0.7, 1.15)), 0, 0.17))
    y = drive(band(y, 32, 11000), 1.4)
    return fade(room(y, 0.5, 0.14)[: int(2.3 * SR)], 0, 0.7)


@sound('crush', 'a car body being pressed flat: long groaning, folding metal', level=-12, bands=(28, 33, 29, 8, 2))
def crush():
    d = 2.3
    fold = buckle(d, 330, lambda x: 0.25 + 0.75 * np.sin(np.pi * min(1, x * 1.15)) ** 0.7 + 0.5 * (abs(x - 0.55) < 0.06), lo=95, hi=2600, decay=0.05)
    t = T(d)
    y = np.zeros(len(t))
    for start, dur, f0, f1, g in ((0.05, 0.7, 150, 88, 1), (0.6, 0.8, 104, 150, 0.9), (1.25, 0.9, 128, 62, 1)):
        y += mix(d, (groan(dur, f0, f1), start, g))
    glass = scatter(d, [rec('brk/glass_breaking_01', 0.8), rec('brk/glass_hit_02', 0.8)], 5, 0.35, 0.5)
    low = band(noise(len(t)), 40, 130) * np.sin(np.pi * t / d) ** 0.6
    out = mix(d, (fold, 0, 1), (unit(y), 0, 0.55), (unit(low), 0, 0.5), (glass, 0, 0.2), (rec('sfx/metal_12', 0.5), 0.9, 0.4), (rec('sfx/slam_02', 0.55), 2.3 * 0.72, 0.5))
    return fade(drive(band(out, 38, 7000), 1.5), 0.02, 0.35)


def groan(dur, f0, f1, rough=0.5):
    """Metal rubbing and catching: slips at an uneven rate, ringing a big bent panel."""
    n = int(dur * SR)
    out = np.zeros(n + SR // 4)
    ring = hit(0.2, 0.0006, sheet_modes(190, 1900, 9, 0.03, 0.7))
    x = 0.0
    while x < n:
        u = x / n
        f = f0 + (f1 - f0) * u
        out[int(x) : int(x) + len(ring)] += ring * np.sin(np.pi * u) ** 0.7 * rng.uniform(1 - rough, 1)
        x += SR / f * (1 + rng.normal(0, 0.09))
    return unit(out[:n])


@sound('creak', 'bent metal creaking as it settles', level=-18, takes=3, bands=(1, 34, 50, 13, 2))
def creak(i):
    f0, f1, d = [(95, 58, 0.62), (70, 128, 0.8), (148, 84, 0.5)][i - 1]
    tick = hit(0.12, 0.0004, sheet_modes(600, 4200, 7, 0.02))
    y = mix(d + 0.25, (groan(d, f0, f1, 0.6), 0, 1), (tick, d * 0.8, 0.5), (tick, d + 0.06, 0.22))
    return fade(band(y, 120, 5000), 0.01, 0.1)


@sound('land', 'a car landing hard, its suspension hitting the stops', level=-11, takes=2, bands=(48, 27, 20, 4, 1))
def land(i):
    gap = (0.085, 0.13)[i - 1]
    spring = band(rec('sfx/spring_01', 0.55, dur=0.6), 90, 1500)
    rattle = buckle(0.4, 34, lambda x: np.exp(-x * 4), lo=350, hi=3600, decay=0.015)
    y = mix(
        0.95, (thump(0.45, 98, 44, 0.03, 0.12, 2.6), 0, 1), (thump(0.45, 86, 40, 0.03, 0.13, 2.6), gap, 0.9), (band(rec(('sfx/door_close_03', 'car/Car_Hood_Open')[i - 1], 0.7), hi=1800), 0, 0.5),
        (band(rec('car/Car_Door_Close', 0.75), hi=1600), gap, 0.5), (rattle, 0.02, 0.22), (spring, 0.1, 0.1),
    )
    return fade(band(y, 34, 5000), 0, 0.3)


@sound('scrape', 'car body dragging along asphalt, loop', level=-16, loop=True)
def scrape():
    n = int(1.7 * SR)
    grit = np.zeros(n)
    at = rng.integers(0, n, 5200)
    np.add.at(grit, at, rng.pareto(1.6, 5200).clip(0, 6) * rng.choice([-1, 1], 5200))
    grit = grit / grit.std() + 0.35 * noise(n)
    grit *= slow(n, 14, 0.35)
    y = circ(grit, ringing(sheet_modes(260, 5200, 22, 0.006, 0.25)))
    low = circ(noise(n), bell(110, 0.7)) * slow(n, 10, 0.4)
    return y / y.std() + 0.45 * low / low.std()


@sound('glass', 'a car window smashing', level=-13, takes=3)
def glass(i):
    a = ['glass_breaking_01', 'glass_breaking_05', 'glass_breaking_03'][i - 1]
    bits = [rec(f'brk/{x}') for x in ('glass_falling_01', 'glass_falling_03', 'glass_falling_04', 'glass_hit_01')]
    pop = hit(0.12, 0.0012, [(310, 0.02, 1), (640, 0.012, 0.6), (1400, 0.007, 0.5)])
    y = mix(
        1.25, (pop, 0, 0.55), (rec('sfx/glass_04' if i != 2 else 'sfx/glass_01', 0.85), 0, 0.6), (rec(f'brk/{a}', 0.86), 0.004, 0.9),
        (rec('brk/glass_falling_02', 0.9), 0.14, 0.4), (scatter(1.25, bits, 9, 0.22, 0.3, (0.9, 1.25)), 0, 0.3),
    )
    return fade(band(y, 160, 13000), 0, 0.3)


@sound('panel-drop', 'a bonnet or bumper clattering onto the ground', level=-13, takes=2, bands=(8, 25, 38, 21, 8))
def panel_drop(i):
    light = [hit(0.3, 0.0009, sheet_modes(170, 3400, 12, 0.055, 0.35)) for _ in range(4)]
    y = np.zeros(int(1.3 * SR))
    at, gap, g = 0.0, (0.21, 0.16)[i - 1], 1.0
    k = 0
    while at < 1.05 and g > 0.05:
        y += mix(1.3, (light[k % 4], at, g), (band(noise(int(0.02 * SR)), 900, 6000) * 0.2, at, g))
        at += gap * rng.uniform(0.8, 1.15)
        gap *= 0.74
        g *= 0.72
        k += 1
    a = ('brk/metal_falling_01', 'brk/metal_falling_02')[i - 1]
    return fade(band(mix(1.3, (unit(y), 0, 0.8), (rec(a, 0.8), 0, 0.8), (thump(0.2, 150, 90, 0.02, 0.04), 0, 0.35)), 80, 9000), 0, 0.3)


@sound('wheel-bounce', 'a loose wheel bouncing on asphalt', level=-13, bands=(40, 42, 15, 2.5, 0.5))
def wheel_bounce():
    air = hit(0.5, 0.007, [(74, 0.06, 1), (128, 0.05, 0.6), (222, 0.11, 0.6), (447, 0.05, 0.2)])  # the ring of air inside a tyre
    slap = band(noise(int(0.05 * SR)), 300, 2400) * np.exp(-T(0.05) / 0.008)
    rim = hit(0.3, 0.0006, [(640, 0.05, 1), (1130, 0.04, 0.6), (1960, 0.025, 0.4)])
    return fade(mix(0.5, (air, 0, 1), (unit(slap), 0, 0.28), (rim, 0.004, 0.1)), 0, 0.15)


# ---- things to hit ------------------------------------------------------------------------------------------


@sound('drum', 'an empty oil drum being hit', level=-13, takes=3, bands=(12, 44, 35, 7.5, 1.5))
def drum(i):
    k = (1.0, 0.9, 1.12)[i - 1]
    modes = [(86, 0.16, 0.7), (148, 0.24, 1), (213, 0.3, 0.9), (297, 0.26, 0.8), (415, 0.2, 0.6), (566, 0.15, 0.5), (788, 0.1, 0.35), (1240, 0.05, 0.25), (2100, 0.025, 0.15)]
    ring = hit(1.0, 0.0011, [(f * k * rng.uniform(0.98, 1.02), d, g) for f, d, g in modes])
    a = ('sfx/metal_04', 'sfx/metal_05', 'sfx/metal_10')[i - 1]
    return fade(mix(1.0, (ring, 0, 0.85), (rec(a, 0.82), 0, 0.6), (thump(0.15, 170, 95, 0.02, 0.03), 0, 0.3)), 0, 0.3)


@sound('brick', 'a brick wall breaking and coming down', level=-12, takes=3, bands=(26, 22, 32, 14, 6))
def brick(i):
    start = [('brk/rock_breaking_01', 0.68), ('brk/hit_01', 0.62), ('brk/falling_06', 0.6)][i - 1]
    names = ('rock_falling_01', 'rock_falling_02', 'rock_falling_03', 'rock_falling_04', 'rock_falling_07', 'rock_falling_08', 'rock_breaking_03', 'rock_hit_01')
    bits = [rec(f'brk/{x}', 0.72, dur=0.45) for x in names]
    dust = band(noise(int(1.5 * SR)), 500, 3500) * np.exp(-T(1.5) / 0.35)
    knocks = [hit(0.12, 0.002, [(190 * x, 0.018, 1), (410 * x, 0.012, 0.8), (930 * x, 0.007, 0.5)]) for x in (0.8, 1, 1.25)]
    y = mix(
        1.6, (thump(0.4, 120, 52, 0.03, 0.1, 2.4), 0, 0.9), (rec(*start), 0, 0.9), (scatter(1.6, bits, 26, 0.03, 0.33, (0.65, 1.1)), 0, 0.42), (scatter(1.6, knocks, 30, 0.05, 0.36, (0.75, 1.3)), 0, 0.42), (unit(dust), 0.02, 0.07),
    )
    return fade(band(y, 38, 9000), 0, 0.5)


@sound('wood', 'a wooden crate splintering', level=-12, takes=3, bands=(16, 29, 32, 16, 7))
def wood(i):
    a, b = [('wood_breaking_03', 'wood_falling_01'), ('wood_breaking_04', 'wood_falling_02'), ('wood_breaking_01', 'wood_falling_01')][i - 1]
    cracks = np.zeros(int(0.5 * SR))
    for _ in range(16):  # fibres letting go
        s = hit(0.05, 0.0003, [(rng.uniform(700, 1500), 0.005, 1), (rng.uniform(1700, 4200), 0.003, 0.8)])
        cracks += mix(0.5, (s, rng.exponential(0.09), rng.uniform(0.2, 1)))
    box = hit(0.3, 0.003, [(118, 0.05, 1), (196, 0.04, 0.9), (322, 0.028, 0.6), (540, 0.015, 0.35)])
    planks = [rec('brk/wood_hit_01'), rec('brk/wood_hit_03'), rec('sfx/wooden_01', dur=0.2)]
    y = mix(1.0, (box, 0, 0.95), (rec(f'brk/{a}', 0.8), 0, 0.85), (unit(cracks), 0, 0.5), (rec(f'brk/{b}', 0.85), 0.12, 0.45), (scatter(1.0, planks, 6, 0.18, 0.22, (0.9, 1.5)), 0, 0.3))
    return fade(band(y, 60, 11000), 0, 0.3)


@sound('cone', 'a hollow plastic traffic cone being hit', level=-15, takes=2, bands=(4, 58, 34, 3.6, 0.4))
def cone(i):
    k = (1, 1.17)[i - 1]
    shell = hit(0.3, 0.0032, [(168 * k, 0.03, 1), (296 * k, 0.026, 0.9), (505 * k, 0.018, 0.5), (860 * k, 0.01, 0.3)])
    flap = band(noise(int(0.09 * SR)), 250, 1700) * np.exp(-T(0.09) / 0.02)
    y = mix(0.42, (shell, 0, 1), (unit(flap), 0.001, 0.3), (shell, 0.13 + 0.02 * i, 0.22), (shell, 0.21 + 0.02 * i, 0.1))
    return fade(band(y, 90, 4500), 0, 0.12)


@sound('pin', 'a giant bowling pin being knocked over', level=-13, takes=3, bands=(5, 38, 46, 9.5, 1.5))
def pin(i):
    k = (1, 0.88, 1.13)[i - 1]
    body = hit(0.4, 0.0012, [(345 * k, 0.055, 0.9), (790 * k, 0.05, 1), (1440 * k, 0.032, 0.7), (2310 * k, 0.018, 0.45), (3500 * k, 0.01, 0.25)])
    a = ('sfx/wooden_02', 'sfx/wooden_03', 'sfx/hit_03')[i - 1]
    y = mix(0.55, (body, 0, 1), (rec(a, 0.68 * k), 0, 0.5), (thump(0.15, 180, 105, 0.02, 0.035), 0, 0.45), (body, 0.17 + 0.03 * i, 0.16))
    return fade(band(y, 70, 9000), 0, 0.2)


@sound('container', 'a steel shipping container booming', level=-12, bands=(38, 36, 21, 4.2, 0.8))
def container():
    modes = [(47, 0.6, 1), (68, 0.75, 0.95), (93, 0.7, 0.9), (127, 0.6, 0.8), (171, 0.45, 0.65), (236, 0.32, 0.5), (318, 0.22, 0.4), (470, 0.13, 0.28), (720, 0.07, 0.2), (1300, 0.03, 0.14)]
    boom = drive(hit(2.0, 0.0024, modes), 1.8)
    y = mix(2.0, (boom, 0, 0.85), (thump(0.3, 150, 70, 0.03, 0.07), 0, 0.7), (rec('sfx/slam_02', 0.55), 0, 0.8), (rec('sfx/metal_07', 0.55), 0.004, 0.4), (buckle(0.4, 24, lambda x: np.exp(-x * 4), lo=180, hi=2000, decay=0.05), 0.01, 0.2))
    return fade(band(y, 34, 5000), 0, 0.7)


@sound('press', 'a hydraulic press running, loop', level=-18, loop=True, bands=(34, 35, 23, 6.6, 1.4))
def press():
    n = int(2.0 * SR)
    t = np.arange(n) / SR
    y = np.zeros(n)
    for f, g in ((24.5, 0.6), (49, 1), (98, 0.6), (147, 0.5), (294, 0.42), (441, 0.24), (588, 0.18), (882, 0.1), (1323, 0.05)):
        y += g * np.sin(2 * np.pi * f * t + rng.uniform(0, 6))
    y *= 1 + 0.18 * np.sin(2 * np.pi * 24.5 * t) + 0.1 * np.sin(2 * np.pi * 3.5 * t)
    oil = circ(noise(n), bell(1700, 0.9)) * slow(n, 6, 0.25)
    low = circ(noise(n), bell(130, 0.8))
    return y / y.std() + 0.24 * oil / oil.std() + 0.4 * low / low.std()


# ---- engine trouble -----------------------------------------------------------------------------------------


@sound('knock', 'a failing engine knocking and rattling, loop at 1200 rpm', level=-16, loop=True, bands=(5, 34, 46, 13, 2))
def knock():
    turns = 32
    n = int(round(turns * 60 / 1200 * SR))
    out = np.zeros(n)
    for k in range(turns):
        rod = hit(0.12, 0.0008, [(265, 0.012, 1), (610, 0.012, 0.9), (1180, 0.009, 0.7), (2350, 0.005, 0.4)])
        add_at(out, rod, (k + rng.normal(0, 0.012)) * n / turns, rng.uniform(0.7, 1) * (1.25 if k % 2 else 0.85))
        if rng.random() < 0.6:
            tin = hit(0.08, 0.0003, sheet_modes(1500, 6000, 6, 0.008))
            add_at(out, tin, (k + rng.uniform(0.2, 0.8)) * n / turns, rng.uniform(0.1, 0.35))
    grind = circ(noise(n), bell(900, 0.8)) * slow(n, 12, 0.5)
    return out / out.std() + 0.16 * grind / grind.std()


@sound('backfire', 'an exhaust backfiring', level=-10, takes=3, bands=(26, 31, 33, 8, 2))
def backfire(i):
    a = ('bang/bang_08', 'bang/shot_01', 'bang/shot_02')[i - 1]
    pops = np.zeros(int(0.45 * SR))
    for _ in range((3, 6, 9)[i - 1]):
        s = band(noise(int(0.02 * SR)), 300, 4500) * np.exp(-T(0.02) / 0.0035)
        pops += mix(0.45, (unit(s), rng.exponential(0.1), rng.uniform(0.15, 0.6)))
    y = mix(0.55, (thump(0.3, 190, 72, 0.018, 0.055, 3), 0, 1), (rec(a, 0.8, dur=0.4), 0, 0.9), (pops, 0.03, 0.6))
    return fade(drive(band(y, 45, 8000), 2), 0, 0.2)


@sound('turbo-flutter', 'turbo flutter as the throttle shuts', level=-16)
def turbo_flutter():
    d = 0.75
    t = T(d)
    rate = 31 - 17 * t / d
    ph = np.cumsum(rate) / SR
    chop = np.exp(-((ph % 1) * 3.2)) * np.minimum(1, (ph % 1) * 14)
    y = band(noise(len(t)), 900, 4200) * chop * np.exp(-t / 0.3)
    low = band(noise(len(t)), 260, 700) * chop * np.exp(-t / 0.22)
    whistle = np.sin(2 * np.pi * np.cumsum(5200 * np.exp(-t * 1.5)) / SR) * np.exp(-t / 0.14)
    return fade(unit(y) + 0.45 * unit(low) + 0.07 * whistle, 0.004, 0.12)


@sound('starter', 'a car engine being started', level=-14)
def starter():
    return fade(band(rec('car/Car_Engine_Start_Up', dur=1.9), 50), 0.01, 0.35)


@sound('blow', 'an engine blowing up and throwing metal about', level=-8, bands=(30, 20, 32, 12, 6))
def blow():
    bits = [rec(f'brk/{x}', r) for x, r in (('metal_falling_03', 0.8), ('metal_falling_04', 0.8), ('metal_hit_01', 0.7), ('metal_hit_06', 0.75), ('metal_falling_05', 0.85))]
    rod = [hit(0.25, 0.0005, sheet_modes(380, 3600, 9, 0.05)) for _ in range(3)]
    y = mix(
        2.4, (thump(0.8, 150, 40, 0.04, 0.2, 3.4), 0, 1.2), (rec('bang/cannon_01', 0.72), 0, 0.8), (rec('bang/bang_03', 0.75), 0.01, 0.6), (rec('brk/breaking_02', 0.6), 0, 0.6),
        (rod[0], 0.09, 0.5), (rod[1], 0.16, 0.5), (rod[2], 0.27, 0.4), (rec('sfx/metal_12', 0.7), 0.12, 0.45), (buckle(0.7, 60, lambda x: np.exp(-x * 3), lo=200, hi=3600, decay=0.03), 0.04, 0.45),
        (scatter(2.4, bits, 15, 0.4, 0.5, (0.75, 1.2)), 0, 0.3),
    )
    steam = band(noise(int(2.2 * SR)), 1800, 9000) * np.minimum(1, T(2.2) / 0.25) * np.exp(-T(2.2) / 1.1)
    y = drive(band(y, 32, 9500), 1.8) + mix(2.4, (unit(steam), 0.2, 0.1))
    return fade(y, 0, 0.6)


@sound('hiss', 'steam hissing from under a bonnet, loop', level=-20, loop=True, rate=80)
def hiss():
    n = int(2.4 * SR)
    a = circ(noise(n), bell(5200, 0.75)) * slow(n, 7, 0.22)
    b = circ(noise(n), bell(1500, 0.6)) * slow(n, 11, 0.6)
    return a / a.std() + 0.3 * b / b.std()


@sound('fire-catch', 'petrol catching fire with a whoomp', level=-11, bands=(42, 31, 20, 5.5, 1.5))
def fire_catch():
    d = 1.5
    t = T(d)
    env = np.minimum(1, t / 0.07) ** 1.5 * np.exp(-np.maximum(0, t - 0.07) / 0.3)
    low = band(noise(len(t)), 38, 190) * env
    mid = band(noise(len(t)), 190, 1100) * env**1.4
    air = band(noise(len(t)), 1100, 5000) * env**2.2
    y = mix(d, (thump(0.6, 92, 42, 0.12, 0.17, 2.2), 0.035, 0.9), (unit(low), 0, 1), (unit(mid), 0.01, 0.5), (unit(air), 0.02, 0.16))
    return fade(drive(y, 1.4), 0, 0.6)


@sound('fire', 'a car on fire: roaring flames and heavy crackling, loop', level=-16, loop=True, bands=(18, 38, 26, 11, 7))
def fire():
    n = int(4.2 * SR)
    roar = circ(noise(n), bell(120, 1.0)) * slow(n, 5, 0.32)
    lick = circ(noise(n), bell(480, 0.9)) * slow(n, 9, 0.6)
    air = circ(noise(n), bell(3000, 0.9)) * slow(n, 8, 0.35)
    snaps = np.zeros(n)
    for _ in range(230):
        s = band(noise(400), rng.uniform(500, 2200), 9000, 1) * np.exp(-np.arange(400) / rng.uniform(14, 70))
        add_at(snaps, unit(s), rng.integers(n), min(5, rng.pareto(1.5) + 0.15))
    for _ in range(9):
        add_at(snaps, hit(0.1, 0.0012, [(rng.uniform(150, 300), 0.014, 1), (rng.uniform(500, 1200), 0.008, 0.7)]), rng.integers(n), rng.uniform(1.5, 3.5))
    return roar / roar.std() + 0.55 * lick / lick.std() + 0.16 * air / air.std() + 0.5 * np.clip(snaps / snaps.std(), -9, 9)


@sound('limiter', 'exhaust popping as an engine hits its rev limit, loop to lay over an engine', level=-15, loop=True, bands=(6, 38, 42, 11, 3))
def limiter():
    cuts = 18
    n = int(1.2 * SR)
    out = np.zeros(n)
    for k in range(cuts):
        s = band(noise(int(0.035 * SR)), 140, 3800) * np.exp(-T(0.035) / 0.006)
        s = unit(s) + 0.8 * thump(0.035, 230, 110, 0.01, 0.012)
        add_at(out, s, (k + rng.normal(0, 0.05)) * n / cuts, rng.uniform(0.55, 1))
    return out


# ---- badminton ----------------------------------------------------------------------------------------------


@sound('racket-soft', 'a shuttlecock tapped gently off the strings', level=-20, takes=3, bands=(1, 14, 76, 8, 1))
def racket_soft(i):
    k = (1, 0.94, 1.07)[i - 1]
    bed = hit(0.16, 0.0011, [(590 * k, 0.011, 1), (1010 * k, 0.013, 0.7), (1620 * k, 0.007, 0.25), (265 * k, 0.012, 0.45)])
    cork = band(noise(int(0.02 * SR)), 350, 1700) * np.exp(-T(0.02) / 0.004)
    y = mix(0.16, (bed, 0, 1), (unit(cork), 0, 0.22))
    return fade(room(band(y, 150, 3200), 0.22, 0.07, 2500)[: int(0.34 * SR)], 0, 0.15)


@sound('racket-hard', 'a smash: the sharp crack of a shuttlecock hit hard', level=-12, takes=3, bands=(2, 9, 36, 34, 19))
def racket_hard(i):
    k = (1, 0.95, 1.06)[i - 1]
    bed = hit(0.2, 0.00045, [(1180 * k, 0.017, 1), (1930 * k, 0.012, 0.95), (2870 * k, 0.009, 0.8), (4350 * k, 0.006, 0.6), (6400 * k, 0.004, 0.4), (430 * k, 0.012, 0.5)])
    snap = noise(int(0.03 * SR)) * np.exp(-T(0.03) / 0.0022)
    frame = hit(0.25, 0.002, [(172 * k, 0.03, 1), (338 * k, 0.02, 0.6)])
    y = mix(0.25, (bed, 0, 0.9), (unit(band(snap, 900, 12000)), 0, 0.9), (thump(0.08, 420, 190, 0.008, 0.014, 2.5), 0, 0.2), (frame, 0.001, 0.1))
    return fade(room(drive(y, 1.9), 0.6, 0.2, 6000)[: int(0.95 * SR)], 0, 0.45)


# One sound for each shot. A study of a world champion's hits put their main pitch in this order, high to low: smash,
# clear, drop, drive, lift, net (Guo et al. 2021). They're all equally loud here. The page sets how loud each hit is from
# how fast it leaves the racket, because that was measured: 81 dB for a smash, 61 dB for a drop (Hulsdunker et al. 2021).
SHOTS = {
    # name: (what, main pitch, how sharp the contact is, how much string ring, how much air and crack, length)
    'smash': ('a shuttlecock smashed off the strings', 1500, 0.0004, 1.0, 1.0, 0.8),
    'clear': ('a shuttlecock hit high and deep', 1240, 0.0006, 0.9, 0.62, 0.62),
    'drop': ('a shuttlecock sliced softly off the strings', 1040, 0.0007, 0.85, 0.3, 0.4),
    'drive': ('a shuttlecock punched flat over the net', 860, 0.0007, 0.8, 0.45, 0.45),
    'lift': ('a shuttlecock scooped up from low down', 700, 0.001, 0.85, 0.28, 0.45),
    'net': ('a shuttlecock nudged over the net', 540, 0.0013, 0.6, 0.1, 0.26),
}


def shot_sound(name, i):
    what, f, edge, ring, crack, long = SHOTS[name]
    k = (1, 0.955, 1.05)[i - 1]
    f = f * k
    # The strings ring at the main pitch and above it, and the frame hums underneath.
    bed = hit(0.22, edge, [(f, 0.016 * ring, 1), (f * 1.63, 0.011 * ring, 0.62), (f * 2.41, 0.008 * ring, 0.4 * crack + 0.1), (f * 3.7, 0.005, 0.32 * crack), (f * 0.42, 0.013, 0.16)])
    snap = noise(int(0.03 * SR)) * np.exp(-T(0.03) / (0.0016 + 0.0016 * crack))
    cork = band(noise(int(0.02 * SR)), f * 0.5, f * 2.2) * np.exp(-T(0.02) / 0.004)
    frame = hit(0.2, 0.002, [(176 * k, 0.026, 1), (342 * k, 0.018, 0.5)])
    y = mix(0.24, (bed, 0, 1), (unit(cork), 0, 0.2), (unit(band(snap, 1400 + 2200 * crack, 5000 + 7500 * crack)), 0, 0.85 * crack * crack), (frame, 0.001, 0.06 + 0.07 * crack))
    if crack > 0.4:
        y = drive(y, 1 + crack)
    return fade(room(band(y, 130, 3200 + 11000 * crack), 0.3 + 0.35 * crack, 0.06 + 0.13 * crack, 2600 + 3600 * crack)[: int(long * SR)], 0, long * 0.45)


for shot_name, shot_spec in SHOTS.items():
    sound(f'shot-{shot_name}', shot_spec[0], level=-13, takes=3)(lambda i, n=shot_name: shot_sound(n, i))


@sound('shoe', 'a rubber sole squeaking on a sports hall floor', level=-22, takes=3)
def shoe(i):
    d = (0.11, 0.075, 0.15)[i - 1]
    t = T(d)
    u = t / d
    f = (1250, 1580, 1050)[i - 1] * (1 + 0.16 * np.sin(np.pi * u) + 0.03 * np.sin(2 * np.pi * 61 * t))
    grip = np.sign(np.sin(2 * np.pi * np.cumsum(f) / SR)) * 0.5 + np.sin(2 * np.pi * np.cumsum(f * 2.01) / SR) * 0.35
    y = band(grip * (0.7 + 0.3 * band(noise(len(t)), 20, 140)), 700, 5200) + 0.12 * band(noise(len(t)), 1500, 6000)
    return fade(room(y * np.sin(np.pi * u) ** 0.7, 0.5, 0.12, 4000)[: int((d + 0.25) * SR)], 0.004, 0.12)


@sound('swing', 'a racket swished through the air', level=-20, takes=2)
def swing(i):
    d = (0.3, 0.22)[i - 1]
    t = T(d)
    u = t / d
    f = 700 + (1900, 2700)[i - 1] * np.sin(np.pi * u) ** 2
    x = noise(len(t))
    # A narrow band that follows the speed of the racket head.
    y = np.zeros(len(t))
    lowp = bandp = 0.0
    for n in range(len(t)):
        g = 2 * np.sin(np.pi * min(0.24, f[n] / SR))
        lowp += g * bandp
        high = x[n] - lowp - 0.42 * bandp
        bandp += g * high
        y[n] = bandp
    return fade(y * np.sin(np.pi * u) ** 2.4, 0.005, 0.03)


@sound('shuttle-floor', 'a shuttlecock landing on its cork', level=-22, takes=2, bands=(3, 33, 51, 11, 2))
def shuttle_floor(i):
    k = (1, 1.12)[i - 1]
    tap = hit(0.09, 0.0008, [(345 * k, 0.009, 1), (770 * k, 0.007, 0.8), (1490 * k, 0.004, 0.4)])
    brush = band(noise(int(0.09 * SR)), 2200, 7000) * np.exp(-T(0.09) / 0.02)
    y = mix(0.32, (tap, 0, 1), (unit(brush), 0.004, 0.06), (tap, 0.105 - 0.012 * i, 0.32), (unit(brush), 0.11, 0.05), (tap, 0.17 - 0.015 * i, 0.12))
    return fade(y, 0, 0.1)


@sound('net-1', 'a shuttlecock caught by the net', level=-22, bands=(8, 24, 45, 19, 4))
def net():
    t = T(0.42)
    mesh = band(noise(len(t)), 500, 3600) * np.minimum(1, t / 0.015) * np.exp(-t / 0.075)
    cord = hit(0.42, 0.006, [(96, 0.05, 1), (188, 0.035, 0.6), (330, 0.02, 0.35)])
    return fade(mix(0.42, (unit(mesh), 0, 0.55), (cord, 0.004, 0.75), (unit(mesh), 0.13, 0.14)), 0, 0.15)


@sound('hall', 'a quiet sports hall with the air conditioning on, loop', level=-30, loop=True, rate=64)
def hall():
    n = int(7.0 * SR)
    t = np.arange(n) / SR
    fan = circ(noise(n), bell(170, 1.1)) * slow(n, 0.8, 0.1)
    air = circ(noise(n), bell(1100, 1.0))
    hum = sum(g * np.sin(2 * np.pi * f * t) for f, g in ((50, 0.5), (100, 1), (200, 0.35), (300, 0.2)))
    far = np.zeros(n)
    for at, g in ((0.9, 1), (2.7, 0.6), (3.1, 0.5), (5.3, 0.8)):  # someone moving at the far end
        add_at(far, room(band(thump(0.12, 160, 95, 0.02, 0.03), hi=500), 0.9, 0.9, 900), at * SR, g)
    return fan / fan.std() + 0.22 * air / air.std() + 0.1 * hum / hum.std() + 0.22 * far / (np.abs(far).max() + 1e-9) * 3


# ---- feather room -------------------------------------------------------------------------------------------


@sound('pump', 'a vacuum pump running, loop', level=-20, loop=True, bands=(30, 37, 25, 6.6, 1.4))
def pump():
    n = int(2.4 * SR)
    t = np.arange(n) / SR
    y = np.zeros(n)
    for f, g in ((25, 0.4), (50, 1), (100, 0.9), (150, 0.35), (200, 0.4), (300, 0.2), (400, 0.16), (600, 0.08)):
        y += g * np.sin(2 * np.pi * f * t + rng.uniform(0, 6))
    vane = np.zeros(n)
    for k in range(60):  # vanes passing the port
        add_at(vane, hit(0.05, 0.0014, [(310, 0.008, 1), (720, 0.005, 0.7), (1350, 0.003, 0.4)]), (k + rng.normal(0, 0.03)) * n / 60, rng.uniform(0.6, 1) * (1.2 if k % 2 else 0.8))
    wind = circ(noise(n), bell(800, 1.1)) * slow(n, 5, 0.18)
    return y / y.std() + 0.45 * vane / vane.std() + 0.24 * wind / wind.std()


@sound('air-in', 'air rushing back into a room', level=-16)
def air_in():
    d = 2.3
    t = T(d)
    u = t / d
    x = noise(len(t))
    out = np.zeros(len(t))
    # It whistles in fast through a small valve, then slows and drops as the room fills.
    for f, w, a in ((4200, 0.0, 1.0), (2300, 0.12, 0.9), (1200, 0.25, 0.8), (560, 0.38, 0.75), (240, 0.45, 0.6)):
        env = np.exp(-(((u - w - 0.08) / (0.24 + w * 0.4)) ** 2))
        out += unit(band(x, f * 0.7, f * 1.4)) * env * a
    out *= np.minimum(1, t / 0.04) * (1 - u) ** 0.8
    return fade(out, 0.01, 0.4)


@sound('drop', 'a release catch letting go', level=-18, bands=(1, 14, 66, 14, 5))
def drop():
    a = hit(0.08, 0.0004, [(1650, 0.005, 1), (3100, 0.0035, 0.8), (5200, 0.002, 0.4), (620, 0.006, 0.5)])
    b = hit(0.1, 0.0009, [(480, 0.011, 1), (980, 0.008, 0.7), (2100, 0.004, 0.4)])
    return fade(mix(0.16, (a, 0, 0.7), (b, 0.028, 1)), 0, 0.05)


@sound('feather-land', 'a feather touching the floor', level=-34)
def feather_land():
    t = T(0.22)
    y = band(noise(len(t)), 1800, 7000) * np.sin(np.pi * np.minimum(1, t / 0.2)) ** 2
    return fade(unit(y) + 0.12 * mix(0.22, (hit(0.04, 0.002, [(900, 0.004, 1)]), 0.05, 1)), 0.02, 0.06)


def ball(i):
    k = (1, 0.93)[i - 1]
    floor = hit(0.7, 0.0032, [(68 * k, 0.09, 1), (104 * k, 0.075, 0.9), (157 * k, 0.05, 0.7), (243 * k, 0.03, 0.5), (390 * k, 0.018, 0.35), (720 * k, 0.009, 0.18)])
    boards = scatter(0.7, [hit(0.05, 0.0015, [(420, 0.009, 1), (880, 0.006, 0.5)])], 5, 0.03, 0.06)
    return mix(0.7, (drive(floor, 1.7), 0, 1), (thump(0.3, 130, 62, 0.02, 0.06, 2), 0, 0.6), (band(rec('brk/wood_hit_02'), hi=900), 0, 0.4), (boards, 0, 0.12))


@sound('ball-floor', 'a heavy steel ball landing on a wooden floor', level=-11, takes=2, bands=(52, 35, 11.6, 1.2, 0.2))
def ball_floor(i):
    return fade(band(ball(i), 38, 3000), 0, 0.3)


@sound('ball-quiet', 'the same steel ball, heard only through the floor', level=-22)
def ball_quiet():
    return fade(band(band(ball(1), 40, 170, 3), hi=230, order=3), 0.004, 0.35)


make_engines()


# ---- writing ------------------------------------------------------------------------------------------------


def level_of(x, loop):
    """Loudest 50 ms for one-shots, average for loops, in dBFS. Bass counts for less, as it does for ears."""
    y = band(np.concatenate([x[-SR // 4 :], x]) if loop else x, 90, 12000, 1)
    y = y[SR // 4 :] if loop else y
    if loop:
        return 20 * np.log10(np.sqrt((y**2).mean()) + 1e-12)
    n = int(0.05 * SR)
    p = np.convolve(y**2, np.ones(n) / n, 'full')
    return 10 * np.log10(p.max() + 1e-12)


def limit(x, ceiling=0.8):  # MP3 adds about 1 dB of overshoot
    """Rounds off peaks above about half of the ceiling's headroom, so nothing clips."""
    knee = ceiling * 0.7
    a = np.abs(x)
    over = a > knee
    y = x.copy()
    y[over] = np.sign(x[over]) * (knee + (ceiling - knee) * np.tanh((a[over] - knee) / (ceiling - knee)))
    return y


def write(name, spec):
    global rng
    rng = np.random.default_rng(zlib.crc32(name.encode()))
    used.clear()
    x = np.asarray(spec['make'](), float)
    x = x - x.mean()
    loop = spec['loop']
    if spec.get('bands'):
        x = balance(tame(x) if spec.get('engine') else x, spec['bands'], loop)
    if spec.get('engine'):
        x = tame(x)
    x = limit(x * 10 ** ((spec['level'] - level_of(x, loop)) / 20))
    if loop:  # Start where the wave crosses zero, going up.
        z = np.flatnonzero((x[:-1] <= 0) & (x[1:] > 0))
        x = np.roll(x, -z[np.argmin(np.abs(x[z]) + np.abs(x[z + 1]))])
    path = os.path.join(LIB, name + '.mp3')
    tmp = path + '.tmp'
    subprocess.run(
        ['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '1', '-ar', str(SR), '-i', '-', '-c:a', 'libmp3lame', '-b:a', f'{spec.get("rate", 96)}k', '-f', 'mp3', tmp],
        input=x.astype(np.float32).tobytes(),
        check=True,
    )
    os.replace(tmp, path)
    entry = {'file': f'physics/{name}.mp3', 'what': spec['what']}
    if used:
        main = used[0] if 'brk' not in used else 'brk'
        others = [PACKS[p] for p in used if p != main]
        by = {a for a, _ in others}
        plus = f', with more CC0 sounds from {" and ".join(u for _, u in others)}' + (f' ({", ".join(sorted(by))})' if by - {PACKS[main][0]} else '') if others else ''
        alone = name == 'starter'
        entry |= {
            'author': PACKS[main][0],
            'source': PACKS[main][1],
            'license': 'CC0 1.0',
            'licenseUrl': 'https://creativecommons.org/publicdomain/zero/1.0/',
            'changes': 'cut, filtered, levelled, MP3' if alone else f'cut, slowed or sped up, layered with sounds made in code{plus}, filtered, levelled, MP3',
        }
    else:
        entry |= {'author': 'Components lab', 'source': '', 'license': 'Own work (made in code)', 'licenseUrl': '', 'changes': 'generated in code, ' + ('looped, ' if loop else '') + 'levelled, MP3'}
    return entry | {'usedIn': ['/physics'], 'bytes': os.path.getsize(path)}


def main():
    global packs_dir
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('--packs', required=True, help='folder with the unpacked recordings')
    p.add_argument('names', nargs='*', help='only these, or everything starting with them')
    a = p.parse_args()
    packs_dir = a.packs
    os.makedirs(LIB, exist_ok=True)
    wanted = [n for n in SOUNDS if not a.names or any(n == w or n.startswith(w + '-') for w in a.names)]
    if not wanted:
        sys.exit('No sound has that name.')
    made = {}
    for n in wanted:
        made[f'physics/{n}.mp3'] = write(n, SOUNDS[n])
    old = json.load(open(CREDITS)) if os.path.exists(CREDITS) else []
    known = {f'physics/{n}.mp3' for n in SOUNDS}
    every = {c['file']: c for c in old if c['file'] in known} | made
    with open(CREDITS, 'w') as f:
        text = json.dumps([every[k] for k in sorted(every)], indent=2, ensure_ascii=False)
        f.write(text.replace('[\n      "/physics"\n    ]', '["/physics"]') + '\n')  # as Prettier writes it
    print(f'{len(made)} made, {len(every)} in all, {sum(c["bytes"] for c in every.values()) / 1024:.0f} KB')


if __name__ == '__main__':
    main()
