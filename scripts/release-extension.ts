/**
 * Copies the zip from `pnpm extension:zip` to `release/between-the-lines-extension-<version>.zip`
 * after checking that the zipped manifest is a clean release build. Run via
 * `pnpm extension:release`, which builds the zip first.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { REPO_ROOT } from "./paths.ts";

const EXTENSION_DIR = join(REPO_ROOT, "apps", "extension");
const RELEASE_DIR = join(REPO_ROOT, "release");
const ALLOWED_HOSTS = [
  "*://www.youtube.com/*",
  "https://between-the-lines-api.nhnihal100200.workers.dev/*",
];
const ALLOWED_PERMISSIONS = ["sidePanel", "storage", "tts", "activeTab"];

interface Manifest {
  name: string;
  version: string;
  permissions?: string[];
  host_permissions?: string[];
  icons?: Record<string, string>;
}

const { version } = JSON.parse(readFileSync(join(EXTENSION_DIR, "package.json"), "utf8")) as {
  version: string;
};
const zip = join(EXTENSION_DIR, ".output", `between-the-lines-${version}-chrome.zip`);
const manifestPath = join(EXTENSION_DIR, ".output", "chrome-mv3", "manifest.json");

if (!existsSync(zip)) fail(`${zip} not found; run \`pnpm extension:zip\` first.`);
if (statSync(manifestPath).mtimeMs > statSync(zip).mtimeMs + 60_000) {
  fail("The build is newer than the zip; run `pnpm extension:zip` again.");
}

const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Manifest;
const problems: string[] = [];
if (manifest.name !== "Between the Lines") problems.push(`name is "${manifest.name}"`);
if (manifest.version !== version) problems.push(`version is ${manifest.version}, not ${version}`);
for (const host of manifest.host_permissions ?? []) {
  if (!ALLOWED_HOSTS.includes(host)) problems.push(`unexpected host permission ${host}`);
}
for (const permission of manifest.permissions ?? []) {
  if (!ALLOWED_PERMISSIONS.includes(permission))
    problems.push(`unexpected permission ${permission}`);
}
if (!manifest.icons || Object.keys(manifest.icons).length === 0) problems.push("no icons");
if (problems.length > 0) fail(`Not a clean release build:\n- ${problems.join("\n- ")}`);

mkdirSync(RELEASE_DIR, { recursive: true });
const target = join(RELEASE_DIR, `between-the-lines-extension-${version}.zip`);
copyFileSync(zip, target);
console.log(`${target} (${(statSync(target).size / 1024).toFixed(0)} KB)`);
console.log(`  permissions: ${(manifest.permissions ?? []).join(", ")}`);
console.log(`  host_permissions: ${(manifest.host_permissions ?? []).join(", ")}`);

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}
