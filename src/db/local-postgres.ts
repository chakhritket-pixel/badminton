import path from "node:path";
import fs from "node:fs";
import EmbeddedPostgres from "embedded-postgres";

async function startLocalPostgres() {
  const dataDir = path.join(process.cwd(), ".local-pgdata");
  const isInitialized = fs.existsSync(path.join(dataDir, "PG_VERSION"));

  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: "postgres",
    password: "postgres",
    port: 5432,
    persistent: true,
    onLog: (msg) => {
      if (msg.includes("ready to accept connections")) {
        console.log("🐘 PostgreSQL local server is ready on localhost:5432");
      }
    },
  });

  if (!isInitialized) {
    console.log("📦 Initializing local PostgreSQL cluster in .local-pgdata ...");
    await pg.initialise();
  }

  console.log("🚀 Starting local PostgreSQL on port 5432...");
  await pg.start();

  try {
    await pg.createDatabase("badminton_dev");
    console.log("✅ Created database: badminton_dev");
  } catch {
    console.log("ℹ️  Database badminton_dev already exists");
  }

  console.log("✅ Local DB ready: postgresql://postgres:postgres@localhost:5432/badminton_dev");
  console.log("   Keep this process running while using npm run dev.");

  const shutdown = async () => {
    console.log("\n🛑 Stopping local PostgreSQL...");
    await pg.stop().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  // Keep process alive
  await new Promise(() => {});
}

startLocalPostgres().catch((err) => {
  console.error("❌ Failed to start local PostgreSQL:", err);
  process.exit(1);
});
