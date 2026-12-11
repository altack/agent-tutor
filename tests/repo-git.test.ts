import { describe, expect, it } from "vitest";
import { cloneCommand, explainGitFailure, scrubToken } from "@/lib/course/repo/git";
import { parseRepoUrl } from "@/lib/course/repo/url";

/**
 * The clone's rules as data: the token only in the environment, https only,
 * no redirects, the checked address pinned, nothing of the server's own
 * environment handed to git.
 */

const repo = (() => {
  const r = parseRepoUrl("https://git.example.com/team/app");
  if (!r.ok) throw new Error(r.why);
  return r.repo;
})();
const TOKEN = "tok_" + "s3cr3t".repeat(4);

describe("cloneCommand", () => {
  const { args, env } = cloneCommand({ repo, token: TOKEN, branch: "main", dest: "/tmp/c/repo" }, "20.93.217.13");
  const joined = args.join(" ");

  it("never puts the token in argv", () => {
    expect(joined).not.toContain(TOKEN);
    expect(joined).not.toContain(Buffer.from(`oauth2:${TOKEN}`).toString("base64"));
  });

  it("sends the token as a header for that origin only, through the environment", () => {
    expect(env.GIT_CONFIG_COUNT).toBe("1");
    expect(env.GIT_CONFIG_KEY_0).toBe("http.https://git.example.com/.extraHeader");
    expect(env.GIT_CONFIG_VALUE_0).toBe(`Authorization: Basic ${Buffer.from(`oauth2:${TOKEN}`).toString("base64")}`);
  });

  it("is shallow, single-branch, without tags or submodules", () => {
    expect(args).toEqual(expect.arrayContaining(["clone", "--depth=50", "--single-branch", "--no-tags", "--no-recurse-submodules", "--branch=main"]));
  });

  it("allows https only, follows no redirect, and pins the checked address", () => {
    expect(joined).toContain("protocol.allow=never");
    expect(joined).toContain("protocol.https.allow=always");
    expect(joined).toContain("http.followRedirects=false");
    expect(joined).toContain("http.curloptResolve=git.example.com:443:20.93.217.13");
    expect(joined).toContain("credential.helper=");
  });

  it("brackets an IPv6 address", () => {
    expect(cloneCommand({ repo, dest: "/tmp/c/repo" }, "2001:db8::1").args.join(" ")).toContain(
      "http.curloptResolve=git.example.com:443:[2001:db8::1]",
    );
  });

  it("ends options before the address and the folder", () => {
    expect(args.slice(-3)).toEqual(["--", repo.url, "/tmp/c/repo"]);
  });

  it("reads no git config of the host's and none of the server's secrets", () => {
    expect(env.GIT_CONFIG_NOSYSTEM).toBe("1");
    expect(env.GIT_TERMINAL_PROMPT).toBe("0");
    expect(env.ANTHROPIC_API_KEY).toBeUndefined();
    expect(env.DATABASE_URL).toBeUndefined();
  });

  it("adds no header without a token", () => {
    expect(cloneCommand({ repo, dest: "/tmp/c/repo" }, null).env.GIT_CONFIG_COUNT).toBeUndefined();
  });
});

describe("scrubToken", () => {
  it("removes the token in each form git could print", () => {
    const b64 = Buffer.from(`oauth2:${TOKEN}`).toString("base64");
    const text = `fatal: ${TOKEN} ${encodeURIComponent(TOKEN)} Authorization: Basic ${b64}`;
    const out = scrubToken(text, TOKEN, repo);
    expect(out).not.toContain(TOKEN);
    expect(out).not.toContain(b64);
    expect(out).toContain("[token]");
  });
});

describe("explainGitFailure", () => {
  it("says a private repository needs a token", () => {
    const stderr = "fatal: could not read Username for 'https://github.com': terminal prompts disabled";
    expect(explainGitFailure(stderr, {})).toMatch(/private: add a read-only token/);
    expect(explainGitFailure(stderr, { token: "x" })).toMatch(/token can't read/);
  });

  it("names a missing branch", () => {
    expect(explainGitFailure("warning: Could not find remote branch dev to clone.\nfatal: Remote branch dev not found in upstream origin", { branch: "dev" })).toBe(
      'there\'s no branch called "dev"',
    );
  });

  it("explains a redirect, a missing host and a 404", () => {
    expect(explainGitFailure("fatal: unable to update url base from redirection", {})).toMatch(/clone address/);
    expect(explainGitFailure("fatal: unable to access 'x': Could not resolve host: nope.example", {})).toMatch(/couldn't be found/);
    expect(explainGitFailure("fatal: repository 'https://x/a/b.git/' not found", {})).toMatch(/no repository/);
    expect(
      explainGitFailure("fatal: unable to access 'x': Failed to connect to github.com port 443 after 133431 ms: Could not connect to server", {}),
    ).toBe("the host didn't answer");
  });
});
