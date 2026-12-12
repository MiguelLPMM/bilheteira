import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getLocale } from "@/i18n/server";

const TEXT = {
  pt: {
    title: "Política de Privacidade",
    intro:
      "A Bilheteira é uma aplicação privada para partilhar bilhetes de cinema entre grupos de amigos e família. Não é um serviço comercial e não vende nem partilha dados com terceiros.",
    storedTitle: "Dados guardados",
    stored: [
      "Nome, apelido e alcunhas, para te reconhecer nas listas de cada sessão.",
      "Emails, para iniciar sessão (código por email ou conta Google).",
      "Números de telefone, apenas para contacto entre organizadores e participantes.",
      "Os grupos e sessões a que pertences e o lugar que te foi atribuído.",
      "Registo de acessos aos bilhetes (quem viu, descarregou ou partilhou e quando).",
      "As tuas preferências: idioma e antecedência do aviso antes das sessões.",
    ],
    googleTitle: "Login com Google",
    google: "Ao entrar com Google recebemos apenas o teu nome, email e foto de perfil, usados só para te identificar na aplicação.",
    ticketsTitle: "Bilhetes",
    tickets:
      "Os ficheiros dos bilhetes só são visíveis a quem tem permissão na sessão e são apagados automaticamente uma semana depois da data da sessão. O histórico das sessões (filme, data, quem foi) mantém-se.",
    extrasTitle: "Notificações, calendário e Gmail",
    extras: [
      "Se ativares as notificações, guardamos o endereço que o teu navegador nos dá para as enviar. Desativar apaga-o.",
      "O link do teu calendário \"Cinema\" é pessoal e secreto; podes gerar um novo a qualquer momento, e o antigo deixa de funcionar.",
      "A importação do Gmail é só para administradores e lê apenas emails de bilhetes da NOS, no próprio navegador e com acesso só de leitura. O acesso do Google não é guardado; só os bilhetes importados ficam na aplicação.",
      "Os cartazes dos filmes vêm do TMDB; só o título do filme é enviado na pesquisa.",
    ],
    whereTitle: "Onde ficam os dados",
    where: "Base de dados e ficheiros na Supabase (União Europeia); aplicação alojada na Vercel (União Europeia).",
    rightsTitle: "Os teus direitos",
    rights: (contact: ReactNode) => <>Podes pedir para ver, corrigir ou apagar os teus dados a qualquer momento{contact ? <> através de {contact}</> : null}.</>,
  },
  en: {
    title: "Privacy Policy",
    intro:
      "Bilheteira is a private app for sharing cinema tickets within groups of friends and family. It isn't a commercial service and doesn't sell or share data with third parties.",
    storedTitle: "What is stored",
    stored: [
      "First name, last name and nicknames, to recognise you on each session's list.",
      "Emails, to log in (email code or Google account).",
      "Phone numbers, only for contact between organisers and attendees.",
      "The groups and sessions you belong to and the seat you were given.",
      "A log of ticket access (who viewed, downloaded or shared, and when).",
      "Your preferences: language and how early you're reminded before sessions.",
    ],
    googleTitle: "Google sign-in",
    google: "When you sign in with Google we only receive your name, email and profile picture, used only to identify you in the app.",
    ticketsTitle: "Tickets",
    tickets:
      "Ticket files are only visible to people with access to the session and are deleted automatically one week after the session. The session history (film, date, who went) is kept.",
    extrasTitle: "Notifications, calendar and Gmail",
    extras: [
      "If you turn on notifications, we keep the address your browser gives us to send them. Turning them off deletes it.",
      "The link to your \"Cinema\" calendar is personal and secret; you can make a new one at any time, and the old one stops working.",
      "The Gmail import is for admins only and reads only NOS ticket emails, in the browser itself and with read-only access. Google's access isn't stored; only the imported tickets stay in the app.",
      "Film posters come from TMDB; only the film title is sent in the search.",
    ],
    whereTitle: "Where the data lives",
    where: "Database and files at Supabase (European Union); app hosted by Vercel (European Union).",
    rightsTitle: "Your rights",
    rights: (contact: ReactNode) => <>You can ask to see, correct or delete your data at any time{contact ? <> at {contact}</> : null}.</>,
  },
};

export async function generateMetadata(): Promise<Metadata> {
  return { title: `${TEXT[await getLocale()].title} · Bilheteira` };
}

export default async function PrivacyPage() {
  const t = TEXT[await getLocale()];
  const contact = process.env.NEXT_PUBLIC_CONTACT_EMAIL;
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6 leading-relaxed">
      <h1 className="text-2xl font-bold">{t.title}</h1>
      <p>{t.intro}</p>
      <h2 className="text-lg font-semibold">{t.storedTitle}</h2>
      <ul className="list-disc space-y-1 pl-6">{t.stored.map((s) => <li key={s}>{s}</li>)}</ul>
      <h2 className="text-lg font-semibold">{t.googleTitle}</h2>
      <p>{t.google}</p>
      <h2 className="text-lg font-semibold">{t.ticketsTitle}</h2>
      <p>{t.tickets}</p>
      <h2 className="text-lg font-semibold">{t.extrasTitle}</h2>
      <ul className="list-disc space-y-1 pl-6">{t.extras.map((s) => <li key={s}>{s}</li>)}</ul>
      <h2 className="text-lg font-semibold">{t.whereTitle}</h2>
      <p>{t.where}</p>
      <h2 className="text-lg font-semibold">{t.rightsTitle}</h2>
      <p>{t.rights(contact ? <a className="underline" href={`mailto:${contact}`}>{contact}</a> : null)}</p>
    </main>
  );
}
