"use client";

import { useMemo, useState, useTransition } from "react";
import { Feedback, cls } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { fmt } from "@/i18n/messages";
import { formatSessionTime } from "@/lib/format";
import { type Candidate, matchName, normalizeName, parseMarkedList, personName } from "@/lib/match-names";
import { errorText } from "../admin/admin-forms";
import { type MergeConflict, makeProfileReal, mergeConflicts, mergeProfiles, saveSessionList, swapSeats } from "./actions";

const GUEST = "guest";

/**
 * The host types the list; each line is matched to a profile as they type. Lines that match
 * several people or nobody must be resolved (pick a person or keep as guest) before saving.
 */
export function ListEditor({
  sessionId,
  initialText,
  candidates,
  previous,
  seatCount,
}: {
  sessionId: string;
  initialText: string;
  candidates: Candidate[];
  /** How names on the saved list were resolved: normalized name → profile id or "guest". */
  previous: Record<string, string>;
  seatCount: number;
}) {
  const { m } = useI18n();
  const [text, setText] = useState(initialText);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const byId = useMemo(() => new Map(candidates.map((c) => [c.id, c])), [candidates]);
  const label = (id: string) => {
    const c = byId.get(id);
    if (!c) return "?";
    const full = personName(c.firstName, c.lastName, c.nicknames);
    return c.isGuest ? `${full} (${m.session.guestBadge})` : full;
  };
  const everyone = useMemo(
    () =>
      [...candidates].sort((a, b) =>
        personName(a.firstName, a.lastName, a.nicknames).localeCompare(personName(b.firstName, b.lastName, b.nicknames), "pt"),
      ),
    [candidates],
  );

  const lines = parseMarkedList(text).map(({ name, paid }) => {
    const key = normalizeName(name);
    const match = matchName(name, candidates);
    const auto = match.status === "matched" ? match.profileId : "";
    const choice = choices[key] ?? previous[key] ?? auto;
    return { name, paid, key, match, choice };
  });
  const used = new Map<string, number>();
  for (const l of lines) if (l.choice && l.choice !== GUEST) used.set(l.choice, (used.get(l.choice) ?? 0) + 1);
  const duplicates = [...used].filter(([, n]) => n > 1).map(([id]) => label(id));
  const unresolved = lines.filter((l) => !l.choice).length;
  const tooMany = lines.length > seatCount;
  const blocked = unresolved > 0 || duplicates.length > 0 || tooMany;

  const save = () =>
    start(async () => {
      setSuccess("");
      const r = await saveSessionList(
        sessionId,
        lines.map((l) => ({ name: l.name, profile_id: l.choice === GUEST ? null : l.choice, paid: l.paid })),
      );
      if (!r.ok) return setError(errorText(r.error, m));
      setError("");
      setSuccess(m.session.listSaved + (r.hostsAdded ? ` ${fmt(m.session.hostsAdded, { n: r.hostsAdded })}` : ""));
    });

  return (
    <div className="space-y-3">
      <textarea
        className={`${cls.input} min-h-32 font-mono`}
        rows={Math.max(6, lines.length + 2)}
        value={text}
        placeholder={m.session.listPlaceholder.replace(/\\n/g, "\n")}
        onChange={(e) => {
          setText(e.target.value);
          setSuccess("");
        }}
      />

      {lines.length > 0 && (
        <ol className="divide-y divide-border rounded-md border border-border text-sm">
          {lines.map((l, i) => {
            const flagged = !l.choice;
            const options = l.match.status === "ambiguous" ? l.match.options : [];
            return (
              <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                <span className="w-6 text-right text-muted">{i + 1}.</span>
                <span className="min-w-24 font-medium">
                  {l.name}
                  {l.paid && <span className="ml-1.5 text-xs font-normal text-green-700 dark:text-green-400">{m.pay.paid}</span>}
                </span>
                <select
                  aria-label={l.name}
                  className={`${cls.input} w-auto max-w-full py-1 ${flagged ? "border-amber-500" : ""}`}
                  value={l.choice}
                  onChange={(e) => setChoices((c) => ({ ...c, [l.key]: e.target.value }))}
                >
                  {!l.choice && <option value="">{m.session.choose}</option>}
                  {options.map((id) => (
                    <option key={`a-${id}`} value={id}>{label(id)}</option>
                  ))}
                  <option value={GUEST}>{m.session.asGuest}</option>
                  {options.length > 0 && <option disabled>──────</option>}
                  {everyone
                    .filter((c) => !options.includes(c.id))
                    .map((c) => (
                      <option key={c.id} value={c.id}>{label(c.id)}</option>
                    ))}
                </select>
                {flagged && (
                  <span className="text-xs text-amber-700 dark:text-amber-400">
                    {l.match.status === "ambiguous" ? m.session.ambiguous : m.session.unmatched}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}

      <p className={`text-sm ${tooMany ? "text-red-600 dark:text-red-400" : "text-muted"}`}>
        {fmt(m.session.peopleSeats, { people: lines.length, seats: seatCount })}
        {tooMany && ` — ${m.session.tooMany}`}
      </p>
      {duplicates.map((d) => (
        <p key={d} className="text-sm text-red-600 dark:text-red-400">{fmt(m.session.duplicatePerson, { name: d })}</p>
      ))}
      {unresolved > 0 && <p className="text-sm text-amber-700 dark:text-amber-400">{m.session.unresolved}</p>}

      <button className={cls.button} disabled={pending || blocked} onClick={save}>
        {m.session.saveList}
      </button>
      <Feedback error={error} success={success} />
    </div>
  );
}

/** Pick another seat to swap with (a free one = move). */
export function SeatSwap({
  sessionId,
  ticketId,
  others,
}: {
  sessionId: string;
  ticketId: string;
  others: { id: string; label: string }[];
}) {
  const { m } = useI18n();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <span className="inline-flex items-center gap-2">
      <select
        aria-label={m.session.swapWith}
        className={`${cls.input} w-36 py-1 text-xs`}
        value=""
        disabled={pending}
        onChange={(e) => {
          const other = e.target.value;
          if (!other) return;
          start(async () => {
            const r = await swapSeats(sessionId, ticketId, other);
            setError(r.ok ? "" : errorText(r.error, m));
          });
        }}
      >
        <option value="">{m.session.swapWith}</option>
        {others.map((o) => (
          <option key={o.id} value={o.id}>{o.label}</option>
        ))}
      </select>
      {error && <span role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</span>}
    </span>
  );
}

/**
 * Actions on a guest profile: make it a real profile (name, surname, optional email), or merge
 * it into an existing profile — with a warning listing sessions where both are on the list.
 */
export function GuestActions({
  guestId,
  name,
  mergeOptions,
}: {
  guestId: string;
  name: string;
  mergeOptions: { id: string; name: string }[];
}) {
  const { m, locale } = useI18n();
  const [mode, setMode] = useState<"" | "real" | "merge">("");
  const words = name.split(" ");
  const [first, setFirst] = useState(words[0] ?? "");
  const [last, setLast] = useState(words.slice(1).join(" "));
  const [email, setEmail] = useState("");
  const [into, setInto] = useState("");
  const [conflicts, setConflicts] = useState<MergeConflict[] | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState("");

  if (!mode) {
    return (
      <span className="inline-flex flex-wrap gap-3 text-xs">
        <button type="button" className="underline" onClick={() => setMode("real")}>{m.session.makeReal}</button>
        {mergeOptions.length > 0 && (
          <button type="button" className="underline" onClick={() => setMode("merge")}>{m.session.mergeInto}</button>
        )}
      </span>
    );
  }
  const close = () => {
    setMode("");
    setError("");
    setConflicts(null);
    setInto("");
  };

  if (mode === "real") {
    return (
      <form
        className={`${cls.card} mt-2 space-y-2`}
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await makeProfileReal(guestId, first, last, email);
            if (!r.ok) return setError(errorText(r.error, m));
            close();
          });
        }}
      >
        <p className="text-xs text-muted">{m.session.makeRealHelp}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className={cls.label}>
            <span>{m.admin.firstName}</span>
            <input className={cls.input} value={first} required onChange={(e) => setFirst(e.target.value)} />
          </label>
          <label className={cls.label}>
            <span>{m.admin.lastName}</span>
            <input className={cls.input} value={last} required onChange={(e) => setLast(e.target.value)} />
          </label>
        </div>
        <label className={cls.label}>
          <span>{m.session.emailOptional}</span>
          <input className={cls.input} type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <div className="flex gap-2">
          <button className={cls.button} disabled={pending}>{m.session.makeReal}</button>
          <button type="button" className={cls.ghost} onClick={close}>{m.admin.cancel}</button>
        </div>
        <Feedback error={error} />
      </form>
    );
  }

  return (
    <div className={`${cls.card} mt-2 space-y-2`}>
      <p className="text-xs text-muted">{m.session.mergeHelp}</p>
      <select
        className={cls.input}
        value={into}
        onChange={(e) => {
          const id = e.target.value;
          setInto(id);
          setConflicts(null);
          if (!id) return;
          start(async () => {
            const r = await mergeConflicts(guestId, id);
            if (!r.ok) return setError(errorText(r.error, m));
            setError("");
            setConflicts(r.conflicts);
          });
        }}
      >
        <option value="">{m.session.choose}</option>
        {mergeOptions.map((o) => (
          <option key={o.id} value={o.id}>{o.name}</option>
        ))}
      </select>
      {conflicts && conflicts.length > 0 && (
        <div role="alert" className="space-y-1 rounded-md border border-amber-400 bg-amber-50 p-2 text-xs dark:bg-amber-950">
          <p>{m.session.mergeTwice}</p>
          <ul className="list-disc pl-4">
            {conflicts.map((c) => (
              <li key={c.session_id}>
                {c.film_title} · {formatSessionTime(new Date(c.starts_at), null, locale)}
                {c.guest_seat ? ` · ${fmt(m.session.mergeSeatFreed, { seat: c.guest_seat })}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          className={conflicts?.length ? cls.danger : cls.button}
          disabled={pending || !into || !conflicts}
          onClick={() =>
            start(async () => {
              const r = await mergeProfiles(guestId, into);
              if (!r.ok) return setError(errorText(r.error, m));
              close();
            })
          }
        >
          {conflicts?.length ? m.session.mergeAnyway : m.session.merge}
        </button>
        <button type="button" className={cls.ghost} onClick={close}>{m.admin.cancel}</button>
      </div>
      <Feedback error={error} />
    </div>
  );
}
