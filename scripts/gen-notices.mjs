// Builds THIRD_PARTY_NOTICES.md and src/generated/licenses.json from the runtime
// dependencies, so the installer and the About dialog always list what actually ships.
// Run with: node scripts/gen-notices.mjs
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

// Where the source of each LGPL component lives (the LGPL asks us to point to it).
const SOURCE_NOTES = {
  "replicad-opencascadejs":
    "WebAssembly build of Open CASCADE Technology (OCCT). Shipped as a separate, replaceable .wasm file. " +
    "Build source: https://github.com/sgenoud/replicad/tree/main/packages/replicad-opencascadejs . " +
    "OCCT source: https://github.com/Open-Cascade-SAS/OCCT (LGPL-2.1 with the OCCT exception).",
  "@salusoft89/planegcs":
    "WebAssembly build of FreeCAD's planegcs sketch solver. Shipped as a separate, replaceable .wasm file. " +
    "Source: https://github.com/Salusoft89/planegcs and https://github.com/FreeCAD/FreeCAD .",
};

// Native pieces that are compiled into the executable rather than coming from npm.
const NATIVE = [
  { name: "Tauri", version: "2", license: "MIT OR Apache-2.0", url: "https://tauri.app" },
  { name: "tauri-plugin-dialog", version: "2", license: "MIT OR Apache-2.0", url: "https://github.com/tauri-apps/plugins-workspace" },
  { name: "serde / serde_json", version: "1", license: "MIT OR Apache-2.0", url: "https://serde.rs" },
  { name: "Rust standard library", version: "stable", license: "MIT OR Apache-2.0", url: "https://www.rust-lang.org" },
];

function licenseText(dir) {
  const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(f));
  return file ? readFileSync(join(dir, file), "utf8").trim() : null;
}

const entries = Object.keys(pkg.dependencies ?? {})
  .sort()
  .map((name) => {
    const dir = join(root, "node_modules", name);
    if (!existsSync(dir)) throw new Error(`Missing ${name}: run npm install first`);
    const meta = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    const repo = typeof meta.repository === "string" ? meta.repository : meta.repository?.url;
    return {
      name,
      version: meta.version,
      license: meta.license ?? "UNKNOWN",
      url: meta.homepage || repo || `https://www.npmjs.com/package/${name}`,
      note: SOURCE_NOTES[name] ?? null,
      text: licenseText(dir),
    };
  });

const all = [...entries, ...NATIVE.map((n) => ({ ...n, note: null, text: null }))];

let md = `# Third party notices

SupahCAD is free software licensed under the GNU General Public License v3.0 (see LICENSE).
Its full source code is at https://github.com/SupahSoftware/SupahCAD.

SupahCAD includes the components below. Components under the LGPL are shipped as separate
WebAssembly files that can be replaced with your own build.

| Component | Version | License |
|---|---|---|
${all.map((e) => `| [${e.name}](${e.url}) | ${e.version} | ${e.license} |`).join("\n")}
`;

for (const e of entries) {
  md += `\n---\n\n## ${e.name} ${e.version} (${e.license})\n\n`;
  if (e.note) md += `${e.note}\n\n`;
  md += e.text ? "```\n" + e.text + "\n```\n" : `License: ${e.license}. See ${e.url}\n`;
}

writeFileSync(join(root, "THIRD_PARTY_NOTICES.md"), md);
mkdirSync(join(root, "src", "generated"), { recursive: true });
writeFileSync(
  join(root, "src", "generated", "licenses.json"),
  JSON.stringify(all.map(({ text, ...rest }) => rest), null, 2) + "\n",
);
console.log(`Wrote notices for ${all.length} components`);
