/**
 * Draws the pictures and car shots used by the taste test. Everything here is made up from maths:
 * no photos, no real car. See the README of the taste test for how to run it.
 *
 *   render <scene> <time 0-1> <width> <height> <samples> <out.pfm>
 */
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

using F = float;
struct V {
  F x = 0, y = 0, z = 0;
};
static V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static V operator*(V a, F s) { return {a.x * s, a.y * s, a.z * s}; }
static V operator*(V a, V b) { return {a.x * b.x, a.y * b.y, a.z * b.z}; }
static V operator-(V a) { return {-a.x, -a.y, -a.z}; }
static F dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static F len(V a) { return std::sqrt(dot(a, a)); }
static V norm(V a) { return a * (1 / std::max(len(a), 1e-9f)); }
static F clampf(F v, F a, F b) { return v < a ? a : v > b ? b : v; }
static F mix(F a, F b, F t) { return a + (b - a) * t; }
static V mix(V a, V b, F t) { return a + (b - a) * t; }
static F smooth(F a, F b, F x) {
  F t = clampf((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
static F fract(F x) { return x - std::floor(x); }
static F smin(F a, F b, F k) {
  F h = std::max(k - std::fabs(a - b), 0.f) / k;
  return std::min(a, b) - h * h * k * 0.25f;
}
static F smax(F a, F b, F k) { return -smin(-a, -b, k); }

struct Rng {
  uint64_t s;
  F next() {
    s ^= s << 13;
    s ^= s >> 7;
    s ^= s << 17;
    return (F)((s >> 40) / 16777216.0);
  }
};

static F hash(int x, int y) {
  uint32_t h = (uint32_t)x * 374761393u + (uint32_t)y * 668265263u;
  h = (h ^ (h >> 13)) * 1274126177u;
  return (F)((h ^ (h >> 16)) & 0xffffff) / 16777216.f;
}
static F noise(F x, F y) {
  int ix = (int)std::floor(x), iy = (int)std::floor(y);
  F fx = x - ix, fy = y - iy;
  F ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  return mix(mix(hash(ix, iy), hash(ix + 1, iy), ux), mix(hash(ix, iy + 1), hash(ix + 1, iy + 1), ux), uy);
}
static F fbm(F x, F y, int oct) {
  F a = 0.5f, sum = 0;
  for (int i = 0; i < oct; i++) {
    sum += a * noise(x, y);
    F nx = 1.6f * x + 1.2f * y + 11.3f, ny = -1.2f * x + 1.6f * y + 4.7f;
    x = nx;
    y = ny;
    a *= 0.5f;
  }
  return sum;
}

/** A smooth curve through points, for the lines of the car. */
struct Curve {
  std::vector<F> x, y, m;
  Curve(std::vector<F> xs, std::vector<F> ys) : x(xs), y(ys), m(xs.size()) {
    size_t n = x.size();
    std::vector<F> d(n - 1);
    for (size_t i = 0; i + 1 < n; i++) d[i] = (y[i + 1] - y[i]) / (x[i + 1] - x[i]);
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for (size_t i = 1; i + 1 < n; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]);
  }
  F at(F v) const {
    size_t n = x.size();
    if (v <= x[0]) return y[0] + m[0] * (v - x[0]);
    if (v >= x[n - 1]) return y[n - 1] + m[n - 1] * (v - x[n - 1]);
    size_t i = 0;
    while (v > x[i + 1]) i++;
    F h = x[i + 1] - x[i], t = (v - x[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * y[i + 1] +
           (t3 - t2) * h * m[i + 1];
  }
};

enum Mat { NONE, PLASTER, GRAPHITE, WALL, PAINT, GLASS, TYRE, RIM, DARK, LED, DRL, FLOOR, ROAD, GLOW, CLAY, GAP, BRASS, SAND, WATER, ROCK };
struct Surf {
  V albedo{0.5f, 0.5f, 0.5f};
  V emit{};
  F f0 = 0.04f, rough = 0.5f, metal = 0;
};
struct Dist {
  F d = 1e9;
  int m = NONE;
};
static void add(Dist &a, F d, int m) {
  if (d < a.d) a = {d, m};
}

struct Rect {
  V c, u, v, n;
  F hu, hv;
  V L;
  bool seen = false; // Whether the camera sees it directly.
};

static std::string scene;
static F T = 0;
static F spin = 0;
static std::vector<Rect> lights;
static V sunDir, sunCol;
static bool hasSun = false;
static F marchScale = 1, maxDist = 60;

// ---------------------------------------------------------------- the car

static const Curve deck({-2.32f, -2.15f, -1.75f, -1.25f, -0.4f, 0.4f, 1.0f, 1.5f, 1.95f, 2.3f},
                        {0.86f, 0.95f, 0.935f, 0.975f, 0.925f, 0.885f, 0.85f, 0.79f, 0.68f, 0.5f});
static const Curve roof({-2.1f, -1.7f, -1.1f, -0.55f, -0.1f, 0.25f, 0.65f, 1.1f},
                        {0.88f, 0.985f, 1.13f, 1.215f, 1.235f, 1.2f, 1.07f, 0.83f});
static const Curve plan({-2.35f, -2.05f, -1.35f, -0.5f, 0.4f, 1.3f, 1.8f, 2.15f, 2.4f},
                        {0.74f, 0.9f, 0.985f, 0.915f, 0.9f, 0.965f, 0.89f, 0.7f, 0.38f});

static const F WHEEL_X = 1.36f, WHEEL_R = 0.352f;

static Dist wheel(V p, F side) {
  Dist o;
  F r = std::sqrt(p.x * p.x + p.y * p.y);
  F z = p.z * side; // Outwards is positive.
  auto box = [&](F cr, F cz, F hr, F hz, F round) {
    F dx = std::fabs(r - cr) - hr, dz = std::fabs(z - cz) - hz;
    return std::sqrt(std::max(dx, 0.f) * std::max(dx, 0.f) + std::max(dz, 0.f) * std::max(dz, 0.f)) +
           std::min(std::max(dx, dz), 0.f) - round;
  };
  add(o, box(0.307f, 0, 0.022f, 0.102f, 0.023f), TYRE);
  add(o, box(0.27f, 0.02f, 0.006f, 0.1f, 0.004f), RIM);
  add(o, box(0.0f, -0.03f, 0.262f, 0.004f, 0.002f), DARK);
  add(o, box(0.0f, 0.0f, 0.165f, 0.006f, 0.003f), BRASS);
  if (r < 0.32f) {
    const F n = 10;
    F a = std::atan2(p.y, p.x) + spin * side;
    F step = 6.2831853f / n;
    F k = a / step;
    F local = (k - std::floor(k + 0.5f)) * step;
    F across = std::fabs(r * std::sin(local));
    F along = r * std::cos(local);
    F face = 0.055f + 0.05f * smooth(0.03f, 0.26f, r); // Concave.
    F width = mix(0.017f, 0.011f, clampf(along / 0.26f, 0, 1));
    F d = std::max(std::max(across - width, std::fabs(z - face) - 0.012f), r - 0.268f);
    add(o, d - 0.003f, RIM);
    add(o, box(0, 0.05f, 0.035f, 0.022f, 0.006f), RIM);
  }
  return o;
}

static Dist car(V p) {
  Dist o;
  F az = std::fabs(p.z);
  // Skip the detail while far away.
  V q{std::fabs(p.x) - 2.4f, std::fabs(p.y - 0.65f) - 0.68f, az - 1.05f};
  F far = std::max(q.x, std::max(q.y, q.z));
  if (far > 0.3f) return {far - 0.02f, PAINT};

  F top = (p.y - deck.at(p.x) + 0.035f * (az / 0.9f) * (az / 0.9f)) * 0.93f;
  F y = p.y;
  F w = plan.at(p.x);
  F shoulder = 0.66f + 0.05f * p.x * 0.2f;
  F tuck = y > shoulder ? 0.55f * (y - shoulder) * (y - shoulder) + 0.12f * (y - shoulder)
                        : 0.34f * (shoulder - y) * (shoulder - y);
  // A scoop along the door, so light has something to run along.
  F scoop = 0.034f * std::exp(-std::pow((y - 0.47f) / 0.12f, 2.f)) * std::exp(-std::pow((p.x + 0.05f) / 0.85f, 4.f));
  F side = (az - (w - tuck - scoop)) * 0.93f;
  F nose = (p.x - (2.33f - 0.55f * (y - 0.42f) * (y - 0.42f) - 0.16f * az * az)) * 0.92f;
  F tail = (-p.x - (2.27f - 0.5f * std::max(0.78f - y, 0.f) * 0.42f - 0.09f * az * az - (y > 0.8f ? 0.1f * (y - 0.8f) : 0))) * 0.92f;
  F under = 0.15f - y + 0.05f * smooth(1.6f, 2.3f, std::fabs(p.x));
  F body = smax(smax(smax(top, side, 0.09f), smax(nose, tail, 0.02f), 0.075f), under, 0.03f);

  // Glass and roof in one piece.
  F rt = (y - roof.at(p.x) + 0.05f * az * az) * 0.86f;
  F rw = 0.77f - 0.46f * std::max(y - 0.86f, 0.f) - 0.028f * (p.x + 0.3f) * (p.x + 0.3f);
  F cabin = smax(smax(rt, (az - rw) * 0.9f, 0.1f), 0.8f - y, 0.02f);

  // Arches with a small lip.
  F ax = std::fabs(p.x) - WHEEL_X;
  F ar = std::sqrt(ax * ax + (y - WHEEL_R) * (y - WHEEL_R));
  F arch = std::max(ar - 0.405f, 0.62f - az);
  F lip = 0.02f * std::exp(-std::pow((ar - 0.44f) / 0.045f, 2.f)) * (az > 0.6f ? 1.f : 0.f);
  body = std::max(body - lip, -arch);
  bool inArch = -arch > body - 0.004f && ar < 0.42f;

  // Panel gaps: doors, bonnet and boot.
  F gap = 1e9;
  if (y > 0.24f && az > 0.5f) {
    F d1 = std::fabs(p.x - (0.72f - 0.12f * smooth(0.5f, 0.85f, y))), d2 = std::fabs(p.x + 0.62f + 0.25f * (y - 0.6f));
    gap = std::min(d1, d2);
    if (p.x < 0.72f && p.x > -0.68f) gap = std::min(gap, std::fabs(y - 0.25f));
  }
  if (az < 0.66f && y > 0.6f) gap = std::min(gap, std::fabs(p.x - 1.98f + 0.1f * az * az * 2.5f));
  body += 0.007f * (1 - smooth(0.002f, 0.0075f, gap));

  int m = inArch ? DARK : PAINT;
  // Rear light: one thin bar across the back that wraps the corners.
  if (p.x < -1.93f && std::fabs(y - 0.79f - 0.012f * az) < 0.013f) m = LED;
  // Front: a low, thin blade each side.
  if (p.x > 1.55f && az > 0.42f && std::fabs(y - (0.585f + 0.05f * (az - 0.42f) - 0.03f * (2.1f - p.x))) < 0.009f) m = DRL;
  // Lower grille and rear diffuser.
  if (p.x > 1.7f && y < 0.38f && y > 0.24f && az < 0.72f) m = DARK;
  if (p.x < -1.9f && y < 0.42f) m = DARK;
  if (y < 0.21f) m = DARK;
  add(o, body, m);
  add(o, cabin, GLASS);
  // Thin mirror each side.
  V mp{p.x - 0.62f, y - 0.93f, az - 0.9f};
  F mir = len({mp.x / 0.1f, mp.y / 0.045f, mp.z / 0.09f});
  add(o, (mir - 1) * 0.04f, PAINT);

  for (F sx : {-WHEEL_X, WHEEL_X})
    if (std::fabs(p.x - sx) < 0.5f && az > 0.5f) {
      F s = p.z > 0 ? 1 : -1;
      Dist wd = wheel({p.x - sx, y - WHEEL_R, p.z - s * 0.79f}, s);
      if (wd.d < o.d) o = wd;
    }
  return o;
}

// ---------------------------------------------------------------- still pictures

static F duneH(F x, F z) {
  // Ridges with a sharp crest: gentle on one side, steep on the other.
  F wx = x + 2.4f * fbm(x * 0.12f + 3, z * 0.12f, 3), wz = z + 2.0f * fbm(x * 0.1f, z * 0.1f + 9, 3);
  F a = fract(wx * 0.085f + wz * 0.05f + 0.1f);
  F crest = a < 0.68f ? a / 0.68f : (1 - a) / 0.32f;
  crest = crest * crest * (3 - 2 * crest);
  F h = 2.9f * crest * (0.45f + 0.75f * fbm(x * 0.06f + 7, z * 0.06f, 3));
  F far = smooth(18, 46, -z);
  h += far * 3.4f * fbm(x * 0.05f + 20, z * 0.05f, 4);
  F rip = std::sin(wx * 9 + 5 * fbm(x * 0.5f, z * 0.5f, 3) + wz * 4.0f);
  return h + 0.011f * rip * (1 - far);
}
static F seaH(F x, F z) {
  F h = 0;
  F a = 0.17f, f = 0.32f;
  for (int i = 0; i < 6; i++) {
    F ang = 1.35f + 0.5f * std::sin(i * 2.4f);
    F ph = (x * std::cos(ang) + z * std::sin(ang)) * f + i * 1.9f + 1.4f * noise(x * f * 0.6f + i * 9, z * f * 0.6f);
    F s = 1 - std::fabs(std::sin(ph));
    h += a * s * s;
    a *= 0.53f;
    f *= 1.93f;
  }
  return h;
}

static Dist map(V p) {
  Dist o;
  if (scene == "still") {
    add(o, p.y, WALL);
    F back = smax(-(p.z + 2.6f), -1e3f, 0.1f);
    add(o, -smax(-p.y, back, 1.6f) > 0 ? 1e9f : 1e9f, WALL);
    // Seamless paper: the floor curves up into the wall.
    F r = 1.3f, bz = p.z + 2.7f;
    F sweep = bz < r && p.y < r ? r - std::sqrt((bz - r) * (bz - r) + (p.y - r) * (p.y - r)) : std::min(p.y, bz);
    add(o, sweep, WALL);
    add(o, len(p - V{0.62f, 0.42f, 0.35f}) - 0.42f, PLASTER);
    // Steps.
    for (int i = 0; i < 4; i++) {
      V q{std::fabs(p.x + 0.95f - i * 0.17f) - (0.68f - i * 0.17f), std::fabs(p.y - 0.13f - i * 0.26f) - 0.13f, std::fabs(p.z + 0.35f) - 0.42f};
      F d = len({std::max(q.x, 0.f), std::max(q.y, 0.f), std::max(q.z, 0.f)}) + std::min(std::max(q.x, std::max(q.y, q.z)), 0.f);
      add(o, d - 0.006f, PLASTER);
    }
    // Arch.
    V a = p - V{0.75f, 0, -1.05f};
    F rr = std::sqrt(a.x * a.x + std::max(a.y - 0.95f, 0.f) * std::max(a.y - 0.95f, 0.f));
    F arch = std::max(std::fabs(rr - 0.62f) - 0.17f, std::fabs(a.z) - 0.24f);
    add(o, arch, PLASTER);
    add(o, len(p - V{-0.1f, 0.155f, 0.85f}) - 0.155f, GRAPHITE);
    V c = p - V{-0.36f, 1.04f + 0.3f, -0.35f};
    F cr = std::sqrt(c.x * c.x + c.z * c.z);
    add(o, std::max((cr - 0.2f * (0.5f - c.y / 0.6f)) * 0.93f, std::fabs(c.y) - 0.3f), GRAPHITE);
  } else if (scene == "stair") {
    add(o, p.y, PLASTER);
    F d = 1e9;
    for (int i = 0; i < 9; i++) {
      V q{std::fabs(p.x + 1.9f - i * 0.46f) - 0.24f, p.y - 0.3f * (i + 1), std::fabs(p.z + 1.2f) - 1.0f};
      d = std::min(d, std::max(q.x, std::max(q.y, q.z)));
    }
    add(o, d, PLASTER);
    // Back wall with a round opening, and a tall fin.
    F hole = std::sqrt((p.x + 0.95f) * (p.x + 0.95f) + (p.y - 3.05f) * (p.y - 3.05f)) - 0.86f;
    F wall = std::max(std::max(std::fabs(p.z + 2.5f) - 0.3f, p.y - 5.2f), -hole);
    add(o, wall, PLASTER);
    V f{std::fabs(p.x - 2.75f) - 0.16f, p.y - 3.6f, std::fabs(p.z + 1.5f) - 0.9f};
    add(o, std::max(f.x, std::max(f.y, f.z)), CLAY);
    add(o, len(p - V{-2.05f, 0.34f, 0.55f}) - 0.34f, CLAY);
  } else if (scene == "lamp") {
    add(o, p.y, WALL);
    add(o, p.z + 1.5f, WALL);
    F r = std::sqrt(p.x * p.x + p.z * p.z);
    add(o, std::max(r - 0.33f, std::fabs(p.y - 0.022f) - 0.022f) - 0.008f, BRASS);
    // A stem that leans, and a dome.
    V a{0, 0.03f, 0}, b{0.16f, 1.12f, 0};
    V pa = p - a, ba = b - a;
    F h = clampf(dot(pa, ba) / dot(ba, ba), 0, 1);
    add(o, len(pa - ba * h) - 0.016f, BRASS);
    V c = p - V{-0.02f, 1.2f, 0};
    F cr = len(c);
    F tilt = c.y * 0.96f + c.x * 0.28f;
    add(o, std::max(std::max(cr - 0.4f, -(cr - 0.385f)), -tilt), GRAPHITE);
    add(o, len(c - V{-0.02f, 0.05f, 0}) - 0.15f, GLOW);
    V k = p - V{-0.85f, 0.16f, 0.12f};
    F kr = std::sqrt(k.x * k.x + k.z * k.z);
    add(o, std::max(std::max(kr - 0.15f, std::fabs(k.y) - 0.16f), -std::max(kr - 0.135f, -k.y - 0.13f)), PLASTER);
    for (int i = 0; i < 3; i++) {
      F an = 0.12f * (i - 1) + 0.05f;
      V q = p - V{0.86f, 0.035f + i * 0.07f, 0.05f};
      V e{std::fabs(q.x * std::cos(an) + q.z * std::sin(an)) - 0.3f + i * 0.02f, std::fabs(q.y) - 0.032f, std::fabs(-q.x * std::sin(an) + q.z * std::cos(an)) - 0.21f};
      add(o, std::max(e.x, std::max(e.y, e.z)) - 0.003f, i == 1 ? CLAY : i == 2 ? GRAPHITE : PLASTER);
    }
  } else if (scene == "dune") {
    add(o, (p.y - duneH(p.x, p.z)) * 0.6f, SAND);
  } else if (scene == "sea") {
    add(o, (p.y - seaH(p.x, p.z)) * 0.6f, WATER);
  } else { // Car shots.
    add(o, p.y, scene == "roll" ? ROAD : FLOOR);
    Dist c = car(p);
    if (c.d < o.d) o = c;
  }
  return o;
}

static V normal(V p, F e) {
  F a = map(p + V{e, -e, -e}).d, b = map(p + V{-e, -e, e}).d, c = map(p + V{-e, e, -e}).d, d = map(p + V{e, e, e}).d;
  return norm(V{a - b - c + d, -a - b + c + d, -a + b - c + d});
}

static V env(V d) {
  if (scene == "still") return V{0.62f, 0.66f, 0.72f} * (0.32f + 0.25f * std::max(d.y, 0.f));
  if (scene == "stair") {
    F y = std::max(d.y, 0.f);
    return mix(V{0.78f, 0.82f, 0.86f}, V{0.26f, 0.42f, 0.66f}, smooth(0, 0.8f, y)) * 0.42f;
  }
  if (scene == "lamp") return V{0.35f, 0.42f, 0.55f} * 0.035f;
  if (scene == "dune") {
    F y = std::max(d.y, 0.f);
    V c = mix(V{0.98f, 0.82f, 0.68f}, V{0.34f, 0.46f, 0.6f}, smooth(-0.02f, 0.5f, y));
    return c * 0.72f + V{1, 0.7f, 0.45f} * 0.35f * std::pow(std::max(dot(d, sunDir), 0.f), 12.f);
  }
  if (scene == "sea") {
    F y = std::max(d.y, 0.f);
    V c = mix(V{0.86f, 0.8f, 0.76f}, V{0.36f, 0.47f, 0.58f}, smooth(0, 0.42f, y));
    F cl = fbm(d.x * 3 / (y + 0.14f) + 2, 5.f / (y + 0.14f), 5);
    c = mix(c, V{0.92f, 0.84f, 0.8f}, smooth(0.45f, 0.75f, cl) * 0.5f * smooth(0, 0.12f, y));
    F s = std::max(dot(d, sunDir), 0.f);
    return c * 0.8f + V{1.f, 0.78f, 0.55f} * (0.5f * std::pow(s, 30.f) + 0.9f * std::pow(s, 400.f)) +
           V{1.f, 0.88f, 0.7f} * (s > 0.99955f ? 14.f : 0.f);
  }
  if (scene == "roll") {
    // Dusk, with everything beyond the road smeared by speed. The pattern repeats once per loop.
    F y = d.y, a = std::atan2(d.x, -d.z);
    F u = a * 1.35f - T; // One turn of the loop moves it by one repeat.
    V sky = mix(V{1.0f, 0.62f, 0.42f}, V{0.2f, 0.28f, 0.42f}, smooth(0.02f, 0.42f, y)) * 0.62f;
    if (y > -0.3f && d.z < 0.2f) {
      auto rep = [&](F x, F n) { return noise(fract(x) * n, 3.7f) * (1 - smooth(0.85f, 1, fract(x))) + noise(0, 3.7f) * smooth(0.85f, 1, fract(x)); };
      F ridge = 0.075f + 0.085f * rep(u, 4) + 0.03f * rep(u + 0.37f, 9);
      F m = 1 - smooth(ridge - 0.02f, ridge + 0.02f, y);
      F streak = rep(u * 1.f + 0.2f, 7) * noise(3.1f, y * 90) ;
      V land = mix(V{0.035f, 0.04f, 0.055f}, V{0.16f, 0.12f, 0.11f}, streak);
      sky = mix(sky, land, m);
      // Lights along the road, drawn out into lines.
      for (int i = 0; i < 5; i++) {
        F ly = 0.028f + 0.019f * i + 0.006f * hash(i, 4), on = smooth(0.42f, 0.8f, noise(fract(u + i * 0.23f) * 5, i * 7.3f));
        on *= smooth(0, 0.1f, fract(u + i * 0.23f)) * (1 - smooth(0.9f, 1, fract(u + i * 0.23f)));
        V c = i % 2 ? V{1.f, 0.72f, 0.4f} : V{0.85f, 0.92f, 1.f};
        sky = sky + c * (on * 1.1f * std::exp(-std::pow((y - ly) / 0.0024f, 2.f)));
      }
    }
    return sky;
  }
  // A dark studio with a pale haze behind the car, so its outline reads.
  F back = scene == "sweep" ? std::exp(-std::pow(d.x / 0.34f, 2.f)) : 0.75f;
  F glow = std::exp(-std::pow((d.y - 0.02f) / 0.13f, 2.f)) * (d.y > -0.1f ? 1.f : 0.2f);
  return V{0.42f, 0.55f, 0.72f} * (0.012f + 0.085f * smooth(0.05f, 0.9f, d.y) + 0.17f * glow * back * (d.z < 0.2f || scene != "sweep" ? 1.f : 0.f));
}

static Surf surface(int m, V p, V &n, int b) {
  Surf s;
  switch (m) {
    case PLASTER:
      s.albedo = {0.78f, 0.76f, 0.73f};
      s.rough = 0.9f;
      s.f0 = 0.02f;
      break;
    case WALL:
      s.albedo = scene == "lamp" ? V{0.36f, 0.36f, 0.38f} : V{0.62f, 0.61f, 0.6f};
      s.f0 = 0.0f;
      break;
    case CLAY:
      s.albedo = {0.52f, 0.27f, 0.19f};
      s.f0 = 0.0f;
      break;
    case GRAPHITE:
      s.albedo = {0.035f, 0.036f, 0.04f};
      s.rough = 0.3f;
      break;
    case BRASS:
      s.albedo = {0.62f, 0.52f, 0.36f};
      s.metal = 1;
      s.f0 = 0.6f;
      s.rough = 0.32f;
      if (scene != "lamp") {
        s.albedo = {0.3f, 0.3f, 0.32f};
        s.rough = 0.4f;
      }
      break;
    case GLOW:
      s.emit = V{1.f, 0.78f, 0.52f} * (b == 0 ? 5.f : 0.f);
      break;
    case SAND: {
      s.albedo = V{0.62f, 0.44f, 0.31f} * (0.92f + 0.16f * noise(p.x * 40, p.z * 40));
      s.f0 = 0;
      break;
    }
    case WATER:
      s.albedo = {0.012f, 0.03f, 0.038f};
      s.f0 = 0.03f;
      s.rough = 0.05f;
      break;
    case PAINT:
      s.albedo = scene == "roll" ? V{0.055f, 0.06f, 0.07f} : V{0.05f, 0.056f, 0.066f};
      s.f0 = 0.07f;
      s.rough = 0.035f;
      break;
    case GLASS:
      s.albedo = {0.004f, 0.004f, 0.005f};
      s.f0 = 0.05f;
      s.rough = 0.015f;
      break;
    case TYRE:
      s.albedo = {0.018f, 0.018f, 0.018f};
      s.rough = 0.55f;
      break;
    case RIM:
      s.albedo = {0.42f, 0.43f, 0.45f};
      s.metal = 1;
      s.f0 = 0.5f;
      s.rough = 0.2f;
      break;
    case DARK:
      s.albedo = {0.01f, 0.01f, 0.01f};
      s.rough = 0.7f;
      break;
    case LED: {
      F on = scene == "rear" ? smooth(0.06f, 0.4f, T) : 1.f;
      s.emit = V{1.f, 0.03f, 0.018f} * (5.5f * on);
      s.albedo = {0.05f, 0.01f, 0.01f};
      break;
    }
    case DRL: {
      F on = scene == "front" ? smooth(0.1f, 0.35f, T) : 0.8f;
      s.emit = V{0.88f, 0.95f, 1.f} * (9 * on);
      break;
    }
    case FLOOR: {
      F wet = smooth(0.36f, 0.6f, fbm(p.x * 0.8f + 4, p.z * 0.8f, 4));
      s.albedo = {0.022f, 0.023f, 0.026f};
      s.f0 = 0.05f;
      s.rough = mix(0.32f, 0.06f, wet);
      F b = mix(0.05f, 0.006f, wet);
      n = norm(n + V{b * (noise(p.x * 60, p.z * 60) - 0.5f), 0, b * (noise(p.x * 60 + 30, p.z * 60) - 0.5f)});
      break;
    }
    case ROAD: {
      F g = noise(3.3f, p.z * 60) * 0.5f + noise(8.1f, p.z * 17) * 0.5f;
      s.albedo = V{0.055f, 0.056f, 0.06f} * (0.7f + 0.6f * g);
      F edge = std::fabs(p.z + 2.6f);
      if (edge < 0.07f) s.albedo = {0.5f, 0.5f, 0.48f};
      if (std::fabs(p.z - 1.75f) < 0.06f) s.albedo = {0.3f, 0.3f, 0.29f};
      s.f0 = 0.03f;
      s.rough = 0.45f;
      break;
    }
    default:
      break;
  }
  return s;
}

struct Hit {
  F t = -1;
  int m = NONE;
  V p, n;
};
static Hit march(V o, V d, F tmax) {
  Hit h;
  F t = 0.002f;
  for (int i = 0; i < 220 && t < tmax; i++) {
    V p = o + d * t;
    Dist s = map(p);
    F eps = 0.0004f * (1 + t * 0.6f);
    if (s.d < eps) {
      h.t = t;
      h.m = s.m;
      h.p = p;
      h.n = normal(p, std::max(0.0008f, 0.0006f * t));
      return h;
    }
    t += s.d * marchScale;
  }
  return h;
}

static V cosine(V n, Rng &r) {
  F u = r.next() * 6.2831853f, z = 2 * r.next() - 1, s = std::sqrt(std::max(0.f, 1 - z * z));
  return norm(n + V{s * std::cos(u), s * std::sin(u), z} * 0.999f);
}

static V trace(V o, V d, Rng &r, int bounces) {
  V sum{}, thr{1, 1, 1};
  bool mirror = true, wet = false;
  for (int b = 0; b <= bounces; b++) {
    Hit h = march(o, d, maxDist);
    F tl = 1e9;
    V L{};
    for (auto &l : lights) {
      if ((b == 0 && !l.seen) || wet) continue; // The floor shows the car, not the lamps.
      F dn = dot(d, l.n);
      if (dn >= 0) continue;
      F t = dot(l.c - o, l.n) / dn;
      if (t <= 0 || t > tl || (h.t > 0 && t > h.t)) continue;
      V q = o + d * t - l.c;
      F u = std::fabs(dot(q, l.u)) / l.hu, v = std::fabs(dot(q, l.v)) / l.hv;
      if (u < 1 && v < 1) {
        tl = t;
        F soft = (1 - smooth(0.7f, 1, u)) * (1 - smooth(0.6f, 1, v));
        L = l.L * soft;
      }
    }
    if (tl < 1e8) {
      if (mirror) {
        V add = thr * L;
        F top = std::max(add.x, std::max(add.y, add.z));
        if (b > 0 && top > 4) add = add * (4 / top);
        sum = sum + add;
      }
      break;
    }
    if (h.t < 0) {
      V e = env(d);
      if (!mirror || b == 0 || true) sum = sum + thr * e;
      break;
    }
    V n = h.n;
    if (dot(n, d) > 0) n = -n;
    Surf s = surface(h.m, h.p, n, b);
    sum = sum + thr * s.emit * (b == 0 ? 1.f : 0.16f); // Dimmer in reflections, which keeps them smooth.
    F c = clampf(-dot(n, d), 0, 1);
    F fr = s.f0 + (1 - s.f0) * std::pow(1 - c, 5.f) * (1 - 0.6f * s.rough);
    if (s.metal > 0) fr = 1;
    if (h.m == PLASTER || h.m == WALL || h.m == SAND || h.m == CLAY) fr = 0;
    F ps = clampf(fr, fr > 0 ? 0.25f : 0, 1);
    V at = h.p + n * 0.002f;
    if (r.next() < ps) {
      thr = thr * (fr / ps);
      if (s.metal > 0) thr = thr * s.albedo;
      V rd = d - n * (2 * dot(d, n));
      F a = s.rough * s.rough;
      V j = cosine(V{0, 0, 0} + n, r);
      d = norm(rd + (j - n * 0.5f) * (a * 1.6f));
      if (dot(d, n) < 0) d = d - n * (2 * dot(d, n));
      mirror = true;
      wet = h.m == FLOOR;
      o = at;
      continue;
    }
    thr = thr * s.albedo * (1 / (1 - ps));
    for (auto &l : lights) {
      V q = l.c + l.u * (l.hu * (2 * r.next() - 1)) + l.v * (l.hv * (2 * r.next() - 1));
      V w = q - at;
      F dist = len(w);
      w = w * (1 / dist);
      F cs = dot(w, n), cl = -dot(w, l.n);
      if (cs <= 0 || cl <= 0) continue;
      if (march(at, w, dist).t > 0) continue;
      sum = sum + thr * l.L * (cs * cl * 4 * l.hu * l.hv * 0.55f / (3.14159f * dist * dist));
    }
    if (hasSun) {
      V w = norm(sunDir + V{r.next() - 0.5f, r.next() - 0.5f, r.next() - 0.5f} * 0.018f);
      F cs = dot(w, n);
      if (cs > 0 && march(at, w, maxDist).t < 0) sum = sum + thr * sunCol * cs;
    }
    d = cosine(n, r);
    o = at;
    mirror = wet = false;
  }
  return sum;
}

/** Ridges in fog, and the night road, are simple enough to draw straight. */
static V ridges(F u, F v, Rng &r) {
  V low{0.88f, 0.86f, 0.84f}, high{0.6f, 0.66f, 0.72f};
  F y = v;
  V c = mix(low, high, smooth(0.35f, 1, y)) * 0.86f;
  F sx = u - 0.98f, sy = y - 0.71f, sd = std::sqrt(sx * sx + sy * sy);
  c = c + V{0.16f, 0.12f, 0.08f} * std::exp(-sd * 5);
  if (sd < 0.034f) c = V{1.02f, 0.99f, 0.95f};
  const int N = 7;
  for (int i = 0; i < N; i++) {
    F k = (F)i / (N - 1);
    F f = mix(1.1f, 2.7f, k);
    F base = mix(0.6f, 0.02f, std::pow(k, 0.85f));
    F q = fbm(u * f + i * 13.7f + 2, i * 5.1f, 7);
    F ridge = std::fabs(2 * noise(u * f * 1.1f + i * 7.7f, i * 3.f) - 1);
    F h = base + mix(0.26f, 0.42f, k) * (q - 0.32f) + 0.07f * (1 - ridge) * (1 - k * 0.5f);
    if (i >= N - 2) { // Trees on the nearest ones.
      F tx = u * (i == N - 1 ? 74 : 120);
      F cell = std::floor(tx), fx = std::fabs(tx - cell - 0.5f) * 2;
      F tall = (i == N - 1 ? 0.075f : 0.032f) * (0.25f + 0.85f * hash((int)cell, i * 31));
      F jag = 0.15f * std::fabs(std::sin(fx * 22));
      h += tall * std::max(0.f, 1 - fx * (1.05f + jag));
    }
    if (y < h) {
      F down = clampf((h - y) / mix(0.2f, 0.34f, k), 0, 1);
      V rock = mix(V{0.62f, 0.67f, 0.71f}, V{0.055f, 0.07f, 0.08f}, std::pow(k, 0.72f));
      F tex = fbm(u * f * 9 + i, y * 30, 4) - 0.45f;
      rock = rock * (1 + 0.35f * tex * k);
      V fog = mix(V{0.84f, 0.84f, 0.84f}, V{0.42f, 0.47f, 0.51f}, k);
      c = mix(rock, fog, std::pow(down, 1.3f) * mix(0.75f, 0.42f, k));
    }
  }
  (void)r;
  return c;
}

static V nightRoad(F u, F v, F aspect, Rng &r) {
  F t = T + r.next() * 0.055f; // The shutter.
  V o{0.35f, 0.92f, 0};
  F px = (u - 0.5f) * aspect * 0.9f, py = (v - 0.56f) * 0.9f;
  V d = norm({px, py, -1});
  V c = V{0.05f, 0.07f, 0.11f} * (0.35f + 0.9f * std::exp(-std::fabs(d.y) * 9));
  c = c + V{0.5f, 0.24f, 0.12f} * 0.24f * std::exp(-std::fabs(d.y - 0.01f) * 26);
  // Distant hills.
  F a = std::atan2(d.x, -d.z);
  F hill = 0.03f + 0.075f * fbm(a * 3 + 5, 2, 5);
  if (d.y > 0 && d.y < hill) c = V{0.012f, 0.016f, 0.024f} + V{0.05f, 0.03f, 0.02f} * std::exp(-d.y * 60);
  const F step = 9; // Metres between lane marks: one loop moves one step.
  F go = t * step;
  F best = 1e9;
  if (d.y < 0) {
    F k = -o.y / d.y;
    best = k;
    V p = o + d * k;
    F z = p.z - go;
    F beam = std::exp(-std::pow((p.x - 0.2f) / (1.6f + k * 0.13f), 2.f)) * std::exp(-k * 0.045f) * smooth(1.5f, 6, k);
    F g = 0.6f + 0.8f * noise(p.x * 40, z * 4 + 1000);
    V road = V{0.05f, 0.052f, 0.058f} * g;
    F line = 0;
    F m = fract(z / step);
    if (std::fabs(p.x + 1.55f) < 0.075f && m < 0.36f) line = 1;
    if (std::fabs(p.x - 1.95f) < 0.06f || std::fabs(p.x + 5.05f) < 0.06f) line = 0.8f;
    if (p.x > 2.6f || p.x < -5.7f) road = V{0.018f, 0.02f, 0.018f} * (0.5f + noise(p.x * 9, z * 3 + 500));
    V col = mix(road, V{0.75f, 0.74f, 0.7f}, line);
    c = mix(col * (V{1.f, 0.95f, 0.86f} * (beam * 5.2f)) + col * V{0.1f, 0.13f, 0.2f} * 0.35f, V{0.03f, 0.035f, 0.05f}, 1 - std::exp(-k * 0.012f));
  }
  // Posts with reflectors at the edge.
  for (int side = 0; side < 2; side++) {
    F x = side ? 2.95f : -6.0f;
    if (std::fabs(d.x) < 1e-5f) continue;
    F k = (x - o.x) / d.x;
    if (k <= 0 || k > best || k > 90) continue;
    V p = o + d * k;
    F z = p.z - go;
    F m = fract(z / (step * 0.5f)) * step * 0.5f;
    if (m < 0.14f && p.y > 0 && p.y < 0.95f) {
      F beam = std::exp(-k * 0.03f) * 1.5f;
      c = V{0.5f, 0.5f, 0.5f} * (0.05f + 0.32f * beam);
      if (p.y > 0.7f && p.y < 0.84f) c = (side ? V{1.f, 0.42f, 0.08f} : V{1, 1, 1}) * (1.6f * beam + 0.4f);
    }
    // Rail.
    if (p.y > 0.42f && p.y < 0.6f) c = V{0.36f, 0.38f, 0.42f} * (0.05f + 0.5f * std::exp(-k * 0.05f) * (0.6f + 0.4f * std::sin(p.y * 90)));
  }
  // The car in front.
  F cx = (px - 0.052f) / 0.052f, cy = (py - 0.014f) / 0.03f;
  F glow = std::exp(-(std::pow(std::max(std::fabs(cx) - 0.9f, 0.f) * 1.7f, 2.f) + std::pow(cy * 1.6f, 2.f)) * 1.2f);
  if (std::fabs(cx) < 1.05f && cy > -1.1f && cy < 0.85f) c = V{0.008f, 0.009f, 0.012f};
  c = c + V{1.f, 0.05f, 0.025f} * (glow * 0.5f);
  if (std::fabs(cx) < 0.94f && std::fabs(cy) < 0.1f) c = V{5.f, 0.35f, 0.18f};
  return c;
}

int main(int argc, char **argv) {
  if (argc < 7) return std::fprintf(stderr, "render <scene> <time> <w> <h> <samples> <out.pfm>\n"), 1;
  scene = argv[1];
  T = (F)std::atof(argv[2]);
  const int W = std::atoi(argv[3]), H = std::atoi(argv[4]), SPP = std::atoi(argv[5]);
  const F aspect = (F)W / H;
  V eye, look;
  F fov = 40, lens = 0;
  F focus = 0;
  int bounces = 3;
  auto rect = [](V c, V look, F hu, F hv, V L, V up = {0, 1, 0}) {
    Rect r;
    r.c = c;
    r.n = norm(look - c);
    r.u = norm(cross(std::fabs(dot(up, r.n)) > 0.98f ? V{1, 0, 0} : up, r.n));
    r.v = cross(r.n, r.u);
    r.hu = hu;
    r.hv = hv;
    r.L = L;
    return r;
  };
  if (scene == "still") {
    eye = {0.1f, 1.15f, 5.2f};
    look = {0.02f, 0.76f, 0};
    fov = 27;
    lens = 0.02f;
    focus = 4.9f;
    lights.push_back(rect({-3.6f, 3.6f, 2.6f}, {0, 0.5f, -0.3f}, 0.55f, 0.55f, V{1.f, 0.93f, 0.84f} * 42));
  } else if (scene == "stair") {
    eye = {-0.35f, 1.9f, 8.6f};
    look = {-0.15f, 2.15f, 0};
    fov = 33;
    hasSun = true;
    sunDir = norm({0.86f, 0.62f, 0.34f});
    sunCol = V{1.f, 0.9f, 0.76f} * 0.72f;
    maxDist = 40;
  } else if (scene == "lamp") {
    eye = {0.02f, 0.95f, 4.6f};
    look = {0.02f, 0.78f, 0};
    fov = 35;
    lens = 0.02f;
    focus = 4.55f;
    lights.push_back(rect({-4.2f, 3.4f, 1.4f}, {0, 0.6f, 0}, 0.7f, 0.9f, V{0.62f, 0.75f, 1.f} * 5.5f));
    lights.push_back(rect({-0.03f, 1.12f, 0.02f}, {-0.03f, 0, 0.02f}, 0.13f, 0.13f, V{1.f, 0.72f, 0.44f} * 72, {0, 0, 1}));
    bounces = 4;
  } else if (scene == "dune") {
    eye = {1.5f, 4.9f, 9};
    look = {0.4f, 2.7f, -9};
    fov = 36;
    hasSun = true;
    sunDir = norm({-0.93f, 0.24f, -0.3f});
    sunCol = V{1.f, 0.74f, 0.5f} * 1.75f;
    maxDist = 120;
    bounces = 1;
  } else if (scene == "sea") {
    eye = {0, 1.9f, 6};
    look = {0.3f, 1.62f, -6};
    fov = 34;
    sunDir = norm({0.16f, 0.1f, -1});
    maxDist = 160;
    bounces = 2;
  } else if (scene == "sweep") {
    eye = {0.12f, 0.74f, 8.2f};
    look = {0.0f, 0.66f, 0};
    fov = 20;
    F x = mix(3.6f, -3.6f, T);
    // A long lamp slides from nose to tail. It shows as a line on the roof and another on the door.
    lights.push_back(rect({x, 3.4f, 5.2f}, {x, 0.6f, 0}, 1.5f, 0.5f, V{0.92f, 0.97f, 1.f} * 5.5f));
    lights.push_back(rect({x * 1.1f, 3.0f, -1.6f}, {x * 1.1f, 0.6f, 0}, 1.7f, 0.42f, V{0.8f, 0.9f, 1.f} * 7));
    lights.push_back(rect({0, 2.6f, -4.2f}, {0, 0.7f, 0}, 3.0f, 0.2f, V{0.7f, 0.84f, 1.f} * 4));
  } else if (scene == "rear") {
    eye = {-6.0f, 1.12f, 3.5f};
    look = {-1.0f, 0.6f, 0.06f};
    fov = 23;
    F x = mix(-4.4f, 0.8f, T);
    lights.push_back(rect({x, 3.2f, 0.3f}, {x, 0, 0}, 1.7f, 0.42f, V{0.9f, 0.95f, 1.f} * 5, {1, 0, 0}));
    lights.push_back(rect({-0.6f, 2.4f, 5.2f}, {-0.6f, 0.6f, 0}, 2.6f, 0.4f, V{0.8f, 0.9f, 1.f} * 2.6f));
    lights.push_back(rect({0, 2.6f, -4.0f}, {-1, 0.7f, 0}, 2.6f, 0.25f, V{0.72f, 0.85f, 1.f} * 5));
  } else if (scene == "front") {
    eye = {6.1f, 0.78f, 3.3f};
    look = {1.05f, 0.56f, 0.05f};
    fov = 22;
    F x = mix(4.6f, 0.2f, T);
    lights.push_back(rect({x, 3.2f, 0.2f}, {x, 0, 0}, 1.7f, 0.42f, V{0.9f, 0.95f, 1.f} * 5, {1, 0, 0}));
    lights.push_back(rect({0.4f, 2.3f, 5.2f}, {0.4f, 0.6f, 0}, 2.4f, 0.4f, V{0.8f, 0.9f, 1.f} * 2.6f));
    lights.push_back(rect({0.0f, 2.6f, -4.0f}, {0.6f, 0.7f, 0}, 2.6f, 0.25f, V{0.72f, 0.85f, 1.f} * 5));
  } else if (scene == "wheel") {
    eye = {2.55f, 0.47f, 3.5f};
    look = {1.5f, 0.43f, 0.9f};
    fov = 24;
    lens = 0.03f;
    focus = 2.75f;
    lights.push_back(rect({1.2f, 2.9f, 3.6f}, {1.35f, 0.4f, 0.8f}, 1.8f, 0.5f, V{0.9f, 0.95f, 1.f} * 6));
    lights.push_back(rect({4.6f, 1.2f, 2.0f}, {1.5f, 0.4f, 0.8f}, 0.5f, 0.8f, V{1.f, 0.86f, 0.7f} * 3.4f));
    lights.push_back(rect({0.4f, 2.6f, 0.2f}, {1.2f, 0.5f, 0.8f}, 1.6f, 0.3f, V{0.8f, 0.9f, 1.f} * 5));
  } else if (scene == "roll") {
    eye = {-0.6f, 0.86f, 7.4f};
    look = {-0.1f, 0.63f, 0};
    fov = 25;
    bounces = 2;
  }
  if (scene == "sweep" || scene == "rear" || scene == "front" || scene == "wheel" || scene == "roll") {
    marchScale = 0.86f;
    maxDist = 30;
  }
  V fw = norm(look - eye), rt = norm(cross(fw, {0, 1, 0})), up = cross(rt, fw);
  const F tanh = std::tan(fov * 3.14159f / 360);
  std::vector<F> img(W * H * 3);
  for (int y = 0; y < H; y++) {
    for (int x = 0; x < W; x++) {
      Rng r{(uint64_t)(y * W + x) * 0x9E3779B97F4A7C15ull + 88172645463325252ull};
      for (int i = 0; i < 6; i++) r.next();
      V sum{};
      for (int s = 0; s < SPP; s++) {
        F u = (x + r.next()) / W, v = 1 - (y + r.next()) / H;
        V c;
        if (scene == "ridge") c = ridges(u * aspect, v, r);
        else if (scene == "road") c = nightRoad(u, v, aspect, r);
        else {
          // One loop turns the wheel by a whole number of spokes, blurred by the shutter.
          if (scene == "wheel") spin = -6.2831853f / 10 * (T + 0.34f * r.next()) ;
          if (scene == "roll") spin = r.next() * 6.2831853f;
          V d = norm(fw + rt * ((2 * u - 1) * aspect * tanh) + up * ((2 * v - 1) * tanh));
          V o = eye;
          if (lens > 0) {
            V f = eye + d * (focus / dot(d, fw));
            F a = r.next() * 6.2831853f, q = lens * std::sqrt(r.next());
            o = eye + rt * (q * std::cos(a)) + up * (q * std::sin(a));
            d = norm(f - o);
          }
          c = trace(o, d, r, bounces);
          if (scene == "dune" || scene == "sea") {
            Hit h = march(eye, d, maxDist);
            if (h.t > 0) c = mix(c, env(norm({d.x, 0.02f, d.z})), 1 - std::exp(-std::max(h.t - 8, 0.f) * (scene == "dune" ? 0.012f : 0.009f)));
          }
        }
        F top = std::max(c.x, std::max(c.y, c.z));
        F cap = scene == "road" || scene == "ridge" ? 30 : 12;
        if (top > cap) c = c * (cap / top); // Stops stray bright dots.
        sum = sum + c;
      }
      F *o = &img[(y * W + x) * 3];
      o[0] = sum.x / SPP;
      o[1] = sum.y / SPP;
      o[2] = sum.z / SPP;
    }
  }
  FILE *f = std::fopen(argv[6], "wb");
  if (!f) return std::perror("write"), 1;
  std::fprintf(f, "PF\n%d %d\n-1.0\n", W, H);
  for (int y = H - 1; y >= 0; y--) std::fwrite(&img[y * W * 3], sizeof(F), W * 3, f);
  std::fclose(f);
}
