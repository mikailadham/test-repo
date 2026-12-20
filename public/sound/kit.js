/*!
 * LabSound: the components lab's sound kit. A plain script with no dependencies.
 *
 * Sound is OFF until someone taps the speaker button. Before that nothing is fetched, decoded or played,
 * so a page that uses the kit costs one small script and runs offline exactly as before.
 *
 *   <script src="/sound/kit.js" data-button="bl"></script>   adds the speaker button (bl, br, tl or tr)
 *
 *   const s = LabSound.scope();                    // handles made through a scope stop together
 *   const hum = s.loop('factory/conveyor', { gain: 0.4 });   // plays whenever sound is on
 *   hum.set({ rate: 1.2, gain: 0.6 });             // safe to call every frame, on or off
 *   s.play('ui/click', { gain: 0.5, vary: 0.05 }); // one-shot; ignored while sound is off
 *   const eng = s.engine({ samples: [{ name: 'engines/single-idle', rpm: 1400 },
 *                                    { name: 'engines/single-high', rpm: 6000 }], rpm: 1400 });
 *   eng.set({ rpm: 4200, load: 0.8 });             // pitch and crossfade follow the rpm
 *   s.noise({ color: 'pink', gain: 0.2, filter: { type: 'lowpass', freq: 800 } });
 *   s.tone({ freq: 100, type: 'sawtooth', gain: 0.05 });
 *   s.dispose();                                   // stop everything this scope made
 *
 * A name like 'factory/conveyor' means /sound/lib/factory/conveyor.mp3. Every recording is credited
 * in /sound/credits/*.json and listed on the site's /sounds page.
 */
