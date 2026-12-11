/**
 * Keeping a repository's secrets away from the models.
 *
 * Two layers, both applied where the builder reads the copy (its tools), never
 * left to a prompt:
 *
 *   - files that exist to hold secrets are never opened: keys, certificates,
 *     `.env`, credential stores, Terraform state;
 *   - in every other file, values with a known key shape, private key blocks,
 *     passwords in connection strings, and long random-looking values assigned
 *     to a secret-sounding name are replaced with `[redacted]`. The line stays,
 *     so the code still reads; the value is gone.
 *
 * It errs towards hiding: a redacted hash in a lesson costs little, a leaked
 * key costs a lot. Pure, so every pattern is tested.
 */

export const REDACTED = "[redacted]";

const SECRET_NAMES = [
  /^\.env$/i,
  /^\.env\.(?!example$|sample$|template$|dist$|defaults$)[^/]+$/i,
  /\.(pem|key|p12|pfx|jks|keystore|ppk|asc|gpg|kdbx|tfstate|tfstate\.backup)$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /^credentials(\.[a-z]+)?$/i,
  /^secrets?\.[a-z]+$/i,
  /^(\.netrc|_netrc|\.git-credentials|\.pypirc|\.dockercfg|\.htpasswd)$/i,
  /^(kubeconfig|.*\.kubeconfig)$/i,
  /^terraform\.tfvars(\.json)?$/i,
  /^service[-_]?account.*\.json$/i,
];

const SECRET_PATHS = [/(^|\/)\.kube\/config$/i, /(^|\/)\.aws\/(credentials|config)$/i, /(^|\/)\.docker\/config\.json$/i, /(^|\/)\.ssh\//i];

/** True for a file that exists to hold a secret: never shown to a model. */
export function isSecretPath(rel: string): boolean {
  const p = rel.replace(/\\/g, "/");
  const base = p.slice(p.lastIndexOf("/") + 1);
  return SECRET_NAMES.some((r) => r.test(base)) || SECRET_PATHS.some((r) => r.test(p));
}

/** Shapes of real keys, matched anywhere in a line. */
const KEY_SHAPES: { name: string; re: RegExp }[] = [
  { name: "AWS access key", re: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { name: "GitHub token", re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g },
  { name: "GitHub token", re: /\bgithub_pat_[A-Za-z0-9_]{60,}\b/g },
  { name: "GitLab token", re: /\bgl(pat|dt|rt|ptt|ft|soat|cbt)-[A-Za-z0-9_-]{20,}\b/g },
  { name: "Slack token", re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: "Slack webhook", re: /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/]+/g },
  { name: "Anthropic key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { name: "OpenAI key", re: /\bsk-(proj-)?[A-Za-z0-9_-]{32,}\b/g },
  { name: "Google API key", re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: "Stripe key", re: /\b(sk|rk)_live_[0-9a-zA-Z]{24,}\b/g },
  { name: "Azure storage key", re: /(AccountKey|SharedAccessKey)=[A-Za-z0-9+/=]{40,}/g },
  { name: "Azure SAS signature", re: /\bsig=[A-Za-z0-9%+/=]{40,}/g },
  { name: "JSON web token", re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  { name: "npm token", re: /\bnpm_[A-Za-z0-9]{36}\b/g },
];

/** A password inside a URL or connection string: scheme://user:PASSWORD@host. */
const URL_PASSWORD = /([a-z][a-z0-9+.-]*:\/\/[^\s:/@'"]+:)([^\s@'"/]{3,})(@)/gi;

/** `Authorization: Bearer <token>` and the like. */
const BEARER = /(\b(?:Bearer|Basic|token)\s+)([A-Za-z0-9._~+/=-]{20,})/g;

/** `password = "..."`, `"apiKey": "..."`, `TOKEN: ...`. */
const ASSIGNED = /((?:secret|passw(?:or)?d|pwd|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret)[A-Za-z0-9_-]*["']?\s*[:=]\s*["']?)([^\s"',;]{8,})/gi;

/** Values that name a secret rather than being one. */
const PLACEHOLDER = /^(\$\{?|%|<|\{\{|process\.env|os\.environ|env\.|getenv|config\.|settings\.|true$|false$|null$|none$|undefined$|change.?me|your|example|dummy|test|fake|placeholder|x{4,}|\*{3,})/i;

/** Bits per character: random keys score high, words and paths low. */
function entropy(s: string): number {
  const counts = new Map<string, number>();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let h = 0;
  for (const n of counts.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

function looksRandom(value: string): boolean {
  if (PLACEHOLDER.test(value)) return false;
  // A call or a property path, not a literal.
  if (/[()]/.test(value) || /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)+$/.test(value)) return false;
  // Lower-case words joined up ("oauth2-default", "read_only.v2") are names.
  if (/^[a-z0-9]+([-_.][a-z0-9]+)+$/.test(value) && !/[0-9]{4,}/.test(value)) return false;
  const kinds = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(value)).length;
  return value.length >= 12 && kinds >= 2 && entropy(value) >= 3.3;
}

export type Redaction = { text: string; hits: { line: number; kind: string }[] };

/** Replace secret values in a file's text; report where, never what. */
export function redactSecrets(text: string): Redaction {
  const hits: { line: number; kind: string }[] = [];
  const lines = text.split("\n");
  let inKey = false;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!;
    // A private key block: the header and footer stay, every line between goes.
    if (/-----BEGIN [A-Z ]*PRIVATE KEY( BLOCK)?-----/.test(line)) {
      inKey = !/-----END [A-Z ]*PRIVATE KEY( BLOCK)?-----/.test(line);
      hits.push({ line: i + 1, kind: "private key" });
      lines[i] = line.replace(/(-----BEGIN [A-Z ]*PRIVATE KEY( BLOCK)?-----).*?((-----END [A-Z ]*PRIVATE KEY( BLOCK)?-----)|$)/, `$1${REDACTED}$3`);
      continue;
    }
    if (inKey) {
      if (/-----END [A-Z ]*PRIVATE KEY( BLOCK)?-----/.test(line)) inKey = false;
      else lines[i] = REDACTED;
      continue;
    }
    for (const { name, re } of KEY_SHAPES) {
      line = line.replace(re, () => {
        hits.push({ line: i + 1, kind: name });
        return REDACTED;
      });
    }
    line = line.replace(BEARER, (m, before: string, value: string) => {
      if (!looksRandom(value)) return m;
      hits.push({ line: i + 1, kind: "bearer token" });
      return `${before}${REDACTED}`;
    });
    line = line.replace(URL_PASSWORD, (_m, before: string, pass: string, at: string) => {
      if (PLACEHOLDER.test(pass) || pass === REDACTED) return `${before}${pass}${at}`;
      hits.push({ line: i + 1, kind: "password in an address" });
      return `${before}${REDACTED}${at}`;
    });
    line = line.replace(ASSIGNED, (m, before: string, value: string) => {
      if (value.includes(REDACTED) || !looksRandom(value)) return m;
      hits.push({ line: i + 1, kind: "secret value" });
      return `${before}${REDACTED}`;
    });
    lines[i] = line;
  }
  return { text: lines.join("\n"), hits };
}
