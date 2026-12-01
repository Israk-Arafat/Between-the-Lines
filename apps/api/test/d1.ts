import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { convertV4MiniflareOptions, Miniflare } from "miniflare";
import { afterAll } from "vitest";

const MIGRATIONS_DIR = join(import.meta.dirname, "..", "migrations");

/** Every migration as individual statements, in order, as `wrangler d1 migrations apply` runs them. */
function migrationStatements(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .flatMap((f) => readFileSync(join(MIGRATIONS_DIR, f), "utf8").split("--> statement-breakpoint"))
    .map((s) => s.trim())
    .filter((s) => s.replace(/--.*$/gm, "").trim());
}

/**
 * A real D1 database (workerd's SQLite through Miniflare), migrated from `migrations/`.
 * One Miniflare per test file; call `reset()` in `beforeEach` for a fresh, seeded database.
 */
export function useD1() {
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: "export default { fetch() { return new Response(null, { status: 404 }); } }",
      d1Databases: { DB: "test-db" },
    }),
  );
  afterAll(() => mf.dispose());
  let db: D1Database | undefined;

  return {
    async reset(): Promise<D1Database> {
      db ??= (await mf.getD1Database("DB")) as unknown as D1Database;
      const tables = await db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
        )
        .all<{ name: string }>();
      const drops = tables.results.map(({ name }) => db?.prepare(`DROP TABLE "${name}"`));
      const creates = migrationStatements().map((s) => db?.prepare(s));
      await db.batch([...drops, ...creates] as D1PreparedStatement[]);
      return db;
    },
  };
}
