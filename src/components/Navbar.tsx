"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  LogOut,
  QrCode,
  ShieldCheck,
  Ticket,
  User,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, logout } = useAuth();

  const navLinkClass = (href: string, exact = false) => {
    const active = exact ? pathname === href : pathname.startsWith(href);
    return `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
      active
        ? "bg-indigo-500/20 text-indigo-200 ring-1 ring-indigo-400/30"
        : "text-slate-300 hover:bg-white/5 hover:text-white"
    }`;
  };

  async function handleLogout() {
    await logout();
    router.push("/");
    router.refresh();
  }

  return (
    <header className="no-print sticky top-0 z-40 border-b border-white/10 bg-[#07090f]/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-6">
          <Link href="/" className="group flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 shadow-lg shadow-indigo-500/25">
              <Ticket className="h-5 w-5 text-white" />
            </div>
            <div className="flex flex-col leading-none">
              <span className="text-base font-bold tracking-tight text-white">
                Fest<span className="text-indigo-400">Pass</span>
              </span>
              <span className="font-mono text-[10px] uppercase tracking-widest text-slate-400">
                AURA &apos;26
              </span>
            </div>
          </Link>

          <nav className="hidden items-center gap-1 md:flex">
            <Link href="/" className={navLinkClass("/", true)}>
              Event &amp; Seats
            </Link>
            {user && (
              <Link href="/tickets" className={navLinkClass("/tickets")}>
                <QrCode className="h-4 w-4" />
                My Tickets
              </Link>
            )}
            {user?.role === "ORGANIZER" && (
              <>
                <Link
                  href="/organizer"
                  className={navLinkClass("/organizer", true)}
                >
                  <LayoutDashboard className="h-4 w-4" />
                  Organizer
                </Link>
                <Link
                  href="/organizer/checkin"
                  className={navLinkClass("/organizer/checkin")}
                >
                  <ShieldCheck className="h-4 w-4" />
                  Check-in
                </Link>
              </>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {loading ? (
            <div className="h-8 w-24 animate-pulse rounded-lg bg-white/5" />
          ) : user ? (
            <div className="flex items-center gap-2.5">
              <div className="hidden items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 sm:flex">
                <User className="h-3.5 w-3.5 text-slate-400" />
                <span className="text-xs font-medium text-slate-200">
                  {user.name}
                </span>
                <span
                  className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide ${
                    user.role === "ORGANIZER"
                      ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-400/30"
                      : "bg-indigo-500/20 text-indigo-300 ring-1 ring-indigo-400/30"
                  }`}
                >
                  {user.role}
                </span>
              </div>
              <button
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-rose-500/15 hover:text-rose-200 hover:border-rose-500/30"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/auth/login"
                className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-300 transition hover:bg-white/5 hover:text-white"
              >
                Sign In
              </Link>
              <Link
                href="/auth/register"
                className="rounded-lg bg-gradient-to-r from-indigo-500 to-violet-500 px-3.5 py-1.5 text-sm font-semibold text-white shadow-lg shadow-indigo-500/25 transition hover:brightness-110"
              >
                Register
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Mobile secondary nav */}
      {user && (
        <div className="flex items-center gap-1 overflow-x-auto border-t border-white/5 px-4 py-2 md:hidden">
          <Link href="/" className={navLinkClass("/", true)}>
            Seats
          </Link>
          <Link href="/tickets" className={navLinkClass("/tickets")}>
            Tickets
          </Link>
          {user.role === "ORGANIZER" && (
            <>
              <Link
                href="/organizer"
                className={navLinkClass("/organizer", true)}
              >
                Organizer
              </Link>
              <Link
                href="/organizer/checkin"
                className={navLinkClass("/organizer/checkin")}
              >
                Check-in
              </Link>
            </>
          )}
        </div>
      )}
    </header>
  );
}
