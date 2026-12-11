import { describe, expect, it } from "vitest";
import { REDACTED, isSecretPath, redactSecrets } from "@/lib/course/repo/secrets";

/**
 * Fake keys are assembled at run time, so this file itself never holds a
 * string a secret scanner would flag.
 */
const k = (...parts: string[]) => parts.join("");

describe("isSecretPath", () => {
  it.each([
    ".env",
    "config/.env.production",
    "certs/server.pem",
    "deploy/tls.key",
    "home/.ssh/id_ed25519",
    "id_rsa.pub",
    "app/credentials.json",
    ".aws/credentials",
    "secrets.yaml",
    "infra/terraform.tfstate",
    "infra/terraform.tfvars",
    "ops/.kube/config",
    "store.p12",
    ".npm/.netrc",
    "gcp/service-account-prod.json",
  ])("hides %s", (p) => {
    expect(isSecretPath(p)).toBe(true);
  });

  it.each([".env.example", ".env.sample", "src/keys.ts", "docs/secrets-handling.md", "README.md", "src/auth/token.service.ts"])(
    "keeps %s",
    (p) => {
      expect(isSecretPath(p)).toBe(false);
    },
  );
});

describe("redactSecrets", () => {
  it.each([
    ["AWS", k("AKIA", "ABCDEFGHIJ234567")],
    ["GitHub", k("ghp_", "a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8")],
    ["GitLab", k("glpat-", "Ab12Cd34Ef56Gh78Ij90")],
    ["Slack", k("xoxb-", "1234567890-abcdefghij")],
    ["Anthropic", k("sk-ant-", "api03-AbCdEfGhIjKlMnOpQrSt")],
    ["Google", k("AIza", "SyA1234567890abcdefghijklmnopqrstuv")],
    ["Stripe", k("sk_live_", "51Habcdefghijklmnopqrstuv")],
    ["JWT", k("eyJ", "hbGciOiJIUzI1NiJ9", ".", "eyJ", "zdWIiOiIxMjM0NSJ9", ".", "SflKxwRJSMeKKF2QT4fwpM")],
  ])("removes a %s key and keeps the line", (_name, key) => {
    const r = redactSecrets(`const client = make("${key}"); // set up`);
    expect(r.text).not.toContain(key);
    expect(r.text).toContain(REDACTED);
    expect(r.text).toContain("const client = make(");
    expect(r.hits).toHaveLength(1);
    expect(r.hits[0]!.line).toBe(1);
  });

  it("removes a private key block but keeps its markers", () => {
    const body = k("MIIEvQIBADANBgkqhkiG9w0BAQEFAASC", "\n", "bKcwggSjAgEAAoIBAQC7");
    const text = ["a", k("-----BEGIN ", "PRIVATE KEY-----"), body, k("-----END ", "PRIVATE KEY-----"), "b"].join("\n");
    const r = redactSecrets(text);
    expect(r.text).not.toContain("MIIEvQ");
    expect(r.text).not.toContain("bKcwgg");
    expect(r.text).toContain("BEGIN PRIVATE KEY");
    expect(r.text.split("\n")[0]).toBe("a");
    expect(r.text.split("\n").at(-1)).toBe("b");
  });

  it("removes a password in a connection string", () => {
    const r = redactSecrets("DATABASE_URL=postgres://app:Hunter2Pass@db.internal:5432/app");
    expect(r.text).toBe(`DATABASE_URL=postgres://app:${REDACTED}@db.internal:5432/app`);
  });

  it("removes random-looking values given secret names", () => {
    const value = k("q8Z", "x2LmP0", "vT7rW9yK4");
    const r = redactSecrets(`client_secret: "${value}"\nAuthorization: Bearer ${value}${value}`);
    expect(r.text).not.toContain(value);
    expect(r.hits.map((h) => h.line)).toEqual([1, 2]);
  });

  it.each([
    "password = process.env.DB_PASSWORD",
    'apiKey: config.get("anthropic.key")',
    "token: ${GITHUB_TOKEN}",
    'password: "changeme123"',
    "passwordHash: text(\"password_hash\")",
    "const tokenizer = new Tokenizer(options)",
    "auth_mode = oauth2-default",
  ])("leaves %s alone", (line) => {
    expect(redactSecrets(line)).toEqual({ text: line, hits: [] });
  });
});
