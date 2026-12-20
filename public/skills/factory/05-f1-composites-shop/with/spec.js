// "An F1 team's composites shop that makes 40 carbon front-wing elements a week."
// A front wing is a main plane and several flaps; one token is one finished element.
// 40 a week over 5 days on 3 shifts (24 h): 8 elements a day, takt 3 h.
// Scope: prepreg roll out of the freezer to an inspected, weighed element ready for wing assembly.
// Lay-up and finishing hours for a wing element are not published by teams; the figures below are
// typical estimates for hand-laid autoclave parts of this size and are marked so in the notes.
// The autoclave cycle follows the manufacturer's cure for a common aerospace epoxy prepreg:
// 7 bar, ramp at 1-3 C/min to 110 C for 60 min, then 180 C for 120 min, then cool.
if (FactorySkill.Kit) {
  const K = FactorySkill.Kit
  // CNC ply cutter: long vacuum table, roll holder, a gantry with an oscillating knife head
  K.def('plycutter', (o) => {
    const { g, M, body, acc } = K.sideBase(o, 4.4, 2.2)
    K.box(g, 3.8, 0.85, 1.7, body, 0, 0, 0.1, { r: 0.04 })
    K.box(g, 3.7, 0.04, 1.6, K.paint('#3a3d42', 0.7), 0, 0.85, 0.1, { r: 0 })
    K.box(g, 3.0, 0.012, 1.2, K.paint('#1d1e20', 0.4), 0.2, 0.89, 0.1, { r: 0 })
    K.cyl(g, 0.16, 1.5, M.dark, -2.05, 0.95, 0.1, { axis: 'z', seg: 16 })
    for (const z of [-0.75, 0.95]) K.box(g, 0.1, 0.5, 0.1, M.dark, -2.05, 0.45, z)
    const gantry = K.live(K.group(g, 0, 0.9, 0.1))
    for (const z of [-0.85, 0.85]) K.box(gantry, 0.22, 0.45, 0.14, acc, 0, 0, z, { r: 0.02 })
    K.box(gantry, 0.24, 0.16, 1.9, acc, 0, 0.45, 0, { r: 0.03 })
    const head = K.live(K.group(gantry, 0, 0.18, 0))
    K.box(head, 0.18, 0.3, 0.2, M.dark, 0, 0.05, 0, { r: 0.03 })
    K.panel(g, 2.3, 0, -0.7, -0.6, 'graph')
    return K.finish({ g, kind: 'side', w: 4.6, d: 2.2, h: 1.6, entry: K.V(1.5, 0.95, -1.0), work: K.workFixed(1.2, 0.9, 0.1),
      anim(s) {
        const run = s.state === 'busy'
        gantry.position.x = run ? Math.sin(s.t * 0.7 + s.k) * 1.4 : -1.4
        head.position.z = run ? Math.sin(s.t * 1.9 + s.k) * 0.7 : 0
      } }, o, [1.75, 1.1, -0.6])
  })
}
FactorySkill.define({
  id: 'f1-composites',
  prompt: "An F1 team's composites shop that makes 40 carbon front-wing elements a week.",
  title: 'F1 composites shop',
  sign: 'KESTREL RACING',
  signSub: 'COMPOSITES  40 / WEEK',
  product: { name: 'element', unit: 'elements', perToken: 1 },
  demand: { perWeek: 40 },
  calendar: { shifts: 3, hoursPerShift: 8, startHour: 6 },
  sizing: { targetUtil: 0.85 },
  release: 'capacity',
  seed: 51,
  stations: [
    { id: 'cut', name: 'CNC ply cutter', machine: 'plycutter', ct: 1800, cv: 0.1, buffer: 6, input: 'prepreg', stage: 'kit', mtbf: 40 * 3600, mttr: 60 * 60,
      note: 'prepreg roll from the -18 C freezer, thawed sealed so no water condenses on it; nested plies cut by an oscillating knife; typical 30 min for one element' },
    { id: 'kit', name: 'Kitting + out-life', machine: 'kitting', ct: 900, cv: 0.15, buffer: 6, stage: 'kit',
      note: 'plies bagged in lay-up order with a label; the time the resin spends out of the freezer is logged against its out-life' },
    { id: 'layup', name: 'Lay-up clean room', machine: 'bay', variant: 'cleanroom', ct: 36000, cv: 0.15, buffer: 4, stage: 'laid', operators: 2,
      note: 'hand lay-up into the mould with a vacuum debulk every few plies; typical 10 h for a wing element' },
    { id: 'bag', name: 'Vacuum bag + leak check', machine: 'bench', ct: 5400, cv: 0.15, buffer: 4, stage: 'bagged',
      note: 'release film, breather and bag; vacuum drop test before it may go in the autoclave; typical 1.5 h' },
    { id: 'cure', name: 'Autoclave', machine: 'chamber', ct: 21600, cv: 0.04, batch: 4, buffer: 8, stage: 'cured', length: 5, radius: 1.5, mtbf: 300 * 3600, mttr: 6 * 3600,
      note: '7 bar; 110 C for 60 min then 180 C for 120 min with ramps and cool-down (a typical aerospace epoxy prepreg cure), plus loading and thermocouples: 6 h door to door, 4 moulds a load' },
    { id: 'trim', name: 'Demould + 5-axis trim', machine: 'cnc', ct: 5400, cv: 0.12, buffer: 6, stage: 'trimmed', mtbf: 40 * 3600, mttr: 60 * 60,
      note: 'part released from the mould, edges and fixing holes machined on a 5-axis router; typical 1.5 h' },
    { id: 'ndt', name: 'Ultrasonic C-scan', machine: 'tester', ct: 3600, cv: 0.1, buffer: 6, yield: 0.95, stage: 'trimmed',
      note: 'the whole part is scanned for voids and delaminations; a part with a flaw is scrapped, not repaired (typical 5 %)' },
    { id: 'bond', name: 'Inserts + metrology', machine: 'bench', ct: 10800, cv: 0.15, buffer: 6, stage: 'trimmed', operators: 1,
      note: 'metal inserts and brackets bonded, then the profile is checked against CAD with a laser scanner; typical 3 h' },
    { id: 'paint', name: 'Paint + bake booth', machine: 'cell', ct: 10800, cv: 0.1, buffer: 8, stage: 'painted', glow: '#ffd9a0',
      note: 'one element at a time: lacquer and paint, flash-off and low bake; typical 3 h' },
    { id: 'test', name: 'Load test + weigh', machine: 'tester', ct: 2700, cv: 0.1, buffer: 6, yield: 0.99, stage: 'crated',
      note: 'in-house deflection check under load like the scrutineering test, weighed and logged, crated for wing assembly' },
  ],
  stages: {
    prepreg: { shape: 'roll', color: '#25272b' },
    kit: { shape: 'bag', color: '#e9e4d8' },
    laid: { shape: 'sheet', color: '#2b2d31', scale: 2 },
    bagged: { shape: 'sheet', color: '#c9a24a', scale: 2 },
    cured: { shape: 'sheet', color: '#1f2124', scale: 2 },
    trimmed: { shape: 'sheet', color: '#26282c', scale: 2 },
    painted: { shape: 'sheet', color: '#e8e6e0', scale: 2 },
    crated: { shape: 'crate', color: '#b9895a', scale: 2.2 },
  },
})
