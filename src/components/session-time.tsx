import { sessionTimeParts } from "@/lib/format";

/**
 * When a session is, on two lines: the day on top, the times below. A session that crosses
 * midnight names both days, laid out as a grid so the day arrow sits right above the time dash:
 *   sáb, 12 → dom, 13 dez
 *   23:40   –  02:51
 */
export function SessionTime({
  startsAt,
  endsAt,
  locale,
  className = "",
}: {
  startsAt: Date | string;
  endsAt: Date | string | null;
  locale: "pt" | "en";
  className?: string;
}) {
  const p = sessionTimeParts(new Date(startsAt), endsAt ? new Date(endsAt) : null, locale);
  if (!p.toDay) {
    return (
      <span className={`block ${className}`}>
        <span className="block">{p.fromDay}</span>
        <span className="block">{p.endTime ? `${p.startTime} – ${p.endTime}` : p.startTime}</span>
      </span>
    );
  }
  return (
    <span className={`grid w-fit grid-cols-[auto_auto_auto] gap-x-1.5 ${className}`}>
      <span>{p.fromDay}</span>
      <span className="text-center">→</span>
      <span>{p.toDay}</span>
      <span>{p.startTime}</span>
      <span className="text-center">{p.endTime ? "–" : ""}</span>
      <span>{p.endTime ?? ""}</span>
    </span>
  );
}
