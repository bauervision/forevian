// src/components/ProtectedRoute.tsx
"use client";
import React from "react";
import { useRouter, usePathname } from "next/navigation";
import { useAuth } from "@/app/providers/AuthProvider";

export default function ProtectedRoute({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, loading } = useAuth();

  React.useEffect(() => {
    if (loading || user) return;
    const next = encodeURIComponent(pathname || "/dashboard");
    router.replace(`/login?next=${next}`);
  }, [loading, user, router, pathname]);

  if (loading || !user) {
    return (
      <div className="min-h-[50vh] grid place-items-center text-slate-400">
        Loading…
      </div>
    );
  }

  return <>{children}</>;
}
