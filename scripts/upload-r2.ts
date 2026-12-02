/**
 * Upload demo videos (and their subtitles) to the public Cloudflare R2 bucket.
 *
 *   pnpm --filter @btl/scripts upload-r2 all            # every R2_FILMS id found in media/
 *   pnpm --filter @btl/scripts upload-r2 koji           # media/koji.mp4 (+ subtitles)
 *   pnpm --filter @btl/scripts upload-r2 media/candidates/coffee-run.mp4
 *   pnpm --filter @btl/scripts upload-r2 koji --force   # re-upload even if sizes match
 *
 * The object key is the file name (`koji.mp4`, `blender-interface-overview.en.srt`). Subtitles
 * are picked up from next to the video as `<id>.vtt`, `<id>.srt`, `<id>.en.vtt` or `<id>.en.srt`
 * (generated description tracks like `<id>.essential.vtt` are not subtitles and are skipped).
 *
 * Uses the wrangler login from apps/web (`wrangler login`), so no API token is needed. A file
 * whose public URL already answers with the same Content-Length is skipped. Set R2_PUBLIC_URL
 * to skip the `wrangler r2 bucket dev-url get` lookup. See docs/hosting.md.
 */
import { existsSync, statSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";
import { execa } from "execa";

const BUCKET = "between-the-lines-media";
const ROOT = resolve(import.meta.dirname, "..");
const MEDIA = join(ROOT, "media");
const WRANGLER = join(ROOT, "apps", "web", "node_modules", "wrangler", "bin", "wrangler.js");
/** wrangler's limit for `r2 object put`; bigger files need the S3 API (multipart). */
const WRANGLER_MAX_BYTES = 300 * 1024 * 1024;

/**
 * Videos we host ourselves: CC BY YouTube downloads (docs/demo-candidates.md, "Please
 * download") and public-domain films trimmed or re-encoded to clips (docs/hosting.md).
 */
export const R2_FILMS = [
  "afternoon-class",
  "blender-interface-overview",
  "koji",
  "no-talk-marinara",
  "origami-mouse",
  "wizard-in-the-woods",
  "steamboat-willie",
  "one-week",
  "felix-feline-follies",
  "immigrant",
];

const TYPES: Record<string, { type: string; cache: string }> = {
  ".mp4": { type: "video/mp4", cache: "public, max-age=31536000" },
  ".vtt": { type: "text/vtt; charset=utf-8", cache: "public, max-age=86400" },
  ".srt": { type: "application/x-subrip; charset=utf-8", cache: "public, max-age=86400" },
};

function wrangler(args: string[]) {
  return execa(process.execPath, [WRANGLER, ...args], {
    cwd: join(ROOT, "apps", "web"),
    env: { CI: "1", WRANGLER_SEND_METRICS: "false" },
    reject: false,
  });
}

async function publicBase(): Promise<string> {
  const fromEnv = process.env.R2_PUBLIC_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/+$/, "");
  const { stdout, stderr } = await wrangler(["r2", "bucket", "dev-url", "get", BUCKET]);
  const url = `${stdout}\n${stderr}`.match(/https:\/\/pub-[a-z0-9]+\.r2\.dev/)?.[0];
  if (!url) {
    throw new Error(
      `No public r2.dev URL for ${BUCKET}. Run: wrangler r2 bucket dev-url enable ${BUCKET}\n${stdout}${stderr}`,
    );
  }
  return url;
}

async function remoteSize(url: string): Promise<number | null> {
  try {
    const res = await fetch(url, { method: "HEAD" });
    if (!res.ok) return null;
    const len = res.headers.get("content-length");
    return len === null ? null : Number(len);
  } catch {
    return null;
  }
}

/** The video plus any subtitle files that sit next to it (a subtitle file passed directly stands alone). */
function filesFor(video: string): string[] {
  if (extname(video).toLowerCase() !== ".mp4") return [video];
  const dir = dirname(video);
  const id = basename(video, extname(video));
  const subs = [`${id}.vtt`, `${id}.srt`, `${id}.en.vtt`, `${id}.en.srt`]
    .map((name) => join(dir, name))
    .filter(existsSync);
  return [video, ...subs];
}

function resolveVideo(arg: string): string | null {
  const candidates = [
    resolve(arg),
    resolve(ROOT, arg),
    join(MEDIA, `${arg}.mp4`),
    join(MEDIA, "candidates", `${arg}.mp4`),
  ];
  return candidates.find((p) => existsSync(p) && statSync(p).isFile()) ?? null;
}

async function upload(file: string, base: string, force: boolean): Promise<boolean> {
  const key = basename(file);
  const meta = TYPES[extname(file).toLowerCase()];
  if (!meta) throw new Error(`Unsupported file type: ${file}`);
  const size = statSync(file).size;
  const url = `${base}/${encodeURIComponent(key)}`;
  const mb = (size / 1e6).toFixed(1);

  if (!force && (await remoteSize(url)) === size) {
    console.log(`= ${key} (${mb} MB) already uploaded\n  ${url}`);
    return true;
  }
  if (size > WRANGLER_MAX_BYTES) {
    console.error(
      `✗ ${key} is ${mb} MB, over wrangler's 300 MiB limit. Upload it with the S3 API ` +
        `(R2 API token + @aws-sdk/client-s3) or re-encode it smaller.`,
    );
    return false;
  }

  console.log(`↑ ${key} (${mb} MB, ${meta.type})…`);
  const { exitCode, stdout, stderr } = await wrangler([
    "r2",
    "object",
    "put",
    `${BUCKET}/${key}`,
    "--file",
    file,
    "--content-type",
    meta.type,
    "--cache-control",
    meta.cache,
    "--remote",
  ]);
  if (exitCode !== 0) {
    console.error(`✗ ${key} failed\n${stdout}\n${stderr}`);
    return false;
  }
  console.log(`✓ ${url}`);
  return true;
}

async function main() {
  const args = process.argv.slice(2).filter((a) => a !== "--");
  const force = args.includes("--force");
  const targets = args.filter((a) => !a.startsWith("--"));
  if (targets.length === 0) {
    console.error("Usage: upload-r2 <id|file|all> [...] [--force]");
    process.exit(2);
  }
  if (!existsSync(WRANGLER)) {
    throw new Error(`wrangler not found at ${WRANGLER}. Run pnpm install.`);
  }

  const videos: string[] = [];
  const missing: string[] = [];
  for (const t of targets.flatMap((t) => (t === "all" ? R2_FILMS : [t]))) {
    const video = resolveVideo(t);
    if (video) videos.push(video);
    else missing.push(t);
  }

  const base = await publicBase();
  console.log(`Bucket ${BUCKET} → ${base}\n`);
  let ok = true;
  for (const video of videos) {
    for (const file of filesFor(video)) ok = (await upload(file, base, force)) && ok;
  }
  if (missing.length) {
    console.log(`\nNot found in media/ (download first, see docs/demo-candidates.md):`);
    for (const m of missing) console.log(`  - ${m}`);
  }
  if (!ok) process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
