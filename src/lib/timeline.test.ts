import { describe, expect, it } from "vitest";
import { checkInOpen, formatCountdown, hiddenFrom, isUrgent, sessionPhase } from "./timeline";

const MIN = 60_000;
const start = Date.parse("2026-12-16T20:10:00Z");
const end = Date.parse("2026-12-16T23:10:00Z");

describe("sessionPhase", () => {
  it("follows the timeline", () => {
    const at = (m: number) => sessionPhase(start, end, start + m * MIN);
    expect(at(-60)).toEqual({ kind: "countdown", ms: 60 * MIN, soon: false });
    expect(at(-15)).toEqual({ kind: "countdown", ms: 15 * MIN, soon: true });
    expect(at(0).kind).toBe("ads");
    expect(at(14.9).kind).toBe("ads");
    expect(at(15).kind).toBe("starting");
    expect(at(20).kind).toBe("started");
    expect(at(180).kind).toBe("ended");
    expect([at(-16), at(-15), at(5), at(17), at(30)].map(isUrgent)).toEqual([false, true, true, true, false]);
  });

  it("assumes three hours when the end is unknown", () => {
    expect(sessionPhase(start, null, start + 179 * MIN).kind).toBe("started");
    expect(sessionPhase(start, null, start + 180 * MIN).kind).toBe("ended");
  });
});

describe("formatCountdown", () => {
  it("shows days, hours or minutes:seconds", () => {
    expect(formatCountdown((3 * 24 + 4) * 60 * MIN + 59 * MIN)).toBe("3d 4h");
    expect(formatCountdown(2 * 60 * MIN + 5 * MIN + 30_000)).toBe("2h 05min");
    expect(formatCountdown(12 * MIN + 4_900)).toBe("12:04");
    expect(formatCountdown(-5)).toBe("0:00");
  });
});

describe("checkInOpen", () => {
  it("opens 15 minutes before the start and closes at the end", () => {
    expect(checkInOpen(start, end, start - 16 * MIN)).toBe(false);
    expect(checkInOpen(start, end, start - 15 * MIN)).toBe(true);
    expect(checkInOpen(start, end, end - 1)).toBe(true);
    expect(checkInOpen(start, end, end)).toBe(false);
  });
});

describe("hiddenFrom", () => {
  const at = (iso: string) => Date.parse(iso);
  it("hides at 08:00 Lisbon the morning after an evening session (winter, UTC+0)", () => {
    expect(hiddenFrom(at("2026-12-18T21:00:00Z"), at("2026-12-18T23:40:00Z"))).toBe(at("2026-12-19T08:00:00Z"));
  });
  it("hides the same morning when the session ends after midnight", () => {
    expect(hiddenFrom(at("2026-12-18T23:50:00Z"), at("2026-12-19T02:40:00Z"))).toBe(at("2026-12-19T08:00:00Z"));
  });
  it("uses Lisbon summer time (UTC+1)", () => {
    expect(hiddenFrom(at("2026-07-17T19:00:00Z"), at("2026-07-17T21:30:00Z"))).toBe(at("2026-07-18T07:00:00Z"));
    // Ends 00:30 Lisbon (23:30 UTC the day before) → 08:00 Lisbon that morning.
    expect(hiddenFrom(at("2026-07-17T21:00:00Z"), at("2026-07-17T23:30:00Z"))).toBe(at("2026-07-18T07:00:00Z"));
  });
  it("assumes 3 hours when there is no end", () => {
    expect(hiddenFrom(at("2026-12-18T15:00:00Z"), null)).toBe(at("2026-12-19T08:00:00Z"));
  });
  it("a morning session hides the next morning", () => {
    expect(hiddenFrom(at("2026-12-18T10:00:00Z"), at("2026-12-18T12:00:00Z"))).toBe(at("2026-12-19T08:00:00Z"));
  });
});
