import { beforeEach, describe, expect, it } from "vitest";
import { useD1 } from "./d1.ts";

const d1 = useD1();
let db: D1Database;
beforeEach(async () => {
  db = await d1.reset();
});

describe("migrations", () => {
  it("seed one budget row with a $9 cap", async () => {
    const rows = await db.prepare("SELECT id, cap_usd, spent_usd FROM budget").all();
    expect(rows.results).toEqual([{ id: 1, cap_usd: 9, spent_usd: 0 }]);
  });
});
