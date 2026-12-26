import { NextResponse } from "next/server";
import { z } from "zod";
import {
  attachSessionCookie,
  signSessionToken,
  verifyPassword,
} from "@/lib/auth";
import { getPool } from "@/lib/db";

const loginSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").toLowerCase(),
  password: z.string().min(1, "Password is required."),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid credentials." },
        { status: 400 }
      );
    }

    const { email, password } = parsed.data;
    const pool = getPool();

    const res = await pool.query<{
      id: string;
      name: string;
      email: string;
      phone: string | null;
      college_id: string | null;
      password_hash: string;
      role: "ATTENDEE" | "ORGANIZER";
    }>(
      `SELECT id, name, email, phone, college_id, password_hash, role FROM users WHERE email = $1 LIMIT 1`,
      [email]
    );

    const user = res.rows[0];
    if (!user) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const valid = await verifyPassword(password, user.password_hash);
    if (!valid) {
      return NextResponse.json(
        { error: "Invalid email or password." },
        { status: 401 }
      );
    }

    const token = await signSessionToken(user);
    const response = NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        collegeId: user.college_id,
        role: user.role,
      },
    });
    attachSessionCookie(response, token);
    return response;
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json(
      { error: "Unable to sign in right now." },
      { status: 500 }
    );
  }
}
