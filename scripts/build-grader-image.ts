/**
 * Build a grader image as an OCI layout, without a container daemon.
 *
 *   pnpm grader:image [grader/images/ngrx-signals]
 *
 * The image is the course's base image plus ONE layer:
 *
 *   /opt/agenttutor/grade         node:test entrypoint evaluateExercise calls
 *   /opt/agenttutor/run           plain entrypoint runCode calls
 *   /opt/agenttutor/reporter.mjs  prints the AGENTTUTOR_RESULT line
 *   /opt/agenttutor/setup.mjs     the image's preloads (may be empty)
 *   /opt/agenttutor/node_modules  the course's runtime packages, exact versions
 *   /root/package.json            {"type":"module"} for the learner's files
 *   /root/node_modules ->         /opt/agenttutor/node_modules
 *
 * Learner files land in /root/work (lib/sandbox/boxlite.ts), so Node resolves
 * their imports up through /root/node_modules into the baked packages: the same
 * copies setup.mjs loaded, which matters for Angular, where two copies of
 * @angular/core are two incompatible injectors.
 *
 * Why not a Dockerfile: there is no Docker on the dev box, and Boxlite boots an
 * OCI layout directly (`rootfsPath`). The layout written here is a standard
 * one, so `skopeo copy oci:<dir> docker://<registry>/<name>` publishes it
 * unchanged when a deployment needs it in a registry.
 *
 * Linux only: it shells out to GNU tar and npm. Run it in WSL.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { IMAGE_ROOT, imageLayoutDir } from "../lib/sandbox/images";

const OCI_INDEX = "application/vnd.oci.image.index.v1+json";
const OCI_MANIFEST = "application/vnd.oci.image.manifest.v1+json";
const OCI_CONFIG = "application/vnd.oci.image.config.v1+json";
const OCI_LAYER = "application/vnd.oci.image.layer.v1.tar+gzip";
const DOCKER_LIST = "application/vnd.docker.distribution.manifest.list.v2+json";
const DOCKER_MANIFEST = "application/vnd.docker.distribution.manifest.v2+json";
const DOCKER_LAYER = "application/vnd.docker.image.rootfs.diff.tar.gzip";

const HARNESS_DIR = path.resolve("grader/harness");
const ARCH = ({ x64: "amd64", arm64: "arm64" } as Record<string, string>)[process.arch];

interface Descriptor {
  mediaType: string;
  digest: string;
  size: number;
  platform?: { os: string; architecture: string; variant?: string };
  annotations?: Record<string, string>;
}

interface ImageSpec {
  dir: string;
  image: string;
  base: string;
}

// --- registry ---------------------------------------------------------------

/** `docker.io/library/node:22-alpine` → host, repository, tag-or-digest. */
function parseReference(ref: string) {
  let rest = ref;
  let host = "registry-1.docker.io";
  const first = rest.split("/")[0]!;
  if (rest.includes("/") && (first.includes(".") || first.includes(":") || first === "localhost")) {
    host = first === "docker.io" ? "registry-1.docker.io" : first;
    rest = rest.slice(first.length + 1);
  }
  if (host === "registry-1.docker.io" && !rest.includes("/")) rest = `library/${rest}`;

  let reference = "latest";
  const at = rest.indexOf("@");
  if (at >= 0) {
    reference = rest.slice(at + 1);
    rest = rest.slice(0, at);
  } else {
    const colon = rest.lastIndexOf(":");
    if (colon > rest.lastIndexOf("/")) {
      reference = rest.slice(colon + 1);
      rest = rest.slice(0, colon);
    }
  }
  return { host, repository: rest, reference };
}

/** A read-only registry v2 client: anonymous bearer tokens, nothing else. */
class Registry {
  private token: string | undefined;
  constructor(
    private readonly host: string,
    private readonly repository: string,
  ) {}

  async get(pathname: string, accept?: string): Promise<Response> {
    const url = `https://${this.host}/v2/${this.repository}/${pathname}`;
    const headers: Record<string, string> = {};
    if (accept) headers.accept = accept;
    if (this.token) headers.authorization = `Bearer ${this.token}`;

    // Blob requests redirect to a CDN. fetch drops Authorization on the
    // cross-origin hop, which is what the CDN wants anyway.
    const res = await fetch(url, { headers });
    if (res.status === 401 && !this.token) {
      this.token = await anonymousToken(res.headers.get("www-authenticate") ?? "");
      return this.get(pathname, accept);
    }
    if (!res.ok) throw new Error(`GET ${url}: HTTP ${res.status} ${await res.text()}`);
    return res;
  }
}

