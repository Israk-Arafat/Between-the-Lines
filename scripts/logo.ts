/**
 * Rasterizes the logo SVGs in assets/logo into the extension icons and the web app's favicons
 * and social card. Run with `pnpm logo` after editing any SVG; the outputs are committed.
 */
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { REPO_ROOT } from "./paths.ts";

const LOGO_DIR = join(REPO_ROOT, "assets", "logo");
const EXT_ICON_DIR = join(REPO_ROOT, "apps", "extension", "public", "icon");
const WEB_PUBLIC_DIR = join(REPO_ROOT, "apps", "web", "public");

const logo = await readFile(join(LOGO_DIR, "logo.svg"), "utf8");
// Heavier strokes and a larger "B" so the counters stay open at 32 px; the 16 px drawing is
// additionally snapped to the 16 px pixel grid so its edges stay crisp.
const logoSmall = await readFile(join(LOGO_DIR, "logo-small.svg"), "utf8");
const logo16 = await readFile(join(LOGO_DIR, "logo-16.svg"), "utf8");

const png = (svg: string, size: number) =>
  // Render the 512-unit drawing at 2048 px, then downscale for clean anti-aliasing.
  sharp(Buffer.from(svg), { density: 72 * 4 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer();

const forSize = (size: number) => (size <= 16 ? logo16 : size <= 32 ? logoSmall : logo);

/** An ICO container holding PNG images, which every current browser accepts. */
function ico(images: { size: number; data: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, data }, i) => {
    const entry = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, entry);
    header.writeUInt8(size >= 256 ? 0 : size, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(data.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  });
  return Buffer.concat([header, ...images.map((image) => image.data)]);
}

/** The logo's shapes, without the outer <svg>, so it can be placed inside another drawing. */
const logoShapes = (svg: string) => svg.replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, "");

function ogImage(): string {
  const size = 280;
  const x = 110;
  const y = (630 - size) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <rect width="1200" height="630" fill="#020617"/>
  <rect y="618" width="1200" height="12" fill="#EA580C"/>
  <g transform="translate(${x} ${y}) scale(${size / 512})">${logoShapes(logo)}</g>
  <g font-family="Segoe UI, Helvetica Neue, Arial, sans-serif">
    <text x="${x + size + 60}" y="300" font-size="84" font-weight="700" fill="#FFFFFF">Between the Lines</text>
    <text x="${x + size + 62}" y="380" font-size="40" fill="#FDE68A">Audio description, between the lines.</text>
  </g>
</svg>`;
}

await mkdir(EXT_ICON_DIR, { recursive: true });
for (const size of [16, 32, 48, 96, 128]) {
  await writeFile(join(EXT_ICON_DIR, `${size}.png`), await png(forSize(size), size));
}

await copyFile(join(LOGO_DIR, "logo-small.svg"), join(WEB_PUBLIC_DIR, "favicon.svg"));
await writeFile(
  join(WEB_PUBLIC_DIR, "favicon.ico"),
  ico(
    await Promise.all(
      [16, 32, 48].map(async (size) => ({ size, data: await png(forSize(size), size) })),
    ),
  ),
);
// iOS rounds the corners itself and fills transparency with black, so the tile goes edge to edge.
await writeFile(
  join(WEB_PUBLIC_DIR, "apple-touch-icon.png"),
  await png(logo.replace(/ rx="\d+"/, ""), 180),
);
await writeFile(
  join(WEB_PUBLIC_DIR, "og-image.png"),
  await sharp(Buffer.from(ogImage())).png({ compressionLevel: 9 }).toBuffer(),
);

console.log("Logo assets written to apps/extension/public/icon and apps/web/public.");
