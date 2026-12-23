/**
 * Which phones may use Workshop.
 *
 * Phones are off until the person turns them on. A phone joins with a code that works once and runs
 * out after five minutes, and then keeps its own long key. Only a fingerprint of each key is saved.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import os from 'node:os';

const CODE_LIFE = 5 * 60_000;
const fingerprint = (key) => createHash('sha256').update(key).digest('hex');
const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Networks made by virtual machines and VPNs, which a phone can't reach. */
const VIRTUAL = /vethernet|virtualbox|vmware|hyper-v|wsl|docker|loopback|tailscale|zerotier|tap|tun|bluetooth/i;
const HOME = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/;

/** This PC's addresses on the home network, the likeliest first. */
export function homeAddresses(networks = os.networkInterfaces()) {
  return Object.entries(networks)
    .filter(([name]) => !VIRTUAL.test(name))
    .flatMap(([name, list]) => list.map((a) => ({ name, ...a })))
    .filter((a) => a.family === 'IPv4' && !a.internal && HOME.test(a.address))
    .sort((a, b) => Number(b.address.startsWith('192.168.')) - Number(a.address.startsWith('192.168.')))
    .map((a) => a.address);
}

export function makePairing(store, now = Date.now) {
  let code = null;
  let tries = [];
  const list = () => store.read('devices', []);
  const save = (devices) => store.write('devices', devices);

  function add(device) {
    const key = randomBytes(32).toString('base64url');
    const entry = { id: randomBytes(6).toString('hex'), added: now(), seen: now(), print: fingerprint(key), ...device };
    save([...list(), entry]);
    return { key, id: entry.id };
  }

  return {
    /** A new code to show as a QR. The one before it stops working. */
    newCode() {
      code = { print: null, ends: now() + CODE_LIFE };
      const value = randomBytes(24).toString('base64url');
      code.print = fingerprint(value);
      return { value, ends: code.ends };
    },
    cancelCode() {
      code = null;
    },
    /** Trades a code for a key, once. Null when it's wrong, used or too old. */
    join(value, name) {
      tries = tries.filter((t) => t > now() - 60_000);
      if (tries.length >= 10) return null;
      tries.push(now());
      if (!code || now() > code.ends || typeof value !== 'string' || !same(fingerprint(value), code.print)) return null;
      code = null;
      return add({ kind: 'phone', name: String(name || 'Phone').slice(0, 40) });
    },
    /** A key for one tool only, such as the iPhone Share menu shortcut. */
    toolKey(tool, name) {
      return add({ kind: 'key', tool, name: String(name).slice(0, 40) });
    },
    /** Who a key belongs to, or null. */
    who(key) {
      if (typeof key !== 'string' || !key) return null;
      const print = fingerprint(key);
      const devices = list();
      const device = devices.find((d) => same(d.print, print));
      if (!device) return null;
      if (now() - device.seen > 60 * 60_000) {
        device.seen = now();
        save(devices);
      }
      return device;
    },
    devices: () => list().map(({ print: _print, ...d }) => d),
    forget(id) {
      save(list().filter((d) => d.id !== id));
    },
  };
}
