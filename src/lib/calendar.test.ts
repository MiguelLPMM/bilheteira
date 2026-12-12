import { describe, expect, it } from "vitest";
import { buildIcs, googleCalendarUrl } from "./calendar";

const event = {
  uid: "s1@bilheteira",
  title: "Dune - Duna: Parte Dois",
  start: new Date("2026-12-18T21:30:00Z"),
  end: null,
  location: "Cinemas NOS Colombo, Sala 3",
  description: "Lugares: H14, H15",
  url: "https://example.com/sessions/s1",
};

describe("buildIcs", () => {
  it("writes one event with UTC times, escaped text and a 3 h default length", () => {
    const ics = buildIcs(event, { now: new Date("2026-12-12T10:00:00Z") });
    expect(ics).toContain("DTSTART:20261218T213000Z\r\n");
    expect(ics).toContain("DTEND:20261219T003000Z\r\n");
    expect(ics).toContain("SUMMARY:Dune - Duna: Parte Dois\r\n");
    expect(ics).toContain("LOCATION:Cinemas NOS Colombo\\, Sala 3\r\n");
    expect(ics).toContain("DESCRIPTION:Lugares: H14\\, H15\r\n");
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
  });

  it("folds long lines at 75 octets", () => {
    const ics = buildIcs({ ...event, description: "á".repeat(80) });
    for (const line of ics.split("\r\n")) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
  });
});

describe("buildIcs as a feed", () => {
  it("names the calendar and holds several events", () => {
    const ics = buildIcs([event, { ...event, uid: "s2@bilheteira" }], { name: "Cinema" });
    expect(ics).toContain("NAME:Cinema\r\nX-WR-CALNAME:Cinema\r\n");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  });
});

describe("googleCalendarUrl", () => {
  it("builds the template link", () => {
    const u = new URL(googleCalendarUrl(event));
    expect(u.searchParams.get("dates")).toBe("20261218T213000Z/20261219T003000Z");
    expect(u.searchParams.get("text")).toBe("Dune - Duna: Parte Dois");
  });
});
