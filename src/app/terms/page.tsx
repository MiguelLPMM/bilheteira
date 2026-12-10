export const metadata = { title: "Termos de Utilização · Bilheteira" };

export default function TermsPage() {
  const contact = process.env.NEXT_PUBLIC_CONTACT_EMAIL;
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-6 leading-relaxed">
      <h1 className="text-2xl font-bold">Termos de Utilização</h1>
      <p>
        A Bilheteira é uma aplicação privada e gratuita para organizar idas ao cinema entre amigos
        e família. O acesso é dado pelos administradores de cada grupo.
      </p>
      <ul className="list-disc space-y-1 pl-6">
        <li>Os bilhetes pertencem a quem os comprou; usa apenas os que te foram atribuídos ou partilhados.</li>
        <li>Não partilhes bilhetes de outras pessoas sem a autorização delas.</li>
        <li>A aplicação é fornecida tal como está, sem garantias. Guarda sempre o email original da compra.</li>
        <li>Os administradores podem remover o acesso a quem usar a aplicação de forma abusiva.</li>
      </ul>
      {contact && (
        <p>
          Contacto: <a className="underline" href={`mailto:${contact}`}>{contact}</a>
        </p>
      )}
    </main>
  );
}
