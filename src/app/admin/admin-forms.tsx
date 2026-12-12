"use client";

import { useState, useTransition } from "react";
import { Feedback, cls } from "@/components/ui";
import { useI18n } from "@/i18n/client";
import { fmt, type Messages } from "@/i18n/messages";
import { type ParsedPeople, type PersonRow, isGuestRow, parsePeopleCsv } from "@/lib/people-csv";
import {
  type AdminError,
  type AdminResult,
  type GroupSettings,
  type ImportResult,
  addToGroup,
  createGroup,
  decideRemoval,
  importPeople,
  renamePerson,
  setDisplayName,
  reviewEmail,
  setContactSharing,
  setMemberRole,
  updateGroup,
} from "./actions";

export function errorText(error: AdminError, m: Messages): string {
  switch (error) {
    case "forbidden": return m.admin.errorForbidden;
    case "taken": return m.admin.errorTaken;
    case "lastAdmin": return m.admin.lastAdmin;
    case "rateLimit": return m.admin.errorRateLimit;
    case "lastGroup": return m.session.lastGroup;
    case "invalid": return m.admin.errorInvalid;
    case "tooMany": return m.session.tooMany;
    default: return m.admin.errorGeneric;
  }
}

/** Run a server action in a transition and keep its error/success message. */
function useAction() {
  const { m } = useI18n();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const run = (fn: () => Promise<AdminResult>, onOk?: () => void, okText = "") =>
    start(async () => {
      const r = await fn();
      setError(r.ok ? "" : errorText(r.error, m));
      setSuccess(r.ok ? okText : "");
      if (r.ok) onOk?.();
    });
  return { m, pending, error, success, run, setError };
}

const splitList = (s: string) => s.split(/[,;|]/).map((x) => x.trim()).filter(Boolean);

// Generic pieces ----------------------------------------------------------------

/**
 * Toggle which groups see one email/phone. Saves on every click. Adding a group is immediate;
 * taking one away may need its admins' approval: such groups show as pending (still shared),
 * and clicking one again withdraws the request.
 */
export function SharingPicker({
  profileId,
  kind,
  id,
  groups,
  shared,
  pending = [],
}: {
  profileId: string;
  kind: "email" | "phone";
  id: string;
  groups: { id: string; name: string }[];
  shared: string[];
  pending?: string[];
}) {
  const { m, pending: saving, error, run } = useAction();
  const [on, setOn] = useState(() => new Set(shared.filter((g) => groups.some((x) => x.id === g))));
  const [waiting, setWaiting] = useState(() => new Set(pending));
  if (groups.length === 0) return <span className="text-xs text-muted">{m.profile.onlyYou}</span>;
  const toggle = (g: string) => {
    // Groups I want: shared ones not being taken away, then the click.
    const wanted = new Set([...on].filter((x) => !waiting.has(x)));
    if (waiting.has(g)) wanted.add(g);
    else if (on.has(g)) wanted.delete(g);
    else wanted.add(g);
    run(() =>
      setContactSharing(profileId, kind, id, [...wanted]).then((r) => {
        if (r.ok) {
          setWaiting(new Set(r.pending));
          setOn(new Set([...wanted, ...r.pending]));
          return { ok: true } as const;
        }
        return r;
      }),
    );
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-xs">
      <span className="text-muted">{on.size ? m.profile.visibleIn : m.profile.onlyYou}</span>
      {groups.map((g) => {
        const state = waiting.has(g.id) ? "waiting" : on.has(g.id) ? "on" : "off";
        return (
          <button
            key={g.id}
            type="button"
            disabled={saving}
            aria-pressed={state !== "off"}
            title={state === "waiting" ? m.profile.pendingChip : undefined}
            onClick={() => toggle(g.id)}
            className={`rounded-full border px-2 py-0.5 ${
              state === "on"
                ? "border-accent bg-accent text-accent-foreground"
                : state === "waiting"
                  ? "border-dashed border-amber-500 text-amber-700 dark:text-amber-300"
                  : "border-border text-muted line-through"
            }`}
          >
            {g.name}
            {state === "waiting" && " ⏳"}
          </button>
        );
      })}
      {error && <span role="alert" className="text-red-600 dark:text-red-400">{error}</span>}
    </span>
  );
}

