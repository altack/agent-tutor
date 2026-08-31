import { afterEach, describe, expect, it, vi } from "vitest";
import { SnapshotError, __test } from "@/lib/course/snapshot";

const { versionDir, compareVersions, courseDir } = __test;

describe("snapshot path resolution", () => {
  it("resolves a legitimate course and version", () => {
    const dir = versionDir("c0ffee", "1.2.0");
    expect(dir).toMatch(/c0ffee/);
    expect(dir).toMatch(/1\.2\.0$/);
  });

  it("refuses traversal in either segment", () => {
    // Both reach here from user input, and a traversal reads arbitrary server
    // files straight into a prompt.
    for (const bad of ["../etc", "a/b", "..", "a\\b", ""]) {
      expect(() => versionDir(bad, "1.0.0")).toThrow(SnapshotError);
      expect(() => versionDir("course", bad)).toThrow(SnapshotError);
    }
  });

  it("refuses absolute paths", () => {
    expect(() => versionDir("/etc/passwd", "1.0.0")).toThrow(SnapshotError);
    expect(() => versionDir("C:/Windows", "1.0.0")).toThrow(SnapshotError);
  });
});

describe("whole-course path resolution", () => {
  it("resolves a course directory", () => {
    expect(courseDir("c0ffee")).toMatch(/c0ffee$/);
  });

  it("refuses traversal", () => {
    // `removeCourseSnapshots` deletes what this returns, so a traversal here is
    // considerably worse than one in `versionDir`.
    for (const bad of ["../etc", "a/b", "..", "", "/etc"]) {
      expect(() => courseDir(bad)).toThrow(SnapshotError);
    }
  });
});

describe("snapshot root", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("refuses to resolve inside a build output", async () => {
    // The failure this guards: `output: "standalone"` builds a second app whose
    // cwd is `.next/standalone`, and a relative SNAPSHOT_ROOT followed it there.
    // The tree it grew was gitignored, so a course deleted from the database
    // went on being served out of a build nobody remembered starting.
    vi.resetModules();
    vi.stubEnv("SNAPSHOT_ROOT", "/srv/app/.next/standalone/data/snapshots");
    await expect(import("@/lib/course/snapshot")).rejects.toThrow(/build output/);
  });

  it("accepts an ordinary root", async () => {
    vi.resetModules();
    vi.stubEnv("SNAPSHOT_ROOT", "/srv/agenttutor/snapshots");
    const mod = await import("@/lib/course/snapshot");
    expect(mod.SNAPSHOT_ROOT).toMatch(/snapshots$/);
  });
});

describe("version ordering", () => {
  it("orders numerically, not lexically", () => {
    const sorted = ["1.0.0", "1.10.0", "1.2.0", "2.0.0"].sort(compareVersions);
    expect(sorted).toEqual(["1.0.0", "1.2.0", "1.10.0", "2.0.0"]);
  });

  it("tolerates a v prefix and short versions", () => {
    expect(compareVersions("v2", "v10")).toBeLessThan(0);
    expect(compareVersions("1.0", "1.0.1")).toBeLessThan(0);
  });
});
