/**
 * Agreement of the Ember judge with a human rater (`--human ratings.json` exported from the
 * bench:sheet page), or of two judge passes over the same cues (`--tag <second pass>`).
 *
 *   pnpm --filter @btl/scripts bench:agree --human C:\path\human-ratings-q-medium.json
 *   pnpm --filter @btl/scripts bench:agree --tag judge2
 */
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { BENCH_CACHE } from "./config.ts";
import { agreement } from "./metrics.ts";
import type { GradeFile, Verdict } from "./types.ts";

async function gradesIn(dir: string): Promise<Map<string, Verdict>> {
  const out = new Map<string, Verdict>();
  const root = join(BENCH_CACHE, dir);
  if (!existsSync(root)) return out;
  for (const arm of await readdir(root)) {
    for (const f of await readdir(join(root, arm))) {
      const file = JSON.parse(await readFile(join(root, arm, f), "utf8")) as GradeFile;
      for (const g of file.grades)
        out.set(`${g.arm}/${g.film}/${g.rep ?? 1}/${g.gapId}`, g.verdict);
    }
  }
  return out;
}

function print(label: string, pairs: { a: Verdict; b: Verdict }[]) {
  const all = agreement(pairs);
  const binary = agreement(
    pairs.map((p) => ({
      a: p.a === "correct" ? "correct" : "partly_wrong",
      b: p.b === "correct" ? "correct" : "partly_wrong",
    })),
  );
  const matrix = new Map<string, number>();
  for (const p of pairs) matrix.set(`${p.a}→${p.b}`, (matrix.get(`${p.a}→${p.b}`) ?? 0) + 1);
  console.log(
    `${label}: n=${all.n}, 3-way agreement ${(all.agree * 100).toFixed(0)}% (kappa ${all.kappa.toFixed(2)}), ` +
      `correct-vs-not ${(binary.agree * 100).toFixed(0)}% (kappa ${binary.kappa.toFixed(2)})`,
  );
  console.log(`  ${[...matrix].map(([k, v]) => `${k} ${v}`).join(", ")}`);
  return { ...all, binaryAgree: binary.agree, binaryKappa: binary.kappa };
}

async function main() {
  const { values } = parseArgs({ options: { human: { type: "string" }, tag: { type: "string" } } });
  const judge = await gradesIn("grades");
  if (values.human) {
    const file = JSON.parse(await readFile(values.human, "utf8")) as {
      ratings: { arm: string; film: string; gapId: string; human: Verdict | null }[];
    };
    const pairs = file.ratings.flatMap((r) => {
      const j = judge.get(`${r.arm}/${r.film}/1/${r.gapId}`);
      return r.human && j ? [{ a: r.human, b: j }] : [];
    });
    print("Human (a) vs judge (b)", pairs);
  }
  if (values.tag) {
    const second = await gradesIn(`grades-${values.tag}`);
    const pairs = [...second].flatMap(([k, b]) => {
      const a = judge.get(k);
      return a ? [{ a, b }] : [];
    });
    print(`Judge pass 1 (a) vs pass ${values.tag} (b)`, pairs);
  }
  if (!values.human && !values.tag) console.error("Pass --human <ratings.json> and/or --tag <tag>");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
