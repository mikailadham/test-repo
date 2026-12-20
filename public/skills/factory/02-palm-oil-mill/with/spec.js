// "A palm oil mill that processes 60 tonnes of fresh fruit bunches an hour."
// Scope: the oil line, from the loading ramp to the crude palm oil (CPO) tanks. The nut and kernel plant,
// the boiler (fired with fibre and shell), empty-bunch handling and the effluent ponds run beside it and
// are not modelled, because the model is a tree into one sink and the press splits oil from nuts.
// Calendar: mills run long days in peak crop; 2 x 10 h = 20 processing hours a day is assumed.
// One token = one steriliser cage of 3 t FFB (cages hold 2.5 to 10 t). After the press a token is the
// press liquor from that cage. At Malaysia's 2024 average oil extraction rate of 19.67 % (MPOB) a cage
// gives about 0.59 t of CPO, so 60 t FFB/h is about 11.8 t CPO/h.
if (FactorySkill.Kit) {
  const K = FactorySkill.Kit
  // rotary drum thresher: an open steel drum turning on rollers, feed hopper at one end
  K.def('thresher', (o) => {
    const { g, M, body, acc } = K.sideBase(o, 3.8, 2.4)
    K.box(g, 3.4, 0.55, 1.7, M.dark, 0, 0, 0, { r: 0.03 })
    for (const x of [-1.1, 1.1]) for (const z of [-0.45, 0.45]) K.cyl(g, 0.16, 0.2, M.steel, x, 0.72, z, { axis: 'x', seg: 14 })
    const drum = K.live(K.group(g, 0, 1.55, 0))
    K.cyl(drum, 0.78, 2.9, K.metal('#9aa1a7', 0.45), 0, 0, 0, { axis: 'x', seg: 18 })
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; K.box(drum, 2.95, 0.07, 0.07, M.dark, 0, Math.sin(a) * 0.8 - 0.035, Math.cos(a) * 0.8, { r: 0 }) }
    for (const x of [-1.2, 0, 1.2]) K.tor(drum, 0.8, 0.05, K.paint(o.accent || K.C.orange, 0.45), x, 0, 0, { ry: Math.PI / 2 })
    K.box(g, 0.9, 0.9, 1.3, body, -1.9, 1.5, 0, { r: 0.05 })
    K.box(g, 0.92, 0.08, 1.32, acc, -1.9, 2.4, 0, { r: 0.02 })
    K.box(g, 0.7, 0.7, 0.6, K.paint(K.C.blue, 0.5), 1.95, 0.55, -0.4, { r: 0.05 })
    K.box(g, 1.2, 0.1, 0.6, M.rubber, 1.6, 0.55, 0.6)
    return K.finish({ g, kind: 'side', w: 4.2, d: 2.4, h: 2.6, entry: K.V(-1.9, 1.6, -1.2), work: K.workFixed(-1.9, 2.5, 0),
      anim(s) { if (s.state === 'busy') drum.rotation.x += s.dt * 1.6 } }, o, [1.95, 1.3, -0.4])
  })
  // digester + twin screw press: the steam-jacketed digester stands on the feed chute of a horizontal
  // perforated press cage over an oil trough, with the gearbox and motor at one end
  K.def('screwpress', (o) => {
    const { g, M, body, acc } = K.sideBase(o, 3.4, 1.8)
    K.box(g, 3.2, 0.45, 1.2, M.dark, 0, 0, 0, { r: 0.03 })
    K.box(g, 2.0, 0.18, 0.8, K.paint('#c9711b', 0.35), -0.35, 0.45, 0, { r: 0.03 })
    K.cyl(g, 0.42, 1.9, K.metal('#b9bfc4', 0.35), -0.35, 1.05, 0, { axis: 'x', seg: 28 })
    for (let i = 0; i < 8; i++) K.tor(g, 0.43, 0.025, M.dark, -1.2 + i * 0.245, 1.05, 0, { ry: Math.PI / 2 })
    K.box(g, 0.5, 0.5, 0.5, K.metal('#cfd4d8', 0.3), -1.0, 1.35, 0, { r: 0.03 })
    K.cyl(g, 0.62, 2.1, K.metal('#d8dcdf', 0.25), -1.0, 1.85, 0, { seg: 28 })
    for (let i = 1; i < 4; i++) K.tor(g, 0.63, 0.025, M.steel, -1.0, 1.85 + i * 0.52, 0, { rx: Math.PI / 2 })
    K.box(g, 0.36, 0.36, 0.36, acc, -1.0, 3.95, 0, { r: 0.04 })
    K.box(g, 0.95, 1.0, 1.0, body, 1.05, 0.45, 0, { r: 0.06 })
    K.box(g, 0.97, 0.08, 1.02, acc, 1.05, 1.45, 0, { r: 0.02 })
    K.cyl(g, 0.26, 0.7, K.paint(K.C.blue, 0.5), 1.05, 1.82, 0, { axis: 'x', seg: 18 })
    K.box(g, 0.5, 0.55, 0.9, M.steel, -1.6, 0.45, 0, { r: 0.02 })
    const shaft = K.live(K.group(g, 0.62, 1.05, 0))
    K.cyl(shaft, 0.14, 0.12, M.chrome, 0, 0, 0, { axis: 'x', seg: 6 })
    K.box(shaft, 0.13, 0.32, 0.06, M.dark, 0, -0.16, 0, { r: 0 })
    return K.finish({ g, kind: 'side', w: 3.4, d: 1.8, h: 4.3, entry: K.V(-1.0, 1.3, -0.9), work: K.workFixed(-1.0, 4.32, 0),
      anim(s) { if (s.state === 'busy') shaft.rotation.x += s.dt * 2.5 } }, o, [1.4, 1.5, -0.45])
  })
}
FactorySkill.define({
  id: 'palm-oil-mill',
  prompt: 'A palm oil mill that processes 60 tonnes of fresh fruit bunches an hour.',
  title: 'Palm oil mill',
  sign: 'SRI LEMBAH MILL',
  signSub: '60 T FFB / HOUR',
  product: { name: 'tonne FFB', unit: 't FFB', perToken: 3 },
  demand: { perHour: 60 },
  calendar: { shifts: 2, hoursPerShift: 10, startHour: 6 },
  sizing: { targetUtil: 0.85 },
  release: 'capacity',
  seed: 21,
  stations: [
    { id: 'ramp', name: 'Ramp + cage filling', machine: 'cell', ct: 180, cv: 0.15, buffer: 12, input: 'lorry', stage: 'cage', glow: '#f2c14e',
      note: 'lorries tip bunches into the bays of a sloped ramp; hydraulic bay doors drop 3 t into each cage on a rail track; typical 3 min to fill and index a cage' },
    { id: 'steril', name: 'Sterilisers', machine: 'chamber', ct: 5400, cv: 0.04, batch: 10, buffer: 24, stage: 'cooked', length: 8, radius: 1.3, color: '#9aa2a9', mtbf: 300 * 3600, mttr: 4 * 3600,
      note: 'horizontal steam sterilisers: steam at 40 psig (about 2.8 bar) for 60-90 min (AOCS), triple-peak; 10 cages of 3 t, 90 min door to door' },
    { id: 'thresh', name: 'Tippler + thresher', machine: 'thresher', ct: 300, cv: 0.06, buffer: 8, stage: 'fruit', mtbf: 50 * 3600, mttr: 60 * 60,
      note: 'cage tipped into a rotary drum thresher that knocks the fruitlets off the stalk; typical 36 t FFB/h per drum. Empty bunches leave here' },
    { id: 'press', name: 'Digester + screw press', machine: 'screwpress', ct: 720, cv: 0.05, buffer: 4, stage: 'liquor', mtbf: 40 * 3600, mttr: 2 * 3600,
      note: 'each twin-screw press has its own digester above it, a stirred vessel held at about 90-100 C (patent descriptions of typical mills) for typically 20-30 min; press rated about 15 t FFB/h (typical), so 12 min per 3 t cage; worn screws and cones are the usual stops. Press cake (fibre and nuts) goes to the kernel plant' },
    { id: 'clarify', name: 'Clarification tanks', machine: 'tank', ct: 7200, cv: 0.03, perMachine: 25, buffer: 6, stage: 'oil', radius: 1.6, height: 3.2, color: '#a3abb1', glow: '#f2a541',
      note: 'diluted crude oil is screened and settled at 85-90 C for 1-3 h (AOCS); 2 h used, each tank holds about 25 cage-loads of liquor; the sludge becomes effluent (about 0.65 t per t FFB)' },
    { id: 'purify', name: 'Purifier + vac dryer', machine: 'filler', ct: 425, cv: 0.05, buffer: 6, stage: 'oil', mtbf: 30 * 3600, mttr: 60 * 60,
      note: 'disc-stack centrifuges strip dirt and water, then a vacuum dryer; typical 5 t of oil an hour per purifier (0.59 t CPO per cage)' },
    { id: 'tank', name: 'CPO storage tanks', machine: 'tank', ct: 60, cv: 0.05, buffer: 10, stage: 'cpo', radius: 1.8, height: 4.2, color: '#a3abb1', glow: '#d98a1c',
      note: 'heated storage tanks; road tankers take the oil to the refinery or port' },
  ],
  stages: {
    lorry: { shape: 'crate', color: '#5a3328', scale: 1.1 },
    cage: { shape: 'crate', color: '#4a2620', scale: 1.1 },
    cooked: { shape: 'crate', color: '#7a4a2a', scale: 1.1 },
    fruit: { shape: 'tote', color: '#b3461f' },
    liquor: { shape: 'tote', color: '#c9711b' },
    oil: { shape: 'tote', color: '#d98a1c' },
    cpo: { shape: 'tote', color: '#e09a2a' },
  },
})
