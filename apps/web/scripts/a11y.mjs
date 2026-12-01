// Automated accessibility check: runs axe-core (WCAG 2.2 A/AA + best practices) on every page.
// Usage: pnpm --filter @btl/web a11y [baseUrl]   (default http://localhost:4173, i.e. `vite preview`)
// Uses an installed Edge or Chrome through playwright-core, so no browser download is needed.
import { AxeBuilder } from "@axe-core/playwright";
import { chromium } from "playwright-core";

const baseUrl = (process.argv[2] ?? "http://localhost:4173").replace(/\/$/, "");
const pages = [
  // The budget counter has loaded (or failed) once its loading message is gone.
  { path: "/", ready: "[data-testid=budget], #counter-heading ~ p:not(:empty)" },
  { path: "/gallery", ready: "[data-testid=library-totals]" },
  { path: "/watch", ready: "[data-testid=track-source]" },
  // No dialogue (no captions) and two modes.
  { path: "/watch/big-buck-bunny?mode=cinematic", ready: "[data-testid=track-source]" },
  { path: "/watch/nasa-snowball-mars?mode=learning", ready: "[data-testid=track-source]" },
  { path: "/watch/no-such-video", ready: "main h1:not(:empty)" },
];

async function launch() {
  for (const channel of [process.env.A11Y_BROWSER, "msedge", "chrome"].filter(Boolean)) {
    try {
      return await chromium.launch({ channel });
    } catch {
      // Try the next installed browser.
    }
  }
  throw new Error("No Edge or Chrome found; set A11Y_BROWSER to a Playwright channel.");
}

const browser = await launch();
let failures = 0;
try {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  for (const { path, ready } of pages) {
    const page = await context.newPage();
    await page.goto(baseUrl + path);
    await page.waitForSelector(ready, { timeout: 15_000 });
    const { violations, passes } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"])
      .analyze();
    console.log(`${path}: ${passes.length} rules passed, ${violations.length} violation(s)`);
    for (const v of violations) {
      failures++;
      console.log(`  [${v.impact}] ${v.id}: ${v.help}`);
      for (const node of v.nodes.slice(0, 5)) console.log(`    ${node.target.join(" ")}`);
    }
    await page.close();
  }
} finally {
  await browser.close();
}
process.exit(failures ? 1 : 0);
