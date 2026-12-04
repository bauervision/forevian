import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Server-rendered Next.js deployment on Firebase App Hosting
  serverExternalPackages: ["pdf-parse"],
};

export default nextConfig;
