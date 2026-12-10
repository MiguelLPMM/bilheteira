/** UI text. Portuguese is the default; every key must exist in both languages. */

const pt = {
  app: {
    name: "Bilheteira",
    tagline: "Bilhetes de cinema partilhados com o teu grupo",
  },
  nav: {
    home: "Início",
    profile: "Perfil",
    login: "Entrar",
    logout: "Sair",
    language: "Idioma",
    themeDark: "Modo escuro",
    themeLight: "Modo claro",
  },
  home: {
    welcome: "Olá, {name}!",
    sessionsSoon: "As tuas sessões vão aparecer aqui.",
    guestTitle: "Bilhetes de cinema, sem confusões",
    guestText: "Vê os teus lugares, abre o teu bilhete à porta da sala e partilha-o com quem vai contigo.",
    noProfileTitle: "Conta sem pessoa associada",
    noProfileText:
      "Entraste como {email}, mas este email não pertence a nenhuma pessoa registada. Pede a quem organiza para te adicionar, ou entra com outro email.",
  },
  login: {
    title: "Entrar",
    google: "Continuar com Google",
    or: "ou",
    email: "Email",
    emailPlaceholder: "nome@exemplo.com",
    sendCode: "Enviar código",
    codeSent: "Enviámos um código de 6 dígitos para {email}.",
    code: "Código",
    verify: "Entrar",
    resend: "Reenviar código",
    changeEmail: "Usar outro email",
    usePassword: "Entrar com palavra-passe",
    useCode: "Entrar com código por email",
    password: "Palavra-passe",
    signIn: "Entrar",
    errorGeneric: "Algo correu mal. Tenta outra vez.",
    errorCode: "Código inválido ou expirado.",
    errorPassword: "Email ou palavra-passe incorretos.",
    errorRateLimit: "Demasiados pedidos. Espera um minuto e tenta outra vez.",
  },
  profile: {
    title: "O meu perfil",
    name: "Nome",
    nameLocked: "Para mudar o nome, fala com um administrador.",
    emails: "Emails",
    emailsHelp: "Podes entrar com qualquer um destes emails.",
    verified: "confirmado",
    notVerified: "ainda não usado",
    addEmail: "Adicionar email",
    addEmailHelp: "Enviamos um código para o novo email para confirmar que é teu.",
    emailTaken: "Este email já pertence a alguém.",
    emailAdded: "Email adicionado.",
    phones: "Telefones",
    phonesHelp: "Só para contacto — não serve para entrar.",
    addPhone: "Adicionar telefone",
    phonePlaceholder: "+351 912 345 678",
    nicknames: "Alcunhas",
    nicknamesHelp: "Ajudam a reconhecer-te nas listas de cada sessão.",
    addNickname: "Adicionar alcunha",
    groupOnly: "só em {group}",
    add: "Adicionar",
    cancel: "Cancelar",
    confirm: "Confirmar",
    none: "Nenhum",
    removalSoon: "Para remover algo, pede a um administrador (em breve aqui).",
    password: "Palavra-passe",
    passwordHelp: "Opcional. Permite entrar sem código, com o email desta sessão ({email}).",
    newPassword: "Nova palavra-passe",
    setPassword: "Guardar palavra-passe",
    passwordSaved: "Palavra-passe guardada.",
    passwordTooShort: "Pelo menos 8 caracteres.",
    admin: "Administrador do site",
  },
  legal: {
    privacy: "Privacidade",
    terms: "Termos",
  },
};

export type Messages = typeof pt;

const en: Messages = {
  app: {
    name: "Bilheteira",
    tagline: "Cinema tickets shared with your group",
  },
  nav: {
    home: "Home",
    profile: "Profile",
    login: "Log in",
    logout: "Log out",
    language: "Language",
    themeDark: "Dark mode",
    themeLight: "Light mode",
  },
  home: {
    welcome: "Hi, {name}!",
    sessionsSoon: "Your sessions will show up here.",
    guestTitle: "Cinema tickets, no mess",
    guestText: "See your seats, open your ticket at the door and share it with whoever is going with you.",
    noProfileTitle: "Account not linked to a person",
    noProfileText:
      "You logged in as {email}, but that email doesn't belong to anyone registered. Ask the organiser to add you, or log in with another email.",
  },
  login: {
    title: "Log in",
    google: "Continue with Google",
    or: "or",
    email: "Email",
    emailPlaceholder: "name@example.com",
    sendCode: "Send code",
    codeSent: "We sent a 6-digit code to {email}.",
    code: "Code",
    verify: "Log in",
    resend: "Resend code",
    changeEmail: "Use another email",
    usePassword: "Log in with password",
    useCode: "Log in with an email code",
    password: "Password",
    signIn: "Log in",
    errorGeneric: "Something went wrong. Try again.",
    errorCode: "Invalid or expired code.",
    errorPassword: "Wrong email or password.",
    errorRateLimit: "Too many requests. Wait a minute and try again.",
  },
  profile: {
    title: "My profile",
    name: "Name",
    nameLocked: "To change your name, ask an administrator.",
    emails: "Emails",
    emailsHelp: "You can log in with any of these emails.",
    verified: "confirmed",
    notVerified: "not used yet",
    addEmail: "Add email",
    addEmailHelp: "We send a code to the new email to confirm it's yours.",
    emailTaken: "This email already belongs to someone.",
    emailAdded: "Email added.",
    phones: "Phones",
    phonesHelp: "For contact only — not used to log in.",
    addPhone: "Add phone",
    phonePlaceholder: "+351 912 345 678",
    nicknames: "Nicknames",
    nicknamesHelp: "They help recognise you in each session's list.",
    addNickname: "Add nickname",
    groupOnly: "only in {group}",
    add: "Add",
    cancel: "Cancel",
    confirm: "Confirm",
    none: "None",
    removalSoon: "To remove something, ask an administrator (coming here soon).",
    password: "Password",
    passwordHelp: "Optional. Lets you log in without a code, with this session's email ({email}).",
    newPassword: "New password",
    setPassword: "Save password",
    passwordSaved: "Password saved.",
    passwordTooShort: "At least 8 characters.",
    admin: "Site administrator",
  },
  legal: {
    privacy: "Privacy",
    terms: "Terms",
  },
};

export const LOCALES = ["pt", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "pt";
export const LOCALE_COOKIE = "locale";
export const THEME_COOKIE = "theme";

export const messages: Record<Locale, Messages> = { pt, en };

export function isLocale(v: unknown): v is Locale {
  return LOCALES.includes(v as Locale);
}

/** Replace {placeholders} in a message. */
export function fmt(text: string, vars: Record<string, string | number>): string {
  return text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}
