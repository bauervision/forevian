// src/components/ProtectedRoute.tsx
"use client";
import React from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/app/providers/AuthProvider";
import { useDemoMode } from "@/app/demo/providers/DemoModeContext";

export default function ProtectedRoute({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { isDemo } = useDemoMode?.() ?? { isDemo: false };
  const bypassAuth = isDemo || (pathname?.startsWith("/demo") ?? false);

  const { user, loading } = useAuth();

  React.useEffect(() => {
    if (bypassAuth || loading || user) return;
    const next = encodeURIComponent(pathname || "/dashboard");
    router.replace(`/login?next=${next}`);
  }, [bypassAuth, loading, user, router, pathname]);

  if (bypassAuth) {
    return <>{children}</>;
  }

  if (loading || !user) {
    return (
      <div className="min-h-[50vh] grid place-items-center text-slate-400">
        Loading…
      </div>
    );
  }

  return <>{children}</>;
}
