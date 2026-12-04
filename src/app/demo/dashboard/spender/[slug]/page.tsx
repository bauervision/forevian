import ClientOnly from "./ClientOnly";

export default async function DemoSpenderPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <ClientOnly slug={slug} />;
}
