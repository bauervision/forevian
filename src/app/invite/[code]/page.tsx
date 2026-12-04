import ClientInviteAccept from "./ClientInviteAccept";

export default async function InvitePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  return <ClientInviteAccept code={code} />;
}
