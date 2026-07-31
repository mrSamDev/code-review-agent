import { defineConfig } from "drizzle-kit";

// Run with: drizzle-kit generate --config=drizzle.config.ts
// Env file is loaded via --env-file=.env in the package.json db:* scripts

export default defineConfig({
  schema: "./src/memory/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
});