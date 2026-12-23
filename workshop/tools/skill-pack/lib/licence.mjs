/** Works out who made a skill and whether its licence lets other people pass it on. */

const TEXTS = [
  ['MIT', /Permission is hereby granted, free of charge, to any person obtaining a copy/i],
  ['Apache 2.0', /Apache License\s+Version 2\.0/i],
  ['BSD', /Redistribution and use in source and binary forms, with or without\s+modification, are permitted/i],
  ['ISC', /Permission to use, copy, modify, and\/?(?:or)? distribute this software for any\s+purpose/i],
  ['MPL 2.0', /Mozilla Public License,? Version 2\.0/i],
  ['GPL', /GNU (?:AFFERO |LESSER )?GENERAL PUBLIC LICENSE/i],
  ['CC0', /CC0 1\.0 Universal/i],
  ['CC BY-NC', /Creative Commons Attribution-NonCommercial/i],
  ['CC BY', /Creative Commons Attribution/i],
  ['Unlicense', /This is free and unencumbered software released into the public domain/i],
];
const NAMES = [
  ['MIT', /^MIT\b/i],
  ['Apache 2.0', /^Apache(?:[- ]License)?[,\s-]*(?:Version\s*)?2(?:\.0)?\b/i],
  ['BSD', /^(?:0?BSD|BSD-\d-Clause)\b/i],
  ['ISC', /^ISC\b/i],
  ['MPL 2.0', /^MPL[- ]?2/i],
  ['GPL', /^(?:A|L)?GPL/i],
  ['CC0', /^CC0/i],
  ['CC BY-NC', /^CC[- ]BY-NC/i],
  ['CC BY', /^CC[- ]BY/i],
  ['Unlicense', /^(?:The )?Unlicense/i],
];
const NO =
  /proprietary|all rights reserved|(?:may|must|shall) not (?:be )?(?:cop|distribut|shar|reproduc|redistribut)|no licen[cs]e is granted|confidential/i;
/** Extra terms bolted on to a licence that would otherwise be fine. */
const EXTRA = /commons clause|additional restrictions?|additional terms/i;

export const isLicence = (name) =>
  /^(?:.*\/)?(?:licen[cs]e|copying|notice|unlicense)(?:[.-][\w.-]+)?$/i.test(name) &&
  !/\.(?:js|ts|py|mjs)$/i.test(name);

/** `{ name, ok }`: ok is true, false when it says no, or null when it can't be told. */
export function readLicence(files, info) {
  const texts = files.filter((f) => isLicence(f.name) && f.text !== null && !/notice/i.test(f.name));
  const said = String(info.license ?? info.licence ?? '').trim();
  const whole = texts.map((f) => f.text).join('\n');
  const inText = TEXTS.find(([, p]) => p.test(whole))?.[0] ?? null;
  const inName = NAMES.find(([, p]) => p.test(said))?.[0] ?? null;
  const file = texts[0]?.name ?? null;
  if (said && !inName && NO.test(said)) return { name: null, ok: false, file };
  if (texts.length && !inText) return { name: null, ok: NO.test(whole) ? false : null, file };
  if (inText && inName && inText !== inName) return { name: null, ok: null, file };
  if (EXTRA.test(whole)) return { name: inText, ok: null, file };
  const name = inText ?? inName;
  return name
    ? { name, ok: true, file, note: name === 'CC BY-NC' ? 'Only for sharing without making money from it.' : null }
    : { name: null, ok: null, file };
}

const tidy = (s) =>
  s
    .replace(/<[^>]*>|\([^)]*@[^)]*\)|all rights reserved\.?|https?:\/\/\S+/gi, '')
    .replace(/^[\s,.:-]+|[\s,.:-]+$/g, '')
    .trim();

/** The maker's name and address, from the places people put them. */
export function readMaker(files, info, { origin = null } = {}) {
  const from = [];
  for (const f of files.filter((x) => isLicence(x.name) && x.text)) {
    const m =
      /^\W*(?:Copyright\s*(?:\(c\)|©)?|©|\(c\))\s*(?:\d{4}(?:\s*[-–,]\s*(?:\d{4}|present))*)?,?\s*(?:by\s+)?(.{2,100})$/im.exec(
        f.text,
      );
    const name = m && tidy(m[1]);
    if (name && !/^(?:\[|\{|<|owner|holder|notice|licen[cs]e|the )/i.test(name)) from.push(name);
  }
  const author = info.author ?? /\bauthor:\s*(.+?)(?=\s+[\w-]+:|$)/.exec(info.metadata ?? '')?.[1];
  if (author) from.push(tidy(String(author).replace(/^["']|["']$/g, '')));
  let source = info.homepage ?? info.repository ?? origin;
  const packed = files.find((f) => f.name === 'PACKED.txt')?.text;
  if (packed) source ??= /https:\/\/\S+/.exec(packed)?.[0] ?? null;
  for (const f of files.filter((x) => /(?:^|\/)plugin\.json$/.test(x.name)))
    try {
      const made = JSON.parse(f.text).author;
      from.push(tidy(typeof made === 'string' ? made : (made?.name ?? '')));
    } catch {
      // Not worth failing over.
    }
  source = /^https:\/\/[\w.-]+\/[^\s"'<>]*$/.test(source ?? '') ? source.replace(/\.git$/, '') : null;
  const name = from.find(Boolean) ?? (source ? (/github\.com\/([\w-]+)\//.exec(source)?.[1] ?? null) : null);
  return { name, source };
}
