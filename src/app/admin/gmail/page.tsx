import Link from "next/link";
import { Page, cls } from "@/components/ui";
import { getMessages } from "@/i18n/server";
import { requireSiteAdmin } from "@/lib/admin";
import { createClient } from "@/lib/supabase/server";
import { GmailImport } from "./gmail-import";

export default async function GmailImportPage() {
  await requireSiteAdmin("/admin/gmail");
  const m = await getMessages();
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_session_groups");
  const groups = (data ?? []).map((g) => ({ id: g.id, name: g.name }));
  const clientId = process.env.NEXT_PUBLIC_GMAIL_CLIENT_ID;

  return (
    <Page title={m.gmail.title} back={<Link href="/admin" className="text-sm text-muted hover:underline">← {m.admin.title}</Link>}>
      <p className={cls.muted}>{m.gmail.help}</p>
      {clientId ? <GmailImport clientId={clientId} groups={groups} /> : <p className="text-sm text-red-600 dark:text-red-400">{m.gmail.noClient}</p>}
    </Page>
  );
}
