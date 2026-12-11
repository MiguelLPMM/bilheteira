/** Default "buy more tickets" page when a session has no exact NOS link. */
export const NOS_FILMS_URL = "https://www.cinemas.nos.pt/filmes";

/** An https link on a NOS domain (cinemas.nos.pt or a subdomain). */
export function isNosUrl(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && (u.hostname === "cinemas.nos.pt" || u.hostname.endsWith(".cinemas.nos.pt"));
  } catch {
    return false;
  }
}