/** One text field + button; `action` is usually a bound server action. */
export function InlineAdd({
  action,
  placeholder,
  type = "text",
  note,
}: {
  action: (value: string) => Promise<AdminResult>;
  placeholder: string;
  type?: "text" | "email" | "tel";
  note?: string;
}) {
  const { m, pending, error, run } = useAction();
  const [value, setValue] = useState("");
  return (
    <form
      className="space-y-1"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => action(value), () => setValue(""));
      }}
    >
      <div className="flex gap-2">
        <input
          className={cls.input}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          type={type}
          required
        />
        <button className={cls.button} disabled={pending || !value.trim()}>{m.profile.add}</button>
      </div>
      {note && <p className="text-xs text-muted">{note}</p>}
      <Feedback error={error} />
    </form>
  );
}

/** Pick one option from a list and run an action with it (e.g. add a group or a host). */
export function SelectAdd({
  options,
  action,
  label,
}: {
  options: { id: string; name: string }[];
  action: (id: string) => Promise<AdminResult>;
  label: string;
}) {
  const { pending, error, run } = useAction();
  const [value, setValue] = useState(options[0]?.id ?? "");
  if (options.length === 0) return null;
  const current = options.some((o) => o.id === value) ? value : options[0].id;
  return (
    <form
      className="space-y-1"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => action(current));
      }}
    >
      <div className="flex gap-2">
        <select className={cls.input} value={current} onChange={(e) => setValue(e.target.value)} aria-label={label}>
          {options.map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))}
        </select>
        <button className={cls.button} disabled={pending}>{label}</button>
      </div>
      <Feedback error={error} />
    </form>
  );
}

/** A small remove (✕) button with an optional confirmation. */
export function RemoveButton({
  action,
  confirmText,
  label,
}: {
  action: () => Promise<AdminResult>;
  confirmText?: string;
  label?: string;
}) {
  const { m, pending, error, run } = useAction();
  return (
    <span className="inline-flex items-center gap-1">
      <button
        type="button"
        className={cls.danger}
        disabled={pending}
        aria-label={label ?? m.admin.remove}
        title={label ?? m.admin.remove}
        onClick={() => {
          if (confirmText && !window.confirm(confirmText)) return;
          run(action);
        }}
      >
        {label ?? "✕"}
      </button>
      {error && <span role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</span>}
    </span>
  );
}

/** Approve / reject buttons for a pending email. */
export function ReviewEmail({ emailId }: { emailId: string }) {
  const { m, pending, error, run } = useAction();
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <button type="button" className={cls.button} disabled={pending} onClick={() => run(() => reviewEmail(emailId, true))}>
        {m.admin.approve}
      </button>
      <button type="button" className={cls.danger} disabled={pending} onClick={() => run(() => reviewEmail(emailId, false))}>
        {m.admin.reject}
      </button>
      {error && <span role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</span>}
    </span>
  );
}

/** Approve / refuse a removal request for the groups shown. */
export function DecideRemoval({ requestId, groupIds }: { requestId: string; groupIds: string[] }) {
  const { m, pending, error, run } = useAction();
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <button type="button" className={cls.button} disabled={pending} onClick={() => run(() => decideRemoval(requestId, true, groupIds))}>
        {m.admin.approve}
      </button>
      <button type="button" className={cls.danger} disabled={pending} onClick={() => run(() => decideRemoval(requestId, false, groupIds))}>
        {m.admin.reject}
      </button>
      {error && <span role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</span>}
    </span>
  );
}

// Groups ------------------------------------------------------------------------

export function CreateGroupForm() {
  const { m, pending, error, run } = useAction();
  const [name, setName] = useState("");
  return (
    <form
      className="space-y-1"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => createGroup(name));
      }}
    >
      <div className="flex gap-2">
        <input
          className={cls.input}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={m.admin.groupName}
          aria-label={m.admin.groupName}
          required
        />
        <button className={cls.button} disabled={pending || !name.trim()}>{m.admin.create}</button>
      </div>
      <Feedback error={error} />
    </form>
  );
}

