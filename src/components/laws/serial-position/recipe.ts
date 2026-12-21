/** Law 7's recipe: our own, short and plain. */

export interface Step {
  text: string;
  /** Minutes for this step's timer, if it has one. */
  mins?: number;
  /** The timer's name on its chip. */
  short: string;
}

export const steps: Step[] = [
  { text: 'Melt the butter in a large pan and soften the onion.', mins: 5, short: 'Onion' },
  { text: 'Stir in the potato and garlic.', mins: 1, short: 'Garlic' },
  { text: 'Pour in the stock and simmer until the potato is soft.', mins: 10, short: 'Simmer' },
  { text: 'Add the sweetcorn and milk and warm through.', mins: 4, short: 'Warm' },
  { text: 'Blend half the soup, then stir it back in.', short: 'Blend' },
  { text: 'Season, scatter with chives and serve.', short: 'Serve' },
];

/** Quantities for four; `per4: 0` means "to taste". */
export const ingredients = [
  { per4: 30, unit: 'g', name: 'butter' },
  { per4: 1, unit: '', name: 'onion, chopped' },
  { per4: 2, unit: '', name: 'potatoes, diced' },
  { per4: 2, unit: '', name: 'garlic cloves' },
  { per4: 700, unit: 'ml', name: 'stock' },
  { per4: 300, unit: 'g', name: 'sweetcorn' },
  { per4: 200, unit: 'ml', name: 'milk' },
  { per4: 0, unit: '', name: 'Chives, salt and pepper' },
];
