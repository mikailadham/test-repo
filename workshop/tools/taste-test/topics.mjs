/**
 * What the taste test asks about. Each topic has two or more options, and `at` says how alike they
 * are: options near each other look alike, so picking one says something about its neighbours.
 *
 * `words` finishes the sentence "You like ...". `scenes` are the places it can be shown.
 */
export const PARTS = [
  { id: 'look', name: 'Websites and apps' },
  { id: 'move', name: 'Movement' },
  { id: 'video', name: 'Video edits' },
  { id: 'talk', name: 'How Claude talks' },
  { id: 'check', name: 'Double-checks' },
];

const hue = (deg) => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];

export const TOPICS = [
  {
    id: 'mood',
    part: 'look',
    name: 'Dark or light',
    hint: 'One is dark and one is light.',
    weight: 1.5,
    scenes: ['photo', 'poster', 'app', 'article'],
    options: [
      { id: 'dark', at: [-1], words: 'dark backgrounds' },
      { id: 'light', at: [1], words: 'light backgrounds' },
    ],
  },
  {
    id: 'heading',
    part: 'look',
    name: 'Heading font',
    hint: 'Only the heading font is different.',
    weight: 1.4,
    scenes: ['poster', 'article', 'lamp', 'photo'],
    options: [
      { id: 'elegant', at: [-1, -0.7], words: 'elegant, thin serif headings' },
      { id: 'chunky', at: [-0.9, 0.7], words: 'soft, chunky serif headings' },
      { id: 'clean', at: [0.7, -0.3], words: 'clean, modern headings' },
      { id: 'loud', at: [0.5, 1.1], words: 'tall, loud headings in capitals' },
      { id: 'code', at: [1.3, -1.1], words: 'headings that look like code' },
    ],
  },
  {
    id: 'temp',
    part: 'look',
    name: 'Warm or cool',
    hint: 'Only the colour temperature is different: one warm, one cool.',
    weight: 1.2,
    scenes: ['gallery', 'app', 'lamp', 'article'],
    options: [
      { id: 'warm', at: [-1], words: 'warm colours' },
      { id: 'cool', at: [1], words: 'cool colours' },
    ],
  },
  {
    id: 'accent',
    part: 'look',
    name: 'Accent colour',
    hint: 'Only the accent colour is different.',
    weight: 1.3,
    scenes: ['app', 'poster', 'lamp', 'gallery'],
    options: [
      { id: 'orange', at: hue(38), words: 'a hot orange-red accent' },
      { id: 'green', at: hue(150), words: 'a green accent' },
      { id: 'blue', at: hue(258), words: 'an electric blue accent' },
      { id: 'pink', at: hue(350), words: 'a hot pink accent' },
      { id: 'none', at: [0, 0], words: 'no accent colour, just light and dark' },
    ],
  },
  {
    id: 'size',
    part: 'look',
    name: 'Type size',
    hint: 'Only the size of the heading is different.',
    weight: 1,
    scenes: ['article', 'photo', 'lamp', 'gallery'],
    options: [
      { id: 'big', at: [-1], words: 'big headings that fill the space' },
      { id: 'modest', at: [1], words: 'smaller, quieter headings' },
    ],
  },
  {
    id: 'corners',
    part: 'look',
    name: 'Corners',
    hint: 'Only the corners are different.',
    weight: 1,
    scenes: ['app', 'lamp', 'gallery'],
    options: [
      { id: 'sharp', at: [-1], words: 'sharp corners' },
      { id: 'soft', at: [0], words: 'slightly rounded corners' },
      { id: 'round', at: [1], words: 'very round corners' },
    ],
  },
  {
    id: 'contrast',
    part: 'look',
    name: 'Contrast',
    hint: 'Only the contrast is different: one soft, one strong.',
    weight: 1,
    scenes: ['article', 'poster', 'app', 'photo'],
    options: [
      { id: 'strong', at: [-1], words: 'strong contrast' },
      { id: 'gentle', at: [1], words: 'soft contrast' },
    ],
  },
  {
    id: 'space',
    part: 'look',
    name: 'Spacing',
    hint: 'Only the spacing is different: one airy, one packed.',
    weight: 1,
    scenes: ['gallery', 'app', 'article'],
    options: [
      { id: 'airy', at: [-1], words: 'lots of empty space' },
      { id: 'tight', at: [1], words: 'tight spacing with more on screen' },
    ],
  },
  {
    id: 'surface',
    part: 'look',
    name: 'Surfaces',
    hint: 'Only the surfaces are different: flat colour, thin lines or soft shadows.',
    weight: 1,
    scenes: ['app', 'lamp', 'gallery'],
    options: [
      { id: 'flat', at: [0, 1], words: 'flat blocks of colour' },
      { id: 'lines', at: [-0.9, -0.5], words: 'thin lines instead of boxes' },
      { id: 'lift', at: [0.9, -0.5], words: 'raised cards with soft shadows' },
    ],
  },
  {
    id: 'layout',
    part: 'look',
    name: 'Layout',
    hint: 'Only the layout is different: one lined up, one off-centre.',
    weight: 1.1,
    scenes: ['photo', 'gallery', 'poster', 'lamp'],
    options: [
      { id: 'calm', at: [-1], words: 'tidy, lined-up layouts' },
      { id: 'offset', at: [1], words: 'off-centre layouts that break the grid' },
    ],
  },
  {
    id: 'speed',
    part: 'move',
    name: 'Speed',
    hint: 'Only the speed is different.',
    weight: 1.2,
    scenes: ['site', 'sheet', 'deck'],
    options: [
      { id: 'quick', at: [-1], words: 'quick movement' },
      { id: 'slow', at: [1], words: 'slow, smooth movement' },
    ],
  },
  {
    id: 'bounce',
    part: 'move',
    name: 'Bounce',
    hint: 'Only the bounce is different.',
    weight: 1.2,
    scenes: ['sheet', 'deck', 'site'],
    options: [
      { id: 'springy', at: [-1], words: 'movement with some bounce' },
      { id: 'smooth', at: [1], words: 'movement that glides to a stop' },
    ],
  },
  {
    id: 'amount',
    part: 'move',
    name: 'How much moves',
    hint: 'In one, almost everything moves. In the other, only one thing does.',
    weight: 1.1,
    scenes: ['deck', 'site', 'sheet'],
    options: [
      { id: 'lots', at: [-1], words: 'lots of things moving' },
      { id: 'little', at: [1], words: 'one thing moving at a time' },
    ],
  },
  {
    id: 'pace',
    part: 'video',
    name: 'Pace',
    hint: 'Only the pace of the cuts is different.',
    weight: 1.3,
    scenes: ['road', 'studio'],
    options: [
      { id: 'fast', at: [-1], words: 'fast cuts' },
      { id: 'held', at: [1], words: 'longer shots that are given time' },
    ],
  },
  {
    id: 'grade',
    part: 'video',
    name: 'Colour grade',
    hint: 'Only the colour grade is different.',
    weight: 1.3,
    scenes: ['studio', 'road'],
    options: [
      { id: 'night', at: [-1, 0.3], words: 'a cold, blue night grade' },
      { id: 'golden', at: [1, 0.3], words: 'a warm, golden grade' },
      { id: 'silver', at: [0, 1.2], words: 'an almost black and white grade' },
      { id: 'natural', at: [0, -0.8], words: 'natural colour' },
    ],
  },
  {
    id: 'captions',
    part: 'video',
    name: 'Captions',
    hint: 'Only the captions are different.',
    weight: 1.1,
    scenes: ['road', 'studio'],
    options: [
      { id: 'punch', at: [-1], words: 'one big word at a time' },
      { id: 'line', at: [1], words: 'small, quiet captions' },
    ],
  },
  {
    id: 'music',
    part: 'video',
    name: 'Music',
    hint: 'Only the music is different. Tap the speaker on each one to hear it.',
    weight: 1.1,
    sound: true,
    scenes: ['studio', 'road'],
    options: [
      { id: 'hard', at: [-1], words: 'hard, driving music' },
      { id: 'dreamy', at: [1], words: 'slow, dreamy music' },
    ],
  },
  {
    id: 'length',
    part: 'talk',
    name: 'Length',
    hint: 'They say the same thing. One is short and one explains more.',
    weight: 1.3,
    scenes: ['stutter', 'easing', 'export'],
    options: [
      { id: 'short', at: [-1], words: 'short answers' },
      { id: 'full', at: [1], words: 'fuller answers that explain why' },
    ],
  },
  {
    id: 'asks',
    part: 'talk',
    name: 'Asking first',
    hint: 'One asks before it starts. The other starts with its best guess.',
    weight: 1.3,
    scenes: ['meet', 'trim', 'portfolio'],
    options: [
      { id: 'asks', at: [-1], words: 'being asked before Claude builds' },
      { id: 'starts', at: [1], words: 'Claude starting with its best guess' },
    ],
  },
  {
    id: 'tone',
    part: 'talk',
    name: 'Tone',
    hint: 'They say the same thing. One is chatty and one is plain.',
    weight: 1.1,
    scenes: ['menu', 'blurry', 'intro'],
    options: [
      { id: 'mate', at: [-1], words: 'a friendly, chatty tone' },
      { id: 'plain', at: [1], words: 'a plain, calm tone' },
    ],
  },
];

export const topic = (id) => TOPICS.find((t) => t.id === id);
export const option = (id, value) => topic(id)?.options.find((o) => o.id === value);
