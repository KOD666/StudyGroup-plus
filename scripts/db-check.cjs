const { neon } = require("@neondatabase/serverless");

const EXPECTED_TABLES = [
  "users",
  "groups",
  "memberships",
  "assets",
  "asset_chunks",
  "sessions",
  "group_messages",
  "notifications",
  "scheduled_sessions",
  "live_session_messages",
  "exam_blueprints",
  "exam_papers",
  "exam_paper_questions",
  "exam_university_presets",
  "exam_rubrics",
  "exam_bullet_attempts",
  "exam_acronyms",
  "exam_challenges",
  "exam_challenge_attempts",
  "lounge_ai_daily_usage",
  "rate_limits",
];

async function verifyDatabaseSchema() {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.warn("⚠️  DATABASE_URL is not defined; skipping schema check.");
    return;
  }

  try {
    const sql = neon(dbUrl);
    const rows = await sql`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public';
    `;
    const existing = new Set(rows.map((r) => r.table_name));
    const missing = EXPECTED_TABLES.filter((t) => !existing.has(t));

    if (missing.length > 0) {
      console.error("\n❌ DATABASE SCHEMA INTEGRITY FAILURE:");
      console.error(
        `   The following required tables are missing in the database: ${missing.join(", ")}`
      );
      console.error(
        "   Please run `npm run db:migrate` to generate and apply all schema migrations.\n"
      );
      process.exit(1);
    } else {
      console.log(
        "✓ Database schema verified: All expected tables are present in Neon PostgreSQL."
      );
    }
  } catch (err) {
    console.warn(
      "⚠️  Could not connect to database for startup schema verification:",
      err.message
    );
  }
}

verifyDatabaseSchema();
