import { defineConfig } from "drizzle-kit";

// `drizzle-kit generate` writes SQL that `wrangler d1 migrations apply` runs.
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.ts",
  out: "./migrations",
});
