/** Reading a people list exported from Excel/Sheets as CSV.
 *
 *  Columns (any order, Portuguese or English names, case and accents ignored):
 *    first name · last name (or a single "full name" column) · display name · emails · phones ·
 *    nicknames
 *  Several values in one cell are separated by "|" (or by "," / ";" when that is not the
 *  column separator). Portuguese Excel uses ";" between columns; that is detected. */

export interface PersonRow {
  first_name: string;
  last_name: string;
  /** The one name other people see (optional; else first + last name). */
  display_name: string;
  emails: string[];
  phones: string[];
  nicknames: string[];
}

export interface ParsedPeople {
  rows: PersonRow[];
  /** 1-based line numbers (as in the spreadsheet) with what is wrong. */
  problems: { line: number; problem: "name" | "email"; value?: string }[];
  unknownColumns: string[];
}

type Field = keyof PersonRow | "full_name";

const ALIASES: Record<Field, string[]> = {
  first_name: ["first_name", "first name", "first", "firstname", "nome", "primeiro nome", "primeiro_nome", "name_first"],
  last_name: ["last_name", "last name", "last", "lastname", "surname", "apelido", "ultimo nome", "sobrenome", "apelidos"],
  full_name: ["full_name", "full name", "name", "nome completo", "nome_completo"],
  display_name: ["display_name", "display name", "shown name", "nome mostrado", "nome a mostrar", "nome de apresentacao", "nome visivel"],
  emails: ["email", "emails", "e-mail", "e-mails", "mail"],
  phones: ["phone", "phones", "telefone", "telefones", "telemovel", "telemoveis", "tlm", "numero", "contacto"],
  nicknames: ["nickname", "nicknames", "alcunha", "alcunhas", "alternative names", "outros nomes", "nomes alternativos"],
};

export const normalize = (s: string) =>
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Split CSV text into rows of cells (handles quotes, "" escapes, CRLF and a BOM). */
export function parseCsv(text: string, delimiter?: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const delim = delimiter ?? detectDelimiter(src);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

export function detectDelimiter(text: string): string {
  const header = text.split(/\r?\n/, 1)[0] ?? "";
  const counts = [";", ",", "\t"].map((d) => [d, header.split(d).length - 1] as const);
  return counts.sort((a, b) => b[1] - a[1])[0][1] > 0 ? counts[0][0] : ",";
}

function fieldOf(header: string): Field | null {
  const h = normalize(header).replace(/[_-]/g, " ");
  for (const [field, names] of Object.entries(ALIASES) as [Field, string[]][]) {
    if (names.some((n) => n.replace(/[_-]/g, " ") === h)) return field;
  }
  return null;
}

/** Turn CSV text into people rows plus a list of problems to show before importing. */
export function parsePeopleCsv(text: string): ParsedPeople {
  const delim = detectDelimiter(text.replace(/^﻿/, ""));
  const table = parseCsv(text, delim);
  const [header = [], ...body] = table;
  const fields = header.map(fieldOf);
  const unknownColumns = header.filter((h, i) => !fields[i] && h.trim() !== "");
  const multi = new RegExp(`[|${delim === "," ? ";" : ","}]`);
  const split = (v: string) => v.split(multi).map((x) => x.trim()).filter(Boolean);

  const rows: PersonRow[] = [];
  const problems: ParsedPeople["problems"] = [];
  body.forEach((cells, i) => {
    const line = i + 2; // header is line 1
    const row: PersonRow = { first_name: "", last_name: "", display_name: "", emails: [], phones: [], nicknames: [] };
    fields.forEach((f, j) => {
      const v = (cells[j] ?? "").trim();
      if (!f || !v) return;
      if (f === "full_name") {
        const [first, ...rest] = v.split(/\s+/);
        row.first_name ||= first;
        row.last_name ||= rest.join(" ");
      } else if (f === "first_name" || f === "last_name" || f === "display_name") row[f] = v.replace(/\s+/g, " ");
      else row[f].push(...split(v));
    });
    row.emails = row.emails.map((e) => e.toLowerCase());
    // Without first AND last name the person becomes a guest; with nothing at all it's a problem.
    if (!row.first_name && !row.last_name && !row.display_name && row.nicknames.length === 0) problems.push({ line, problem: "name" });
    for (const e of row.emails) if (!EMAIL_RE.test(e)) problems.push({ line, problem: "email", value: e });
    rows.push(row);
  });
  return { rows, problems, unknownColumns };
}

/** A row without first and last name is added as a guest (no emails or phones kept). */
export const isGuestRow = (r: PersonRow) => !r.first_name || !r.last_name;
