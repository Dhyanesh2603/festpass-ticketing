import type { Metadata } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import { AuthProvider } from "@/components/AuthProvider";
import { Navbar } from "@/components/Navbar";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-plus-jakarta",
  weight: ["400", "500", "600", "700", "800"],
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "FestPass — AURA '26 Headline Event Ticketing",
  description:
    "Concurrency-safe college fest ticketing with 5-minute seat holds, Razorpay Test Mode checkout, signed QR tickets, and real-time organizer check-in.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${jetbrainsMono.variable}`}
    >
      <body className="antialiased selection:bg-indigo-500/40 selection:text-white">
        <AuthProvider>
          <Navbar />
          <main className="mx-auto w-full max-w-7xl px-4 pb-20 pt-6 sm:px-6 lg:px-8">
            {children}
          </main>
          <footer className="no-print border-t border-white/10 py-6 text-center text-xs text-slate-400">
            <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 sm:flex-row sm:px-6 lg:px-8">
              <p>
                FestPass · AURA &apos;26 Mainstage Live Night · 100 Seats · ₹199
                Flat Entry
              </p>
              <p className="font-mono text-[11px] text-slate-500">
                PostgreSQL row-level locking · HMAC-SHA256 QR passes ·
                Idempotent webhooks
              </p>
            </div>
          </footer>
        </AuthProvider>
      </body>
    </html>
  );
}