async function anonymousToken(challenge: string): Promise<string> {
  const match = /^Bearer\s+(.+)$/i.exec(challenge);
  if (!match) throw new Error(`registry wants auth this script does not speak: ${challenge}`);
  const params = Object.fromEntries(
    [...match[1]!.matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]),
  );
  const url = new URL(params.realm!);
  if (params.service) url.searchParams.set("service", params.service);
  if (params.scope) url.searchParams.set("scope", params.scope);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`token ${url}: HTTP ${res.status}`);
  const body = (await res.json()) as { token?: string; access_token?: string };
  const token = body.token ?? body.access_token;
  if (!token) throw new Error("token endpoint returned no token");
  return token;
}

// --- blobs ------------------------------------------------------------------

const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

const blobPath = (layout: string, digest: string) =>
  path.join(layout, "blobs", "sha256", digest.replace(/^sha256:/, ""));

/**
 * Base layers are cached across builds in IMAGE_ROOT/.blobs, verified by
 * digest on the way in. A rebuild after editing the harness re-downloads
 * nothing.
 */
async function fetchBlob(registry: Registry, digest: string, layout: string): Promise<void> {
  const cache = path.join(IMAGE_ROOT, ".blobs", digest.replace(/^sha256:/, ""));
  if (!existsSync(cache)) {
    const res = await registry.get(`blobs/${digest}`);
    const data = Buffer.from(await res.arrayBuffer());
    const actual = `sha256:${sha256(data)}`;
    if (actual !== digest) throw new Error(`blob ${digest} arrived as ${actual}`);
    await fs.mkdir(path.dirname(cache), { recursive: true });
    await fs.writeFile(`${cache}.part`, data);
    await fs.rename(`${cache}.part`, cache);
    console.log(`  fetched ${digest.slice(0, 19)}… ${(data.length / 1e6).toFixed(1)} MB`);
  }
  await fs.copyFile(cache, blobPath(layout, digest));
}

async function writeBlob(layout: string, data: Buffer | string): Promise<Descriptor> {
  const buf = typeof data === "string" ? Buffer.from(data) : data;
  const digest = `sha256:${sha256(buf)}`;
  await fs.writeFile(blobPath(layout, digest), buf);
  return { mediaType: "", digest, size: buf.length };
}

// --- the base image ---------------------------------------------------------

async function pullBase(ref: string, layout: string) {
  const { host, repository, reference } = parseReference(ref);
  const registry = new Registry(host, repository);

  let res = await registry.get(
    `manifests/${reference}`,
    [OCI_INDEX, DOCKER_LIST, OCI_MANIFEST, DOCKER_MANIFEST].join(", "),
  );
  let body = (await res.json()) as {
    mediaType?: string;
    manifests?: Descriptor[];
    config?: Descriptor;
    layers?: Descriptor[];
  };
  let manifestDigest = res.headers.get("docker-content-digest") ?? "";

  if (body.manifests) {
    const pick = body.manifests.find(
      (m) => m.platform?.os === "linux" && m.platform.architecture === ARCH,
    );
    if (!pick) throw new Error(`${ref} has no linux/${ARCH} image`);
    manifestDigest = pick.digest;
    res = await registry.get(`manifests/${pick.digest}`, [OCI_MANIFEST, DOCKER_MANIFEST].join(", "));
    body = (await res.json()) as typeof body;
  }
  if (!body.config || !body.layers) throw new Error(`${ref}: not an image manifest`);

  for (const layer of body.layers) {
    if (layer.mediaType !== OCI_LAYER && layer.mediaType !== DOCKER_LAYER) {
      throw new Error(`${ref}: layer type ${layer.mediaType} is not gzip tar`);
    }
  }

  await fetchBlob(registry, body.config.digest, layout);
  for (const layer of body.layers) await fetchBlob(registry, layer.digest, layout);

  const config = JSON.parse(await fs.readFile(blobPath(layout, body.config.digest), "utf8"));
  // Docker v2 media types name the same bytes as their OCI equivalents.
  const layers = body.layers.map((l) => ({ mediaType: OCI_LAYER, digest: l.digest, size: l.size }));
  return { config, layers, manifestDigest };
}

