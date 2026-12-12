import { describe, expect, it } from "vitest";
import { detectDelimiter, isGuestRow, parseCsv, parsePeopleCsv } from "./people-csv";

describe("parseCsv", () => {
  it("handles quotes, escaped quotes, CRLF and a BOM", () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n', ",")).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
    ]);
  });
  it("detects ; from Portuguese Excel", () => {
    expect(detectDelimiter("Nome;Apelido;Email\nA;B;c@d.pt")).toBe(";");
    expect(detectDelimiter("first,last\n")).toBe(",");
  });
});

describe("parsePeopleCsv", () => {
  it("reads Portuguese headers, ; columns and several values per cell", () => {
    const csv = [
      "Nome;Apelido;Nome mostrado;Emails;Telemóvel;Alcunhas",
      "João;Silva;Joca;JOAO@x.pt, joao2@y.pt;+351 911 111 111;Jo|Joãozinho",
      "Ana;Costa;;;;",
    ].join("\n");
    const { rows, problems, unknownColumns } = parsePeopleCsv(csv);
    expect(unknownColumns).toEqual([]);
    expect(problems).toEqual([]);
    expect(rows[0]).toEqual({
      first_name: "João",
      last_name: "Silva",
      display_name: "Joca",
      emails: ["joao@x.pt", "joao2@y.pt"],
      phones: ["+351 911 111 111"],
      nicknames: ["Jo", "Joãozinho"],
    });
    expect(rows[1]).toMatchObject({ first_name: "Ana", last_name: "Costa", emails: [] });
  });

  it("splits a full-name column and reports problems with line numbers", () => {
    const csv = "name,email,notes\nMaria Joana Santos,maria@x.pt,hi\nPedro,bad-email,\n,x@y.pt,\n";
    const { rows, problems, unknownColumns } = parsePeopleCsv(csv);
    expect(rows[0]).toMatchObject({ first_name: "Maria", last_name: "Joana Santos" });
    // Pedro (no surname) becomes a guest; a row with no name and no nickname is a problem.
    expect(isGuestRow(rows[1])).toBe(true);
    expect(isGuestRow(rows[0])).toBe(false);
    expect(problems).toEqual([
      { line: 3, problem: "email", value: "bad-email" },
      { line: 4, problem: "name" },
    ]);
    expect(unknownColumns).toEqual(["notes"]);
  });
});
