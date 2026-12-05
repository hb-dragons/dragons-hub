import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  noindexAssets,
  noindexAssetsIntegration,
  noindexHtaccess,
  writeNoindexHtaccess,
} from "./noindex-assets";

const PORTRAIT =
  '<img src="/_astro/person-ada_1a2b.webp" srcset="/_astro/person-ada_3c4d.webp 640w, /_astro/person-ada_1a2b.webp 960w" alt="Ada Example" data-noindex class="object-cover">';
const TEAM_PHOTO = '<img src="/_astro/team-u12_9z8y.webp" srcset="/_astro/team-u12_7x6w.webp 640w" alt="U12">';

describe("noindexAssets", () => {
  it("lists the src and every srcset candidate of a marked image", () => {
    expect(noindexAssets(PORTRAIT)).toEqual(["person-ada_1a2b.webp", "person-ada_3c4d.webp"]);
  });

  it("leaves an unmarked image alone", () => {
    expect(noindexAssets(`<main>${TEAM_PHOTO}${PORTRAIT}</main>`)).toEqual([
      "person-ada_1a2b.webp",
      "person-ada_3c4d.webp",
    ]);
    expect(noindexAssets(TEAM_PHOTO)).toEqual([]);
  });

  it('reads the attribute in either spelling: bare or =""', () => {
    expect(noindexAssets('<img data-noindex="" src="/_astro/a_1.webp">')).toEqual(["a_1.webp"]);
    expect(noindexAssets('<img src="/_astro/a_1.webp" data-noindex>')).toEqual(["a_1.webp"]);
  });

  it("does not take a longer attribute name for the marker", () => {
    expect(noindexAssets('<img data-noindex-later src="/_astro/a_1.webp">')).toEqual([]);
  });

  it("skips images that are not served from _astro/", () => {
    const html =
      '<img data-noindex src="https://api.example/public/staff/1/photo"><img data-noindex src="/img/banner.webp"><img data-noindex>';
    expect(noindexAssets(html)).toEqual([]);
  });

  it("drops a query string and refuses a nested path", () => {
    expect(noindexAssets('<img data-noindex src="/_astro/a_1.webp?v=2">')).toEqual(["a_1.webp"]);
    expect(noindexAssets('<img data-noindex src="/_astro/sub/a_1.webp">')).toEqual([]);
  });
});

describe("noindexHtaccess", () => {
  it("writes one literal Files block per file, sorted and without duplicates", () => {
    const out = noindexHtaccess(["b_2.webp", "a_1.webp", "b_2.webp"]);
    expect(out.match(/<Files "[^"]+">/g)).toEqual(['<Files "a_1.webp">', '<Files "b_2.webp">']);
    expect(out.match(/Header set X-Robots-Tag "noindex"/g)).toHaveLength(2);
  });

  // Apache answers 500 for the whole directory when a directive's module is
  // not loaded, and _astro/ holds the site's CSS and JS.
  it("keeps every Header directive inside the mod_headers guard", () => {
    const out = noindexHtaccess(["a_1.webp"]);
    const guarded = out.slice(out.indexOf("<IfModule mod_headers.c>"), out.indexOf("</IfModule>"));
    expect(guarded).toContain("Header set");
    expect(out.replace(guarded, "")).not.toMatch(/^\s*Header\s/m);
  });

  it("is still a valid, empty guard when nothing is marked", () => {
    const out = noindexHtaccess([]);
    expect(out).toContain("<IfModule mod_headers.c>\n</IfModule>");
    expect(out).not.toContain("<Files");
  });

  it("refuses a name that could break out of the quoted Files argument", () => {
    expect(() => noindexHtaccess(['a".webp'])).toThrow(/refusing/);
    expect(() => noindexHtaccess(["a b.webp"])).toThrow(/refusing/);
  });
});

describe("writeNoindexHtaccess", () => {
  let dist: string | undefined;

  afterEach(async () => {
    if (dist !== undefined) await rm(dist, { recursive: true, force: true });
    dist = undefined;
  });

  async function build(pages: Record<string, string>): Promise<string> {
    dist = await mkdtemp(join(tmpdir(), "noindex-assets-"));
    await mkdir(join(dist, "_astro"), { recursive: true });
    for (const [path, html] of Object.entries(pages)) {
      await mkdir(join(dist, path, ".."), { recursive: true });
      await writeFile(join(dist, path), html);
    }
    return dist;
  }

  it("collects marked images across nested pages into _astro/.htaccess", async () => {
    const dir = await build({
      "index.html": TEAM_PHOTO,
      "dragons/team/index.html": PORTRAIT,
      "teams/u12/index.html": '<img data-noindex src="/_astro/coach_5e6f.webp">',
      // Not a page: must not be read as one.
      "_astro/chunk.html": '<img data-noindex src="/_astro/ignored_0.webp">',
      "release.txt": '<img data-noindex src="/_astro/ignored_1.webp">',
    });
    const names = await writeNoindexHtaccess(dir);
    expect(names).toEqual(["coach_5e6f.webp", "person-ada_1a2b.webp", "person-ada_3c4d.webp"]);
    const written = await readFile(join(dir, "_astro", ".htaccess"), "utf8");
    expect(written).toBe(noindexHtaccess(names));
  });

  it("writes the file even when no image is marked, so the deploy can always upload it", async () => {
    const dir = await build({ "index.html": TEAM_PHOTO });
    expect(await writeNoindexHtaccess(dir)).toEqual([]);
    expect(await readFile(join(dir, "_astro", ".htaccess"), "utf8")).toBe(noindexHtaccess([]));
  });

  it("creates _astro/ when the build emitted no hashed asset", async () => {
    dist = await mkdtemp(join(tmpdir(), "noindex-assets-"));
    await writeFile(join(dist, "index.html"), "<p>empty</p>");
    expect(await writeNoindexHtaccess(dist)).toEqual([]);
    expect(await readFile(join(dist, "_astro", ".htaccess"), "utf8")).toBe(noindexHtaccess([]));
  });

  it("runs as the build:done hook of the integration", async () => {
    const dir = await build({ "index.html": PORTRAIT });
    const info = vi.fn();
    const hook = noindexAssetsIntegration().hooks["astro:build:done"];
    // The hook reads `dir` and `logger.info` only.
    await hook?.({ dir: pathToFileURL(`${dir}/`), logger: { info } } as unknown as Parameters<NonNullable<typeof hook>>[0]);
    expect(info).toHaveBeenCalledWith("2 image files marked noindex in _astro/.htaccess");
    expect(await readFile(join(dir, "_astro", ".htaccess"), "utf8")).toContain('<Files "person-ada_1a2b.webp">');
  });
});
