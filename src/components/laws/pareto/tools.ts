/** The photo editor's sixteen tools, used by both sides of the Pareto page. Icons are SVG inner markup. */
export interface Tool {
  id: string;
  name: string;
  kind: 'slider' | 'choice' | 'action';
  /** Sliders run from min to 100. */
  min?: number;
  icon: string;
}

/** The three that get most use. */
export const PRIMARY = ['crop', 'light', 'filters'];

export const TOOLS: Tool[] = [
  { id: 'crop', name: 'Crop', kind: 'choice', icon: '<path d="M6 2v14a2 2 0 0 0 2 2h14M2 6h14a2 2 0 0 1 2 2v14"/>' },
  { id: 'rotate', name: 'Rotate', kind: 'action', icon: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/>' },
  { id: 'flip', name: 'Flip', kind: 'action', icon: '<path d="M12 3v18M8 7l-5 5 5 5ZM16 7l5 5-5 5Z"/>' },
  { id: 'straighten', name: 'Straighten', kind: 'slider', icon: '<path d="M3 16l18-8M3 12h3M18 12h3"/>' },
  {
    id: 'light',
    name: 'Light',
    kind: 'slider',
    icon: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>',
  },
  {
    id: 'contrast',
    name: 'Contrast',
    kind: 'slider',
    icon: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18Z" fill="currentColor"/>',
  },
  {
    id: 'highlights',
    name: 'Highlights',
    kind: 'slider',
    icon: '<circle cx="12" cy="12" r="9"/><path d="M12 7v10M7 12h10"/>',
  },
  { id: 'shadows', name: 'Shadows', kind: 'slider', icon: '<circle cx="12" cy="12" r="9"/><path d="M7 12h10"/>' },
  { id: 'warmth', name: 'Warmth', kind: 'slider', icon: '<path d="M14 14.8V4a2 2 0 0 0-4 0v10.8a4 4 0 1 0 4 0Z"/>' },
  { id: 'tint', name: 'Tint', kind: 'slider', icon: '<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11Z"/>' },
  {
    id: 'saturation',
    name: 'Saturation',
    kind: 'slider',
    icon: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18M12 8h6.5M12 12h9M12 16h6.5"/>',
  },
  { id: 'vibrance', name: 'Vibrance', kind: 'slider', icon: '<path d="M2 12h3l3-7 4 14 3-7h7"/>' },
  {
    id: 'filters',
    name: 'Filters',
    kind: 'choice',
    icon: '<circle cx="9" cy="9" r="5.5"/><circle cx="15" cy="9" r="5.5"/><circle cx="12" cy="15" r="5.5"/>',
  },
  { id: 'sharpen', name: 'Sharpen', kind: 'slider', min: 0, icon: '<path d="M12 3l9 17H3Z"/>' },
  {
    id: 'vignette',
    name: 'Vignette',
    kind: 'slider',
    min: 0,
    icon: '<rect x="3" y="5" width="18" height="14" rx="2"/><ellipse cx="12" cy="12" rx="5" ry="3.5"/>',
  },
  {
    id: 'grain',
    name: 'Grain',
    kind: 'slider',
    min: 0,
    icon: '<path d="M6 6h.01M12 6h.01M18 6h.01M9 10h.01M15 10h.01M6 14h.01M12 14h.01M18 14h.01M9 18h.01M15 18h.01" stroke-width="2.6"/>',
  },
];

export const CROPS = [
  { id: 'original', name: 'Original', ratio: 1.5 },
  { id: 'square', name: 'Square', ratio: 1 },
  { id: 'portrait', name: '4:5', ratio: 0.8 },
  { id: 'wide', name: '16:9', ratio: 16 / 9 },
];

export const FILTERS = [
  { id: 'none', name: 'None', css: '' },
  { id: 'dawn', name: 'Dawn', css: 'sepia(0.3) saturate(1.25) hue-rotate(-12deg) brightness(1.05)' },
  { id: 'mono', name: 'Mono', css: 'grayscale(1) contrast(1.12)' },
  { id: 'faded', name: 'Faded', css: 'contrast(0.82) brightness(1.1) saturate(0.75)' },
  { id: 'vivid', name: 'Vivid', css: 'saturate(1.55) contrast(1.08)' },
];
