/**
 * Finds things that look like a password or a key. It would rather ask about something harmless than
 * miss a real one, but leaves out the usual stand-ins such as "your-key-here".
 */

const KNOWN = [
  ['A private key', /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY(?: BLOCK)?-----/g],
  ['An Amazon key', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g],
  ['A GitHub key', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/g],
  ['An npm key', /\bnpm_[A-Za-z0-9]{30,}/g],
  ['A payment key', /\b(?:sk|rk|whsec)_(?:live|test)?_?[A-Za-z0-9]{20,}/g],
  ['An AI service key', /\b(?:sk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}|hf_[A-Za-z0-9]{30,}|r8_[A-Za-z0-9]{30,})/g],
  ['A Google key', /\bAIza[0-9A-Za-z_-]{35}/g],
  ['A Slack key', /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/g],
  [
    'A chat webhook',
    /https:\/\/(?:hooks\.slack\.com\/services|(?:\w+\.)?discord(?:app)?\.com\/api\/webhooks)\/[\w/-]{12,}/g,
  ],
  ['An email service key', /\bSG\.[\w-]{16,}\.[\w-]{16,}/g],
  ['A bot key', /\b\d{8,10}:AA[A-Za-z0-9_-]{32,}/g],
  ['A sign-in token', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g],
  ['A password in a link', /\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@"'`]+:([^\s/@"'`]{3,})@/gi],
];

const NAMED =
  /\b[\w-]*?(pass(?:word|wd|phrase)?|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|credentials?|auth[_-]?key)[\w-]*["'`]?\s*(?::|=>|=)\s*(?:(["'`])([^"'`\r\n]{6,})\2|([^\s"'`,;(){}[\]<>]{8,}))/gi;
/** Values people write where the real one goes, and code that reads it from somewhere else. */
const STAND_IN =
  /your|example|placeholder|change[_-]?me|replace|insert|dummy|sample|redacted|xxx|\*\*\*|\.\.\.|…|^<|\$\{|\{\{|^\$|^%|process\.|import\.meta|environ|getenv|^(?:string|number|boolean|null|undefined|true|false|none|required|optional)\b/i;
const LONG = /(["'`])([A-Za-z0-9+/_=-]{32,120})\1/g;
/** The same with no quotes, for keys in notes and settings. Parts of links and longer strings don't count. */
const LOOSE = /(?<![\w+/=.#-])[A-Za-z0-9_-]{20,120}(?![\w+/=.-])/g;
/** Plain words that often sit right before a key. */
const BEFORE = /\b(?:key|auth|bearer)["'`]?\s*(?::|=>|=|\s)\s*["'`]?([A-Za-z0-9_-]{20,120})(?![\w+/=.-])/gi;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** How mixed-up a string is, in bits per character. Real keys score high and words score low. */
function mix(text) {
  const seen = {};
  for (const c of text) seen[c] = (seen[c] ?? 0) + 1;
  return -Object.values(seen).reduce((sum, n) => sum + (n / text.length) * Math.log2(n / text.length), 0);
}
const varied = (v) => /\d/.test(v) && /[A-Za-z]/.test(v);
/** Capitals, small letters and numbers all shuffled together, which names and dates aren't. */
const shuffled = (v) =>
  /[a-z]/.test(v) &&
  /[A-Z]/.test(v) &&
  (v.match(/\d(?=[A-Za-z])|[A-Za-z](?=\d)/g) ?? []).length >= 4 &&
  v.replace(/\D/g, '').length <= v.length / 2 &&
  (v.match(/[a-z]{5,}/g) ?? []).length < 2 &&
  mix(v) > 3.7;

/** Enough to recognise it, never the whole thing. */
export const mask = (text) => (text.length <= 8 ? `${text.slice(0, 2)}…` : `${text.slice(0, 4)}…${text.slice(-2)}`);

/** @returns {{ line: number, kind: string, hint: string, value: string }[]} */
export function findSecrets(text, { name = '' } = {}) {
  const found = [];
  const lock =
    /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lock|.*\.map)$/i.test(name);
  text.split(/\r\n|\r|\n/).forEach((line, i) => {
    const add = (kind, value) => {
      if (!found.some((f) => f.line === i + 1 && (f.value.includes(value) || value.includes(f.value))))
        found.push({ line: i + 1, kind, hint: mask(value), value });
    };
    for (const [kind, pattern] of KNOWN)
      for (const m of line.matchAll(pattern)) if (!STAND_IN.test(m[1] ?? m[0])) add(kind, m[1] ?? m[0]);
    if (lock) return;
    for (const m of line.matchAll(NAMED)) {
      const value = m[3] ?? m[4];
      const isPassword = /^p/i.test(m[1]) && !/^private/i.test(m[1]);
      if (
        STAND_IN.test(value) ||
        /^\w+(?:\.\w+)+$/.test(value) ||
        /^\s*\+.*\+\s*$/.test(value) ||
        /^--?\w/.test(value) ||
        /^https?:\/\/[^@]*$/.test(value)
      )
        continue;
      // A quoted password can be any words. Anything else has to look made up.
      if (m[3] && isPassword ? !/\s/.test(value) : varied(value) && value.length >= 12 && mix(value) > 2.8)
        add(isPassword ? 'A password' : 'A key or token', value);
    }
    for (const m of line.matchAll(LONG))
      if (
        varied(m[2]) &&
        mix(m[2]) > 4.2 &&
        !/^sha\d+-/.test(m[2]) &&
        !/^[0-9a-f-]+$/i.test(m[2]) &&
        !/^[/.]*(?:[a-z0-9_-]+[/_-]){2}/.test(m[2])
      )
        add('Something that looks like a key', m[2]);
    for (const m of line.matchAll(BEFORE))
      if (!STAND_IN.test(m[1]) && !UUID.test(m[1]) && varied(m[1]) && mix(m[1]) > 3) add('A key or token', m[1]);
    for (const [value] of line.matchAll(LOOSE))
      if (!STAND_IN.test(value) && !/^sha\d+-/.test(value) && shuffled(value))
        add('Something that looks like a key', value);
  });
  return found;
}

/** File names that are for keeping secrets in, whatever is inside. */
export function secretFile(name) {
  const base = name.split(/[\\/]/).pop().toLowerCase();
  if (/^\.env(\..+)?$/.test(base)) return !/\.(example|sample|template|dist)$/.test(base);
  return (
    /\.(pem|key|pfx|p12|keystore|jks|kdbx|ppk)$/.test(base) ||
    /^id_(rsa|dsa|ecdsa|ed25519)$/.test(base) ||
    /^(\.netrc|_netrc|\.npmrc|\.pypirc|\.htpasswd|\.git-credentials|credentials\.json|secrets?\.(json|ya?ml|toml|txt))$/.test(
      base,
    ) ||
    /^(service[-_]?account|client_secret).*\.json$/.test(base)
  );
}