export function GroupSettingsForm({ groupId, initial }: { groupId: string; initial: GroupSettings }) {
  const { m, pending, error, success, run } = useAction();
  const [s, setS] = useState(initial);
  const set = <K extends keyof GroupSettings>(k: K, v: GroupSettings[K]) => setS((p) => ({ ...p, [k]: v }));

  const perm = (k: "session_creation" | "ticket_adding" | "free_seat_joining", label: string) => (
    <label className={cls.label}>
      <span>{label}</span>
      <select className={cls.input} value={s[k]} onChange={(e) => set(k, e.target.value as GroupSettings[typeof k])}>
        <option value="nobody">{m.admin.permNobody}</option>
        <option value="admins">{m.admin.permAdmins}</option>
        <option value="members">{m.admin.permMembers}</option>
      </select>
    </label>
  );

  return (
    <form
      className={`${cls.card} space-y-3`}
      onSubmit={(e) => {
        e.preventDefault();
        run(() => updateGroup(groupId, s), undefined, m.admin.saved);
      }}
    >
      <label className={cls.label}>
        <span>{m.admin.groupName}</span>
        <input className={cls.input} value={s.name} onChange={(e) => set("name", e.target.value)} required />
      </label>
      {perm("session_creation", m.admin.sessionCreation)}
      {perm("ticket_adding", m.admin.ticketAdding)}
      <details className="space-y-3">
        <summary className="cursor-pointer text-sm font-medium">{m.admin.advanced}</summary>
        <div className="mt-3 space-y-3">
          {perm("free_seat_joining", m.admin.freeSeatJoining)}
          <label className={cls.label}>
            <span>{m.admin.swapPolicy}</span>
            <select
              className={cls.input}
              value={s.swap_policy}
              onChange={(e) => set("swap_policy", e.target.value as GroupSettings["swap_policy"])}
            >
              <option value="both_or_admin">{m.admin.swapBothOrAdmin}</option>
              <option value="both">{m.admin.swapBoth}</option>
              <option value="admin">{m.admin.swapAdmin}</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={s.contacts_visible_to_members}
              onChange={(e) => set("contacts_visible_to_members", e.target.checked)}
            />
            {m.admin.contactsVisible}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={s.admins_auto_host}
              onChange={(e) => set("admins_auto_host", e.target.checked)}
            />
            {m.admin.autoHost}
          </label>
        </div>
      </details>
      <div className="flex items-center gap-3">
        <button className={cls.button} disabled={pending}>{m.admin.save}</button>
        <Feedback error={error} success={success} />
      </div>
    </form>
  );
}

export function RoleSelect({ groupId, profileId, role }: { groupId: string; profileId: string; role: "admin" | "member" }) {
  const { m, pending, error, run } = useAction();
  return (
    <span className="inline-flex items-center gap-1">
      <select
        className="rounded-md border border-border bg-background px-2 py-1 text-sm"
        value={role}
        disabled={pending}
        aria-label={m.admin.role}
        onChange={(e) => run(() => setMemberRole(groupId, profileId, e.target.value as "admin" | "member"))}
      >
        <option value="member">{m.admin.roleMember}</option>
        <option value="admin">{m.admin.roleAdmin}</option>
      </select>
      {error && <span role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</span>}
    </span>
  );
}

// People ------------------------------------------------------------------------

function ImportSummary({ results }: { results: ImportResult[] }) {
  const { m } = useI18n();
  const count = (s: ImportResult["status"]) => results.filter((r) => r.status === s).length;
  return (
    <p className="text-sm text-green-700 dark:text-green-400">
      {fmt(m.admin.importDone, { created: count("created"), guests: count("guest"), existing: count("existing"), errors: count("error") })}
      {count("invited") > 0 && <span className="block text-muted">{fmt(m.invites.sentNote, { n: count("invited") })}</span>}
      {results.some((r) => r.skipped?.length) && (
        <span className="block text-amber-700 dark:text-amber-400">
          {fmt(m.admin.skippedContacts, { list: results.flatMap((r) => r.skipped ?? []).join(", ") })}
        </span>
      )}
    </p>
  );
}

type GroupOption = { id: string; name: string };

/** Checkboxes for the groups people are added to. */
function GroupChecks({
  groups,
  value,
  onChange,
  allowNone,
}: {
  groups: GroupOption[];
  value: string[];
  onChange: (v: string[]) => void;
  allowNone: boolean;
}) {
  const { m } = useI18n();
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium">{m.admin.addToGroups}</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {groups.map((g) => (
          <label key={g.id} className="inline-flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={value.includes(g.id)}
              onChange={(e) => onChange(e.target.checked ? [...value, g.id] : value.filter((x) => x !== g.id))}
            />
            {g.name}
          </label>
        ))}
      </div>
      {value.length === 0 && (
        <p className={`text-xs ${allowNone ? "text-muted" : "text-red-600 dark:text-red-400"}`}>
          {allowNone ? m.admin.noGroupChosen : m.admin.pickGroups}
        </p>
      )}
    </fieldset>
  );
}

