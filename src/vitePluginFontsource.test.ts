import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import {
  buildFonts,
  checkManifestStyles,
  convertFontsourceCss,
} from "./vitePluginFontsource";

const rule = (name: string, unicodeRange = "") => `/* ${name} */
@font-face {
  font-family: 'Cormorant Variable';
  font-style: normal;
  font-display: swap;
  font-weight: 300 700;
  src: url(./files/${name}.woff2) format('woff2-variations');${unicodeRange}
}
`;

describe("convertFontsourceCss", () => {
  const css = [
    rule(
      "cormorant-cyrillic-ext-wght-normal",
      "\n  unicode-range: U+0460-052F;",
    ),
    rule("cormorant-vietnamese-wght-normal", "\n  unicode-range: U+0102-0103;"),
    rule("cormorant-latin-ext-wght-normal", "\n  unicode-range: U+0100-02BA;"),
    rule("cormorant-latin-wght-normal", "\n  unicode-range: U+0000-00FF;"),
  ].join("\n");

  test("keeps Latin subsets, renames the family and drops woff", () => {
    const { faces, files } = convertFontsourceCss(css, "Cormorant");
    expect(files).toEqual([
      "cormorant-latin-ext-wght-normal.woff2",
      "cormorant-latin-wght-normal.woff2",
    ]);
    expect(faces[1]).toBe(`/* cormorant-latin-wght-normal */
@font-face {
  font-family: 'Cormorant';
  font-style: normal;
  font-display: swap;
  font-weight: 300 700;
  src: url(./fontsource/cormorant-latin-wght-normal.woff2) format('woff2');
  unicode-range: U+0000-00FF;
}
`);
  });

  test("keeps only the subsets asked for, at the given url", () => {
    const { faces, files } = convertFontsourceCss(css, "Cormorant", {
      subsets: ["latin"],
      filesUrl: "./files",
    });
    expect(files).toEqual(["cormorant-latin-wght-normal.woff2"]);
    expect(faces[0]).toContain(
      "src: url(./files/cormorant-latin-wght-normal.woff2) format('woff2');",
    );
  });

  test("keeps the woff2 from a woff2 + woff src", () => {
    const css = `/* federo-latin-400-normal */
@font-face {
  font-family: 'Federo';
  font-style: normal;
  font-display: swap;
  font-weight: 400;
  src: url(./files/federo-latin-400-normal.woff2) format('woff2'), url(./files/federo-latin-400-normal.woff) format('woff');
}`;
    const { faces, files } = convertFontsourceCss(css, "Federo");
    expect(files).toEqual(["federo-latin-400-normal.woff2"]);
    expect(faces[0]).toContain(
      "src: url(./fontsource/federo-latin-400-normal.woff2) format('woff2');",
    );
    expect(faces[0]).not.toContain(".woff)");
  });
});

describe("buildFonts and checkManifestStyles", () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "fontsource-"));
    // a project with one fake Fontsource package
    writeFileSync(join(root, "package.json"), "{}");
    const pkgDir = join(root, "node_modules", "@fontsource", "fake");
    mkdirSync(join(pkgDir, "files"), { recursive: true });
    writeFileSync(
      join(pkgDir, "package.json"),
      JSON.stringify({ name: "@fontsource/fake" }),
    );
    writeFileSync(join(pkgDir, "LICENSE"), "OFL");
    writeFileSync(
      join(pkgDir, "400.css"),
      [rule("fake-latin-400-normal"), rule("fake-greek-400-normal")].join("\n"),
    );
    mkdirSync(join(root, "public"));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  test("builds the stylesheet and the files to copy", () => {
    const { css, files } = buildFonts(root, {
      families: [{ family: "My Fake", pkg: "@fontsource/fake", css: ["400"] }],
      cssFileName: "assets/fonts.css",
      filesDir: "assets/fonts",
    });
    expect(css).toContain("font-family: 'My Fake';");
    expect(css).toContain("url(./fonts/fake-latin-400-normal.woff2)");
    expect(css).not.toContain("greek");
    expect(files.map(({ fileName }) => fileName)).toEqual([
      "assets/fonts/fake-LICENSE",
      "assets/fonts/fake-latin-400-normal.woff2",
    ]);
  });

  test("fails when a stylesheet has none of the subsets", () => {
    expect(() =>
      buildFonts(root, {
        families: [{ family: "Fake", pkg: "@fontsource/fake", css: ["400"] }],
        subsets: ["cyrillic"],
      }),
    ).toThrow(/No @font-face rules/);
  });

  test("checks the manifest lists the stylesheet", () => {
    const manifest = join(root, "public", "module.json");
    writeFileSync(manifest, JSON.stringify({ styles: ["other.css"] }));
    expect(() =>
      checkManifestStyles(join(root, "public"), "fonts/fontsource.css"),
    ).toThrow(/module.json must list "fonts\/fontsource.css"/);
    writeFileSync(
      manifest,
      JSON.stringify({ styles: ["other.css", "fonts/fontsource.css"] }),
    );
    expect(() =>
      checkManifestStyles(join(root, "public"), "fonts/fontsource.css"),
    ).not.toThrow();
  });
});