(function () {
  'use strict';
  if (window.LabSound) return;

  var script = document.currentScript;
  var base = '/sound/';
  try {
    if (script && script.src) base = new URL('.', script.src).pathname;
  } catch (e) {
    /* keep the default */
  }
  var isSite = !!(script && script.hasAttribute('data-site'));
  var STORE = 'lab-sound';

  var state = { on: false, ctx: null, master: null, meter: null };
  var buffers = new Map(); // url -> Promise<AudioBuffer|null>
  var wanted = new Set(); // urls to fetch once sound is on
  var loops = new Set(); // persistent handles (loops, noise, tones)
  var shots = new Set(); // playing one-shot sources
  var lastShot = new Map(); // name -> time, for throttle
  var listeners = new Set();
  var scopes = new Set();
  var buttons = new Set();

  function url(name) {
    if (/^(\/|\.|https?:|blob:|data:)/.test(name)) return name;
    return base + 'lib/' + name + (/\.(mp3|ogg|wav|m4a)$/.test(name) ? '' : '.mp3');
  }

  function now() {
    return state.ctx ? state.ctx.currentTime : 0;
  }

  function ensureCtx() {
    if (state.ctx) return state.ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    var ctx = new AC({ latencyHint: 'interactive' });
    var master = ctx.createGain();
    master.gain.value = 0;
    // A gentle limiter so many layers never clip.
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 8;
    comp.ratio.value = 6;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    master.connect(comp);
    comp.connect(ctx.destination);
    // A meter on the output, for checks: LabSound.level() gives the current level in dBFS.
    var meter = ctx.createAnalyser();
    meter.fftSize = 2048;
    comp.connect(meter);
    state.meter = meter;
    state.ctx = ctx;
    state.master = master;
    return ctx;
  }

  function load(u) {
    if (buffers.has(u)) return buffers.get(u);
    var p = fetch(u)
      .then(function (r) {
        if (!r.ok) throw new Error(r.status + ' ' + u);
        return r.arrayBuffer();
      })
      .then(function (data) {
        return new Promise(function (res, rej) {
          var ret = state.ctx.decodeAudioData(data, res, rej);
          if (ret && ret.then) ret.then(res, rej);
        });
      })
      .then(trimEdges)
      .catch(function (err) {
        console.warn('LabSound: could not load', u, err && err.message);
        return null;
      });
    buffers.set(u, p);
    return p;
  }

  // MP3 adds a little silence at each end; find where the sound really starts and stops so loops are seamless.
  function trimEdges(buf) {
    if (!buf) return buf;
    var d = buf.getChannelData(0);
    var n = d.length;
    var a = 0;
    var b = n - 1;
    var th = 1e-4;
    while (a < n && Math.abs(d[a]) < th) a++;
    while (b > a && Math.abs(d[b]) < th) b--;
    buf._start = a / buf.sampleRate;
    buf._end = (b + 1) / buf.sampleRate;
    return buf;
  }

  function noiseBuffer(color) {
    var key = '@noise-' + color;
    if (buffers.has(key)) return buffers.get(key);
    var ctx = state.ctx;
    var len = ctx.sampleRate * 4;
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = buf.getChannelData(0);
    var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (var i = 0; i < len; i++) {
      var w = Math.random() * 2 - 1;
      if (color === 'white') d[i] = w * 0.5;
      else if (color === 'brown') {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else {
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }
    }
    // Crossfade the ends so the loop has no seam.
    var x = Math.floor(ctx.sampleRate * 0.05);
    for (var j = 0; j < x; j++) {
      var t = j / x;
      d[len - x + j] = d[len - x + j] * (1 - t) + d[j] * t;
    }
    buf._start = 0;
    buf._end = (len - x) / ctx.sampleRate;
    var p = Promise.resolve(buf);
    buffers.set(key, p);
    return p;
  }

  function setParam(param, value, ramp) {
    if (!param || !isFinite(value)) return;
    var t = now();
    try {
      param.cancelScheduledValues(t);
      param.setTargetAtTime(value, t, Math.max(0.005, (ramp == null ? 0.06 : ramp) / 3));
    } catch (e) {
      param.value = value;
    }
  }

  function clamp(v, a, b) {
    return v < a ? a : v > b ? b : v;
  }

  // ---- persistent voices: loops, noise and tones -------------------------------------------------

  function makeVoice(kind, name, opts, scope) {
    opts = opts || {};
    var h = {
      kind: kind,
      name: name,
      gain: opts.gain == null ? 1 : opts.gain,
      rate: opts.rate == null ? 1 : opts.rate,
      pan: opts.pan || 0,
      freq: opts.freq || 110,
      type: opts.type || 'sine',
      filter: opts.filter || null,
      color: opts.color || 'pink',
      randomStart: opts.randomStart !== false,
      alive: true,
      nodes: null,
      starting: false,
    };
    h.set = function (o, ramp) {
      if (!o) return h;
      if (o.gain != null) h.gain = o.gain;
      if (o.rate != null) h.rate = o.rate;
      if (o.pan != null) h.pan = o.pan;
      if (o.freq != null) h.freq = o.freq;
      if (o.filter) h.filter = Object.assign({}, h.filter || {}, o.filter);
      var n = h.nodes;
      if (n) {
        setParam(n.g.gain, h.gain, ramp);
        if (n.src && n.src.playbackRate) setParam(n.src.playbackRate, clamp(h.rate, 0.05, 16), ramp);
        if (n.osc) setParam(n.osc.frequency, h.freq, ramp);
        if (n.p) setParam(n.p.pan, clamp(h.pan, -1, 1), ramp);
        if (n.f && h.filter) {
          if (h.filter.freq != null) setParam(n.f.frequency, h.filter.freq, ramp);
          if (h.filter.q != null) setParam(n.f.Q, h.filter.q, ramp);
        }
      }
      return h;
    };
    h.stop = function (fade) {
      if (!h.alive) return;
      h.alive = false;
      loops.delete(h);
      if (scope) scope.handles.delete(h);
      stopVoice(h, fade == null ? 0.15 : fade);
    };
    loops.add(h);
    if (kind === 'loop') wanted.add(url(name));
    if (state.on) startVoice(h);
    return h;
  }

  function startVoice(h) {
    if (h.nodes || h.starting || !h.alive || !state.on || !state.ctx) return;
    var ctx = state.ctx;
    h.starting = true;
    var ready = h.kind === 'loop' ? load(url(h.name)) : h.kind === 'noise' ? noiseBuffer(h.color) : Promise.resolve(null);
    ready.then(function (buf) {
      h.starting = false;
      if (h.nodes || !h.alive || !state.on) return;
      if (h.kind !== 'tone' && !buf) return;
      var g = ctx.createGain();
      g.gain.value = 0;
      var head = g;
      var p = null;
      if (ctx.createStereoPanner) {
        p = ctx.createStereoPanner();
        p.pan.value = clamp(h.pan, -1, 1);
        g.connect(p);
        head = p;
      }
      head.connect(state.master);
      var f = null;
      if (h.filter) {
        f = ctx.createBiquadFilter();
        f.type = h.filter.type || 'lowpass';
        f.frequency.value = h.filter.freq || 1000;
        if (h.filter.q != null) f.Q.value = h.filter.q;
        f.connect(g);
      }
      var into = f || g;
      var nodes = { g: g, p: p, f: f };
      if (h.kind === 'tone') {
        var osc = ctx.createOscillator();
        osc.type = h.type;
        osc.frequency.value = h.freq;
        osc.connect(into);
        osc.start();
        nodes.osc = osc;
        nodes.stopper = osc;
      } else {
        var src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.loopStart = buf._start || 0;
        src.loopEnd = buf._end || buf.duration;
        src.playbackRate.value = clamp(h.rate, 0.05, 16);
        src.connect(into);
        var span = src.loopEnd - src.loopStart;
        var offset = src.loopStart + (h.randomStart ? Math.random() * span : 0);
        src.start(ctx.currentTime, offset);
        nodes.src = src;
        nodes.stopper = src;
      }
      h.nodes = nodes;
      setParam(g.gain, h.gain, 0.25);
    });
  }

  function stopVoice(h, fade) {
    var n = h.nodes;
    h.nodes = null;
    if (!n) return;
    var t = now();
    try {
      n.g.gain.cancelScheduledValues(t);
      n.g.gain.setValueAtTime(n.g.gain.value, t);
      n.g.gain.linearRampToValueAtTime(0, t + fade);
      n.stopper.stop(t + fade + 0.02);
    } catch (e) {
      /* already stopped */
    }
    setTimeout(function () {
      try {
        n.g.disconnect();
        if (n.p) n.p.disconnect();
      } catch (e) {
        /* gone */
      }
    }, (fade + 0.1) * 1000);
  }

  // ---- one-shots -----------------------------------------------------------------------------------

  var silent = {
    stop: function () {},
    set: function () {
      return silent;
    },
  };

  function play(name, opts, scope) {
    opts = opts || {};
    if (Array.isArray(name)) name = name[Math.floor(Math.random() * name.length)];
    wanted.add(url(name));
    if (!state.on || !state.ctx) return silent;
    if (opts.throttle) {
      var last = lastShot.get(name) || 0;
      var ms = performance.now();
      if (ms - last < opts.throttle) return silent;
      lastShot.set(name, ms);
    }
    var ctx = state.ctx;
    var h = { alive: true, src: null, g: null };
    h.stop = function (fade) {
      h.alive = false;
      if (!h.src) return;
      var t = ctx.currentTime;
      var f = fade == null ? 0.05 : fade;
      try {
        h.g.gain.cancelScheduledValues(t);
        h.g.gain.setValueAtTime(h.g.gain.value, t);
        h.g.gain.linearRampToValueAtTime(0, t + f);
        h.src.stop(t + f + 0.01);
      } catch (e) {
        /* done */
      }
    };
    h.set = function (o, ramp) {
      if (h.g && o && o.gain != null) setParam(h.g.gain, o.gain, ramp);
      if (h.src && o && o.rate != null) setParam(h.src.playbackRate, o.rate, ramp);
      return h;
    };
    load(url(name)).then(function (buf) {
      if (!buf || !h.alive || !state.on) return;
      var src = ctx.createBufferSource();
      src.buffer = buf;
      var rate = opts.rate == null ? 1 : opts.rate;
      if (opts.vary) rate *= 1 + (Math.random() * 2 - 1) * opts.vary;
      src.playbackRate.value = clamp(rate, 0.05, 16);
      if (opts.detune && src.detune) src.detune.value = opts.detune;
      var g = ctx.createGain();
      var gain = opts.gain == null ? 1 : opts.gain;
      if (opts.varyGain) gain *= 1 + (Math.random() * 2 - 1) * opts.varyGain;
      g.gain.value = gain;
      var head = g;
      if (opts.pan && ctx.createStereoPanner) {
        var p = ctx.createStereoPanner();
        p.pan.value = clamp(opts.pan, -1, 1);
        g.connect(p);
        head = p;
      }
      var into = g;
      if (opts.filter) {
        var f = ctx.createBiquadFilter();
        f.type = opts.filter.type || 'lowpass';
        f.frequency.value = opts.filter.freq || 1000;
        if (opts.filter.q != null) f.Q.value = opts.filter.q;
        f.connect(g);
        into = f;
      }
      head.connect(state.master);
      src.connect(into);
      var start = (buf._start || 0) + (opts.offset || 0);
      var dur = opts.duration != null ? opts.duration : undefined;
      src.start(ctx.currentTime + (opts.delay || 0), start, dur);
      if (opts.fadeOut && dur) {
        var end = ctx.currentTime + (opts.delay || 0) + dur / Math.max(0.05, rate);
        g.gain.setValueAtTime(gain, Math.max(ctx.currentTime, end - opts.fadeOut));
        g.gain.linearRampToValueAtTime(0, end);
      }
      h.src = src;
      h.g = g;
      shots.add(h);
      src.onended = function () {
        shots.delete(h);
        try {
          head.disconnect();
        } catch (e) {
          /* gone */
        }
      };
    });
    return h;
  }

  // ---- engines: recorded loops whose pitch and mix follow the rpm -----------------------------------

  function engine(opts, scope) {
    opts = opts || {};
    var samples = (opts.samples || []).slice().sort(function (a, b) {
      return a.rpm - b.rpm;
    });
    var e = {
      rpm: opts.rpm || (samples[0] && samples[0].rpm) || 1000,
      load: opts.load == null ? 0.5 : opts.load,
      gain: opts.gain == null ? 1 : opts.gain,
      minRate: opts.minRate || 0.35,
      maxRate: opts.maxRate || 2.5,
      // How much the load opens the filter: 0 = off, 1 = from about 900 Hz to fully open.
      loadFilter: opts.loadFilter == null ? 0.8 : opts.loadFilter,
      voices: samples.map(function (s) {
        return {
          s: s,
          v: makeVoice('loop', s.name, { gain: 0, filter: { type: 'lowpass', freq: 18000, q: 0.5 } }, scope),
        };
      }),
    };
    if (scope)
      e.voices.forEach(function (x) {
        scope.handles.add(x.v);
      });
    function mix(ramp) {
      var r = Math.max(0, e.rpm);
      var n = e.voices.length;
      var lr = Math.log(Math.max(1, r));
      // Equal-power crossfade between the two recordings either side of the rpm.
      var w = e.voices.map(function () {
        return 0;
      });
      if (n === 1) w[0] = 1;
      else if (r <= e.voices[0].s.rpm) w[0] = 1;
      else if (r >= e.voices[n - 1].s.rpm) w[n - 1] = 1;
      else
        for (var i = 0; i < n - 1; i++) {
          var a = Math.log(e.voices[i].s.rpm);
          var b = Math.log(e.voices[i + 1].s.rpm);
          if (lr >= a && lr <= b) {
            var t = (lr - a) / (b - a);
            w[i] = Math.cos((t * Math.PI) / 2);
            w[i + 1] = Math.sin((t * Math.PI) / 2);
          }
        }
      var loadGain = 0.55 + 0.45 * clamp(e.load, 0, 1);
      var cutoff = 900 + (18000 - 900) * Math.pow(clamp(e.load, 0, 1), 2) * e.loadFilter + 18000 * (1 - e.loadFilter);
      var off = r <= 1;
      e.voices.forEach(function (x, i) {
        var rate = clamp(r / x.s.rpm, e.minRate, e.maxRate);
        var g = off ? 0 : w[i] * e.gain * loadGain * (x.s.gain == null ? 1 : x.s.gain);
        x.v.set({ rate: rate, gain: g, filter: { freq: Math.min(18000, cutoff) } }, ramp);
      });
    }
    e.set = function (o, ramp) {
      if (o) {
        if (o.rpm != null) e.rpm = o.rpm;
        if (o.load != null) e.load = o.load;
        if (o.gain != null) e.gain = o.gain;
      }
      mix(ramp == null ? 0.05 : ramp);
      return e;
    };
    e.stop = function (fade) {
      e.voices.forEach(function (x) {
        x.v.stop(fade);
      });
    };
    mix(0);
    return e;
  }

  // ---- on, off and the speaker button ----------------------------------------------------------------

  function emit() {
    buttons.forEach(paint);
    listeners.forEach(function (fn) {
      try {
        fn(state.on);
      } catch (e) {
        /* a listener failed; keep going */
      }
    });
  }

  function setOn(on) {
    on = !!on;
    if (on === state.on) return;
    state.on = on;
    if (isSite) {
      try {
        if (on) sessionStorage.setItem(STORE, '1');
        else sessionStorage.removeItem(STORE);
      } catch (e) {
        /* storage blocked */
      }
    }
    if (on) {
      var ctx = ensureCtx();
      if (!ctx) {
        state.on = false;
        emit();
        return;
      }
      if (ctx.resume) ctx.resume();
      setParam(state.master.gain, 0.9, 0.2);
      wanted.forEach(load);
      loops.forEach(startVoice);
    } else if (state.ctx) {
      setParam(state.master.gain, 0, 0.1);
      loops.forEach(function (h) {
        stopVoice(h, 0.12);
      });
      shots.forEach(function (h) {
        h.stop(0.08);
      });
      shots.clear();
      var c = state.ctx;
      setTimeout(function () {
        if (!state.on && c.suspend) c.suspend();
      }, 300);
    }
    emit();
  }

  var css =
    '.lab-sound-btn{position:fixed;z-index:2147483000;width:38px;height:38px;border-radius:50%;border:1px solid rgba(255,255,255,.28);' +
    'background:rgba(16,16,16,.72);color:#fff;display:grid;place-items:center;padding:0;margin:0;cursor:pointer;' +
    '-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);box-shadow:0 2px 10px rgba(0,0,0,.25);transition:background .2s,transform .2s}' +
    '.lab-sound-btn:hover{transform:scale(1.06)}.lab-sound-btn:focus-visible{outline:2px solid #ff5a36;outline-offset:2px}' +
    '.lab-sound-btn[aria-pressed=true]{background:#ff5a36;border-color:#ff5a36;color:#111}' +
    // The sizes are forced: some pages style every svg (min-width, width:100%) and would stretch the icon.
    '.lab-sound-btn svg{width:20px!important;height:20px!important;min-width:0!important;min-height:0!important;max-width:none!important;' +
    'display:block!important;margin:0!important;position:static!important;flex:none}.lab-sound-btn .w{display:none}.lab-sound-btn .x{display:inline}' +
    '.lab-sound-btn[aria-pressed=true] .w{display:inline}.lab-sound-btn[aria-pressed=true] .x{display:none}' +
    '.lab-sound-btn.inline{position:static}.lab-sound-btn[hidden]{display:none}' +
    '@media print{.lab-sound-btn{display:none}}';

  var icon =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4z" fill="currentColor" stroke="none"/>' +
    '<g class="w"><path d="M15.5 9.2a4 4 0 0 1 0 5.6"/><path d="M18.2 6.7a7.6 7.6 0 0 1 0 10.6"/></g>' +
    '<g class="x"><path d="M16 9.5l5 5M21 9.5l-5 5"/></g></svg>';

  function paint(b) {
    b.setAttribute('aria-pressed', state.on ? 'true' : 'false');
    var label = state.on ? 'Sound on. Tap to turn it off' : 'Sound off. Tap to turn it on';
    b.setAttribute('aria-label', label);
    b.title = state.on ? 'Sound on' : 'Sound off';
  }

  function button(opts) {
    opts = opts || {};
    if (!document.getElementById('lab-sound-css')) {
      var st = document.createElement('style');
      st.id = 'lab-sound-css';
      st.textContent = css;
      (document.head || document.documentElement).appendChild(st);
    }
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'lab-sound-btn' + (opts.inline ? ' inline' : '');
    b.innerHTML = icon;
    if (!opts.inline) {
      var corner = opts.corner || 'bl';
      var x = (opts.x == null ? 12 : opts.x) + 'px';
      var y = (opts.y == null ? 12 : opts.y) + 'px';
      b.style[corner.charAt(0) === 't' ? 'top' : 'bottom'] = 'calc(' + y + ' + env(safe-area-inset-' + (corner.charAt(0) === 't' ? 'top' : 'bottom') + ', 0px))';
      b.style[corner.charAt(1) === 'l' ? 'left' : 'right'] = x;
    }
    b.dataset.labSound = '';
    b.addEventListener('click', function (ev) {
      ev.stopPropagation();
      setOn(!state.on);
    });
    // Keep demo shortcuts (space, arrows) from firing when the button has focus.
    b.addEventListener('keydown', function (ev) {
      ev.stopPropagation();
    });
    b.addEventListener('pointerdown', function (ev) {
      ev.stopPropagation();
    });
    paint(b);
    (opts.parent || document.body).appendChild(b);
    buttons.add(b);
    return b;
  }

  // ---- scopes --------------------------------------------------------------------------------------

  function scope() {
    var sc = { handles: new Set() };
    sc.loop = function (name, opts) {
      var h = makeVoice('loop', name, opts, sc);
      sc.handles.add(h);
      return h;
    };
    sc.noise = function (opts) {
      var h = makeVoice('noise', null, opts, sc);
      sc.handles.add(h);
      return h;
    };
    sc.tone = function (opts) {
      var h = makeVoice('tone', null, opts, sc);
      sc.handles.add(h);
      return h;
    };
    sc.play = function (name, opts) {
      return play(name, opts, sc);
    };
    sc.engine = function (opts) {
      return engine(opts, sc);
    };
    sc.preload = function (names) {
      api.preload(names);
    };
    sc.dispose = function () {
      sc.handles.forEach(function (h) {
        h.stop(0.12);
      });
      sc.handles.clear();
      scopes.delete(sc);
      syncAuto();
    };
    scopes.add(sc);
    syncAuto();
    return sc;
  }

  // On site pages the button only shows while something on the page can make sound.
  var autoButton = null;
  function syncAuto() {
    if (!autoButton) return;
    autoButton.hidden = scopes.size === 0;
  }

  var root = scope();

  var api = {
    version: 1,
    get on() {
      return state.on;
    },
    isOn: function () {
      return state.on;
    },
    setOn: setOn,
    toggle: function () {
      setOn(!state.on);
    },
    onChange: function (fn) {
      listeners.add(fn);
      return function () {
        listeners.delete(fn);
      };
    },
    button: button,
    scope: scope,
    loop: root.loop,
    noise: root.noise,
    tone: root.tone,
    play: root.play,
    engine: root.engine,
    preload: function (names) {
      (Array.isArray(names) ? names : [names]).forEach(function (n) {
        var u = url(n);
        wanted.add(u);
        if (state.on && state.ctx) load(u);
      });
    },
    url: url,
    /** Output level right now in dBFS (-Infinity when silent or off). For tests and checks. */
    level: function () {
      if (!state.meter || !state.on) return -Infinity;
      var d = new Float32Array(state.meter.fftSize);
      state.meter.getFloatTimeDomainData(d);
      var sum = 0;
      for (var i = 0; i < d.length; i++) sum += d[i] * d[i];
      return 10 * Math.log10(sum / d.length + 1e-12);
    },
    get context() {
      return state.ctx;
    },
    stopAll: function () {
      loops.forEach(function (h) {
        h.stop(0.1);
      });
      shots.forEach(function (h) {
        h.stop(0.05);
      });
    },
  };
  // The root scope is for pages that don't use scopes; it shouldn't count for the site's auto button.
  scopes.delete(root);
  window.LabSound = api;

  // Pause while the tab is hidden.
  document.addEventListener('visibilitychange', function () {
    if (!state.ctx || !state.on) return;
    if (document.hidden) state.ctx.suspend && state.ctx.suspend();
    else state.ctx.resume && state.ctx.resume();
  });

  // Site pages remember "on" for the visit. A new page load still needs a tap or key before audio may start.
  if (isSite) {
    var stored = false;
    try {
      stored = sessionStorage.getItem(STORE) === '1';
    } catch (e) {
      /* storage blocked */
    }
    if (stored) {
      state.on = true;
      var unlock = function () {
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
        if (!state.on) return;
        state.on = false;
        setOn(true);
      };
      window.addEventListener('pointerdown', unlock, true);
      window.addEventListener('keydown', unlock, true);
    }
  }

  function autoAttach() {
    var where = script && script.getAttribute('data-button');
    if (!where) return;
    if (where.indexOf('auto') === 0) {
      autoButton = button({ corner: where.split('-')[1] || 'bl' });
      syncAuto();
      document.addEventListener('astro:after-swap', function () {
        if (!document.body.contains(autoButton)) document.body.appendChild(autoButton);
        syncAuto();
      });
    } else button({ corner: where });
  }
  if (document.body) autoAttach();
  else document.addEventListener('DOMContentLoaded', autoAttach);
})();
