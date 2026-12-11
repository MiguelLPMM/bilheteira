import { describe, expect, it } from "vitest";
import { detectDelimiter, parseCsv, parsePeopleCsv } from "./people-csv";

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
      "Nome;Apelido;Emails;Telemóvel;Alcunhas",
      "João;Silva;JOAO@x.pt, joao2@y.pt;+351 911 111 111;Jo|Joãozinho",
      "Ana;Costa;;;",
    ].join("\n");
    const { rows, problems, unknownColumns } = parsePeopleCsv(csv);
    expect(unknownColumns).toEqual([]);
    expect(problems).toEqual([]);
    expect(rows[0]).toEqual({
      first_name: "João",
      last_name: "Silva",
      emails: ["joao@x.pt", "joao2@y.pt"],
      phones: ["+351 911 111 111"],
      nicknames: ["Jo", "Joãozinho"],
    });
    expect(rows[1]).toMatchObject({ first_name: "Ana", last_name: "Costa", emails: [] });
  });

  it("splits a full-name column and reports problems with line numbers", () => {
    const csv = "name,email,notes\nMaria Joana Santos,maria@x.pt,hi\nPedro,bad-email,\n";
    const { rows, problems, unknownColumns } = parsePeopleCsv(csv);
    expect(rows[0]).toMatchObject({ first_name: "Maria", last_name: "Joana Santos" });
    expect(problems).toEqual([
      { line: 3, problem: "name" },
      { line: 3, problem: "email", value: "bad-email" },
    ]);
    expect(unknownColumns).toEqual(["notes"]);
  });
});
