import { NextResponse } from "next/server";
import { z } from "zod";
import {
  attachSessionCookie,
  hashPassword,
  signSessionToken,
} from "@/lib/auth";
import { getPool, isPgErrorCode } from "@/lib/db";

const registerSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters.").max(100),
  email: z.string().trim().email("Enter a valid email address.").toLowerCase(),
  phone: z.string().trim().max(20).optional().or(z.literal("")),
  collegeId: z.string().trim().max(40).optional().or(z.literal("")),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters.")
    .max(100),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input." },
        { status: 400 }
      );
    }

    const { name, email, phone, collegeId, password } = parsed.data;
    const passwordHash = await hashPassword(password);
    const pool = getPool();

    // Public sign-ups always receive the least-privileged ATTENDEE role.
    const result = await pool.query<{
      id: string;
      name: string;
      email: string;
      phone: string | null;
      college_id: string | null;
      role: "ATTENDEE" | "ORGANIZER";
    }>(
      `
      INSERT INTO users (name, email, phone, college_id, password_hash, role)
      VALUES ($1, $2, $3, $4, $5, 'ATTENDEE')
      RETURNING id, name, email, phone, college_id, role
      `,
      [name, email, phone || null, collegeId || null, passwordHash]
    );

    const user = result.rows[0];
    const token = await signSessionToken(user);

    const response = NextResponse.json(
      {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          collegeId: user.college_id,
          role: user.role,
        },
      },
      { status: 201 }
    );
    attachSessionCookie(response, token);
    return response;
  } catch (err) {
    if (isPgErrorCode(err, "23505")) {
      return NextResponse.json(
        { error: "An account with this email already exists." },
        { status: 409 }
      );
    }
    console.error("Register error:", err);
    return NextResponse.json(
      { error: "Failed to create account. Please try again." },
      { status: 500 }
    );
  }
}
