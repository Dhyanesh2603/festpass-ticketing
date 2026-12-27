"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, UserPlus } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import type { SessionUser } from "@/lib/types";

export default function RegisterPage() {
  const router = useRouter();
  const { setUser } = useAuth();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [collegeId, setCollegeId] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, phone, collegeId, password }),
      });
      const data = (await res.json()) as {
        user?: SessionUser;
        error?: string;
      };
      if (!res.ok || !data.user) {
        setError(data.error || "Registration failed.");
        return;
      }
      setUser(data.user);
      router.push("/");
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-md py-6">
      <div className="editorial-card rounded-2xl p-7 sm:p-8">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#161412]">
            <UserPlus className="h-5 w-5 text-white" />
          </div>
          <h1 className="font-display text-2xl font-bold text-[#161412]">
            Create account
          </h1>
          <p className="mt-1 text-sm text-[#5C574F]">
            Register as an attendee to book up to 4 seats for AURA &apos;26.
          </p>
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-3 text-xs font-medium text-[#BE123C]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#161412]">
              Full Name
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Riya Verma"
              className="w-full rounded-xl border border-[#DDD6CA] bg-white px-3.5 py-2.5 text-sm text-[#161412] placeholder-[#A8A095] outline-none transition focus:border-[#161412]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#161412]">
              College Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="riya@college.edu"
              className="w-full rounded-xl border border-[#DDD6CA] bg-white px-3.5 py-2.5 text-sm text-[#161412] placeholder-[#A8A095] outline-none transition focus:border-[#161412]"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#161412]">
                Phone
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
                className="w-full rounded-xl border border-[#DDD6CA] bg-white px-3.5 py-2.5 text-sm text-[#161412] placeholder-[#A8A095] outline-none transition focus:border-[#161412]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-[#161412]">
                Roll / ID No.
              </label>
              <input
                type="text"
                value={collegeId}
                onChange={(e) => setCollegeId(e.target.value)}
                placeholder="25BCE1234"
                className="w-full rounded-xl border border-[#DDD6CA] bg-white px-3.5 py-2.5 text-sm text-[#161412] placeholder-[#A8A095] outline-none transition focus:border-[#161412]"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#161412]">
              Password
            </label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              className="w-full rounded-xl border border-[#DDD6CA] bg-white px-3.5 py-2.5 text-sm text-[#161412] placeholder-[#A8A095] outline-none transition focus:border-[#161412]"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="mt-2 w-full rounded-xl bg-[#E04F2E] py-2.5 text-sm font-bold text-white transition hover:bg-[#C73E1F] disabled:opacity-50"
          >
            {loading ? "Creating account..." : "Create Account"}
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-[#5C574F]">
          Already registered?{" "}
          <Link
            href="/auth/login"
            className="font-semibold text-[#E04F2E] hover:underline"
          >
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