/** Add one person to the chosen groups (no group: site admins only). */
export function AddPersonForm({
  groups,
  defaultGroups,
  allowNone,
}: {
  groups: GroupOption[];
  defaultGroups: string[];
  allowNone: boolean;
}) {
  const { m } = useI18n();
  const [pending, start] = useTransition();
  const [chosen, setChosen] = useState(defaultGroups);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ first: "", last: "", display: "", emails: "", phones: "", nicknames: "" });
  const [error, setError] = useState("");
  const [results, setResults] = useState<ImportResult[] | null>(null);

  if (!open) {
    return (
      <div className="space-y-1">
        <button className={cls.ghost} onClick={() => { setOpen(true); setResults(null); }}>+ {m.admin.addPerson}</button>
        {results && <ImportSummary results={results} />}
      </div>
    );
  }

  const field = (k: keyof typeof f, label: string, type = "text", required = false) => (
    <label className={cls.label}>
      <span>{label}</span>
      <input
        className={cls.input}
        type={type}
        value={f[k]}
        required={required}
        onChange={(e) => setF((p) => ({ ...p, [k]: e.target.value }))}
      />
    </label>
  );

  return (
    <form
      className={`${cls.card} space-y-3`}
      onSubmit={(e) => {
        e.preventDefault();
        const row: PersonRow = {
          first_name: f.first,
          last_name: f.last,
          display_name: f.display,
          emails: splitList(f.emails),
          phones: splitList(f.phones),
          nicknames: splitList(f.nicknames),
        };
        if (!row.first_name.trim() && !row.last_name.trim() && !row.display_name.trim() && row.nicknames.length === 0) {
          return setError(m.admin.nameOrNickname);
        }
        start(async () => {
          const r = await importPeople(chosen, [row]);
          if (!r.ok) return setError(errorText(r.error, m));
          const res = r.results[0];
          if (res?.status === "error") return setError(m.admin.errorGeneric + (res.error ? ` (${res.error})` : ""));
          setError("");
          setResults(r.results);
          setF({ first: "", last: "", display: "", emails: "", phones: "", nicknames: "" });
          setOpen(false);
        });
      }}
    >
      <p className={cls.muted}>{m.admin.addPersonHelp} {m.admin.guestRowHelp}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {field("first", m.admin.firstName)}
        {field("last", m.admin.lastName)}
      </div>
      {field("display", m.admin.displayName)}
      {field("emails", m.admin.emails)}
      {field("phones", m.admin.phones)}
      {field("nicknames", m.admin.nicknames)}
      <p className="text-xs text-muted">{m.admin.multiHelp}</p>
      <GroupChecks groups={groups} value={chosen} onChange={setChosen} allowNone={allowNone} />
      <div className="flex items-center gap-2">
        <button className={cls.button} disabled={pending || (!allowNone && chosen.length === 0)}>{m.profile.add}</button>
        <button type="button" className={cls.ghost} onClick={() => setOpen(false)}>{m.admin.cancel}</button>
      </div>
      <Feedback error={error} />
    </form>
  );
}

