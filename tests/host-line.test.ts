/**
 * Host-line declaration gate — `engines.dsh` and the `@deepseek-ai/dsh` peer.
 *
 * Two mechanisms declare the host requirement, and they are not
 * interchangeable:
 *
 *   1. `engines.dsh` is the primary gate. DSH 0.3's
 *      `evaluatePluginCompatibility` reads it first and, when present, decides
 *      alone; the peer array is only a fallback for manifests without it.
 *      `dshmarket` also reads `engines.dsh` (top-level wins over
 *      `dsh.engines.dsh`) with `{ includePrerelease: true }`.
 *   2. `peerDependencies["@deepseek-ai/dsh"]` is the fallback declaration. A
 *      mismatch still makes the host SKIP the whole `dsh-wechat` bundle layer
 *      (profile.ts catches the throw into `skippedBundles`), so the bridge
 *      silently disappears.
 *
 * The declaration drifted wrong three times before:
 *
 *   1. `>=0.1.5-rc.1` alone — a floor with no ceiling, which admits `1.0.0`.
 *   2. `>=0.1.5-rc.1 || >=0.1.7-0 <0.2.0` — described in an earlier changelog
 *      entry, but this value never actually existed in `package.json`; the real
 *      predecessor was `>=0.2.0-rc.2`.
 *   3. `>=0.2.0-rc.2` alone — the real predecessor. Correct floor, but no
 *      ceiling, so it admitted `0.3.0` and `1.0.0`.
 *
 * The current range has three arms: `>=0.2.1-0 <0.3.0-0` keeps every 0.2.x
 * prerelease, `>=0.3.0-rc.1 <0.4.0-0` adds the 0.3 line, and
 * `>=0.4.0-rc.1 <0.5.0-0` adds the 0.4 line (whose first claimed prerelease is
 * rc.1). Per-tuple enumeration is unnecessary because the host evaluates with
 * `includePrerelease: true`; the `-0` fences are what keep future lines out.
 */

import { describe, expect, it } from "vitest";
import semver from "semver";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const manifest = JSON.parse(
  readFileSync(fileURLToPath(new URL("../package.json", import.meta.url)), "utf8"),
) as {
  engines?: { dsh?: string };
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
};

const RANGE = manifest.engines?.dsh ?? "";
const PEER = manifest.peerDependencies?.["@deepseek-ai/dsh"] ?? "";

/** Versions the declaration must admit, under plain AND includePrerelease. */
const MUST_ADMIT = [
  "0.2.1-0",
  "0.2.1-rc.2",
  "0.2.1",
  "0.2.2",
  "0.2.3",
  "0.2.99",
  "0.3.0-rc.1",
  "0.3.0-rc.2",
  "0.3.0",
  "0.3.1",
  "0.3.99",
  "0.4.0-rc.1",
  "0.4.0",
  "0.4.1",
  "0.4.99",
];

/** Versions it must reject, under plain AND includePrerelease. */
const MUST_REJECT = [
  // Below the floor: the 0.1.x line was deliberately dropped in v0.9.7.
  "0.1.2-rc.1",
  "0.1.4",
  "0.1.5-rc.1",
  "0.1.9",
  // Below the floor: 0.2.0 and its rc line are no longer claimed.
  "0.2.0-rc.1",
  "0.2.0-rc.2",
  "0.2.0",
  // Older than the first 0.3 release we claim.
  "0.3.0-0",
  "0.3.0-alpha.1",
  // Older than the first 0.4 release we claim.
  "0.4.0-0",
  "0.4.0-alpha.1",
  // The 0.5 line and beyond must stay out.
  "0.5.0-0",
  "0.5.0",
  "1.0.0",
];