// --- the harness layer ------------------------------------------------------

async function stageHarness(spec: ImageSpec, stage: string): Promise<void> {
  const opt = path.join(stage, "opt", "agenttutor");
  await fs.mkdir(opt, { recursive: true });

  for (const [name, mode] of [
    ["grade", 0o755],
    ["run", 0o755],
    ["reporter.mjs", 0o644],
  ] as const) {
    // CRLF-proof even though .gitattributes pins LF: a shebang ending in \r
    // fails inside the box as "not found", about a file that is right there.
    const text = (await fs.readFile(path.join(HARNESS_DIR, name), "utf8")).replace(/\r\n/g, "\n");
    await fs.writeFile(path.join(opt, name), text, { mode });
    await fs.chmod(path.join(opt, name), mode);
  }

  const setup = path.join(spec.dir, "setup.mjs");
  await fs.writeFile(
    path.join(opt, "setup.mjs"),
    existsSync(setup) ? await fs.readFile(setup, "utf8") : "// no preloads\n",
  );
  await fs.copyFile(path.join(spec.dir, "package.json"), path.join(opt, "package.json"));

  console.log("  installing packages");
  execFileSync(
    "npm",
    ["install", "--omit=dev", "--no-package-lock", "--ignore-scripts", "--no-audit", "--no-fund"],
    { cwd: opt, stdio: ["ignore", "inherit", "inherit"] },
  );
  // npm's hidden lockfile records the resolved URL of every package, which on
  // this machine is an internal feed. It has no business inside an image.
  await fs.rm(path.join(opt, "node_modules", ".package-lock.json"), { force: true });

  const root = path.join(stage, "root");
  await fs.mkdir(root, { recursive: true });
  await fs.writeFile(path.join(root, "package.json"), '{ "type": "module" }\n');
  await fs.symlink("/opt/agenttutor/node_modules", path.join(root, "node_modules"));
  // The layer's entry for /root replaces the base image's, mode included.
  await fs.chmod(root, 0o700);
}

/** A deterministic tar: same inputs, same bytes, same digest. */
function tarLayer(stage: string): Buffer {
  return execFileSync(
    "tar",
    [
      "--sort=name",
      "--owner=0",
      "--group=0",
      "--numeric-owner",
      "--mtime=@0",
      "--format=gnu",
      "-C",
      stage,
      "-cf",
      "-",
      "opt",
      "root",
    ],
    { maxBuffer: 1 << 30 },
  );
}

// --- assembly ---------------------------------------------------------------

async function readSpec(dir: string): Promise<ImageSpec> {
  const pkg = JSON.parse(await fs.readFile(path.join(dir, "package.json"), "utf8"));
  const image = pkg.agenttutor?.image;
  const base = pkg.agenttutor?.base;
  if (typeof image !== "string" || typeof base !== "string") {
    throw new Error(`${dir}/package.json needs "agenttutor": { "image", "base" }`);
  }
  return { dir, image, base };
}

