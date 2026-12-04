import type { NextConfig } from "next";

// Firebase App Hosting injects FIREBASE_WEBAPP_CONFIG at build time.
// Bridge its public client fields into NEXT_PUBLIC_FIREBASE_* when not already set
// so browser bundles initialize Firebase cleanly without duplicating public config.
function resolvePublicFirebaseEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  const raw = process.env.FIREBASE_WEBAPP_CONFIG;
  if (!raw) return out;
  try {
    const parsed = JSON.parse(raw) as Partial<{
      apiKey: string;
      authDomain: string;
      projectId: string;
      storageBucket: string;
      messagingSenderId: string;
      appId: string;
    }>;
    const map: Array<[string, string | undefined]> = [
      ["NEXT_PUBLIC_FIREBASE_API_KEY", parsed.apiKey],
      ["NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", parsed.authDomain],
      ["NEXT_PUBLIC_FIREBASE_PROJECT_ID", parsed.projectId],
      ["NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET", parsed.storageBucket],
      ["NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID", parsed.messagingSenderId],
      ["NEXT_PUBLIC_FIREBASE_APP_ID", parsed.appId],
    ];
    for (const [key, val] of map) {
      if (!process.env[key] && val) {
        out[key] = val;
      }
    }
  } catch {
    // ignore malformed JSON
  }
  return out;
}

const nextConfig: NextConfig = {
  // Server-rendered Next.js deployment on Firebase App Hosting
  serverExternalPackages: ["pdf-parse"],
  env: resolvePublicFirebaseEnv(),
};

export default nextConfig;
