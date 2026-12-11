import { describe, expect, it } from "vitest";
import { checkBranch, checkSubPath, checkToken, parseRepoUrl, tokenUser } from "@/lib/course/repo/url";

/** The address rules: one clone form, https only, never a token in it. */

function ok(raw: string) {
  const r = parseRepoUrl(raw);
  if (!r.ok) throw new Error(`expected ${raw} to parse: ${r.why}`);
  return r.repo;
}

describe("parseRepoUrl", () => {
  it("takes GitHub with or without .git and gives the clone address", () => {
    expect(ok("https://github.com/octocat/Hello-World")).toMatchObject({
      url: "https://github.com/octocat/Hello-World.git",
      host: "github.com",
      port: 443,
      kind: "github",
      name: "octocat/Hello-World",
    });
    expect(ok("https://github.com/octocat/Hello-World.git/").url).toBe("https://github.com/octocat/Hello-World.git");
  });

  it("takes self-hosted GitLab with nested groups", () => {
    const r = ok("https://git.devops.example.com/team/platform/billing");
    expect(r.kind).toBe("other");
    expect(r.url).toBe("https://git.devops.example.com/team/platform/billing.git");
    expect(r.name).toBe("team/platform/billing");
  });

  it("takes Azure DevOps as given, spaces in the project included", () => {
    const r = ok("https://myorg@dev.azure.com/myorg/My%20Project/_git/api");
    expect(r.kind).toBe("azure");
    expect(r.url).toBe("https://dev.azure.com/myorg/My%20Project/_git/api");
    expect(r.name).toBe("My Project/api");
    expect(ok("https://myorg.visualstudio.com/DefaultCollection/Proj/_git/api").kind).toBe("azure");
  });

  it("keeps a non-default port", () => {
    const r = ok("https://git.example.com:8443/a/b");
    expect(r.port).toBe(8443);
    expect(r.url).toBe("https://git.example.com:8443/a/b.git");
  });

  it("drops a query and an anchor", () => {
    expect(ok("https://github.com/a/b?tab=readme#top").url).toBe("https://github.com/a/b.git");
  });

  it.each([
    ["git@github.com:a/b.git", /https address/],
    ["ssh://git@github.com/a/b", /https address/],
    ["http://github.com/a/b", /https:\/\//],
    ["file:///etc/passwd", /https:\/\//],
    ["https://user:secret@github.com/a/b", /token out of the address/],
    ["https://github.com/a", /repository's address/],
    ["https://github.com/a/b/tree/main/src", /its own box/],
    ["https://gitlab.com/g/p/-/tree/main", /its own box/],
    ["https://dev.azure.com/org/proj/repo", /Azure DevOps clone address/],
    ["https://localhost/a/b", /repository's address/],
    ["not a url", /repository's address/],
  ])("refuses %s", (raw, why) => {
    const r = parseRepoUrl(raw);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.why).toMatch(why);
  });
});

describe("checkBranch", () => {
  it("takes ordinary names and empty", () => {
    expect(checkBranch("")).toEqual({ ok: true, branch: undefined });
    expect(checkBranch(" release/2.4 ")).toEqual({ ok: true, branch: "release/2.4" });
  });

  it.each(["-c core.hooksPath=x", "--upload-pack=sh", "a..b", "a b", "x.lock", "a@{1}", "/x", "x/"])(
    "refuses %s (an option or a name git refuses)",
    (b) => {
      expect(checkBranch(b).ok).toBe(false);
    },
  );
});

describe("checkSubPath", () => {
  it("normalises a folder", () => {
    expect(checkSubPath("./services/billing/")).toEqual({ ok: true, subPath: "services/billing" });
    expect(checkSubPath("")).toEqual({ ok: true, subPath: undefined });
  });

  it.each(["../x", "a/../../b", ".git/hooks", "a//b"])("refuses %s", (p) => {
    expect(checkSubPath(p).ok).toBe(false);
  });
});

describe("checkToken", () => {
  it("takes a token and trims it", () => {
    expect(checkToken("  abc123_-.  ")).toEqual({ ok: true, token: "abc123_-." });
  });

  it("refuses a line break, which would add a header of its own", () => {
    expect(checkToken("abc\r\nX-Evil: 1").ok).toBe(false);
    expect(checkToken("has space").ok).toBe(false);
  });
});

describe("tokenUser", () => {
  it("matches each host's basic-auth convention", () => {
    expect(tokenUser("github")).toBe("x-access-token");
    expect(tokenUser("azure")).toBe("");
    expect(tokenUser("bitbucket")).toBe("x-token-auth");
    expect(tokenUser("other")).toBe("oauth2");
  });
});
