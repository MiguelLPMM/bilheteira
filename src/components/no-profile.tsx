import { logout } from "@/app/auth/actions";
import { fmt } from "@/i18n/messages";
import { getMessages } from "@/i18n/server";
import type { CurrentUser } from "@/lib/auth";

/** Logged in, but this login opens no profile: never linked, or its email was removed. */
export async function NoProfile({ user }: { user: CurrentUser }) {
  const m = await getMessages();
  const email = user.email ?? "";
  return (
    <div className="space-y-2 rounded-lg border border-border bg-card p-5">
      <h1 className="text-lg font-semibold">{user.emailRemoved ? m.home.emailRemovedTitle : m.home.noProfileTitle}</h1>
      <p className="text-sm text-muted">{fmt(user.emailRemoved ? m.home.emailRemovedText : m.home.noProfileText, { email })}</p>
      {user.emailRemoved && (
        <form action={logout}>
          <button className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-accent-foreground">{m.nav.logout}</button>
        </form>
      )}
    </div>
  );
}
