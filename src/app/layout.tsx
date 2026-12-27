import type { Metadata } from "next";
import {
  JetBrains_Mono,
  Plus_Jakarta_Sans,
  Space_Grotesk,
} from "next/font/google";
import { AuthProvider } from "@/components/AuthProvider";
import { Navbar } from "@/components/Navbar";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  weight: ["500", "600", "700"],
});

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
      className={`${spaceGrotesk.variable} ${plusJakarta.variable} ${jetbrainsMono.variable}`}
    >
      <body className="flex min-h-screen flex-col antialiased selection:bg-[#E04F2E]/20 selection:text-[#161412]">
        <AuthProvider>
          <Navbar />
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-20 pt-8 sm:px-6 lg:px-8">
            {children}
          </main>
          <footer className="no-print border-t border-[#E6E1D8] bg-[#FFFFFF] py-6 text-xs text-[#5C574F]">
            <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 sm:flex-row sm:px-6 lg:px-8">
              <p className="font-medium text-[#161412]">
                FestPass · AURA &apos;26 Mainstage Live Night{" "}
                <span className="font-normal text-[#8C857B]">
                  — 100 Seats · ₹199 Flat Entry
                </span>
              </p>
              <p className="font-mono text-[11px] text-[#8C857B]">
                Row-locked seat holds · HMAC-SHA256 QR passes · Idempotent webhooks
              </p>
            </div>
          </footer>
        </AuthProvider>
      </body>
    </html>
  );
}
