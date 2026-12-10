import Link from "next/link";
import { getMessages } from "@/i18n/server";
import { fmt } from "@/i18n/messages";
import { getCurrentUser } from "@/lib/auth";

export default async function Home() {
  const [m, user] = await Promise.all([getMessages(), getCurrentUser()]);

  if (!user) {
    return (
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-4 px-4 py-16 text-center">
        <p className="text-5xl">🎟️</p>
        <h1 className="text-3xl font-bold">{m.home.guestTitle}</h1>
        <p className="text-muted">{m.home.guestText}</p>
        <Link href="/login" className="rounded-md bg-accent px-5 py-2 font-medium text-accent-foreground">
          {m.nav.login}
        </Link>
      </main>
    );
  }

  if (!user.profile) {
    return (
      <main className="mx-auto w-full max-w-xl space-y-3 px-4 py-10">
        <div className="space-y-2 rounded-lg border border-border bg-card p-5">
          <h1 className="text-lg font-semibold">{m.home.noProfileTitle}</h1>
          <p className="text-sm text-muted">{fmt(m.home.noProfileText, { email: user.email ?? "" })}</p>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-3xl space-y-4 px-4 py-8">
      <h1 className="text-2xl font-bold">{fmt(m.home.welcome, { name: user.profile.firstName })}</h1>
      <p className="text-muted">{m.home.sessionsSoon}</p>
    </main>
  );
}
