/**
 * A repository address, as a creator types it, turned into the one form the
 * clone uses. Pure, so the Create page can flag a bad address as it is typed
 * and the server holds the same rule.
 *
 * https only: ssh needs keys this never takes, and `file://` or `git://` would
 * let a stranger point the clone at the server's own disk or an unencrypted
 * socket. A token is never part of the address (it would end up in the URL,
 * the logs and `.git/config`); it has a box of its own.
 */

export type RepoHostKind = "github" | "azure" | "bitbucket" | "other";

export type RepoAddress = {
  /** What git clones: https, no credentials, no query or anchor. */
  url: string;
  host: string;
  port: number;
  kind: RepoHostKind;
  /** owner/repo, or the Azure project/repo: how the course names it. */
  name: string;
};

/** What a repository source records beside its URL. Never a token. */
export type RepoSourceDetail = {
  branch?: string;
  subPath?: string;
  commit?: string;
};

export type RepoParse = { ok: true; repo: RepoAddress } | { ok: false; why: string };

const SHAPE_HINT = "Give the repository's address, like https://github.com/owner/repo.";

export function parseRepoUrl(raw: string): RepoParse {
  const typed = raw.trim();
  if (!typed) return { ok: false, why: SHAPE_HINT };
  if (/^(git@|ssh:\/\/)/i.test(typed)) {
    return { ok: false, why: "Use the https address. Copying over ssh needs keys, and this takes a token instead." };
  }
  let u: URL;
  try {
    u = new URL(typed);
  } catch {
    return { ok: false, why: SHAPE_HINT };
  }
  if (u.protocol !== "https:") return { ok: false, why: "Use the https:// address of the repository." };
  if (u.password) {
    return { ok: false, why: "Leave the token out of the address. Put it in the token box, where it isn't saved." };
  }
  const host = u.hostname.toLowerCase();
  if (!host.includes(".") && !host.startsWith("[")) return { ok: false, why: SHAPE_HINT };
  const port = u.port ? Number(u.port) : 443;

  const parts = decodeURIComponent(u.pathname)
    .split("/")
    .filter(Boolean);
  // Spaces are fine (Azure project names have them); control characters and
  // backslashes are not.
  if (parts.some((p) => p === "." || p === ".." || /[\x00-\x1f\x7f\\]/.test(p))) return { ok: false, why: SHAPE_HINT };

  const azure = host === "dev.azure.com" || host.endsWith(".visualstudio.com");
  const kind: RepoHostKind = azure
    ? "azure"
    : host === "github.com"
      ? "github"
      : host === "bitbucket.org"
        ? "bitbucket"
        : "other";

  let repoParts: string[];
  let name: string;
  if (azure) {
    // dev.azure.com/{org}/{project}/_git/{repo}, or
    // {org}.visualstudio.com/[DefaultCollection/]{project}/_git/{repo}.
    const at = parts.indexOf("_git");
    const fits = host === "dev.azure.com" ? at === 2 : at === 1 || at === 2;
    if (!fits || parts.length !== at + 2) {
      return { ok: false, why: "Give the Azure DevOps clone address, like https://dev.azure.com/org/project/_git/repo." };
    }
    repoParts = parts;
    name = `${parts[at - 1]}/${parts[at + 1]}`;
  } else {
    // GitLab's pages put "/-/" before a branch or file; GitHub's put tree or blob.
    const dash = parts.indexOf("-");
    const pageTail =
      dash >= 0 ||
      (kind === "github" && parts.length > 2) ||
      (kind === "bitbucket" && parts.length > 2);
    if (pageTail) {
      return {
        ok: false,
        why: `${SHAPE_HINT} A branch or a folder goes in its own box.`,
      };
    }
    if (parts.length < 2) return { ok: false, why: SHAPE_HINT };
    repoParts = [...parts];
    const last = repoParts.length - 1;
    // Every host here serves the clone at ".git"; the address with it needs
    // no redirect, and the clone follows none.
    if (!repoParts[last]!.endsWith(".git")) repoParts[last] = `${repoParts[last]}.git`;
    name = `${repoParts.slice(0, -1).join("/")}/${repoParts[last]!.replace(/\.git$/, "")}`;
  }

  const path = repoParts.map(encodeURIComponent).join("/");
  const url = `https://${host}${u.port ? `:${u.port}` : ""}/${path}`;
  return { ok: true, repo: { url, host, port, kind, name } };
}

/** A branch name git would take, and that can't be read as an option. */
export function checkBranch(raw: string): { ok: true; branch: string | undefined } | { ok: false; why: string } {
  const b = raw.trim();
  if (!b) return { ok: true, branch: undefined };
  const bad =
    b.length > 200 ||
    b.startsWith("-") ||
    b.startsWith("/") ||
    b.endsWith("/") ||
    b.endsWith(".lock") ||
    b.includes("..") ||
    b.includes("//") ||
    b.includes("@{") ||
    !/^[A-Za-z0-9._/+-]+$/.test(b);
  return bad ? { ok: false, why: "That isn't a branch name git would take." } : { ok: true, branch: b };
}

/** A folder inside the repository: relative, no way out of it. */
export function checkSubPath(raw: string): { ok: true; subPath: string | undefined } | { ok: false; why: string } {
  const s = raw.trim().replace(/\\/g, "/").replace(/^\.?\/+/, "").replace(/\/+$/, "");
  if (!s) return { ok: true, subPath: undefined };
  const parts = s.split("/");
  const bad =
    s.length > 300 ||
    parts.some((p) => !p || p === "." || p === ".." || p === ".git") ||
    !/^[A-Za-z0-9._@+ -][A-Za-z0-9._@+/ -]*$/.test(s);
  return bad ? { ok: false, why: "Give a folder inside the repository, like services/billing." } : { ok: true, subPath: s };
}

/**
 * A token as it may go into an HTTP header: printable ASCII, no spaces, no
 * line breaks (a line break would let it add headers of its own).
 */
export function checkToken(raw: string): { ok: true; token: string | undefined } | { ok: false; why: string } {
  const t = raw.trim();
  if (!t) return { ok: true, token: undefined };
  if (t.length > 1_000 || !/^[\x21-\x7e]+$/.test(t)) {
    return { ok: false, why: "That token has characters a token doesn't have. Paste it again." };
  }
  return { ok: true, token: t };
}

/** The basic-auth user each host expects in front of a token. */
export function tokenUser(kind: RepoHostKind): string {
  switch (kind) {
    case "github":
      return "x-access-token";
    case "azure":
      return ""; // Azure DevOps takes a PAT with an empty user.
    case "bitbucket":
      return "x-token-auth";
    default:
      // GitLab (any non-empty user; "oauth2" is the one it recommends), Gitea
      // and most others.
      return "oauth2";
  }
}
