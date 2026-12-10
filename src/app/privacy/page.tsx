export const metadata = { title: "Política de Privacidade · Bilheteira" };

export default function PrivacyPage() {
  const contact = process.env.NEXT_PUBLIC_CONTACT_EMAIL;
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6 leading-relaxed">
      <h1 className="text-2xl font-bold">Política de Privacidade</h1>
      <p>
        A Bilheteira é uma aplicação privada para partilhar bilhetes de cinema entre grupos de
        amigos e família. Não é um serviço comercial e não vende nem partilha dados com terceiros.
      </p>
      <h2 className="text-lg font-semibold">Dados guardados</h2>
      <ul className="list-disc space-y-1 pl-6">
        <li>Nome, apelido e alcunhas, para te reconhecer nas listas de cada sessão.</li>
        <li>Emails, para iniciar sessão (código por email ou conta Google).</li>
        <li>Números de telefone, apenas para contacto entre organizadores e participantes.</li>
        <li>Os grupos e sessões a que pertences e o lugar que te foi atribuído.</li>
        <li>Registo de acessos aos bilhetes (quem viu, descarregou ou partilhou e quando).</li>
      </ul>
      <h2 className="text-lg font-semibold">Login com Google</h2>
      <p>
        Ao entrar com Google recebemos apenas o teu nome, email e foto de perfil, usados só para te
        identificar na aplicação.
      </p>
      <h2 className="text-lg font-semibold">Bilhetes</h2>
      <p>
        Os ficheiros dos bilhetes só são visíveis a quem tem permissão na sessão e são apagados
        automaticamente uma semana depois da data da sessão. O histórico das sessões (filme, data,
        quem foi) mantém-se.
      </p>
      <h2 className="text-lg font-semibold">Onde ficam os dados</h2>
      <p>Base de dados e ficheiros na Supabase (União Europeia); aplicação alojada na Vercel.</p>
      <h2 className="text-lg font-semibold">Os teus direitos</h2>
      <p>
        Podes pedir para ver, corrigir ou apagar os teus dados a qualquer momento
        {contact ? (
          <>
            {" "}através de <a className="underline" href={`mailto:${contact}`}>{contact}</a>
          </>
        ) : null}
        .
      </p>
    </main>
  );
}
