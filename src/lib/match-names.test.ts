import { describe, expect, it } from "vitest";
import { type Candidate, cleanName, matchName, normalizeName, parseMarkedList, parseNameList, personName } from "./match-names";

const people: Candidate[] = [
  { id: "ana-s", firstName: "Ana", lastName: "Silva", nicknames: [] },
  { id: "ana-c", firstName: "Ana", lastName: "Costa", nicknames: ["Aninhas", "Costinha"] },
  { id: "jose", firstName: "José", lastName: "Pereira", nicknames: ["Zé"] },
  { id: "ze", firstName: "Zé", lastName: "Mendes", nicknames: [] },
  { id: "rui", firstName: "Rui", lastName: "Gonçalves", nicknames: [] },
];

describe("names", () => {
  it("normalizes case, accents and spacing", () => {
    expect(normalizeName("  JOSÉ   Gonçalves ")).toBe("jose goncalves");
    expect(normalizeName("Ana-Maria")).toBe("ana maria");
  });

  it("cleans typed lines", () => {
    expect(cleanName("  2) Ana Maria 🎬 ")).toBe("Ana Maria");
    expect(cleanName("✅ Zé!!")).toBe("Zé");
    expect(cleanName("👍🏽Rui   Gonçalves  ")).toBe("Rui Gonçalves");
    expect(cleanName("- Ana (prima)")).toBe("Ana (prima)");
    expect(cleanName("10. D'Artagnan Jr.")).toBe("D'Artagnan Jr.");
    expect(cleanName("🎉🎉")).toBe("");
    expect(cleanName("3. Rui x2 !")).toBe("Rui x2"); // only leading numbers are list markers
  });

  it("reads ✅ (or ✔️, ☑️) on a line as already paid", () => {
    expect(parseMarkedList("1. Ana ✅\n2) Rui\n✔️ Zé\n☑ Bea")).toEqual([
      { name: "Ana", paid: true },
      { name: "Rui", paid: false },
      { name: "Zé", paid: true },
      { name: "Bea", paid: true },
    ]);
  });

  it("reads the typed list", () => {
    expect(parseNameList("1. Ana\n\n2) Rui  Gonçalves\n- Zé ✅\n• Bea\r\n  Carl \n🍿")).toEqual([
      "Ana",
      "Rui Gonçalves",
      "Zé",
      "Bea",
      "Carl",
    ]);
  });

  it("matches main nickname, full name, other nicknames, first name, surname", () => {
    expect(matchName("Aninhas", people)).toEqual({ status: "matched", profileId: "ana-c" });
    expect(matchName("ana silva", people)).toEqual({ status: "matched", profileId: "ana-s" });
    expect(matchName("rui", people)).toEqual({ status: "matched", profileId: "rui" });
    expect(matchName("RUI GONCALVES", people)).toEqual({ status: "matched", profileId: "rui" });
    expect(matchName("Pereira", people)).toEqual({ status: "matched", profileId: "jose" });
    expect(matchName("Costinha", people)).toEqual({ status: "matched", profileId: "ana-c" }); // second nickname
    // A guest with only a nickname.
    expect(matchName("Tia Rosa", [...people, { id: "g", firstName: "", lastName: "", nicknames: ["Tia Rosa"] }])).toEqual({
      status: "matched",
      profileId: "g",
    });
  });

  it("a name someone is called by beats a bare first name or surname", () => {
    // José is called Zé; Zé Mendes only has it as a first name.
    expect(matchName("ze", people)).toEqual({ status: "matched", profileId: "jose" });
    // Beatriz shows as "Pereira" (display name = main nickname); Francisca only has the surname.
    const pereiras: Candidate[] = [
      { id: "beatriz", firstName: "Beatriz", lastName: "Pereira", nicknames: ["Pereira"] },
      { id: "francisca", firstName: "Francisca", lastName: "Pereira", nicknames: ["Kika"] },
    ];
    expect(matchName("Pereira", pereiras)).toEqual({ status: "matched", profileId: "beatriz" });
    expect(matchName("Pereira", pereiras.map((p) => ({ ...p, nicknames: [] })))).toEqual({
      status: "ambiguous",
      options: ["beatriz", "francisca"],
    });
  });

  it("is not greedy within a tier: several people found makes it ambiguous", () => {
    expect(matchName("Ana", people)).toEqual({ status: "ambiguous", options: ["ana-s", "ana-c"] });
    // Main nickname before someone's other nickname.
    const two: Candidate[] = [
      { id: "a", firstName: "Alexandre", lastName: "X", nicknames: ["Xana", "Alex"] },
      { id: "b", firstName: "Alexandra", lastName: "Y", nicknames: ["Alex"] },
    ];
    expect(matchName("alex", two)).toEqual({ status: "ambiguous", options: ["b", "a"] });
  });

  it("shows guests by their main nickname", () => {
    expect(personName("", "", ["Tia Rosa", "Rosinha"])).toBe("Tia Rosa");
    expect(personName("Beatriz", "", ["Bia"])).toBe("Beatriz");
    expect(personName("Ana", "Silva")).toBe("Ana Silva");
  });

  it("flags nobody", () => {
    expect(matchName("Bea", people)).toEqual({ status: "unmatched" });
    expect(matchName("  ", people)).toEqual({ status: "unmatched" });
  });
});
