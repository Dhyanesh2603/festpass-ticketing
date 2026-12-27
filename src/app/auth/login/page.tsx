"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, LogIn, ShieldCheck, Ticket } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import type { SessionUser } from "@/lib/types";

function LoginFormInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next");
  const { setUser } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitLogin(loginEmail: string, loginPassword: string) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      const data = (await res.json()) as {
        user?: SessionUser;
        error?: string;
      };
      if (!res.ok || !data.user) {
        setError(data.error || "Sign in failed.");
        return;
      }
      setUser(data.user);
      if (nextPath && nextPath.startsWith("/")) {
        router.push(nextPath);
      } else if (data.user.role === "ORGANIZER") {
        router.push("/organizer");
      } else {
        router.push("/");
      }
      router.refresh();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-md py-8">
      <div className="editorial-card rounded-2xl p-7 sm:p-8">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#E04F2E]">
            <LogIn className="h-5 w-5 text-white" />
          </div>
          <h1 className="font-display text-2xl font-bold text-[#161412]">
            Sign in to FestPass
          </h1>
          <p className="mt-1 text-sm text-[#5C574F]">
            Reserve seats, view QR passes, or manage venue check-ins.
          </p>
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-[#FECDD3] bg-[#FFF1F2] p-3 text-xs font-medium text-[#BE123C]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitLogin(email, password);
          }}
          className="space-y-4"
        >
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#161412]">
              Email Address
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@college.edu"
              className="w-full rounded-xl border border-[#DDD6CA] bg-white px-3.5 py-2.5 text-sm text-[#161412] placeholder-[#A8A095] outline-none transition focus:border-[#161412]"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-[#161412]">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-xl border border-[#DDD6CA] bg-white px-3.5 py-2.5 text-sm text-[#161412] placeholder-[#A8A095] outline-none transition focus:border-[#161412]"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-[#E04F2E] py-2.5 text-sm font-bold text-white transition hover:bg-[#C73E1F] disabled:opacity-50"
          >
            {loading ? "Signing in..." : "Sign In"}
          </button>
        </form>

        {/* Demo quick logins */}
        <div className="mt-6 border-t border-[#E6E1D8] pt-5">
          <p className="mb-3 text-center font-mono text-[11px] font-semibold uppercase tracking-wider text-[#8C857B]">
            One-Click Demo Accounts
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                void submitLogin("attendee@festpass.edu", "Attendee@123")
              }
              className="flex flex-col items-center gap-1 rounded-xl border border-[#E6E1D8] bg-[#FAF8F5] p-3 text-xs font-semibold text-[#161412] transition hover:border-[#161412] hover:bg-[#F3EFE8]"
            >
              <Ticket className="h-4 w-4 text-[#E04F2E]" />
              Demo Attendee
              <span className="font-mono text-[10px] font-normal text-[#8C857B]">
                attendee@...
              </span>
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                void submitLogin("organizer@festpass.edu", "Organizer@123")
              }
              className="flex flex-col items-center gap-1 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs font-semibold text-[#92400E] transition hover:border-[#D97706] hover:bg-[#FEF3C7]"
            >
              <ShieldCheck className="h-4 w-4 text-[#B45309]" />
              Demo Organizer
              <span className="font-mono text-[10px] font-normal text-[#B45309]/80">
                organizer@...
              </span>
            </button>
          </div>
        </div>

        <p className="mt-6 text-center text-xs text-[#5C574F]">
          Don&apos;t have an account?{" "}
          <Link
            href="/auth/register"
            className="font-semibold text-[#E04F2E] hover:underline"
          >
            Create an attendee account
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto my-12 h-96 max-w-md animate-pulse rounded-2xl border border-[#E6E1D8] bg-[#F3EFE8]" />
      }
    >
      <LoginFormInner />
    </Suspense>
  );
}
