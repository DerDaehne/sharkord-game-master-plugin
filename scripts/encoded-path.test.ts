import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(import.meta.dir, "..");
// Put together from parts, so this file does not hold the words it searches for.
const MODULE_URL = ["import", "meta", "url"].join(".");
const ENCODED_PATH = [".", "pathname"].join("");

/** The 1-based lines that read a URL's still-encoded path, in a source that also takes its own module URL. */
function encodedPathLines(source: string): number[] {
  if (!source.includes(MODULE_URL)) return [];
  return source.split("\n").flatMap((line, index) => (line.includes(ENCODED_PATH) ? [index + 1] : []));
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

test("a path taken from the module URL is found in the one-line and the two-line form, with its line", () => {
  const oneLine = `const a = 1;\nconst dir = new URL(".", ${MODULE_URL})${ENCODED_PATH};\n`;
  const twoLines = `const url = new URL(".", ${MODULE_URL});\n\nconst dir = url${ENCODED_PATH};\n`;

  expect(encodedPathLines(oneLine)).toEqual([2]);
  expect(encodedPathLines(twoLines)).toEqual([3]);
});

test("a module URL handed on whole, and the path of another URL, are left alone", () => {
  expect(encodedPathLines(`await Bun.file(new URL("./a.ts", ${MODULE_URL})).text();\n`)).toEqual([]);
  expect(encodedPathLines(`const path = new URL(request.url)${ENCODED_PATH};\n`)).toEqual([]);
});

// Such a path is URL-encoded: from a checkout under a folder with a space or an umlaut the file is not found.
test("no source under src and scripts builds a file path from its module URL", () => {
  const files = [...sourceFiles(join(ROOT, "src")), ...sourceFiles(join(ROOT, "scripts"))];
  const names = files.map((path) => relative(ROOT, path));
  const found = files.flatMap((path) => encodedPathLines(readFileSync(path, "utf8")).map((line) => `${relative(ROOT, path)}:${line}`));

  expect(["scripts/dev.ts", "src/client/sheet/blocks.test.tsx", "src/texts/texts.test.ts"].filter((name) => !names.includes(name))).toEqual([]);
  expect(found).toEqual([]);
});
