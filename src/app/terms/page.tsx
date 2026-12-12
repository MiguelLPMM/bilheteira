import type { Metadata } from "next";
import { getLocale } from "@/i18n/server";

const TEXT = {
  pt: {
    title: "Termos de Utilização",
    intro:
      "A Bilheteira é uma aplicação privada e gratuita para organizar idas ao cinema entre amigos e família. O acesso é dado pelos administradores de cada grupo.",
    rules: [
      "Os bilhetes pertencem a quem os comprou; usa apenas os que te foram atribuídos ou partilhados.",
      "Não partilhes bilhetes de outras pessoas sem a autorização delas.",
      "A aplicação é fornecida tal como está, sem garantias. Guarda sempre o email original da compra.",
      "Os administradores podem remover o acesso a quem usar a aplicação de forma abusiva.",
    ],
    contact: "Contacto",
  },
  en: {
    title: "Terms of Use",
    intro:
      "Bilheteira is a private, free app for organising cinema outings among friends and family. Access is given by each group's admins.",
    rules: [
      "Tickets belong to whoever bought them; only use the ones given or shared with you.",
      "Don't share other people's tickets without their permission.",
      "The app is provided as is, without warranties. Always keep the original purchase email.",
      "Admins may remove access from anyone who misuses the app.",
    ],
    contact: "Contact",
  },
};

export async function generateMetadata(): Promise<Metadata> {
  return { title: `${TEXT[await getLocale()].title} · Bilheteira` };
}

export default async function TermsPage() {
  const t = TEXT[await getLocale()];
  const contact = process.env.NEXT_PUBLIC_CONTACT_EMAIL;
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6 leading-relaxed">
      <h1 className="text-2xl font-bold">{t.title}</h1>
      <p>{t.intro}</p>
      <ul className="list-disc space-y-1 pl-6">{t.rules.map((r) => <li key={r}>{r}</li>)}</ul>
      {contact && (
        <p>
          {t.contact}: <a className="underline" href={`mailto:${contact}`}>{contact}</a>
        </p>
      )}
    </main>
  );
}
