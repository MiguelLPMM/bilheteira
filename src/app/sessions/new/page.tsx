import { redirect } from "next/navigation";
import { Page, cls } from "@/components/ui";
import { getMessages } from "@/i18n/server";
import { getCurrentUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { TicketUpload } from "../ticket-upload";

export default async function NewSessionPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/sessions/new");
  const m = await getMessages();
  if (!user.profile) redirect("/");

  const supabase = await createClient();
  const { data } = await supabase.rpc("my_session_groups");
  const groups = (data ?? []).map((g) => ({ id: g.id, name: g.name }));

  return (
    <Page title={m.session.newTitle}>
      {groups.length === 0 && !user.isSiteAdmin ? (
        <p className={cls.muted}>{m.session.noGroupsAllowed}</p>
      ) : (
        <TicketUpload groups={groups} />
      )}
    </Page>
  );
}
