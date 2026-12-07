import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

import Navbar from "@/components/Navbar";
import LocalMigrationBanner from "@/components/LocalMigrationBanner";
import ClientProviders from "./ClientProviders";
import Footer from "@/components/Footer";
import BackToTop from "@/components/BackToTop";
import PwaRegister from "@/components/PwaRegister";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  themeColor: "#0a0a0a",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "Forevian: Finance",
  description:
    "Take control of your household finances with clarity, simplicity, and insight",
  applicationName: "Forevian Finance",
  appleWebApp: {
    capable: true,
    title: "Forevian",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      {
        url: "/icons/apple-touch-icon.png",
        sizes: "180x180",
        type: "image/png",
      },
    ],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        style={{ background: "#0a0a0a", color: "#ededed" }}
        className={`${geistSans.variable} ${geistMono.variable} flex flex-col min-h-screen overflow-x-hidden antialiased pb-[env(safe-area-inset-bottom)]`}
      >
        <PwaRegister />
        <ClientProviders>
          <Navbar />
          <LocalMigrationBanner />

          <main className="flex-grow pt-4">{children}</main>
          <Footer />
          <BackToTop />
        </ClientProviders>
      </body>
    </html>
  );
}
