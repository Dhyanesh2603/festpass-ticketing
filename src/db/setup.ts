import "dotenv/config";
import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { Pool } from "pg";

// Also load .env.local if present (Next.js convention)
dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });

const EVENT_ID = "aura-2026-headline";
const ROWS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"] as const;

function getSectionForRow(row: string): "FRONT" | "MID" | "BALCONY" {
  if (row === "A" || row === "B" || row === "C") return "FRONT";
  if (row === "D" || row === "E" || row === "F" || row === "G") return "MID";
  return "BALCONY";
}

async function main() {
  const connectionString =
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.DATABASE_URL_UNPOOLED;

  if (!connectionString) {
    throw new Error(
      "DATABASE_URL is not set. Check .env.local or your environment variables."
    );
  }

  const isLocal =
    connectionString.includes("localhost") ||
    connectionString.includes("127.0.0.1");

  const pool = new Pool({
    connectionString,
    ssl: isLocal ? undefined : { rejectUnauthorized: false },
  });

  const client = await pool.connect();
  try {
    console.log("Applying schema.sql...");
    const schemaPath = path.resolve(process.cwd(), "src/db/schema.sql");
    const schemaSql = fs.readFileSync(schemaPath, "utf8");
    await client.query(schemaSql);

    await client.query("BEGIN");

    console.log("Seeding headline event...");
    await client.query(
      `
      INSERT INTO events (
        id, title, subtitle, description, venue,
        event_date, doors_open, total_capacity, ticket_price_paise,
        hold_duration_seconds, max_seats_per_user, status
      )
      VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9,
        $10, $11, 'ACTIVE'
      )
      ON CONFLICT (id) DO UPDATE SET
        title = EXCLUDED.title,
        subtitle = EXCLUDED.subtitle,
        description = EXCLUDED.description,
        venue = EXCLUDED.venue,
        event_date = EXCLUDED.event_date,
        doors_open = EXCLUDED.doors_open,
        total_capacity = EXCLUDED.total_capacity,
        ticket_price_paise = EXCLUDED.ticket_price_paise,
        hold_duration_seconds = EXCLUDED.hold_duration_seconds,
        max_seats_per_user = EXCLUDED.max_seats_per_user,
        updated_at = NOW();
      `,
      [
        EVENT_ID,
        "AURA '26 — Mainstage Live Night",
        "Headline Concert & Immersive Stage Experience",
        "The flagship finale of our annual college fest. Strictly limited to 100 reserved auditorium seats with live audio-visual production, guest headline performances, and verified instant QR gate entry. Every booking is atomically locked for 5 minutes during checkout to guarantee zero overbooking.",
        "Main Auditorium, Block C (Gate 2 Entry)",
        "2027-02-20T19:00:00+05:30",
        "2027-02-20T18:15:00+05:30",
        100,
        19900,
        300,
        4,
      ]
    );

    console.log("Seeding 100 seats (A1-J10)...");
    for (const row of ROWS) {
      const section = getSectionForRow(row);
      for (let num = 1; num <= 10; num++) {
        const seatLabel = `${row}${num}`;
        await client.query(
          `
          INSERT INTO seats (event_id, seat_label, row_label, seat_number, section, status)
          VALUES ($1, $2, $3, $4, $5, 'AVAILABLE')
          ON CONFLICT (event_id, seat_label) DO NOTHING;
          `,
          [EVENT_ID, seatLabel, row, num, section]
        );
      }
    }

    console.log("Seeding demo attendee and organizer accounts...");
    const attendeeHash = await bcrypt.hash("Attendee@123", 10);
    const organizerHash = await bcrypt.hash("Organizer@123", 10);

    await client.query(
      `
      INSERT INTO users (name, email, phone, college_id, password_hash, role)
      VALUES ($1, $2, $3, $4, $5, 'ATTENDEE')
      ON CONFLICT (email) DO NOTHING;
      `,
      [
        "Aarav Sharma",
        "attendee@festpass.edu",
        "9876543210",
        "25BCE1042",
        attendeeHash,
      ]
    );

    await client.query(
      `
      INSERT INTO users (name, email, phone, college_id, password_hash, role)
      VALUES ($1, $2, $3, $4, $5, 'ORGANIZER')
      ON CONFLICT (email) DO NOTHING;
      `,
      [
        "Priya Nair",
        "organizer@festpass.edu",
        "9876500001",
        "FEST-CORE-01",
        organizerHash,
      ]
    );

    await client.query("COMMIT");

    const counts = await client.query(
      `
      SELECT
        (SELECT COUNT(*)::int FROM events) AS events,
        (SELECT COUNT(*)::int FROM seats WHERE event_id = $1) AS seats,
        (SELECT COUNT(*)::int FROM users WHERE email IN ('attendee@festpass.edu', 'organizer@festpass.edu')) AS demo_users;
      `,
      [EVENT_ID]
    );

    console.log("Database setup complete:", counts.rows[0]);
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Setup failed:", err);
  process.exit(1);
});
