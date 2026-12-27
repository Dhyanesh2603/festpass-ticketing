"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  LogOut,
  QrCode,
  ScanLine,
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
        ? "bg-[#161412] text-white"
        : "text-[#5C574F] hover:bg-[#F3EFE8] hover:text-[#161412]"
    }`;
  };

  async function handleLogout() {
    await logout();
    router.push("/");
    router.refresh();
  }

  return (
    <header className="no-print sticky top-0 z-40 border-b border-[#E6E1D8] bg-[#FFFFFF]/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-7">
          <Link href="/" className="group flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#E04F2E] transition group-hover:bg-[#C73E1F]">
              <Ticket className="h-5 w-5 text-white" />
            </div>
            <div className="flex flex-col leading-none">
              <span className="font-display text-lg font-bold tracking-tight text-[#161412]">
                Fest<span className="text-[#E04F2E]">Pass</span>
              </span>
              <span className="font-mono text-[10px] font-medium uppercase tracking-[0.18em] text-[#8C857B]">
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
                  <ScanLine className="h-4 w-4" />
                  Check-in
                </Link>
              </>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          {loading ? (
            <div className="h-8 w-24 animate-pulse rounded-lg bg-[#F3EFE8]" />
          ) : user ? (
            <div className="flex items-center gap-2">
              <div className="hidden items-center gap-2 rounded-lg border border-[#E6E1D8] bg-[#FAF8F5] px-3 py-1.5 sm:flex">
                <User className="h-3.5 w-3.5 text-[#8C857B]" />
                <span className="text-xs font-semibold text-[#161412]">
                  {user.name}
                </span>
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide ${
                    user.role === "ORGANIZER"
                      ? "border border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]"
                      : "border border-[#DDD6CA] bg-[#F3EFE8] text-[#5C574F]"
                  }`}
                >
                  {user.role}
                </span>
              </div>
              <button
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E6E1D8] bg-white px-3 py-1.5 text-xs font-semibold text-[#5C574F] transition hover:border-[#FECDD3] hover:bg-[#FFF1F2] hover:text-[#BE123C]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/auth/login"
                className="rounded-lg px-3.5 py-2 text-sm font-semibold text-[#5C574F] transition hover:bg-[#F3EFE8] hover:text-[#161412]"
              >
                Sign In
              </Link>
              <Link
                href="/auth/register"
                className="rounded-lg bg-[#E04F2E] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#C73E1F]"
              >
                Register
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Mobile secondary nav */}
      {user && (
        <div className="flex items-center gap-1 overflow-x-auto border-t border-[#E6E1D8] bg-[#FAF8F5] px-4 py-2 md:hidden">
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