describe("engines.dsh declares the host lines this plugin actually runs on", () => {
  it("is a syntactically valid semver range", () => {
    expect(RANGE).not.toBe("");
    expect(semver.validRange(RANGE)).not.toBeNull();
  });

  it.each(MUST_ADMIT)("admits %s under both semver semantics", (version) => {
    expect(semver.satisfies(version, RANGE), `plain: ${version}`).toBe(true);
    expect(
      semver.satisfies(version, RANGE, { includePrerelease: true }),
      `includePrerelease: ${version}`,
    ).toBe(true);
  });

  it.each(MUST_REJECT)("rejects %s under both semver semantics", (version) => {
    expect(semver.satisfies(version, RANGE), `plain: ${version}`).toBe(false);
    expect(
      semver.satisfies(version, RANGE, { includePrerelease: true }),
      `includePrerelease: ${version}`,
    ).toBe(false);
  });

  it("covers the 0.2.1-0 floor and the rc.2 target", () => {
    // The explicit requirement: at least 0.2.1-0, including 0.2.1-rc.2.
    expect(semver.satisfies("0.2.1-0", RANGE, { includePrerelease: true })).toBe(true);
    expect(semver.satisfies("0.2.1-rc.2", RANGE, { includePrerelease: true })).toBe(true);
    expect(semver.satisfies("0.2.1-rc.2", RANGE)).toBe(true);
  });

  it("admits every 0.2.x prerelease under the consumer's semantics", () => {
    // The 0.2 arm keeps every 0.2.x prerelease admitted.
    for (const version of ["0.2.1-alpha.1", "0.2.1-rc.1", "0.2.1-rc.2", "0.2.2-rc.1", "0.2.2-rc.5", "0.2.3-rc.1"]) {
      expect(
        semver.satisfies(version, RANGE, { includePrerelease: true }),
        version,
      ).toBe(true);
    }
  });

  it("admits the 0.3 line through its rc and stable releases", () => {
    // The target host is 0.3.0-rc.1; its stable line and later patches are
    // covered by the same arm.
    for (const version of ["0.3.0-rc.1", "0.3.0-rc.2", "0.3.0", "0.3.1", "0.3.99"]) {
      expect(
        semver.satisfies(version, RANGE, { includePrerelease: true }),
        version,
      ).toBe(true);
    }
  });

  it("admits the 0.4 line from its first claimed prerelease rc.1", () => {
    for (const version of ["0.4.0-rc.1", "0.4.0-rc.2", "0.4.0", "0.4.1", "0.4.99"]) {
      expect(
        semver.satisfies(version, RANGE, { includePrerelease: true }),
        version,
      ).toBe(true);
    }
    // The floor is rc.1, not "any 0.4 prerelease": 0.4.0-0 and alpha.1 were
    // never verified against this plugin.
    expect(semver.satisfies("0.4.0-0", RANGE, { includePrerelease: true })).toBe(false);
    expect(semver.satisfies("0.4.0-alpha.1", RANGE, { includePrerelease: true })).toBe(false);
  });

  it("keeps the next major line out even when prereleases are included", () => {
    // `<0.5.0` alone would admit `0.5.0-0` under includePrerelease; the `-0`
    // fence post is what closes that hole. Likewise `<0.4.0-0` would never
    // admit the 0.4 rc line, so the range uses a separate 0.4 arm above it.
    expect(semver.satisfies("0.5.0-0", ">=0.4.0-rc.1 <0.5.0", { includePrerelease: true })).toBe(
      true,
    );
    expect(
      semver.satisfies("0.5.0-0", ">=0.4.0-rc.1 <0.5.0-0", { includePrerelease: true }),
    ).toBe(false);
  });
});

describe("@deepseek-ai/dsh peer mirrors the primary declaration", () => {
  it("declares the peer with exactly the same range as engines.dsh", () => {
    // One value, two fields: no chance of the two drifting apart.
    expect(PEER).not.toBe("");
    expect(semver.validRange(PEER)).not.toBeNull();
    expect(PEER).toBe(RANGE);
  });

  it("admits the running host runtime and the target release", () => {
    // The host evaluates with `{ includePrerelease: true }`.
    expect(semver.satisfies("0.2.1-rc.2", PEER, { includePrerelease: true })).toBe(true);
    expect(semver.satisfies("0.2.2-rc.5", PEER, { includePrerelease: true })).toBe(true);
    expect(semver.satisfies("0.3.0-rc.1", PEER, { includePrerelease: true })).toBe(true);
    expect(semver.satisfies("0.4.0-rc.1", PEER, { includePrerelease: true })).toBe(true);
  });

  it("is marked optional so installing it does not pull in the whole harness", () => {
    // Measured with `pnpm pack` + tarball install (closest to the registry
    // path): WITHOUT this flag the install FAILS (`exit=1`) — the peer is
    // resolved as a real dependency, `@deepseek-ai/dsh` is a meta package with
    // dozens of dependencies, and the tree runs into an unpublished leaf.
    // The host gate does NOT read `peerDependenciesMeta`, so marking it
    // optional removes the install-time cost while keeping enforcement intact.
    expect(manifest.peerDependenciesMeta?.["@deepseek-ai/dsh"]?.optional).toBe(true);
  });

  it("declares exactly one peer: the meta package, not the leaf packages", () => {
    // `@anysearch/anysearch-dsh` instead declares several LEAF host packages
    // (`@deepseek-ai/dsh-tools`, `@deepseek-ai/dsh-web`, …) with `"*"`, trading
    // version protection for "a new host release needs no manifest edit".
    // This repo pins the single meta package instead.
    expect(Object.keys(manifest.peerDependencies ?? {})).toEqual(["@deepseek-ai/dsh"]);
  });

  it("still enforces the range despite being optional", () => {
    // Guard against the assumption that `optional: true` exempts the plugin:
    // a wrong range is rejected (and the bundle skipped) either way.
    expect(semver.satisfies("99.0.0", PEER, { includePrerelease: true })).toBe(false);
    expect(semver.satisfies("0.5.0", PEER, { includePrerelease: true })).toBe(false);
  });
});

describe("PUBLISH.md documents the declaration that actually ships", () => {
  const publishDoc = readFileSync(
    fileURLToPath(new URL("../PUBLISH.md", import.meta.url)),
    "utf8",
  );

  it("quotes the live range, so the release checklist cannot go stale", () => {
    // The checklist tells maintainers to update BOTH fields; the snippet it
    // shows must be the one in package.json, or the doc becomes the next
    // source of a wrong declaration.
    expect(publishDoc).toContain(`"dsh": "${RANGE}"`);
    expect(publishDoc).toContain(`"@deepseek-ai/dsh": "${PEER}"`);
  });

  it("keeps telling maintainers that the peer must stay optional", () => {
    expect(publishDoc).toContain("peerDependenciesMeta");
    expect(publishDoc).toMatch(/optional/);
  });

  it("warns that both line fences need the -0 fence post", () => {
    expect(publishDoc).toContain("<0.3.0-0");
    expect(publishDoc).toContain("<0.4.0-0");
    expect(publishDoc).toContain("<0.5.0-0");
  });
});
