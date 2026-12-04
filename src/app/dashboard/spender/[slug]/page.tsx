// app/dashboard/spender/[slug]/page.tsx
import { Suspense } from "react";
import ClientSpenderPage from "./ClientSpenderPage";

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl p-6 text-sm text-slate-400">
          Loading spender…
        </div>
      }
    >
      <ClientSpenderPage slug={slug} isDemo={false} />
    </Suspense>
  );
}
