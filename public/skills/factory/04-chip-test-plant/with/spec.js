// "A chip assembly and test plant in Penang that packages a million chips a day."
// The product: a small analog chip in a 3 x 3 mm QFN package, 16 leads, 17 gold or copper wires
// (16 leads + one ground down-bond), on a pre-plated leadframe so no tin plating step is needed.
// Assembly and test plants run around the clock: 3 x 8 h, so 41,667 chips an hour.
// Scope: from thinned wafers mounted on tape frames (wafer prep is upstream) to sealed reels.
// One token = one leadframe strip of 250 units (typical for a 3 x 3 mm QFN); after singulation
// a token is the same 250 units in a tray. 1,000,000 a day = 4,000 strips a day, one every 21.6 s.
// Laid out as a three-row snake (manual grid) so the hall is not 130 m long.
// All machine rates are typical figures for this package; the notes say what each assumes.
if (FactorySkill.Kit) {
  const K = FactorySkill.Kit
  // ball bonder: compact cabinet, strip rail, bond head with capillary, optics column and monitor
  K.def('bonder', (o) => {
    const { g, M, body, acc } = K.sideBase(o, 1.4, 1.3)
    K.box(g, 1.2, 0.95, 1.0, body, 0, 0, 0.1, { r: 0.05 })
    K.box(g, 1.22, 0.06, 1.02, acc, 0, 0.95, 0.1, { r: 0.02 })
    K.box(g, 1.1, 0.06, 0.22, M.dark, 0, 1.0, -0.2, { r: 0.01 })
    K.box(g, 0.24, 0.55, 0.3, body, 0.15, 1.0, 0.25, { r: 0.04 })
    const head = K.live(K.group(g, 0.0, 1.32, -0.12))
    K.box(head, 0.22, 0.16, 0.34, M.dark, 0, 0, 0, { r: 0.03 })
    K.cyl(head, 0.012, 0.12, M.chrome, 0, -0.1, -0.15, { seg: 6 })
    K.cyl(g, 0.05, 0.45, M.steel, -0.28, 1.0, 0.25, { seg: 10 })
    K.cyl(g, 0.07, 0.18, M.black, -0.28, 1.45, 0.12, { axis: 'z', seg: 12 })
    K.box(g, 0.04, 0.5, 0.04, M.dark, 0.45, 1.0, 0.45)
    K.box(g, 0.42, 0.28, 0.03, K.screenMat('graph', '#9be7ff'), 0.45, 1.45, 0.42, { r: 0, ry: -0.5 }).castShadow = false
    for (let i = 0; i < 3; i++) K.box(g, 0.16, 0.45, 0.06, K.paint(K.C.yellow, 0.5), -0.55 + i * 0.2, 0.95, 0.55, { r: 0.02 })
    return K.finish({ g, kind: 'side', w: 1.4, d: 1.3, h: 1.8, entry: K.V(-0.55, 1.03, -0.75), work: K.workFixed(0, 1.04, -0.2),
      anim(s) {
        const run = s.state === 'busy'
        head.position.x = run ? Math.sin(s.t * 2.2 + s.k) * 0.32 : 0
        head.position.y = 1.32 + (run ? Math.abs(Math.sin(s.t * 22 + s.k)) * 0.05 : 0.06)
      } }, o, [0.5, 1.6, -0.3])
  })
}
FactorySkill.define({
  id: 'chip-test',
  prompt: 'A chip assembly and test plant in Penang that packages a million chips a day.',
  title: 'Chip assembly + test plant',
  sign: 'SUNGAI ARA MICRO',
  product: { name: 'chip', unit: 'chips', perToken: 250 },
  demand: { perDay: 1000000 },
  calendar: { shifts: 3, hoursPerShift: 8, startHour: 7 },
  sizing: { targetUtil: 0.85 },
  release: 'capacity',
  seed: 41,
  stations: [
    { id: 'saw', at: [2, 0, -1], name: 'Wafer dicing saws', machine: 'cell', ct: 600, cv: 0.05, batch: 32, buffer: 64, input: 'wafer', stage: 'diced', glow: '#9fd0ff', mtbf: 20 * 3600, mttr: 30 * 60,
      note: '200 mm wafer with about 8,000 dies (32 strips worth); dual-spindle saw, about 10 min per wafer including alignment (typical)' },
    { id: 'attach', at: [1, 0, -1], name: 'Die attach', machine: 'smt', ct: 75, cv: 0.04, buffer: 10, stage: 'strip', length: 5, mtbf: 8 * 3600, mttr: 15 * 60,
      note: 'silver epoxy dispensed, each die picked off the tape and placed on the leadframe; about 12,000 units/h per bonder (typical)' },
    { id: 'cure', at: [0, 0, -1], name: 'Epoxy cure ovens', machine: 'oven', ct: 3600, cv: 0.02, batch: 100, buffer: 120, stage: 'strip', mtbf: 200 * 3600, mttr: 2 * 3600,
      note: 'magazines of strips cured about 1 h at 150-175 C (typical for silver die-attach epoxy); 100 strips per load' },
    { id: 'bond', at: [0, 1, 1], name: 'Wire bonders', machine: 'bonder', ct: 400, cv: 0.05, buffer: 30, stage: 'bonded', mtbf: 6 * 3600, mttr: 10 * 60,
      note: '17 wires per chip at about 12 wires a second with indexing: 1.6 s per chip, about 2,250 chips/h per bonder (typical). Stops: wire breaks, capillary changes' },
    { id: 'mold', at: [1, 1, 1], name: 'Mould presses', machine: 'press', ct: 150, cv: 0.04, batch: 2, buffer: 12, stage: 'molded', mtbf: 10 * 3600, mttr: 30 * 60,
      note: 'transfer moulding in epoxy mould compound, 2 strips per shot, about 2.5 min per shot with cure, unload and clean (typical)' },
    { id: 'pmc', at: [2, 1, 1], name: 'Post-mould cure', machine: 'oven', ct: 14400, cv: 0.02, batch: 200, buffer: 220, stage: 'molded', mtbf: 200 * 3600, mttr: 2 * 3600,
      note: 'about 4 h at 175 C finishes curing the mould compound (typical); 200 strips per oven load' },
    { id: 'mark', at: [2, 2, -1], name: 'Laser marking', machine: 'laser', ct: 12, cv: 0.04, buffer: 12, stage: 'molded', mtbf: 30 * 3600, mttr: 20 * 60,
      note: 'part number and lot code burnt into every package; about 12 s per strip of 250' },
    { id: 'sing', at: [1, 2, -1], name: 'Package saws', machine: 'cell', ct: 120, cv: 0.05, buffer: 12, stage: 'units', glow: '#9fd0ff', mtbf: 20 * 3600, mttr: 30 * 60,
      note: 'each strip sawn into single QFN packages, washed and dried; about 2 min per strip (typical)' },
    { id: 'test', at: [0, 2, -1], name: 'Final test cells', machine: 'tester', ct: 94, cv: 0.06, buffer: 12, yield: 0.985, stage: 'units', mtbf: 4 * 3600, mttr: 12 * 60,
      note: 'tester + pick-and-place handler testing 4 chips at once: 1.2 s test + 0.3 s index = 9,600 chips/h; 1.5 % fail (typical). Stops: handler jams' },
    { id: 'reel', at: [-1, 2, -1], name: 'Inspect + tape & reel', machine: 'packer', ct: 36, cv: 0.05, buffer: 14, stage: 'reel', mtbf: 8 * 3600, mttr: 10 * 60,
      note: '3D vision check of leads, then 5,000 chips per 13 inch reel, sealed in moisture barrier bags; about 25,000 chips/h' },
  ],
  stages: {
    wafer: { shape: 'disc', color: '#b9c3cc', scale: 1.3 },
    diced: { shape: 'disc', color: '#8fa0b0', scale: 1.3 },
    strip: { shape: 'sheet', color: '#c9a24a' },
    bonded: { shape: 'sheet', color: '#d4b25a' },
    molded: { shape: 'sheet', color: '#2b2d31' },
    units: { shape: 'pcb', color: '#2b2d31' },
    reel: { shape: 'disc', color: '#2f5f9a', scale: 1.2 },
  },
})
