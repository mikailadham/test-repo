// "A line that makes 100,000 nitrile gloves an hour."
// Powder-free blue nitrile examination gloves, about 3.5 g (size M). Glove plants run around the clock: 3 x 8 h.
// Scope: from formers entering the dipping line to sealed cartons. Latex compounding and maturing
// (about a day in stirred tanks) happens upstream and is not modelled.
// One token = 1,000 gloves (one carton of 10 boxes of 100). On the dipping line a token is the stretch of
// formers that makes those 1,000 gloves.
// Each dipping zone is a continuous machine, one per line: ct = time a former spends in that zone,
// perMachine = tokens inside one line's zone at 45,000 pieces/h per line (45 tokens/h, one every 80 s),
// so perMachine = dwell / 80 s. 45,000 pieces/h is the published speed of high-speed double-former lines;
// many lines run 24,000 to 38,000.
// Laid out as a three-row snake (manual grid) so the three dipping lines sit in the middle of the hall.
FactorySkill.define({
  id: 'glove-line',
  prompt: 'A line that makes 100,000 nitrile gloves an hour.',
  title: 'Nitrile glove plant',
  sign: 'SERI BAYU GLOVES',
  product: { name: 'glove', unit: 'gloves', perToken: 1000 },
  demand: { perHour: 100000 },
  calendar: { shifts: 3, hoursPerShift: 8, startHour: 7 },
  sizing: { targetUtil: 0.85 },
  release: 'capacity',
  seed: 12,
  stations: [
    { id: 'coag', at: [2, 0, -1], name: 'Former wash + coagulant', machine: 'tunnel', variant: 'washer', ct: 480, cv: 0.01, perMachine: 6, reserve: 1, buffer: 3, input: 'formers', stage: 'coated', length: 6,
      note: 'acid and alkali wash with brushes, hot rinse, calcium nitrate coagulant dip, then a drying oven at about 110-130 C; typical 8 min on the chain' },
    { id: 'dip', at: [1, 0, -1], name: 'Nitrile latex dip', machine: 'tank', ct: 160, cv: 0.01, perMachine: 2, reserve: 1, buffer: 3, stage: 'wet', radius: 0.9, height: 2.4,
      note: 'compounded carboxylated nitrile latex; the dip itself takes seconds, then the film gels; typical 160 s' },
    { id: 'leach', at: [0, 0, -1], name: 'Pre-leach tanks', machine: 'tunnel', variant: 'washer', ct: 320, cv: 0.01, perMachine: 4, reserve: 1, buffer: 3, stage: 'wet', length: 5,
      note: 'warm water for 3-10 min washes out calcium nitrate and other water-solubles (patent examples run the tank at 26-71 C); 5.3 min used' },
    { id: 'cure', at: [0, 1, 1], name: 'Bead + curing oven', machine: 'tunnel', ct: 1600, cv: 0.01, perMachine: 20, reserve: 1, buffer: 3, stage: 'cured', length: 14, mtbf: 200 * 3600, mttr: 2 * 3600,
      note: 'brushes roll the cuff bead, then the film is vulcanised in hot air; one patent gives 110-130 C for 20-25 min, so 25 min with the beading is used' },
    { id: 'chlor', at: [1, 1, 1], name: 'Chlorinate + dry', machine: 'tunnel', variant: 'washer', ct: 480, cv: 0.01, perMachine: 6, reserve: 1, buffer: 2, stage: 'cured', length: 6,
      note: 'post-leach, online chlorination so the glove slides on, rinse and dry; typical 8 min' },
    { id: 'strip', at: [2, 1, 1], name: 'Auto stripper', machine: 'robot', ct: 80, cv: 0.03, buffer: 2, stage: 'bulk', mtbf: 6 * 3600, mttr: 20 * 60,
      note: 'one stripper per line at line speed: 45,000 pieces/h = 1,000 gloves every 80 s; stops for broken formers and chain jams (typical 6 h / 20 min)' },
    { id: 'qc', at: [2, 2, -1], name: 'Visual check + AQL', machine: 'tester', ct: 70, cv: 0.12, buffer: 6, yield: 0.985, stage: 'bulk', operators: 2,
      note: 'inspectors pull cosmetic rejects; water-leak sampling per lot for pinholes (AQL 1.5 under EN 455-1); typical 1.5 % rejected' },
    { id: 'pack', at: [1, 2, -1], name: 'Box packing', machine: 'packer', ct: 100, cv: 0.06, buffer: 8, stage: 'boxed', mtbf: 4 * 3600, mttr: 10 * 60,
      note: 'gloves counted by weight into dispenser boxes of 100, 10 boxes per carton; typical 6 boxes a minute per packer' },
    { id: 'pal', at: [0, 2, -1], name: 'Carton seal + pallet', machine: 'robot', ct: 20, cv: 0.05, buffer: 10, stage: 'carton',
      note: 'carton taped, labelled with lot and AQL result, robot palletiser' },
  ],
  stages: {
    formers: { shape: 'sheet', color: '#ece6d8' },
    coated: { shape: 'sheet', color: '#f4f1ea' },
    wet: { shape: 'sheet', color: '#5b8fd8' },
    cured: { shape: 'sheet', color: '#2f63b8' },
    bulk: { shape: 'bag', color: '#3a6fc4' },
    boxed: { shape: 'box', color: '#e8eef6' },
    carton: { shape: 'crate', color: '#b98b5c' },
  },
})
