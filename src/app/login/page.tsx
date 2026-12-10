import { redirect } from "next/navigation";
import { getMessages } from "@/i18n/server";
import { getCurrentUser } from "@/lib/auth";
import { safeNext } from "@/lib/safe-next";
import { LoginForm } from "./login-form";

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const params = await searchParams;
  const next = safeNext(typeof params.next === "string" ? params.next : null);
  if (await getCurrentUser()) redirect(next);
  const m = await getMessages();
  return (
    <main className="mx-auto w-full max-w-sm space-y-6 px-4 py-10">
      <h1 className="text-2xl font-bold">{m.login.title}</h1>
      <LoginForm next={next} oauthError={params.error === "oauth"} />
    </main>
  );
}
