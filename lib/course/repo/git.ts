import { spawn } from "node:child_process";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { tokenUser, type RepoAddress } from "./url";

/**
 * Copying a creator's repository: a shallow `git clone`, and the token in one
 * HTTP header.
 *
 * The token goes through `GIT_CONFIG_*` environment variables as
 * `http.<origin>.extraHeader`: never in argv (any user on the host can read
 * that), the URL, `.git/config` or a log. Git's own config files aren't read,
 * so no credential helper can keep it. Nothing in the repository is run: no
 * hooks, no submodules, no LFS download.
 */

export const CLONE_LIMITS = {
  /** History kept: enough for conventions and recent decisions. */
  depth: 50,
  timeoutMs: 180_000,
  /** Checked once the clone is done. */
  maxBytes: 500 * 1024 * 1024,
  maxFiles: 50_000,
  /** The public/private check. */
  probeMs: 15_000,
};

/**
 * "Nothing here", as git takes it for a config file or a hooks folder. Git for
 * Windows refuses Node's `\\.\nul` but takes `nul`; the server runs on Linux,
 * the tests run on both.
 */
const NULL_DEVICE = process.platform === "win32" ? "nul" : "/dev/null";

export class CloneError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CloneError";
  }
}

export type CloneSpec = {
  repo: RepoAddress;
  branch?: string;
  subPath?: string;
  token?: string;
  /** The folder to clone into; must not exist yet. */
  dest: string;
};

export type CloneResult = { commit: string; branch: string | null; files: number; bytes: number };

// --- Commands -------------------------------------------------------------------

/** Settings for every git call here. */
function safeConfig(): string[] {
  return [
    "-c", `core.hooksPath=${NULL_DEVICE}`,
    "-c", "core.symlinks=false",
    "-c", "credential.helper=",
    "-c", "protocol.allow=never",
  ];
}

/** The settings that let a call reach the network: https, no redirects, the checked address. */
function networkConfig(repo: RepoAddress, pinned: string | null): string[] {
  const out = ["-c", "protocol.https.allow=always", "-c", "http.followRedirects=false"];
  if (pinned) {
    const addr = pinned.includes(":") ? `[${pinned}]` : pinned;
    out.push("-c", `http.curloptResolve=${repo.host}:${repo.port}:${addr}`);
  }
  return out;
}

/** Git's own config files unread, no prompts, and nothing of ours but the PATH. */
function gitEnv(home: string): NodeJS.ProcessEnv {
  const env: Record<string, string | undefined> = {
    HOME: home,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: NULL_DEVICE,
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "",
    SSH_ASKPASS: "",
    GIT_LFS_SKIP_SMUDGE: "1",
    LC_ALL: "C",
  };
  // Never the API key or the database URL.
  for (const k of [
    "PATH", "Path", "SystemRoot", "SYSTEMROOT", "TEMP", "TMP",
    "HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy",
    "GIT_SSL_CAINFO", "SSL_CERT_FILE", "SSL_CERT_DIR",
  ]) {
    if (process.env[k] !== undefined) env[k] = process.env[k];
  }
  return env as NodeJS.ProcessEnv;
}

function withToken(env: NodeJS.ProcessEnv, repo: RepoAddress, token: string | undefined): NodeJS.ProcessEnv {
  if (!token) return env;
  const origin = `https://${repo.host}${repo.port === 443 ? "" : `:${repo.port}`}/`;
  return {
    ...env,
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `http.${origin}.extraHeader`,
    GIT_CONFIG_VALUE_0: `Authorization: Basic ${basicAuth(repo, token)}`,
  };
}

function basicAuth(repo: RepoAddress, token: string): string {
  return Buffer.from(`${tokenUser(repo.kind)}:${token}`).toString("base64");
}

