import "dotenv/config";
import { runMigrations } from "../db/migrate.js";
import { pool } from "../db/pool.js";
import { ingestWolt } from "./woltIngest.js";

// Only the Wolt venues, without the ngdata and Kassalapp runs: npm run ingest-wolt
async function main() {
  await runMigrations();
  console.table(await ingestWolt());
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
