import { describe, expect, it } from "vitest";
import { formatPrice, formatSessionTime, sessionTimeParts } from "./format";
import { lisbonToDate } from "./tickets/time";

const at = (date: string, time: string) => lisbonToDate(date, time);

describe("formatSessionTime", () => {
  it("evening session: one day", () => {
    const s = formatSessionTime(at("2026-12-16", "20:10"), at("2026-12-16", "23:10"), "pt");
    expect(s).toBe("qua, 16 dez, 20:10 – 23:10");
  });

  it("ends after midnight: both days", () => {
    const s = formatSessionTime(at("2026-12-18", "23:50"), at("2026-12-19", "02:40"), "pt");
    expect(s).toBe("sex, 18 \u2192 s\u00e1b, 19 dez, 23:50 \u2013 02:40");
    // Across a month end, both months are written.
    expect(formatSessionTime(at("2026-06-01", "00:30"), at("2026-06-01", "02:45"), "pt")).toBe(
      "dom, 31 mai \u2192 seg, 1 jun, 00:30 \u2013 02:45",
    );
  });

  it("starts after midnight: names the night", () => {
    const s = formatSessionTime(at("2026-12-19", "00:30"), at("2026-12-19", "03:00"), "en");
    expect(s).toBe("Fri, 18 \u2192 Sat, 19 Dec, 00:30 \u2013 03:00");
    const pt = formatSessionTime(at("2026-07-18", "00:10"), at("2026-07-18", "03:18"), "pt");
    expect(pt).toBe("sex, 17 \u2192 s\u00e1b, 18 jul, 00:10 \u2013 03:18");
  });
  it("no end time", () => {
    expect(formatSessionTime(at("2026-12-16", "20:10"), null, "en")).toBe("Wed, 16 Dec, 20:10");
  });
});

it("formatPrice", () => {
  expect(formatPrice(1090, "pt").replace(/\s/g, " ")).toBe("10,90 €");
});

describe("sessionTimeParts", () => {
  it("one day: full day, no second day", () => {
    expect(sessionTimeParts(at("2026-12-16", "20:10"), at("2026-12-16", "23:10"), "pt")).toEqual({
      fromDay: "qua, 16 dez", toDay: null, startTime: "20:10", endTime: "23:10",
    });
  });
  it("across midnight: both days", () => {
    expect(sessionTimeParts(at("2026-12-12", "23:40"), at("2026-12-13", "02:51"), "pt")).toEqual({
      fromDay: "sáb, 12", toDay: "dom, 13 dez", startTime: "23:40", endTime: "02:51",
    });
  });
});
