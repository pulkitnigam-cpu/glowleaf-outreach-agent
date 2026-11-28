// Runs db/migration.sql against DATABASE_URL (Neon). Usage: npm run db:migrate
import fs from "node:fs";
import { Pool } from "@neondatabase/serverless";

try { for (const l of fs.readFileSync(".env", "utf8").split("\n")) { const m = l.match(/^([A-Z_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/\s+#.*$/, "").trim(); } } catch {}
const url = process.env.DATABASE_URL;
if (!url || url.startsWith("pglite://")) { console.log("DATABASE_URL is PGlite or unset — the schema is created automatically."); process.exit(0); }
const pool = new Pool({ connectionString: url });
pool.query(fs.readFileSync("db/migration.sql", "utf8"))
  .then(() => { console.log("Migration applied."); return pool.end(); })
  .catch((e) => { console.error(e); process.exit(1); });