/** The clone's argv and environment. Pure, so its rules are tested as data. */
export function cloneCommand(
  spec: Omit<CloneSpec, "subPath">,
  pinned: string | null,
): { args: string[]; env: NodeJS.ProcessEnv } {
  const args = [
    ...safeConfig(),
    ...networkConfig(spec.repo, pinned),
    "clone",
    `--depth=${CLONE_LIMITS.depth}`,
    "--single-branch",
    "--no-tags",
    "--no-recurse-submodules",
    "--quiet",
  ];
  if (spec.branch) args.push(`--branch=${spec.branch}`);
  args.push("--", spec.repo.url, spec.dest);
  return { args, env: withToken(gitEnv(path.dirname(spec.dest)), spec.repo, spec.token) };
}

/** Take the token, in every form it could take, out of text that may be shown. */
export function scrubToken(text: string, token: string | undefined, repo?: RepoAddress): string {
  if (!token) return text;
  const forms = [token, encodeURIComponent(token)];
  if (repo) forms.push(basicAuth(repo, token));
  let out = text;
  for (const f of forms) if (f) out = out.split(f).join("[token]");
  return out;
}

/** What the creator is told when git fails, in place of git's own words. */
export function explainGitFailure(stderr: string, spec: Pick<CloneSpec, "branch" | "token">): string {
  const s = stderr.toLowerCase();
  if (spec.branch && /remote branch .* not found|couldn't find remote ref/.test(s)) {
    return `there's no branch called "${spec.branch}"`;
  }
  if (/authentication failed|could not read username|terminal prompts disabled|error: 401|error: 403|http 40[13]/.test(s)) {
    return spec.token
      ? "the token can't read this repository (check it's still valid and has read access)"
      : "the repository is private: add a read-only token";
  }
  if (/not found|error: 404|does not appear to be a git repository/.test(s)) {
    return spec.token
      ? "no repository at that address, or the token can't see it"
      : "no repository at that address (if it's private, add a token)";
  }
  if (/redirect/.test(s)) return "the server sent the copy elsewhere; give the repository's own clone address";
  if (/could not resolve host/.test(s)) return "that host couldn't be found";
  if (/failed to connect|could not connect|connection timed out|connection refused/.test(s)) return "the host didn't answer";
  if (/ssl|certificate/.test(s)) return "the server's certificate wasn't accepted";
  const first = stderr.split("\n").map((l) => l.trim()).find(Boolean);
  return first ? `git said: ${first.replace(/^(fatal|error): /i, "").slice(0, 200)}` : "the copy failed";
}

// --- Running git ----------------------------------------------------------------

type Run = { code: number | null; stdout: string; stderr: string; timedOut: boolean };

function runGit(args: string[], opts: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs: number }): Promise<Run> {
  return new Promise((resolve, reject) => {
    const posix = process.platform !== "win32";
    // Its own process group, so a timeout takes git's helpers down with it.
    const child = spawn("git", args, { cwd: opts.cwd, env: opts.env, stdio: ["ignore", "pipe", "pipe"], detached: posix });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    child.stdout.on("data", (d: Buffer) => {
      if (stdout.length < 2_000_000) stdout += d.toString("utf8");
    });
    child.stderr.on("data", (d: Buffer) => {
      if (stderr.length < 64_000) stderr += d.toString("utf8");
    });
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (posix && child.pid) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
        /* already gone */
      }
    }, opts.timeoutMs);
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut });
    });
  });
}

function startFailure(err: unknown): CloneError {
  return new CloneError(
    (err as NodeJS.ErrnoException).code === "ENOENT" ? "git isn't installed on the server" : "git couldn't be started",
  );
}

/** A git command on a copy already on disk, with no network. For the builder's tools too. */
export async function localGit(repo: string, args: string[], timeoutMs = 60_000, okCodes = [0]): Promise<string> {
  const run = await runGit(["-c", `safe.directory=${repo}`, ...safeConfig(), ...args], {
    cwd: repo,
    env: gitEnv(path.dirname(repo)),
    timeoutMs,
  }).catch((err) => {
    throw startFailure(err);
  });
  if (run.code === null || !okCodes.includes(run.code)) {
    throw new CloneError(run.timedOut ? `git ${args[0]} took too long` : run.stderr.trim().split("\n")[0] || `git ${args[0]} failed`);
  }
  return run.stdout;
}

