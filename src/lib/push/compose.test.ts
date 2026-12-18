import { describe, expect, it } from "vitest";
import { messages } from "@/i18n/messages";
import { composePush } from "./compose";

const session = { film_title: "Odisseia", cinema: "Cinemas NOS Colombo", room: "Sala 3", starts_at: "2026-12-18T21:30:00Z", ends_at: null };

describe("composePush", () => {
  it("writes a seat message tagged per session, opening the session", () => {
    const p = composePush({ kind: "seat_assigned", session_id: "s1", data: { seat: "H14" } }, session, messages.pt);
    expect(p).toEqual({
      title: "Lugar H14 · Odisseia",
      body: "Tens o lugar H14 para sex, 18 dez, 21:30.",
      url: "/sessions/s1",
      tag: "seat:s1",
    });
  });

  it("writes reminders with the start time (Lisbon)", () => {
    const p = composePush({ kind: "reminder", session_id: "s1", data: {} }, session, messages.pt);
    expect(p?.title).toBe("Odisseia começa às 21:30");
    expect(p?.body).toBe("Cinemas NOS Colombo · Sala 3. Toca para abrir o bilhete.");
  });

  it("writes in English, dates included, for people using the app in English", () => {
    const p = composePush({ kind: "seat_assigned", session_id: "s1", data: { seat: "H14" } }, session, messages.en, "en");
    expect(p?.body).toContain("Fri, 18 Dec, 21:30");
    expect(p?.body).not.toMatch(/Tens|lugar/);
  });

  it("names both sides of a swap", () => {
    const p = composePush(
      { kind: "swap_proposed", session_id: "s1", data: { from: "Ana", to: "Rui", fromSeat: "H14", toSeat: "H15" } },
      session,
      messages.pt,
    );
    expect(p?.title).toBe("Ana quer trocar de lugar");
    expect(p?.body).toBe("Odisseia: o teu H15 pelo H14.");
  });

  it("announces a new session, opening it", () => {
    const p = composePush({ kind: "new_session", session_id: "s1", data: {} }, session, messages.pt);
    expect(p).toMatchObject({ title: "Nova sessão · Odisseia", body: "sex, 18 dez, 21:30 · Cinemas NOS Colombo · Sala 3", url: "/sessions/s1" });
  });

  it("invites to a group without a session, opening the groups page", () => {
    const p = composePush({ kind: "group_invite", session_id: null, data: { group: "Cinéfilos", by: "Ana" } }, null, messages.pt);
    expect(p).toMatchObject({ title: "Convite para Cinéfilos", body: "Ana convidou-te para o grupo Cinéfilos.", url: "/groups" });
  });

  it("skips unknown kinds and missing sessions", () => {
    expect(composePush({ kind: "nope", session_id: "s1", data: {} }, session, messages.pt)).toBeNull();
    expect(composePush({ kind: "reminder", session_id: "s1", data: {} }, null, messages.pt)).toBeNull();
  });
});