async function build(spec: ImageSpec): Promise<{ layout: string; digest: string; bytes: number }> {
  if (!ARCH) throw new Error(`no image platform for ${process.arch}`);
  const final = imageLayoutDir(spec.image);
  const layout = `${final}.tmp-${process.pid}`;
  const stage = await fs.mkdtemp(path.join(os.tmpdir(), "grader-image-"));

  try {
    await fs.mkdir(path.join(layout, "blobs", "sha256"), { recursive: true });

    console.log(`base  ${spec.base} (linux/${ARCH})`);
    const base = await pullBase(spec.base, layout);

    console.log(`layer /opt/agenttutor from ${path.relative(process.cwd(), spec.dir)}`);
    await stageHarness(spec, stage);
    const tar = tarLayer(stage);
    const gz = zlib.gzipSync(tar, { level: 9 });
    const layer = { ...(await writeBlob(layout, gz)), mediaType: OCI_LAYER };
    console.log(`  layer ${(tar.length / 1e6).toFixed(1)} MB, ${(gz.length / 1e6).toFixed(1)} MB gzipped`);

    const config = structuredClone(base.config);
    config.rootfs.diff_ids.push(`sha256:${sha256(tar)}`);
    config.history = [
      ...(config.history ?? []),
      // Dated like the base so a rebuild of the same inputs is the same image.
      { created: config.created, created_by: "agenttutor grader harness", comment: spec.image },
    ];
    config.config = {
      ...config.config,
      Labels: { ...(config.config?.Labels ?? {}), "dev.agenttutor.image": spec.image },
    };
    const configDesc = { ...(await writeBlob(layout, JSON.stringify(config))), mediaType: OCI_CONFIG };

    const manifest = {
      schemaVersion: 2,
      mediaType: OCI_MANIFEST,
      config: configDesc,
      layers: [...base.layers, layer],
      annotations: {
        "org.opencontainers.image.base.name": spec.base,
        "org.opencontainers.image.base.digest": base.manifestDigest,
      },
    };
    const manifestDesc = await writeBlob(layout, JSON.stringify(manifest));

    const tag = spec.image.includes(":") ? spec.image.slice(spec.image.lastIndexOf(":") + 1) : "latest";
    await fs.writeFile(
      path.join(layout, "index.json"),
      JSON.stringify({
        schemaVersion: 2,
        mediaType: OCI_INDEX,
        manifests: [
          {
            mediaType: OCI_MANIFEST,
            digest: manifestDesc.digest,
            size: manifestDesc.size,
            platform: { os: "linux", architecture: ARCH },
            annotations: { "org.opencontainers.image.ref.name": tag },
          },
        ],
      }),
    );
    await fs.writeFile(path.join(layout, "oci-layout"), '{"imageLayoutVersion":"1.0.0"}');

    await fs.rm(final, { recursive: true, force: true });
    await fs.rename(layout, final);
    const bytes = [...base.layers, layer].reduce((n, l) => n + l.size, 0);
    return { layout: final, digest: manifestDesc.digest, bytes };
  } finally {
    await fs.rm(stage, { recursive: true, force: true });
    await fs.rm(layout, { recursive: true, force: true });
  }
}

/**
 * Boot the image just built and grade its own self-test through the real
 * GraderSandbox port: the image proves it can do the one thing it is for.
 */
async function selfTest(spec: ImageSpec): Promise<void> {
  if (process.env.SANDBOX_ENABLED !== "true") {
    console.log("self-test skipped: SANDBOX_ENABLED is not true");
    return;
  }
  const file = path.join(spec.dir, "selftest.test.ts");
  if (!existsSync(file)) {
    console.log("self-test skipped: no selftest.test.ts in the image directory");
    return;
  }
  const { graderSandbox } = await import("../lib/sandbox");
  const sessionId = `selftest-${process.pid}`;
  try {
    const result = await graderSandbox.grade({
      sessionId,
      files: { "selftest.test.ts": await fs.readFile(file, "utf8") },
      harnessImage: spec.image,
      command: "/opt/agenttutor/grade selftest.test.ts",
      timeoutMs: 60_000,
    });
    const passed = result.tests.filter((t) => t.passed).length;
    console.log(
      `self-test ${result.outcome}: ${passed}/${result.tests.length} tests in ${result.durationMs} ms`,
    );
    for (const t of result.tests) {
      console.log(`  ${t.passed ? "ok    " : "FAILED"} ${t.name}${t.message ? `\n         ${t.message}` : ""}`);
    }
    if (result.outcome !== "passed" || result.tests.length === 0) {
      console.log(result.stdout || result.stderr);
      process.exitCode = 1;
    }
  } finally {
    await graderSandbox.release(sessionId);
  }
}

async function main(): Promise<void> {
  const spec = await readSpec(path.resolve(process.argv[2] ?? "grader/images/ngrx-signals"));
  const started = Date.now();
  const { layout, digest, bytes } = await build(spec);
  console.log(`image ${spec.image}`);
  console.log(`  ${digest}, ${(bytes / 1e6).toFixed(1)} MB compressed`);
  console.log(`  ${layout}`);
  console.log(`  built in ${((Date.now() - started) / 1000).toFixed(1)} s`);
  await selfTest(spec);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