// --- Public or private ------------------------------------------------------------

export type Probe =
  | { access: "public"; defaultBranch: string | null }
  /** Private, or not there at all: hosts answer both the same way to a stranger. */
  | { access: "token" }
  | { access: "error"; why: string };

/**
 * Ask the host for the repository's branches without a token. An answer means
 * it's public (and names the default branch); a demand for credentials means a
 * token is needed.
 */
export async function probeRepo(repo: RepoAddress, pinned: string | null): Promise<Probe> {
  const home = os.tmpdir();
  let run: Run;
  try {
    run = await runGit([...safeConfig(), ...networkConfig(repo, pinned), "ls-remote", "--symref", "--", repo.url, "HEAD"], {
      cwd: home,
      env: gitEnv(home),
      timeoutMs: CLONE_LIMITS.probeMs,
    });
  } catch (err) {
    return { access: "error", why: startFailure(err).message };
  }
  if (run.timedOut) return { access: "error", why: "the host didn't answer in time" };
  if (run.code === 0) {
    const ref = /^ref: refs\/heads\/(\S+)\s+HEAD$/m.exec(run.stdout);
    return { access: "public", defaultBranch: ref?.[1] ?? null };
  }
  const why = explainGitFailure(run.stderr, {});
  return /private|no repository/.test(why) ? { access: "token" } : { access: "error", why };
}

// --- The copy -----------------------------------------------------------------------

/** Clone, then check what came down against the limits. */
export async function cloneRepo(spec: CloneSpec, pinned: string | null): Promise<CloneResult> {
  await fs.mkdir(path.dirname(spec.dest), { recursive: true });
  const { args, env } = cloneCommand(spec, pinned);
  const run = await runGit(args, { cwd: path.dirname(spec.dest), env, timeoutMs: CLONE_LIMITS.timeoutMs }).catch(
    (err) => {
      throw startFailure(err);
    },
  );
  if (run.timedOut) {
    throw new CloneError(`the copy took longer than ${Math.round(CLONE_LIMITS.timeoutMs / 60_000)} minutes`);
  }
  if (run.code !== 0) throw new CloneError(explainGitFailure(scrubToken(run.stderr, spec.token, spec.repo), spec));

  let commit: string;
  try {
    commit = (await localGit(spec.dest, ["rev-parse", "--verify", "HEAD^{commit}"])).trim();
  } catch {
    throw new CloneError("the repository is empty");
  }
  const branch = (await localGit(spec.dest, ["symbolic-ref", "--quiet", "--short", "HEAD"]).catch(() => "")).trim() || null;

  const root = spec.subPath ? path.join(spec.dest, spec.subPath) : spec.dest;
  const stat = await fs.stat(root).catch(() => null);
  if (!stat?.isDirectory()) throw new CloneError(`there's no folder called "${spec.subPath}" in the repository`);

  const size = await measure(spec.dest);
  if (size.files > CLONE_LIMITS.maxFiles) {
    throw new CloneError(
      `the repository has ${size.files.toLocaleString("en")} files; the most a course reads is ${CLONE_LIMITS.maxFiles.toLocaleString("en")}`,
    );
  }
  if (size.bytes > CLONE_LIMITS.maxBytes) {
    throw new CloneError(`the repository is ${mb(size.bytes)}; the most a course reads is ${mb(CLONE_LIMITS.maxBytes)}`);
  }
  return { commit, branch, ...size };
}

const mb = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

/** Files and bytes in the working tree, `.git` left out, links not followed. */
async function measure(dir: string): Promise<{ files: number; bytes: number }> {
  let files = 0;
  let bytes = 0;
  const walk = async (d: string) => {
    for (const e of await fs.readdir(d, { withFileTypes: true })) {
      if (e.name === ".git") continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else if (e.isFile()) {
        files++;
        bytes += (await fs.stat(p)).size;
      }
    }
  };
  await walk(dir);
  return { files, bytes };
}