/** Pick a CSV, preview what was understood, choose groups, then import it. */
export function CsvImport({
  groups,
  defaultGroups,
  allowNone,
}: {
  groups: GroupOption[];
  defaultGroups: string[];
  allowNone: boolean;
}) {
  const { m } = useI18n();
  const [pending, start] = useTransition();
  const [chosen, setChosen] = useState(defaultGroups);
  const [parsed, setParsed] = useState<ParsedPeople | null>(null);
  const [error, setError] = useState("");
  const [results, setResults] = useState<ImportResult[] | null>(null);

  return (
    <div className="space-y-3">
      <p className={cls.muted}>{m.admin.importHelp}</p>
      <label className={`${cls.ghost} border border-border`}>
        {m.admin.chooseFile}
        <input
          type="file"
          accept=".csv,text/csv,text/plain"
          className="sr-only"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            setResults(null);
            setError("");
            setParsed(parsePeopleCsv(await file.text()));
          }}
        />
      </label>

      {parsed && (
        <div className={`${cls.card} space-y-2`}>
          <p className="text-sm font-medium">{fmt(m.admin.preview, { n: parsed.rows.length })}</p>
          {parsed.unknownColumns.length > 0 && (
            <p className="text-xs text-muted">{fmt(m.admin.unknownColumns, { cols: parsed.unknownColumns.join(", ") })}</p>
          )}
          {parsed.problems.length > 0 && (
            <ul className="text-xs text-red-600 dark:text-red-400">
              {parsed.problems.map((p, i) => (
                <li key={i}>
                  {fmt(p.problem === "name" ? m.admin.problemName : m.admin.problemEmail, {
                    line: p.line,
                    value: p.value ?? "",
                  })}
                </li>
              ))}
            </ul>
          )}
          {parsed.rows.length > 0 && (
            <div className="max-h-64 overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-muted">
                  <tr>
                    <th className="py-1 pr-2">{m.admin.firstName}</th>
                    <th className="py-1 pr-2">{m.admin.lastName}</th>
                    <th className="py-1 pr-2">{m.admin.displayName}</th>
                    <th className="py-1 pr-2">{m.admin.emails}</th>
                    <th className="py-1 pr-2">{m.admin.phones}</th>
                    <th className="py-1">{m.admin.nicknames}</th>
                  </tr>
                </thead>
                <tbody>
                  {parsed.rows.map((r, i) => {
                    const res = results?.[i];
                    return (
                      <tr key={i} className="border-t border-border align-top">
                        <td className="py-1 pr-2">
                          {r.first_name}
                          {isGuestRow(r) && (r.first_name || r.last_name || r.nicknames.length > 0) && (
                            <span className={`${cls.badge} ml-1`} title={m.admin.guestRowHelp}>{m.session.guestBadge}</span>
                          )}
                        </td>
                        <td className="py-1 pr-2">{r.last_name}</td>
                        <td className="py-1 pr-2">{r.display_name}</td>
                        <td className="py-1 pr-2 break-all">{r.emails.join(", ")}</td>
                        <td className="py-1 pr-2">{r.phones.join(", ")}</td>
                        <td className="py-1">
                          {r.nicknames.join(", ")}
                          {res && (
                            <span className={`ml-2 ${res.status === "error" ? "text-red-600 dark:text-red-400" : "text-muted"}`} title={res.error}>
                              ({res.status === "created" ? m.admin.resultCreated : res.status === "guest" ? m.session.guestBadge : res.status === "existing" ? m.admin.resultExisting : res.status === "invited" ? m.invites.result : m.admin.resultError})
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {results ? (
            <ImportSummary results={results} />
          ) : (
            parsed.rows.length > 0 && (
              <>
              <GroupChecks groups={groups} value={chosen} onChange={setChosen} allowNone={allowNone} />
              <button
                className={cls.button}
                disabled={pending || (!allowNone && chosen.length === 0)}
                onClick={() =>
                  start(async () => {
                    const r = await importPeople(chosen, parsed.rows);
                    if (!r.ok) return setError(errorText(r.error, m));
                    setError("");
                    setResults(r.results);
                  })
                }
              >
                {fmt(m.admin.import, { n: parsed.rows.length })}
              </button>
              </>
            )
          )}
          <Feedback error={error} />
        </div>
      )}
    </div>
  );
}

export function RenameForm({ profileId, firstName, lastName }: { profileId: string; firstName: string; lastName: string }) {
  const { m, pending, error, success, run } = useAction();
  const [first, setFirst] = useState(firstName);
  const [last, setLast] = useState(lastName);
  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => renamePerson(profileId, first, last), undefined, m.admin.saved);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={cls.label}>
          <span>{m.admin.firstName}</span>
          <input className={cls.input} value={first} onChange={(e) => setFirst(e.target.value)} required />
        </label>
        <label className={cls.label}>
          <span>{m.admin.lastName}</span>
          <input className={cls.input} value={last} onChange={(e) => setLast(e.target.value)} required />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <button className={cls.button} disabled={pending}>{m.admin.save}</button>
        <Feedback error={error} success={success} />
      </div>
    </form>
  );
}

/** The one name other people see; empty falls back to first + last name. */
export function DisplayNameForm({ profileId, value, groupId }: { profileId: string; value: string | null; groupId?: string }) {
  const { m, pending, error, success, run } = useAction();
  const [name, setName] = useState(value ?? "");
  return (
    <form
      className="space-y-1"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => setDisplayName(profileId, name, groupId), undefined, m.admin.saved);
      }}
    >
      <div className="flex gap-2">
        <input
          className={cls.input}
          value={name}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          placeholder={m.admin.displayNamePlaceholder}
          aria-label={m.admin.displayName}
        />
        <button className={cls.button} disabled={pending || name.trim() === (value ?? "")}>{m.admin.save}</button>
      </div>
      <Feedback error={error} success={success} />
    </form>
  );
}

export function AddToGroupForm({ profileId, groups }: { profileId: string; groups: { id: string; name: string }[] }) {
  const { m, pending, error, run } = useAction();
  const [groupId, setGroupId] = useState(groups[0]?.id ?? "");
  if (groups.length === 0) return null;
  return (
    <form
      className="space-y-1"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => addToGroup(groupId, profileId));
      }}
    >
      <div className="flex gap-2">
        <select className={cls.input} value={groupId} onChange={(e) => setGroupId(e.target.value)} aria-label={m.admin.addToGroup}>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>{g.name}</option>
          ))}
        </select>
        <button className={cls.button} disabled={pending || !groupId}>{m.admin.addToGroup}</button>
      </div>
      <Feedback error={error} />
    </form>
  );
}
