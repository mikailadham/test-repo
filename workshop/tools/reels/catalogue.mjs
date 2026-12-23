/**
 * Every different effect that has turned up, once each. Batches point here, so a correction shows
 * everywhere the effect was seen and holds the next time it turns up.
 */
import { randomBytes } from 'node:crypto';
import { nameKey } from './read.mjs';

const id = () => `k-${randomBytes(5).toString('hex')}`;

/**
 * Finds the entry this is the same effect as, or adds a new one. Changes `known` and returns the entry.
 * `done` holds the ones this batch has already settled.
 */
export function remember(known, found, done = [], now = Date.now()) {
  const key = nameKey(found.name);
  let entry = known.find((k) => k.id === found.seen) ?? known.find((k) => k.names.includes(key));
  if (!entry) {
    entry = { id: id(), names: [], name: found.name, first: now, fixed: false, skip: false, sent: null };
    known.push(entry);
    Object.assign(entry, verdict(found));
  } else if (!entry.fixed && (!entry.sure || (found.sure && !done.includes(entry.id)))) {
    // The person's own answer always wins. Claude's newer one wins unless it is less sure.
    Object.assign(entry, verdict(found));
  }
  if (!entry.names.includes(key)) entry.names.push(key);
  return entry;
}

const verdict = ({ plain, match, effect, sure, why }) => ({ plain, match, effect, sure, why });

/** The effects to build: new, wanted, and still in a batch or already sent on. */
export function wishes(known, batches) {
  const seen = new Set(batches.flatMap((b) => b.found.map((f) => f.known)));
  return known.filter((k) => k.match === 'new' && (seen.has(k.id) || k.sent));
}
