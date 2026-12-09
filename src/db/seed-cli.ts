import dotenv from "dotenv";
import { getPool } from "./index";
import { seedDemoData } from "./seed";

dotenv.config({ path: ".env.local" });
dotenv.config();

async function seed() {
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const preview = process.env.COURTBOOK_PREVIEW === "1";
    if (preview) {
      await client.query("SELECT pg_advisory_xact_lock(821401)");
      const seeded = await client.query("SELECT 1 FROM venues WHERE slug = $1", ["smash-arena-rama9"]);
      if (seeded.rowCount) {
        await client.query("COMMIT");
        return;
      }
    }

    await seedDemoData(client, { disablePasswords: preview });
    await client.query("COMMIT");
    console.log(preview ? "CourtBook preview data initialized." : "Seed completed successfully. See README.md for the demo accounts.");
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Seed failed:", error);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

void seed();
