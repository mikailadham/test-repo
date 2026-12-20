// "A factory that makes 20,000 frozen roti canai an hour."
// Plain frozen roti canai (raw, multi-layered, pan-fried at home), about 80 g each, sold in packs of 5.
// Two 8 h production shifts a day (the third is cleaning), so 320,000 pieces a day.
// Scope: flour store to palletised cartons for the -18 C cold store.
// One token = 100 roti: a tray of dough coils on the make-up line, 20 packs of 5 after bagging.
// The make-up steps follow the published flow of automatic paratha lines: sheeting, stretching,
// oiling, folding, relaxing, cutting, coiling, pressing and filming, freezing, packing.
// Such lines are rated about 6,000 to 10,800 pieces/h; 10,000 pieces/h per line is used here.
FactorySkill.define({
  id: 'frozen-roti',
  prompt: 'A factory that makes 20,000 frozen roti canai an hour.',
  title: 'Frozen roti canai factory',
  sign: 'SERI PAGI FOODS',
  product: { name: 'roti', unit: 'roti', perToken: 100 },
  demand: { perHour: 20000 },
  calendar: { shifts: 2, hoursPerShift: 8, startHour: 6 },
  sizing: { targetUtil: 0.85 },
  release: 'capacity',
  seed: 31,
  stations: [
    { id: 'mix', name: 'Spiral dough mixers', machine: 'mixer', ct: 960, cv: 0.05, batch: 30, buffer: 60, input: 'flour', stage: 'dough', mtbf: 20 * 3600, mttr: 20 * 60, fill: '#f0dfb4',
      note: '150 kg flour per bowl (vendor line spec) with water, margarine, milk, egg and salt: about 240 kg of dough, 3,000 pieces of 80 g; 12 min mixing + 4 min tip and load (typical)' },
    { id: 'sheet', name: 'Sheet, stretch + oil', machine: 'rollers', variant: 'laminator', ct: 36, cv: 0.03, buffer: 12, stage: 'sheet', length: 6, web: '#f1e2bd', mtbf: 8 * 3600, mttr: 15 * 60,
      note: 'continuous sheeting, stretched very thin, brushed with margarine and folded into layers; 10,000 pieces/h per line = 100 every 36 s' },
    { id: 'rest', name: 'Relaxing spiral', machine: 'spiral', ct: 600, cv: 0.02, perMachine: 17, buffer: 12, stage: 'sheet', accent: '#d9c7a1',
      note: 'the folded dough rests about 10 min so the gluten relaxes and the fat sets (a vendor line uses a 35 m resting conveyor for this)' },
    { id: 'coil', name: 'Cut + coil', machine: 'rollers', variant: 'slitter', ct: 36, cv: 0.03, buffer: 12, stage: 'coil', length: 4, web: '#f1e2bd', mtbf: 8 * 3600, mttr: 15 * 60,
      note: 'the layered strip is cut and rolled into a spiral coil, the shape that gives roti canai its flaky rings' },
    { id: 'press', name: 'Press + film', machine: 'press', ct: 36, cv: 0.03, buffer: 12, stage: 'disc', mtbf: 10 * 3600, mttr: 15 * 60,
      note: 'each coil is pressed into a flat disc about 20 cm across and laid on plastic film, then stacked' },
    { id: 'bag', name: 'Bag 5 per pack', machine: 'packer', ct: 18, cv: 0.05, buffer: 14, stage: 'pack', mtbf: 5 * 3600, mttr: 10 * 60,
      note: 'stacks of 5 bagged and sealed; typical 67 packs a minute per bagger (20 packs per token)' },
    { id: 'freeze', name: 'Spiral freezer', machine: 'spiral', ct: 2400, cv: 0.01, perMachine: 160, buffer: 14, stage: 'frozen', accent: '#3e6ea6',
      note: 'air at about -35 C; typical 40 min until the core of the pack reaches -18 C; holds 16,000 pieces. Defrosts are planned between shifts, so no random stops are modelled' },
    { id: 'check', name: 'Metal detect + weigh', machine: 'vision', ct: 12, cv: 0.04, buffer: 14, yield: 0.995, stage: 'frozen',
      note: 'metal detector and checkweigher; packs outside the weight band or with a metal signal are kicked out (typical 0.5 %)' },
    { id: 'case', name: 'Carton + palletise', machine: 'robot', ct: 30, cv: 0.05, buffer: 14, stage: 'carton',
      note: 'robot packs cartons of 10 packs and builds pallets for the -18 C cold store' },
  ],
  stages: {
    flour: { shape: 'bag', color: '#efe7d6' },
    dough: { shape: 'dough', color: '#f0dfb4' },
    sheet: { shape: 'sheet', color: '#f1e2bd' },
    coil: { shape: 'tray', item: 'dough', color: '#efd9a8' },
    disc: { shape: 'disc', color: '#f3e0b0' },
    pack: { shape: 'pouch', color: '#f3e3c0' },
    frozen: { shape: 'pouch', color: '#e3edf6' },
    carton: { shape: 'box', color: '#c49a63' },
  },
})
