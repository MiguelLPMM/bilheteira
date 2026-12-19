/**
 * Row Level Security checks against the real Supabase project (`npm run test:db`).
 * Creates temporary logins and data (all tagged with a random run id) and deletes them.
 *
 * Cast:
 *   admin   group admin of G, host of the session
 *   bea     member of G, on the session's list, assigned seat H1
 *   carl    member of G, not on the list
 *   dora    has a profile but is in no group
 *   eve     logs in with an email that belongs to no profile
 *   anon    not logged in
 */
import { randomUUID } from "node:crypto";
import { type SupabaseClient, createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/lib/supabase/database.types";

type Db = SupabaseClient<Database>;

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const PUBLISHABLE = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const SECRET = process.env.SUPABASE_SECRET_KEY!;
const run = randomUUID().slice(0, 8);
const mail = (name: string) => `rls-${run}-${name}@example.com`;
const password = `pw-${randomUUID()}`;

const service: Db = createClient(URL, SECRET, { auth: { persistSession: false } });
const anon: Db = createClient(URL, PUBLISHABLE, { auth: { persistSession: false } });
const as: Record<string, Db> = {};
const profileOf: Record<string, string> = {};
const userIds: string[] = [];
let groupId = "", sessionId = "", listId = "", t1 = "", t2 = "", beaAttendee = "", guestAttendee = "";

/** Unwrap a Supabase response, throwing on error. */
function ok<R extends { data: unknown; error: unknown }>(res: R): NonNullable<R["data"]> {
  if (res.error) throw res.error;
  return res.data as NonNullable<R["data"]>;
}

async function login(name: string): Promise<Db> {
  const { data, error } = await service.auth.admin.createUser({
    email: mail(name), password, email_confirm: true,
  });
  if (error) throw error;
  userIds.push(data.user.id);
  const client: Db = createClient(URL, PUBLISHABLE, { auth: { persistSession: false } });
  ok(await client.auth.signInWithPassword({ email: mail(name), password }));
  return client;
}

async function canOpen(client: Db, ticketId: string, ext = "png") {
  const { data, error } = await client.storage
    .from("tickets")
    .createSignedUrl(`${sessionId}/${ticketId}.${ext}`, 60);
  return !error && !!data?.signedUrl;
}

beforeAll(async () => {
  if (!URL || !SECRET) throw new Error("Supabase env vars missing (.env.local)");

  // Profiles first (as an admin would), then logins: tests linking on first login.
  for (const name of ["admin", "bea", "carl", "dora"]) {
    const p = ok(await service.from("profiles")
      .insert({ first_name: name, last_name: `Test ${run}` }).select("id").single());
    profileOf[name] = p.id;
    ok(await service.from("profile_emails").insert({ profile_id: p.id, email: mail(name) }));
  }
  ok(await service.from("profile_phones").insert({ profile_id: profileOf.bea, phone: "+351 900 000 000" }));
  for (const name of ["admin", "bea", "carl", "dora", "eve"]) as[name] = await login(name);

  groupId = ok(await service.from("groups").insert({ name: `G ${run}` }).select("id").single()).id;
  ok(await service.from("group_members").insert([
    { group_id: groupId, profile_id: profileOf.admin, role: "admin" },
    { group_id: groupId, profile_id: profileOf.bea, role: "member" },
    { group_id: groupId, profile_id: profileOf.carl, role: "member" },
  ]));

  sessionId = ok(await service.from("sessions").insert({
    film_title: `Test ${run}`, cinema: "Cinemas NOS Test", starts_at: "2030-01-01T20:00:00Z",
  }).select("id").single()).id;
  ok(await service.from("session_groups").insert({ session_id: sessionId, group_id: groupId }));
  ok(await service.from("session_hosts").insert({ session_id: sessionId, profile_id: profileOf.admin }));
  ok(await service.from("profile_phones").update({ shared_with: [groupId] }).eq("profile_id", profileOf.bea));
  listId = ok(await service.from("session_lists")
    .insert({ session_id: sessionId, is_main: true, raw_text: "Bea\nZé" }).select("id").single()).id;
  beaAttendee = ok(await service.from("attendees").insert({
    session_id: sessionId, list_id: listId, position: 0, raw_name: "Bea",
    profile_id: profileOf.bea, match_status: "matched",
  }).select("id").single()).id;
  guestAttendee = ok(await service.from("attendees").insert({
    session_id: sessionId, list_id: listId, position: 1, raw_name: "Zé", match_status: "guest",
  }).select("id").single()).id;

  const tickets = ok(await service.from("tickets").insert([
    { session_id: sessionId, list_id: listId, seat_row: "H", seat_number: 1, crop_top: 210, attendee_id: beaAttendee },
    { session_id: sessionId, list_id: listId, seat_row: "H", seat_number: 2, crop_top: 430, attendee_id: guestAttendee },
  ]).select("id, seat_number").order("seat_number"));
  [t1, t2] = tickets.map((t) => t.id);
  ok(await service.from("ticket_prices").insert({ ticket_id: t1, price_cents: 1090 }));

  const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });
  for (const t of [t1, t2]) {
    ok(await service.storage.from("tickets").upload(`${sessionId}/${t}.png`, png, { contentType: "image/png" }));
  }
});

afterAll(async () => {
  if (sessionId) {
    await service.storage.from("tickets").remove([`${sessionId}/${t1}.png`, `${sessionId}/${t2}.png`]);
    await service.from("sessions").delete().eq("id", sessionId);
  }
  if (groupId) await service.from("groups").delete().eq("id", groupId);
  const ids = Object.values(profileOf);
  if (ids.length) await service.from("profiles").delete().in("id", ids);
  for (const id of userIds) await service.auth.admin.deleteUser(id);
});

const count = async (q: PromiseLike<{ data: unknown[] | null; error: unknown }>) => {
  const { data, error } = await q;
  if (error) throw error;
  return data?.length ?? 0;
};

describe("linking logins to profiles", () => {
  it("links a login to the profile with that email", async () => {
    const logins = ok(await service.from("profile_logins").select("profile_id").in("profile_id", Object.values(profileOf)));
    expect(new Set(logins.map((l) => l.profile_id)).size).toBe(Object.keys(profileOf).length);
    const verified = ok(await service.from("profile_emails").select("verified").in("profile_id", Object.values(profileOf)));
    expect(verified.every((r) => r.verified)).toBe(true);
  });

  it("links an email added after the person already logged in", async () => {
    // eve logged in without a profile; an admin now creates one with her email.
    const p = ok(await service.from("profiles").insert({ first_name: "eve", last_name: `Test ${run}` }).select("id").single());
    profileOf.eve = p.id;
    ok(await service.from("profile_emails").insert({ profile_id: p.id, email: mail("eve") }));
    const logins = ok(await service.from("profile_logins").select("user_id").eq("profile_id", p.id));
    expect(logins).toHaveLength(1);
  });
});

describe("several emails, one person", () => {
  it("a login with a second email of the profile joins the same profile", async () => {
    ok(await service.from("profile_emails").insert({ profile_id: profileOf.bea, email: mail("bea2") }));
    const bea2 = await login("bea2");
    const mine = ok(await bea2.from("profile_logins").select("profile_id"));
    expect(mine.map((r) => r.profile_id)).toEqual([profileOf.bea]);
    // …and sees what bea sees.
    expect(await count(bea2.from("sessions").select("id").eq("id", sessionId))).toBe(1);
  });
});

describe("session visibility (defaults)", () => {
  it("hides the session from anonymous visitors and people outside the group", async () => {
    expect(await count(anon.from("sessions").select("id").eq("id", sessionId))).toBe(0);
    expect(await count(as.dora.from("sessions").select("id").eq("id", sessionId))).toBe(0);
  });

  it("shows session, seats and list to group members", async () => {
    expect(await count(as.carl.from("sessions").select("id").eq("id", sessionId))).toBe(1);
    expect(await count(as.carl.from("tickets").select("id").eq("session_id", sessionId))).toBe(2);
    expect(await count(as.carl.from("attendees").select("id").eq("session_id", sessionId))).toBe(2);
  });

  it("public 'session' level shows the session but not seats or list", async () => {
    ok(await service.from("sessions").update({ public_visibility: "session" }).eq("id", sessionId));
    expect(await count(anon.from("sessions").select("id").eq("id", sessionId))).toBe(1);
    expect(await count(anon.from("tickets").select("id").eq("session_id", sessionId))).toBe(0);
    expect(await count(as.dora.from("attendees").select("id").eq("session_id", sessionId))).toBe(0);
    ok(await service.from("sessions").update({ public_visibility: "none" }).eq("id", sessionId));
  });
});

describe("ticket files", () => {
  it("group members not on the list cannot open tickets", async () => {
    expect(await canOpen(as.carl, t1)).toBe(false);
    expect(await canOpen(as.dora, t1)).toBe(false);
    expect(await canOpen(as.eve, t1)).toBe(false);
  });

  it("'all': attendees open every ticket", async () => {
    expect(await canOpen(as.bea, t1)).toBe(true);
    expect(await canOpen(as.bea, t2)).toBe(true);
  });

  it("'own': attendees open only their own seat", async () => {
    ok(await service.from("session_lists").update({ ticket_access: "own" }).eq("id", listId));
    expect(await canOpen(as.bea, t1)).toBe(true);
    expect(await canOpen(as.bea, t2)).toBe(false);
  });

  it("'own_plus': own seat plus granted ones", async () => {
    ok(await service.from("session_lists").update({ ticket_access: "own_plus" }).eq("id", listId));
    expect(await canOpen(as.bea, t2)).toBe(false);
    ok(await service.from("ticket_grants").insert({ ticket_id: t2, attendee_id: beaAttendee }));
    expect(await canOpen(as.bea, t2)).toBe(true);
    ok(await service.from("session_lists").update({ ticket_access: "all" }).eq("id", listId));
  });

  it("group admins (hosts) open every ticket", async () => {
    expect(await canOpen(as.admin, t1)).toBe(true);
    expect(await canOpen(as.admin, t2)).toBe(true);
  });

  it("only hosts can upload ticket files", async () => {
    const png = new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" });
    const path = `${sessionId}/${randomUUID()}.png`;
    const denied = await as.bea.storage.from("tickets").upload(path, png, { contentType: "image/png" });
    expect(denied.error).toBeTruthy();
    const allowed = await as.admin.storage.from("tickets").upload(path, png, { contentType: "image/png" });
    expect(allowed.error).toBeNull();
    await service.storage.from("tickets").remove([path]);
  });
});

describe("hosts and private data", () => {
  it("prices are visible to hosts only", async () => {
    expect(await count(as.admin.from("ticket_prices").select("ticket_id").eq("ticket_id", t1))).toBe(1);
    expect(await count(as.bea.from("ticket_prices").select("ticket_id").eq("ticket_id", t1))).toBe(0);
  });

  it("hosts can edit the session, members cannot", async () => {
    const byCarl = ok(await as.carl.from("sessions").update({ room: "x" }).eq("id", sessionId).select("id"));
    expect(byCarl).toHaveLength(0);
    const byAdmin = ok(await as.admin.from("sessions").update({ room: "Sala 1" }).eq("id", sessionId).select("id"));
    expect(byAdmin).toHaveLength(1);
  });

  it("members cannot create sessions directly", async () => {
    const { error } = await as.carl.from("sessions")
      .insert({ film_title: "x", cinema: "x", starts_at: "2030-01-01T20:00:00Z" });
    expect(error).toBeTruthy();
  });

  it("contacts: the person and group admins always; members only if the group allows", async () => {
    const phones = (c: Db) => count(c.from("profile_phones").select("id").eq("profile_id", profileOf.bea));
    expect(await phones(as.bea)).toBe(1);
    expect(await phones(as.admin)).toBe(1);
    expect(await phones(as.carl)).toBe(0);
    expect(await phones(as.dora)).toBe(0);
    ok(await service.from("groups").update({ contacts_visible_to_members: true }).eq("id", groupId));
    expect(await phones(as.carl)).toBe(1);
    expect(await phones(as.dora)).toBe(0);
    ok(await service.from("groups").update({ contacts_visible_to_members: false }).eq("id", groupId));
  });

  it("contacts: only those shared with a group are seen through it", async () => {
    const phones = (c: Db) => count(c.from("profile_phones").select("id").eq("profile_id", profileOf.bea));
    const extra = ok(await service.from("profile_phones")
      .insert({ profile_id: profileOf.bea, phone: "+351 933 333 333" }).select("id").single()).id;
    expect(await phones(as.bea)).toBe(2);
    expect(await phones(as.admin)).toBe(1); // private phone stays hidden from her group admin
    ok(await service.from("profile_phones").delete().eq("id", extra));
  });

  it("contacts: people on the same session by default, unless the session disables it", async () => {
    const phones = (c: Db) => count(c.from("profile_phones").select("id").eq("profile_id", profileOf.bea));
    const profiles = (c: Db) => count(c.from("profiles").select("id").eq("id", profileOf.bea));
    // dora (no shared group) joins the list.
    const doraAttendee = ok(await service.from("attendees").insert({
      session_id: sessionId, list_id: listId, position: 2, raw_name: "Dora",
      profile_id: profileOf.dora, match_status: "matched",
    }).select("id").single()).id;
    expect(await profiles(as.dora)).toBe(1);
    expect(await phones(as.dora)).toBe(1);
    ok(await service.from("sessions").update({ contacts_visible_to_attendees: false }).eq("id", sessionId));
    expect(await phones(as.dora)).toBe(0);
    ok(await service.from("sessions").update({ contacts_visible_to_attendees: true }).eq("id", sessionId));
    ok(await service.from("attendees").delete().eq("id", doraAttendee));
  });

  it("profiles are visible within shared groups only", async () => {
    expect(await count(as.carl.from("profiles").select("id").eq("id", profileOf.bea))).toBe(1);
    expect(await count(as.dora.from("profiles").select("id").eq("id", profileOf.bea))).toBe(0);
    // Not logged in: no access to the table at all.
    const { data, error } = await anon.from("profiles").select("id");
    expect(error ? 0 : data?.length).toBe(0);
  });

  it("users cannot make themselves admins", async () => {
    const { error } = await as.carl.from("site_admins").insert({ profile_id: profileOf.carl });
    expect(error).toBeTruthy();
    const { data } = await as.carl.from("group_members")
      .update({ role: "admin" }).eq("group_id", groupId).eq("profile_id", profileOf.carl).select();
    expect(data ?? []).toHaveLength(0);
  });
});

describe("admin functions (people and groups)", () => {
  type ImportResult = { status: string; profile_id?: string; error?: string };

  it("only group admins can import people into their group", async () => {
    const { error } = await as.carl.rpc("import_people", { p_group_ids: [groupId], p_rows: [] });
    expect(error?.code).toBe("42501");
    const { error: noGroup } = await as.admin.rpc("import_people", { p_group_ids: [], p_rows: [] });
    expect(noGroup?.code).toBe("42501"); // without a group: site admins only
  });

  it("creates new people and reuses existing ones by email", async () => {
    const rows = [
      { first_name: "Nuno", last_name: `Test ${run}`, emails: [mail("nuno")], phones: ["+351 911 111 111"], nicknames: ["Nunão"] },
      { first_name: "Whoever", last_name: "Else", emails: [mail("bea").toUpperCase()] },
      { first_name: "", last_name: "" },
    ];
    const results = ok(await as.admin.rpc("import_people", { p_group_ids: [groupId], p_rows: rows })) as ImportResult[];
    expect(results.map((r) => r.status)).toEqual(["created", "existing", "error"]);
    expect(results[1].profile_id).toBe(profileOf.bea);
    profileOf.nuno = results[0].profile_id!;
    const member = ok(await service.from("group_members").select("role").eq("group_id", groupId).eq("profile_id", profileOf.nuno));
    expect(member).toEqual([{ role: "member" }]);
    const nick = ok(await service.from("profile_nicknames").select("nickname").eq("profile_id", profileOf.nuno));
    expect(nick).toEqual([{ nickname: "Nunão" }]);
  });

  it("group admins add phones; emails work at once only for people they fully manage", async () => {
    const addEmail = (pid: string, name: string, who: Db = as.admin) =>
      who.rpc("admin_add_contact", { p_profile_id: pid, p_kind: "email", p_value: mail(name), p_group_id: groupId });
    const pending = async (name: string) =>
      ok(await service.from("profile_emails").select("pending").eq("email", mail(name)).single()).pending;

    // nuno: never logged in, only in a group the admin runs -> works straight away.
    expect((await addEmail(profileOf.nuno, "nuno2")).error).toBeNull();
    expect(await pending("nuno2")).toBe(false);
    // bea has logged in -> pending; members can't add emails at all.
    expect((await addEmail(profileOf.bea, "hijack")).error).toBeNull();
    expect(await pending("hijack")).toBe(true);
    expect((await addEmail(profileOf.nuno, "carl-adds", as.carl)).error?.code).toBe("42501");
    const phone = await as.admin.rpc("admin_add_contact", { p_profile_id: profileOf.bea, p_kind: "phone", p_value: "+351 922 222 222", p_group_id: groupId });
    expect(phone.error).toBeNull();
    // Without a group: site admins only.
    const noGroup = await as.admin.rpc("admin_add_contact", { p_profile_id: profileOf.bea, p_kind: "phone", p_value: "+351 944 444 444" });
    expect(noGroup.error?.code).toBe("42501");
  });

  it("a pending email does not log anyone in until the person approves it", async () => {
    const hijacker = await login("hijack");
    const { data: me } = await hijacker.rpc("my_admin_groups"); // any call; check the link instead
    expect(me).toEqual([]);
    const linkedBefore = ok(await service.from("profile_logins").select("profile_id").eq("user_id", userIds.at(-1)!));
    expect(linkedBefore).toHaveLength(0);

    const row = ok(await service.from("profile_emails").select("id").eq("email", mail("hijack")).single());
    // Only the person (or a site admin) reviews it — not the group admin who added it.
    expect((await as.admin.rpc("review_email", { p_email_id: row.id, p_approve: true })).error?.code).toBe("42501");
    expect((await as.bea.rpc("review_email", { p_email_id: row.id, p_approve: true })).error).toBeNull();
    const linkedAfter = ok(await service.from("profile_logins").select("profile_id").eq("user_id", userIds.at(-1)!));
    expect(linkedAfter).toEqual([{ profile_id: profileOf.bea }]);
  });

  it("the person can reject a pending email", async () => {
    ok(await as.admin.rpc("admin_add_contact", { p_profile_id: profileOf.bea, p_kind: "email", p_value: mail("nope"), p_group_id: groupId }));
    const row = ok(await service.from("profile_emails").select("id").eq("email", mail("nope")).single());
    expect((await as.bea.rpc("review_email", { p_email_id: row.id, p_approve: false })).error).toBeNull();
    expect(ok(await service.from("profile_emails").select("id").eq("id", row.id))).toHaveLength(0);
  });

  it("adding someone by email to another group reveals nothing else about them", async () => {
    // carl runs his own group and adds bea, whose email he knows.
    const carlGroup = ok(await as.carl.rpc("create_group", { p_name: `Carl ${run}` }));
    try {
      const addBea = { p_group_ids: [carlGroup], p_rows: [{ first_name: "B", last_name: "B", emails: [mail("bea")], phones: ["+351 955 555 555"], nicknames: ["Bia"] }] };
      // bea has a login and isn't in carl's group: she gets an invite, nothing changes yet.
      const [invited] = ok(await as.carl.rpc("import_people", addBea)) as ImportResult[];
      expect(invited).toMatchObject({ status: "invited", profile_id: profileOf.bea });
      expect(await count(service.from("group_members").select("profile_id").eq("group_id", carlGroup).eq("profile_id", profileOf.bea))).toBe(0);
      expect(await count(service.from("profile_phones").select("id").eq("profile_id", profileOf.bea).eq("phone", "+351 955 555 555"))).toBe(0);
      const [inv] = ok(await as.bea.rpc("my_group_invites"));
      expect(inv).toMatchObject({ group_id: carlGroup, group_name: `Carl ${run}`, invited_by_name: `carl Test ${run}` });
      ok(await as.bea.rpc("respond_group_invite", { p_id: inv.id, p_accept: true }));

      // Now she's in: the same import goes through.
      const [res] = ok(await as.carl.rpc("import_people", addBea)) as ImportResult[];
      expect(res).toMatchObject({ status: "existing", profile_id: profileOf.bea });

      const emails = ok(await as.carl.from("profile_emails").select("email").eq("profile_id", profileOf.bea));
      expect(emails.map((e) => e.email)).toEqual([mail("bea")]); // only the one he typed
      const phones = ok(await as.carl.from("profile_phones").select("phone").eq("profile_id", profileOf.bea));
      expect(phones.map((p) => p.phone)).toEqual(["+351 955 555 555"]); // not G's phones
      // ...and G's admin does not see what carl added in his group.
      const adminPhones = ok(await as.admin.from("profile_phones").select("phone").eq("profile_id", profileOf.bea));
      expect(adminPhones.map((p) => p.phone)).not.toContain("+351 955 555 555");
      const adminNicks = ok(await as.admin.from("profile_nicknames").select("nickname").eq("profile_id", profileOf.bea));
      expect(adminNicks.map((n) => n.nickname)).not.toContain("Bia");

      // Adding to several groups at once needs admin rights in every one of them.
      const both = { p_group_ids: [carlGroup, groupId], p_rows: [{ first_name: "Two", last_name: `Groups ${run}`, phones: ["+351 966 666 666"], nicknames: ["Dois"] }] };
      expect((await as.carl.rpc("import_people", both)).error?.code).toBe("42501");
      ok(await service.from("group_members").insert({ group_id: carlGroup, profile_id: profileOf.admin, role: "admin" }));
      const [two] = ok(await as.admin.rpc("import_people", both)) as ImportResult[];
      const groupsOf = ok(await service.from("group_members").select("group_id").eq("profile_id", two.profile_id!));
      expect(groupsOf.map((g) => g.group_id).sort()).toEqual([carlGroup, groupId].sort());
      const twoPhone = ok(await service.from("profile_phones").select("shared_with").eq("profile_id", two.profile_id!).single());
      expect([...twoPhone.shared_with].sort()).toEqual([carlGroup, groupId].sort());
      const twoNicks = ok(await service.from("profile_nicknames").select("group_id").eq("profile_id", two.profile_id!));
      expect(twoNicks.map((n) => n.group_id).sort()).toEqual([carlGroup, groupId].sort());
      await service.from("profiles").delete().eq("id", two.profile_id!);
      await service.from("group_members").delete().eq("group_id", carlGroup).eq("profile_id", profileOf.admin);

      // bea decides to share her G phone with carl's group too; carl can't change her sharing.
      const gPhone = ok(await service.from("profile_phones").select("id, shared_with")
        .eq("profile_id", profileOf.bea).eq("phone", "+351 900 000 000").single());
      expect((await as.carl.rpc("set_contact_sharing", { p_kind: "phone", p_id: gPhone.id, p_group_ids: [carlGroup] })).error?.code).toBe("42501");
      ok(await as.bea.rpc("set_contact_sharing", { p_kind: "phone", p_id: gPhone.id, p_group_ids: [groupId, carlGroup] }));
      expect(await count(as.carl.from("profile_phones").select("id").eq("id", gPhone.id))).toBe(1);
      // Taking it back is a request to carl's group (4d), until he approves.
      expect(ok(await as.bea.rpc("set_contact_sharing", { p_kind: "phone", p_id: gPhone.id, p_group_ids: [groupId] }))).toEqual([carlGroup]);
      expect(await count(as.carl.from("profile_phones").select("id").eq("id", gPhone.id))).toBe(1);
      const req = ok(await as.carl.from("removal_requests").select("id").eq("item_id", gPhone.id).eq("status", "open").single());
      ok(await as.carl.rpc("decide_removal", { p_request_id: req.id, p_approve: true, p_group_ids: [carlGroup] }));
      expect(await count(as.carl.from("profile_phones").select("id").eq("id", gPhone.id))).toBe(0);

      // A group admin can take a contact out of their own group, not out of someone else's.
      const email = ok(await service.from("profile_emails").select("id").eq("email", mail("bea")).single());
      expect((await as.admin.rpc("unshare_contact", { p_kind: "email", p_id: email.id, p_group_id: carlGroup })).error?.code).toBe("42501");
      ok(await as.carl.rpc("unshare_contact", { p_kind: "email", p_id: email.id, p_group_id: carlGroup }));
      expect(await count(as.carl.from("profile_emails").select("id").eq("id", email.id))).toBe(0);
      expect(await count(as.admin.from("profile_emails").select("id").eq("id", email.id))).toBe(1);
    } finally {
      await service.from("profile_phones").delete().eq("profile_id", profileOf.bea).eq("phone", "+351 955 555 555");
      await service.from("groups").delete().eq("id", carlGroup);
    }
  });

  it("invites: group admins add nobody directly; the person accepts or declines", async () => {
    const carlGroup = ok(await as.carl.rpc("create_group", { p_name: `Carl inv ${run}` }));
    try {
      // No side doors: no direct insert, and no turning a membership row into someone else.
      expect((await as.carl.from("group_members").insert({ group_id: carlGroup, profile_id: profileOf.dora, role: "member" })).error).not.toBeNull();
      expect((await as.carl.from("group_members").update({ profile_id: profileOf.dora }).eq("group_id", carlGroup).eq("profile_id", profileOf.carl)).error).not.toBeNull();
      expect(await count(service.from("group_members").select("profile_id").eq("group_id", carlGroup).eq("profile_id", profileOf.dora))).toBe(0);

      const invite = () => as.carl.rpc("import_people", { p_group_ids: [carlGroup], p_rows: [{ first_name: "D", last_name: "D", emails: [mail("dora")] }] });
      expect((ok(await invite()) as ImportResult[])[0].status).toBe("invited");
      const note = ok(await service.from("notifications").select("data").eq("profile_id", profileOf.dora).eq("kind", "group_invite"));
      expect(note).toEqual([{ data: { group: `Carl inv ${run}`, by: `carl Test ${run}` } }]);
      // Group admins see it (with the name) and can take it back; others see nothing.
      const pending = ok(await as.carl.rpc("group_invites_of", { p_group_id: carlGroup }));
      expect(pending.map((i) => i.name)).toEqual([`dora Test ${run}`]);
      expect(ok(await as.admin.rpc("group_invites_of", { p_group_id: carlGroup }))).toHaveLength(0);
      expect(await count(as.bea.from("group_invites").select("id"))).toBe(0);
      ok(await as.carl.from("group_invites").delete().eq("id", pending[0].id));
      expect(ok(await as.dora.rpc("my_group_invites"))).toHaveLength(0);

      // Invited again; dora declines; nobody else can answer for her.
      ok(await invite());
      const [inv] = ok(await as.dora.rpc("my_group_invites"));
      expect((await as.carl.rpc("respond_group_invite", { p_id: inv.id, p_accept: true })).error?.code).toBe("P0002");
      ok(await as.dora.rpc("respond_group_invite", { p_id: inv.id, p_accept: false }));
      expect(await count(service.from("group_members").select("profile_id").eq("group_id", carlGroup).eq("profile_id", profileOf.dora))).toBe(0);

      // A guest of carl's group can't be merged into someone who isn't in it (bea).
      const [guest] = ok(await as.carl.rpc("import_people", { p_group_ids: [carlGroup], p_rows: [{ first_name: "", last_name: "", nicknames: [`Bia? ${run}`] }] })) as ImportResult[];
      expect(guest.status).toBe("guest");
      expect((await as.carl.rpc("merge_profiles", { p_from: guest.profile_id!, p_into: profileOf.bea })).error?.code).toBe("42501");
      await service.from("profiles").delete().eq("id", guest.profile_id!);

      // Site admins still add people directly.
      ok(await service.from("site_admins").insert({ profile_id: profileOf.admin }));
      try {
        const [direct] = ok(await as.admin.rpc("import_people", { p_group_ids: [carlGroup], p_rows: [{ first_name: "D", last_name: "D", emails: [mail("dora")] }] })) as ImportResult[];
        expect(direct.status).toBe("existing");
        expect(await count(service.from("group_members").select("profile_id").eq("group_id", carlGroup).eq("profile_id", profileOf.dora))).toBe(1);
      } finally {
        await service.from("site_admins").delete().eq("profile_id", profileOf.admin);
      }
    } finally {
      await service.from("notifications").delete().eq("profile_id", profileOf.dora);
      await service.from("groups").delete().eq("id", carlGroup);
    }
  });

  it("people without first and last name are added as guests", async () => {
    const rows = [
      { first_name: "Pedro", last_name: "", emails: [mail("pedro")], phones: ["+351 988 888 888"] },
      { first_name: "", last_name: "", nicknames: [`Tio ${run}`] },
      { first_name: "", last_name: "" },
    ];
    const res = ok(await as.admin.rpc("import_people", { p_group_ids: [groupId], p_rows: rows })) as (ImportResult & { skipped?: string[] })[];
    expect(res.map((r) => r.status)).toEqual(["guest", "guest", "error"]);
    expect(res[0].skipped).toEqual([mail("pedro"), "+351 988 888 888"]);
    const made = ok(await service.from("profiles").select("id, first_name, is_guest, profile_emails!profile_emails_profile_id_fkey(id), profile_phones(id), profile_nicknames(nickname)").in("id", [res[0].profile_id!, res[1].profile_id!]).order("first_name"));
    expect(made.map((p) => [p.first_name, p.is_guest, p.profile_emails.length, p.profile_phones.length, p.profile_nicknames.map((n) => n.nickname)])).toEqual([
      ["", true, 0, 0, [`Tio ${run}`]],
      ["Pedro", true, 0, 0, []],
    ]);
    await service.from("profiles").delete().in("id", [res[0].profile_id!, res[1].profile_id!]);
  });

  it("lists the groups someone administers and whether people have logged in", async () => {
    const mine = ok(await as.admin.rpc("my_admin_groups"));
    expect(mine.map((g) => g.id)).toContain(groupId);
    expect(ok(await as.carl.rpc("my_admin_groups"))).toHaveLength(0);
    expect(ok(await as.admin.rpc("profile_has_login", { p_profile_id: profileOf.bea }))).toBe(true);
    expect(ok(await as.admin.rpc("profile_has_login", { p_profile_id: profileOf.nuno }))).toBe(false);
  });

  it("anyone with a profile creates groups (becoming admin), a few per hour", async () => {
    const created: string[] = [];
    try {
      for (let i = 1; i <= 3; i++) {
        created.push(ok(await as.dora.rpc("create_group", { p_name: `Dora ${i}` })));
      }
      expect(ok(await as.dora.rpc("my_admin_groups")).map((g) => g.id).sort()).toEqual([...created].sort());
      const fourth = await as.dora.rpc("create_group", { p_name: "Dora 4" });
      expect(fourth.error?.code).toBe("P0429");
      expect((await anon.rpc("create_group", { p_name: "Anon" })).error).not.toBeNull();
    } finally {
      if (created.length) await service.from("groups").delete().in("id", created);
    }
  });
});


describe("creating sessions from ticket PDFs", () => {
  const screening = (title: string) => ({
    film_title: title, film_format: "IMAX", cinema: "Cinemas NOS Test", room: "Sala 1",
    starts_at: "2030-02-01T21:00:00Z", ends_at: "2030-02-01T23:30:00Z",
  });
  const ticket = (row: string, seat: number, code: string) => ({
    nos_uuid: code, row, seat, ticket_type: "Normal", price_cents: 750, page: 0, top: 210, sha256: "abc",
  });
  const created: string[] = [];
  afterAll(async () => {
    if (created.length) await service.from("sessions").delete().in("id", created);
  });

  it("follows the group's 'who can create sessions' setting", async () => {
    expect(ok(await as.admin.rpc("my_session_groups")).map((g) => g.id)).toContain(groupId);
    expect(ok(await as.carl.rpc("my_session_groups"))).toHaveLength(0);
    const denied = await as.carl.rpc("create_session", { p_session: screening("Nope"), p_group_ids: [groupId] });
    expect(denied.error?.code).toBe("42501");
    expect((await as.dora.rpc("create_session", { p_session: screening("Nope"), p_group_ids: [] })).error?.code).toBe("22023");

    ok(await service.from("groups").update({ session_creation: "members" }).eq("id", groupId));
    try {
      expect(ok(await as.carl.rpc("my_session_groups")).map((g) => g.id)).toContain(groupId);
    } finally {
      ok(await service.from("groups").update({ session_creation: "admins" }).eq("id", groupId));
    }
  });

  it("creates the session, hosts it, and adds tickets once", async () => {
    const sid = ok(await as.admin.rpc("create_session", { p_session: screening(`Upload ${run}`), p_group_ids: [groupId] }));
    created.push(sid);
    expect(ok(await as.admin.rpc("is_host", { p_session_id: sid }))).toBe(true);
    expect(ok(await as.bea.rpc("is_host", { p_session_id: sid }))).toBe(false);
    const lists = ok(await service.from("session_lists").select("is_main").eq("session_id", sid));
    expect(lists).toEqual([{ is_main: true }]);

    const code = (n: number) => `${run}-ticket-${n}`;
    const args = { p_session_id: sid, p_files: [{ sha256: "abc" }], p_tickets: [ticket("J", 15, code(1)), ticket("J", 16, code(2))] };
    const first = ok(await as.admin.rpc("add_session_tickets", args)) as {
      files: { id: string; storage_path: string }[];
      tickets: { status: string; id: string }[];
    };
    expect(first.tickets.map((t) => t.status)).toEqual(["created", "created"]);
    expect(first.files[0].storage_path).toBe(`${sid}/${first.files[0].id}.pdf`);
    const again = ok(await as.admin.rpc("add_session_tickets", args)) as typeof first;
    expect(again.tickets.map((t) => t.status)).toEqual(["existing", "existing"]);
    expect(again.files[0].id).toBe(first.files[0].id);
    const prices = ok(await as.admin.from("ticket_prices").select("price_cents").in("ticket_id", first.tickets.map((t) => t.id)));
    expect(prices).toHaveLength(2);

    // Members can't add tickets; the same ticket can't go into another session.
    expect((await as.bea.rpc("add_session_tickets", args)).error?.code).toBe("42501");
    const sid2 = ok(await as.admin.rpc("create_session", { p_session: screening(`Other ${run}`), p_group_ids: [groupId] }));
    created.push(sid2);
    const dup = await as.admin.rpc("add_session_tickets", { ...args, p_session_id: sid2 });
    expect(dup.error?.code).toBe("P0409");

    // find_tickets: hosts see where a code is; outsiders only that it exists.
    const seen = ok(await as.admin.rpc("find_tickets", { p_uuids: [code(1), "nope"] }));
    expect(seen).toEqual([{ nos_uuid: code(1), session_id: sid }]);
    expect(ok(await as.dora.rpc("find_tickets", { p_uuids: [code(1)] }))).toEqual([{ nos_uuid: code(1), session_id: null }]);
  });

  it("saves the list: ticket order, locked seats, freed seats, newcomers first free", async () => {
    const sid = ok(await as.admin.rpc("create_session", { p_session: screening(`List ${run}`), p_group_ids: [groupId] }));
    created.push(sid);
    const code = (n: number) => `${run}-list-${n}`;
    ok(await as.admin.rpc("add_session_tickets", {
      p_session_id: sid,
      p_files: [{ sha256: "abc" }],
      p_tickets: [ticket("AA", 1, code(1)), ticket("J", 16, code(2)), ticket("J", 15, code(3)), ticket("K", 3, code(4))],
    }));
    const save = (entries: { name: string; profile_id: string | null }[], who: Db = as.admin) =>
      who.rpc("save_session_list", { p_session_id: sid, p_entries: entries });
    const seats = async () => {
      const rows = ok(await service.from("tickets").select("seat_row, seat_number, attendee:attendees!tickets_attendee_id_fkey(raw_name)").eq("session_id", sid));
      return Object.fromEntries(rows.map((t) => [`${t.seat_row}${t.seat_number}`, t.attendee?.raw_name ?? null]));
    };
    // carl is a group admin for this test: being put on the list makes him a host.
    ok(await service.from("group_members").update({ role: "admin" }).eq("group_id", groupId).eq("profile_id", profileOf.carl));
    try {
      expect(ok(await as.carl.rpc("is_host", { p_session_id: sid }))).toBe(false); // no implicit hosts
      ok(await save([
        { name: "Bea", profile_id: profileOf.bea },
        { name: "Zé", profile_id: null },
        { name: "Carl", profile_id: profileOf.carl },
      ]));
      expect(await seats()).toEqual({ J15: "Bea", J16: "Zé", K3: "Carl", AA1: null });
      expect(ok(await as.carl.rpc("is_host", { p_session_id: sid }))).toBe(true);

      // Removed as host, he stays removed when the list is saved again.
      ok(await service.from("session_hosts").delete().eq("session_id", sid).eq("profile_id", profileOf.carl));
      ok(await save([
        { name: "Nova", profile_id: null },
        { name: "Carl", profile_id: profileOf.carl },
        { name: "Bea", profile_id: profileOf.bea },
      ]));
      // Zé left (J16 freed); Nova, though first on the list, takes the first free seat.
      expect(await seats()).toEqual({ J15: "Bea", J16: "Nova", K3: "Carl", AA1: null });
      expect(ok(await as.carl.rpc("is_host", { p_session_id: sid }))).toBe(false);

      const five = Array.from({ length: 5 }, (_, i) => ({ name: `P${i}`, profile_id: null }));
      expect((await save(five)).error?.code).toBe("P0413");
      expect((await save([{ name: "A", profile_id: profileOf.bea }, { name: "B", profile_id: profileOf.bea }])).error?.code).toBe("22023");
      expect((await save([{ name: "Dora", profile_id: profileOf.dora }])).error?.code).toBe("22023"); // not in the groups
      expect((await save([], as.bea)).error?.code).toBe("42501");
      expect(await seats()).toEqual({ J15: "Bea", J16: "Nova", K3: "Carl", AA1: null }); // failed saves change nothing

      // Hosts move/swap seats by hand.
      const ids = Object.fromEntries(ok(await service.from("tickets").select("id, seat_row, seat_number").eq("session_id", sid))
        .map((t) => [`${t.seat_row}${t.seat_number}`, t.id]));
      expect((await as.bea.rpc("swap_seats", { p_ticket_a: ids.J15, p_ticket_b: ids.AA1 })).error?.code).toBe("42501");
      ok(await as.admin.rpc("swap_seats", { p_ticket_a: ids.J15, p_ticket_b: ids.AA1 }));
      ok(await as.admin.rpc("swap_seats", { p_ticket_a: ids.J16, p_ticket_b: ids.K3 }));
      expect(await seats()).toEqual({ J15: null, J16: "Carl", K3: "Nova", AA1: "Bea" });

      // Guests are profiles: in the session's group, no contacts.
      const novaAtt = ok(await service.from("attendees").select("id, profile_id, match_status").eq("session_id", sid).eq("raw_name", "Nova").single());
      const guest = ok(await service.from("profiles").select("id, first_name, last_name, is_guest").eq("id", novaAtt.profile_id!).single());
      expect(guest).toMatchObject({ first_name: "", last_name: "", is_guest: true }); // just a nickname
      // The typed name is the guest's nickname in the session's group, not everywhere.
      expect(ok(await service.from("profile_nicknames").select("nickname, group_id").eq("profile_id", guest.id))).toEqual([{ nickname: "Nova", group_id: groupId }]);
      expect(novaAtt.match_status).toBe("guest");
      expect(ok(await service.from("group_members").select("group_id").eq("profile_id", guest.id))).toEqual([{ group_id: groupId }]);
      const contact = await as.admin.rpc("admin_add_contact", { p_profile_id: guest.id, p_kind: "phone", p_value: "+351 977 777 777", p_group_id: groupId });
      expect(contact.error?.code).toBe("22023");
      // Saving the same guest again keeps the same profile and seat.
      ok(await save([
        { name: "Nova", profile_id: null },
        { name: "Carl", profile_id: profileOf.carl },
        { name: "Bea", profile_id: profileOf.bea },
      ]));
      expect(ok(await service.from("attendees").select("profile_id").eq("id", novaAtt.id).single()).profile_id).toBe(guest.id);
      expect(await seats()).toEqual({ J15: null, J16: "Carl", K3: "Nova", AA1: "Bea" });

      // Merging the guest into a real person: warned about sessions where both are listed.
      const sid2 = ok(await as.admin.rpc("create_session", { p_session: screening(`List2 ${run}`), p_group_ids: [groupId] }));
      created.push(sid2);
      ok(await as.admin.rpc("add_session_tickets", {
        p_session_id: sid2, p_files: [{ sha256: "abc" }], p_tickets: [ticket("A", 1, code(11)), ticket("A", 2, code(12))],
      }));
      ok(await as.admin.rpc("save_session_list", {
        p_session_id: sid2,
        p_entries: [{ name: "Nova", profile_id: guest.id }, { name: "Dora?", profile_id: profileOf.bea }],
      }));
      expect((await as.bea.rpc("merge_conflicts", { p_from: guest.id, p_into: profileOf.bea })).error?.code).toBe("42501");
      const conflicts = ok(await as.admin.rpc("merge_conflicts", { p_from: guest.id, p_into: profileOf.bea }));
      expect(conflicts.map((c) => [c.session_id, c.guest_seat]).sort()).toEqual([[sid, "K3"], [sid2, "A1"]].sort());
      expect(ok(await as.admin.rpc("merge_conflicts", { p_from: guest.id, p_into: profileOf.carl })).map((c) => c.session_id)).toEqual([sid]);

      // Into carl: he is only on the first session, so the guest's place there is dropped.
      expect(ok(await as.admin.rpc("merge_profiles", { p_from: guest.id, p_into: profileOf.carl }))).toBe(1);
      expect(ok(await service.from("profiles").select("id").eq("id", guest.id))).toHaveLength(0);
      expect(await seats()).toEqual({ J15: null, J16: "Carl", K3: null, AA1: "Bea" });
      const carlIn2 = ok(await service.from("attendees").select("raw_name, match_status").eq("session_id", sid2).eq("profile_id", profileOf.carl));
      expect(carlIn2).toEqual([{ raw_name: "Nova", match_status: "matched" }]);
      const carlNicks = ok(await service.from("profile_nicknames").select("nickname, group_id").eq("profile_id", profileOf.carl));
      expect(carlNicks).toContainEqual({ nickname: "Nova", group_id: groupId });
      expect(carlNicks).not.toContainEqual({ nickname: "Nova", group_id: null });

      // Another guest made into a real profile.
      ok(await save([{ name: "Tia Rosa", profile_id: null }, { name: "Carl", profile_id: profileOf.carl }]));
      const rosa = ok(await service.from("attendees").select("profile_id").eq("session_id", sid).eq("raw_name", "Tia Rosa").single()).profile_id!;
      expect((await as.bea.rpc("make_profile_real", { p_profile_id: rosa, p_first: "Rosa", p_last: "Silva" })).error?.code).toBe("42501");
      expect((await as.admin.rpc("make_profile_real", { p_profile_id: rosa, p_first: "Rosa", p_last: "" })).error?.code).toBe("22023");
      ok(await as.admin.rpc("make_profile_real", { p_profile_id: rosa, p_first: "Rosa", p_last: `Silva ${run}` }));
      profileOf.rosa = rosa;
      expect(ok(await service.from("profiles").select("is_guest").eq("id", rosa).single()).is_guest).toBe(false);
      expect(ok(await service.from("profile_nicknames").select("nickname, group_id").eq("profile_id", rosa))).toEqual([{ nickname: "Tia Rosa", group_id: groupId }]);
      ok(await as.admin.rpc("admin_add_contact", { p_profile_id: rosa, p_kind: "phone", p_value: "+351 977 777 777", p_group_id: groupId }));

      // With the group's admins_auto_host off, an admin put on a list is not made host.
      ok(await service.from("groups").update({ admins_auto_host: false }).eq("id", groupId));
      ok(await save([{ name: "Rosa", profile_id: rosa }]));
      ok(await save([{ name: "Rosa", profile_id: rosa }, { name: "Carl", profile_id: profileOf.carl }]));
      expect(ok(await as.carl.rpc("is_host", { p_session_id: sid }))).toBe(false);
    } finally {
      await service.from("groups").update({ admins_auto_host: true }).eq("id", groupId);
      await service.from("group_members").update({ role: "member" }).eq("group_id", groupId).eq("profile_id", profileOf.carl);
      const guests = ok(await service.from("group_members").select("profile:profiles!inner(id, is_guest)").eq("group_id", groupId).eq("profile.is_guest", true));
      const ids = guests.flatMap((g) => (g.profile ? [g.profile.id] : []));
      if (ids.length) await service.from("profiles").delete().in("id", ids);
    }
  });

  it("a session keeps at least one group", async () => {
    const sid = ok(await as.admin.rpc("create_session", { p_session: screening(`Groups ${run}`), p_group_ids: [groupId] }));
    created.push(sid);
    const last = await as.admin.rpc("set_session_group", { p_session_id: sid, p_group_id: groupId, p_linked: false });
    expect(last.error?.code).toBe("P0422");
  });
});

describe("removal requests", () => {
  const phoneOf = async (pid: string, phone: string) =>
    (await service.from("profile_phones").select("id, shared_with").eq("profile_id", pid).eq("phone", phone).maybeSingle()).data;
  const addPhone = async (pid: string, phone: string, groups: string[]) =>
    ok(await service.from("profile_phones").insert({ profile_id: pid, phone, shared_with: groups }).select("id").single()).id;
  const removal = (who: string, kind: string, id: string) => as[who].rpc("request_removal", { p_kind: kind, p_id: id });
  const openRequest = async (itemId: string) =>
    (await service.from("removal_requests").select("id, status, remove_item, removal_request_groups(group_id, status)").eq("item_id", itemId).eq("status", "open").maybeSingle()).data;

  it("something no group sees goes at once; nobody deletes directly", async () => {
    const id = await addPhone(profileOf.bea, "+351 911 000 001", []);
    const r = ok(await removal("bea", "phone", id)) as { status: string };
    expect(r.status).toBe("removed");
    expect(await phoneOf(profileOf.bea, "+351 911 000 001")).toBeNull();

    // Shared with G: deleting the row straight away is not allowed.
    const shared = await addPhone(profileOf.bea, "+351 911 000 002", [groupId]);
    expect(await count(as.bea.from("profile_phones").delete().eq("id", shared).select("id"))).toBe(0);
    expect((await removal("carl", "phone", shared)).error?.code).toBe("42501");
    await service.from("profile_phones").delete().eq("id", shared);
  });

  it("a group's admins approve or refuse for their group; the person can cancel", async () => {
    const id = await addPhone(profileOf.bea, "+351 911 000 003", [groupId]);
    const r = ok(await removal("bea", "phone", id)) as { status: string; waiting: string[] };
    expect(r).toEqual({ status: "pending", waiting: [groupId] });
    const req = (await openRequest(id))!;
    // The admin sees it, other members don't.
    expect(await count(as.admin.from("removal_requests").select("id").eq("id", req.id))).toBe(1);
    expect(await count(as.carl.from("removal_requests").select("id").eq("id", req.id))).toBe(0);
    expect((await as.carl.rpc("decide_removal", { p_request_id: req.id, p_approve: true, p_group_ids: [groupId] })).error?.code).toBe("42501");

    // Cancelled: the phone stays.
    ok(await as.bea.rpc("cancel_removal", { p_request_id: req.id }));
    expect((await phoneOf(profileOf.bea, "+351 911 000 003"))?.shared_with).toEqual([groupId]);

    // Refused: stays too.
    ok(await removal("bea", "phone", id));
    const req2 = (await openRequest(id))!;
    ok(await as.admin.rpc("decide_removal", { p_request_id: req2.id, p_approve: false, p_group_ids: [groupId] }));
    expect(await openRequest(id)).toBeNull();
    expect((await phoneOf(profileOf.bea, "+351 911 000 003"))?.shared_with).toEqual([groupId]);

    // Approved: gone.
    ok(await removal("bea", "phone", id));
    ok(await as.admin.rpc("decide_removal", { p_request_id: (await openRequest(id))!.id, p_approve: true, p_group_ids: [groupId] }));
    expect(await phoneOf(profileOf.bea, "+351 911 000 003")).toBeNull();
  });

  it("several groups: each decides for itself; a refusal keeps it only there", async () => {
    const h = ok(await service.from("groups").insert({ name: `H ${run}` }).select("id").single()).id;
    try {
      ok(await service.from("group_members").insert([
        { group_id: h, profile_id: profileOf.carl, role: "admin" },
        { group_id: h, profile_id: profileOf.bea, role: "member" },
      ]));

      // A phone in G and H: G's admin approves → no longer in G; H's approves → deleted.
      const id = await addPhone(profileOf.bea, "+351 911 000 004", [groupId, h]);
      const r = ok(await removal("bea", "phone", id)) as { waiting: string[] };
      expect(r.waiting.sort()).toEqual([groupId, h].sort());
      const req = (await openRequest(id))!;
      // Each admin only for their own group.
      expect((await as.admin.rpc("decide_removal", { p_request_id: req.id, p_approve: true, p_group_ids: [h] })).error?.code).toBe("42501");
      ok(await as.admin.rpc("decide_removal", { p_request_id: req.id, p_approve: true, p_group_ids: [groupId] }));
      expect((await phoneOf(profileOf.bea, "+351 911 000 004"))?.shared_with).toEqual([h]);
      ok(await as.carl.rpc("decide_removal", { p_request_id: req.id, p_approve: true, p_group_ids: [h] }));
      expect(await phoneOf(profileOf.bea, "+351 911 000 004")).toBeNull();

      // A global nickname: G approves, H refuses → it becomes a nickname of H only, same age.
      const nick = ok(await service.from("profile_nicknames").insert({ profile_id: profileOf.bea, nickname: `Bia ${run}`, created_at: "2026-01-01T00:00:00Z" }).select("id").single()).id;
      ok(await removal("bea", "nickname", nick));
      const nreq = (await openRequest(nick))!;
      ok(await as.admin.rpc("decide_removal", { p_request_id: nreq.id, p_approve: true, p_group_ids: [groupId] }));
      // Still global until everyone has decided.
      expect(ok(await service.from("profile_nicknames").select("group_id").eq("id", nick))).toEqual([{ group_id: null }]);
      ok(await as.carl.rpc("decide_removal", { p_request_id: nreq.id, p_approve: false, p_group_ids: [h] }));
      const left = ok(await service.from("profile_nicknames").select("group_id, created_at").eq("profile_id", profileOf.bea).eq("nickname", `Bia ${run}`));
      expect(left).toHaveLength(1);
      expect(left[0].group_id).toBe(h);
      expect(new Date(left[0].created_at).toISOString()).toBe("2026-01-01T00:00:00.000Z");

      // A group nickname needs only that group; an admin's own decision is immediate.
      const gnick = ok(await service.from("profile_nicknames").insert({ profile_id: profileOf.carl, nickname: `Carlão ${run}`, group_id: h }).select("id").single()).id;
      expect((ok(await removal("carl", "nickname", gnick)) as { status: string }).status).toBe("removed");

      // Leaving a group settles its part.
      const id2 = await addPhone(profileOf.bea, "+351 911 000 005", [groupId, h]);
      ok(await removal("bea", "phone", id2));
      ok(await service.from("group_members").delete().eq("group_id", h).eq("profile_id", profileOf.bea));
      const rest = (await openRequest(id2))!;
      expect(rest.removal_request_groups.find((g) => g.group_id === h)?.status).toBe("approved");
      ok(await as.admin.rpc("decide_removal", { p_request_id: rest.id, p_approve: true, p_group_ids: [groupId] }));
      expect(await phoneOf(profileOf.bea, "+351 911 000 005")).toBeNull();
    } finally {
      await service.from("groups").delete().eq("id", h);
      await service.from("profile_nicknames").delete().eq("profile_id", profileOf.bea).eq("nickname", `Bia ${run}`);
    }
  });

  it("sharing chips: adding is immediate, taking a group away is a request", async () => {
    const id = await addPhone(profileOf.bea, "+351 911 000 006", []);
    expect(ok(await as.bea.rpc("set_contact_sharing", { p_kind: "phone", p_id: id, p_group_ids: [groupId] }))).toEqual([]);
    expect((await phoneOf(profileOf.bea, "+351 911 000 006"))?.shared_with).toEqual([groupId]);
    expect(ok(await as.bea.rpc("set_contact_sharing", { p_kind: "phone", p_id: id, p_group_ids: [] }))).toEqual([groupId]);
    expect((await phoneOf(profileOf.bea, "+351 911 000 006"))?.shared_with).toEqual([groupId]);
    // Ticking it again cancels the request.
    expect(ok(await as.bea.rpc("set_contact_sharing", { p_kind: "phone", p_id: id, p_group_ids: [groupId] }))).toEqual([]);
    expect(await openRequest(id)).toBeNull();
    // Approved by the admin, or the admin unsharing it themselves, settles it.
    ok(await as.bea.rpc("set_contact_sharing", { p_kind: "phone", p_id: id, p_group_ids: [] }));
    ok(await as.admin.rpc("unshare_contact", { p_kind: "phone", p_id: id, p_group_id: groupId }));
    expect(await openRequest(id)).toBeNull();
    expect((await phoneOf(profileOf.bea, "+351 911 000 006"))?.shared_with).toEqual([]);
    // The admin's own contact in their group: immediate.
    const mine = await addPhone(profileOf.admin, "+351 911 000 007", [groupId]);
    expect(ok(await as.admin.rpc("set_contact_sharing", { p_kind: "phone", p_id: mine, p_group_ids: [] }))).toEqual([]);
    await service.from("profile_phones").delete().in("id", [id, mine]);
  });

  it("emails: not my last one; the one I'm logged in with is fine and stops logging in", async () => {
    const only = ok(await service.from("profile_emails").select("id").eq("email", mail("dora")).single()).id;
    expect((await as.dora.rpc("request_removal", { p_kind: "email", p_id: only })).error?.code).toBe("P0423");

    // bea has other emails: removing the one this login uses is allowed, and unlinks it.
    ok(await service.from("profile_emails").insert({ profile_id: profileOf.bea, email: mail("bea3") }));
    const second = await login("bea3");
    const uid = ok(await second.auth.getUser()).user!.id;
    expect(ok(await service.from("profile_logins").select("profile_id").eq("user_id", uid))).toEqual([{ profile_id: profileOf.bea }]);
    const extra = ok(await service.from("profile_emails").select("id").eq("email", mail("bea3")).single()).id;
    expect((ok(await second.rpc("request_removal", { p_kind: "email", p_id: extra })) as { status: string }).status).toBe("removed");
    expect(ok(await service.from("profile_logins").select("profile_id").eq("user_id", uid))).toEqual([]);
    // The login knows why (for the "removed from your profile" message)…
    expect(await count(second.from("removed_logins").select("user_id"))).toBe(1);
    // …until it opens a profile again.
    ok(await service.from("profile_emails").insert({ profile_id: profileOf.bea, email: mail("bea3") }));
    expect(await count(second.from("removed_logins").select("user_id"))).toBe(0);
  });
});

describe("my seats", () => {
  it("each person gets only their own seats and sessions", async () => {
    const bea = ok(await as.bea.rpc("my_seats", { p_session_ids: [sessionId] }));
    expect(bea.map((t) => `${t.seat_row}${t.seat_number}`)).toEqual(["H1"]);
    expect(ok(await as.bea.rpc("my_sessions"))).toContain(sessionId);
    expect(ok(await as.carl.rpc("my_seats", { p_session_ids: [sessionId] }))).toEqual([]);
    expect(ok(await as.carl.rpc("my_sessions"))).not.toContain(sessionId);
    expect((await anon.rpc("my_seats", { p_session_ids: [sessionId] })).error).not.toBeNull();
  });
});

describe("ticket files I can open", () => {
  it("follows the list's ticket access; the access log only takes my own allowed actions", async () => {
    const seats = async (who: string) =>
      ok(await as[who].rpc("accessible_tickets", { p_session_id: sessionId })).map((t) => `${t.seat_row}${t.seat_number}${t.mine ? "*" : ""}`);
    try {
      ok(await service.from("session_lists").update({ ticket_access: "all" }).eq("id", listId));
      expect(await seats("bea")).toEqual(["H1*", "H2"]);
      expect(await seats("admin")).toEqual(["H1", "H2"]);
      expect(await seats("carl")).toEqual([]);
      ok(await service.from("session_lists").update({ ticket_access: "own" }).eq("id", listId));
      expect(await seats("bea")).toEqual(["H1*"]);

      const log = (who: string, ticket: string) =>
        as[who].from("access_log").insert({ session_id: sessionId, ticket_id: ticket, profile_id: profileOf[who], action: "view" });
      expect((await log("bea", t1)).error).toBeNull();
      expect((await log("bea", t2)).error).not.toBeNull();
      // Not in someone else's name.
      expect((await as.bea.from("access_log").insert({ session_id: sessionId, ticket_id: t1, profile_id: profileOf.carl, action: "view" })).error).not.toBeNull();
      // Hosts read the log, others don't.
      expect(await count(as.admin.from("access_log").select("id").eq("session_id", sessionId))).toBeGreaterThan(0);
      expect(await count(as.bea.from("access_log").select("id").eq("session_id", sessionId))).toBe(0);
    } finally {
      await service.from("session_lists").update({ ticket_access: "all" }).eq("id", listId);
    }
  });
});

describe("seat swaps and check-in", () => {
  it("follows the group's swap policy; changed seats drop requests; check-in", async () => {
    const sid = ok(await service.from("sessions").insert({ film_title: `Swaps ${run}`, cinema: "Cinemas NOS Test", starts_at: "2030-01-02T20:00:00Z" }).select("id").single()).id;
    try {
      ok(await service.from("session_groups").insert({ session_id: sid, group_id: groupId }));
      ok(await service.from("session_hosts").insert({ session_id: sid, profile_id: profileOf.admin }));
      const list = ok(await service.from("session_lists").insert({ session_id: sid, is_main: true }).select("id").single()).id;
      const [aBea, aCarl] = ok(await service.from("attendees").insert([
        { session_id: sid, list_id: list, position: 0, raw_name: "Bea", profile_id: profileOf.bea, match_status: "matched" },
        { session_id: sid, list_id: list, position: 1, raw_name: "Carl", profile_id: profileOf.carl, match_status: "matched" },
      ]).select("id, position").order("position")).map((a) => a.id);
      const [x1, x2, x3] = ok(await service.from("tickets").insert([
        { session_id: sid, list_id: list, seat_row: "X", seat_number: 1, crop_top: 0, attendee_id: aBea },
        { session_id: sid, list_id: list, seat_row: "X", seat_number: 2, crop_top: 0, attendee_id: aCarl },
        { session_id: sid, list_id: list, seat_row: "X", seat_number: 3, crop_top: 0 },
      ]).select("id, seat_number").order("seat_number")).map((t) => t.id);
      const seats = async () => Object.fromEntries(ok(await service.from("tickets").select("seat_number, attendee_id").eq("session_id", sid))
        .map((t) => [`X${t.seat_number}`, t.attendee_id === aBea ? "bea" : t.attendee_id === aCarl ? "carl" : null]));
      const open = async () => ok(await service.from("swap_requests").select("id").eq("session_id", sid).eq("status", "pending").single()).id;
      const policy = (p: "both" | "both_or_admin" | "admin") => service.from("groups").update({ swap_policy: p }).eq("id", groupId);

      // Default (both or admin): carl accepts.
      expect(ok(await as.bea.rpc("request_swap", { p_my_ticket: x1, p_their_ticket: x2 }))).toBe("pending");
      expect((await as.carl.rpc("request_swap", { p_my_ticket: x1, p_their_ticket: x2 })).error?.code).toBe("42501");
      let req = await open();
      expect(await count(as.carl.from("swap_requests").select("id").eq("id", req))).toBe(1);
      expect(await count(as.dora.from("swap_requests").select("id").eq("id", req))).toBe(0);
      expect(ok(await as.carl.rpc("respond_swap", { p_id: req, p_accept: true }))).toBe("applied");
      expect(await seats()).toEqual({ X1: "carl", X2: "bea", X3: null });
      // …or an admin approves.
      ok(await as.bea.rpc("request_swap", { p_my_ticket: x2, p_their_ticket: x1 }));
      expect(ok(await as.admin.rpc("decide_swap", { p_id: await open(), p_approve: true }))).toBe("applied");
      expect(await seats()).toEqual({ X1: "bea", X2: "carl", X3: null });

      // "both": only the other person; they can refuse.
      ok(await policy("both"));
      ok(await as.bea.rpc("request_swap", { p_my_ticket: x1, p_their_ticket: x2 }));
      req = await open();
      expect((await as.admin.rpc("decide_swap", { p_id: req, p_approve: true })).error?.code).toBe("42501");
      expect(ok(await as.carl.rpc("respond_swap", { p_id: req, p_accept: false }))).toBe("rejected");

      // "admin": the other person can't accept; an admin approves.
      ok(await policy("admin"));
      ok(await as.bea.rpc("request_swap", { p_my_ticket: x1, p_their_ticket: x2 }));
      req = await open();
      expect((await as.carl.rpc("respond_swap", { p_id: req, p_accept: true })).error?.code).toBe("42501");
      expect(ok(await as.admin.rpc("decide_swap", { p_id: req, p_approve: true }))).toBe("applied");
      expect(await seats()).toEqual({ X1: "carl", X2: "bea", X3: null });

      // A host moving a seat drops the request that assumed it; cancelling works too.
      ok(await policy("both_or_admin"));
      ok(await as.bea.rpc("request_swap", { p_my_ticket: x2, p_their_ticket: x1 }));
      req = await open();
      ok(await as.admin.rpc("swap_seats", { p_ticket_a: x2, p_ticket_b: x3 }));
      expect(ok(await service.from("swap_requests").select("status").eq("id", req).single()).status).toBe("stale");
      ok(await as.bea.rpc("request_swap", { p_my_ticket: x3, p_their_ticket: x1 }));
      req = await open();
      expect((await as.carl.rpc("cancel_swap", { p_id: req })).error).not.toBeNull();
      ok(await as.bea.rpc("cancel_swap", { p_id: req }));
      expect(ok(await service.from("swap_requests").select("status").eq("id", req).single()).status).toBe("cancelled");

      // Check-in: myself; hosts mark anyone; others can't.
      const arrived = async (a: string) => !!ok(await service.from("attendees").select("checked_in_at").eq("id", a).single()).checked_in_at;
      ok(await as.bea.rpc("check_in", { p_session_id: sid }));
      expect(await arrived(aBea)).toBe(true);
      expect((await as.carl.rpc("check_in", { p_session_id: sid, p_attendee_id: aBea, p_arrived: false })).error?.code).toBe("42501");
      ok(await as.admin.rpc("check_in", { p_session_id: sid, p_attendee_id: aCarl }));
      expect(await arrived(aCarl)).toBe(true);
      ok(await as.bea.rpc("check_in", { p_session_id: sid, p_arrived: false }));
      expect(await arrived(aBea)).toBe(false);
      expect((await as.dora.rpc("check_in", { p_session_id: sid })).error?.code).toBe("P0002");
    } finally {
      await service.from("groups").update({ swap_policy: "both_or_admin" }).eq("id", groupId);
      await service.from("sessions").delete().eq("id", sid);
    }
  });
});

describe("side doors", () => {
  it("hosts put on the list or among the hosts only people from the session's groups", async () => {
    // dora is in no group of the session; carl is.
    expect((await as.admin.from("attendees").insert({ session_id: sessionId, list_id: listId, position: 9, raw_name: "Dora", profile_id: profileOf.dora })).error).not.toBeNull();
    expect((await as.admin.from("attendees").update({ profile_id: profileOf.dora }).eq("id", guestAttendee)).error).not.toBeNull();
    expect((await as.admin.from("session_hosts").insert({ session_id: sessionId, profile_id: profileOf.dora })).error).not.toBeNull();
    ok(await as.admin.from("session_hosts").insert({ session_id: sessionId, profile_id: profileOf.carl }));
    ok(await service.from("session_hosts").delete().eq("session_id", sessionId).eq("profile_id", profileOf.carl));
  });

  it("a push subscription moves to someone else only with its own keys", async () => {
    const endpoint = `https://push.example/${run}`;
    try {
      ok(await as.bea.rpc("save_push_subscription", { p_endpoint: endpoint, p_p256dh: "k1", p_auth: "a1" }));
      expect((await as.carl.rpc("save_push_subscription", { p_endpoint: endpoint, p_p256dh: "k2", p_auth: "a2" })).error?.code).toBe("42501");
      // Same device, another account (same keys): fine.
      ok(await as.carl.rpc("save_push_subscription", { p_endpoint: endpoint, p_p256dh: "k1", p_auth: "a1" }));
      const row = ok(await service.from("push_subscriptions").select("profile_id").eq("endpoint", endpoint).single());
      expect(row.profile_id).toBe(profileOf.carl);
    } finally {
      await service.from("push_subscriptions").delete().eq("endpoint", endpoint);
    }
  });

  it("sessions keep NOS links and TMDB posters only", async () => {
    const set = (v: Database["public"]["Tables"]["sessions"]["Update"]) => as.admin.from("sessions").update(v).eq("id", sessionId);
    expect((await set({ nos_url: "https://evil.example/cinemas.nos.pt" })).error?.code).toBe("23514");
    expect((await set({ nos_url: "https://cinemas.nos.pt.evil.example/" })).error?.code).toBe("23514");
    expect((await set({ nos_url: "https://www.cinemas.nos.pt/filmes/x" })).error).toBeNull();
    expect((await set({ poster_url: "https://evil.example/a.jpg" })).error?.code).toBe("23514");
    expect((await set({ poster_url: "https://image.tmdb.org/t/p/w342/abc.jpg" })).error).toBeNull();
    ok(await service.from("sessions").update({ nos_url: null, poster_url: null }).eq("id", sessionId));
  });
});

describe("new session notifications", () => {
  it("a future session tells its groups' members once, not its hosts; past ones stay quiet", async () => {
    const made: string[] = [];
    const notes = async (sid: string) =>
      ok(await service.from("notifications").select("profile_id").eq("session_id", sid).eq("kind", "new_session")).map((n) => n.profile_id).sort();
    const make = (title: string, starts: string) => as.admin.rpc("create_session", {
      p_session: { film_title: `${title} ${run}`, cinema: "Cinemas NOS Test", starts_at: starts, ends_at: null },
      p_group_ids: [groupId],
    });
    try {
      // Everyone in G who isn't a guest, except admin, who creates it.
      const members = ok(await service.from("group_members").select("profile_id, profile:profiles!inner(is_guest)").eq("group_id", groupId).eq("profile.is_guest", false));
      const expected = members.map((m) => m.profile_id).filter((p) => p !== profileOf.admin).sort();
      expect(expected).toEqual(expect.arrayContaining([profileOf.bea, profileOf.carl]));
      const future = ok(await make("Nova", "2031-01-01T20:00:00Z"));
      made.push(future);
      expect(await notes(future)).toEqual(expected);
      // Linking the same group again (or another one with the same people) doesn't repeat it,
      // and the hosts (admin) still aren't told, whoever links it.
      ok(await service.from("session_groups").delete().eq("session_id", future).eq("group_id", groupId));
      ok(await service.from("session_groups").insert({ session_id: future, group_id: groupId }));
      expect(await notes(future)).toEqual(expected);
      const past = ok(await make("Velha", "2020-01-01T20:00:00Z"));
      made.push(past);
      expect(await notes(past)).toEqual([]);
    } finally {
      for (const sid of made) {
        await service.from("notifications").delete().eq("session_id", sid);
        await service.from("sessions").delete().eq("id", sid);
      }
    }
  });
});

describe("payments", () => {
  it("buyers and hosts tick payments; details only reach people who owe; ✅ on the list means paid", async () => {
    const sid = ok(await as.admin.rpc("create_session", {
      p_session: { film_title: `Pay ${run}`, cinema: "Cinemas NOS Test", starts_at: "2031-02-01T20:00:00Z", ends_at: null },
      p_group_ids: [groupId],
    }));
    try {
      ok(await as.admin.rpc("add_session_tickets", {
        p_session_id: sid,
        p_files: [{ sha256: "abc" }],
        p_tickets: [1, 2, 3].map((n) => ({ nos_uuid: `${run}-pay-${n}`, row: "P", seat: n, ticket_type: "Normal", price_cents: 750, page: 0, top: 210, sha256: "abc" })),
      }));
      // Carl has ✅ on the typed list: already paid.
      ok(await as.admin.rpc("save_session_list", { p_session_id: sid, p_entries: [
        { name: "Bea", profile_id: profileOf.bea },
        { name: "Carl", profile_id: profileOf.carl, paid: true },
        { name: `Guest ${run}`, profile_id: null },
      ] }));
      const att = Object.fromEntries(ok(await service.from("attendees").select("id, raw_name, paid_at").eq("session_id", sid)).map((a) => [a.raw_name, a]));
      expect(att.Carl.paid_at).not.toBeNull();
      expect(att.Bea.paid_at).toBeNull();
      const seatOf = Object.fromEntries(ok(await service.from("tickets").select("id, attendee_id").eq("session_id", sid)).map((t) => [t.attendee_id, t.id]));

      // Everyone on it sees the money rows; the uploader (admin) bought every seat.
      const rows = ok(await as.bea.rpc("money_rows", { p_session_ids: [sid] }));
      expect(rows).toHaveLength(3);
      expect(new Set(rows.map((r) => r.buyer_id))).toEqual(new Set([profileOf.admin]));
      expect(ok(await as.dora.rpc("money_rows", { p_session_ids: [sid] }))).toHaveLength(0);

      // Payment details: own table, read by the owner; others only through payment_details if they owe.
      ok(await as.admin.rpc("set_payment_details", { p_revolut: `@pay${run}`, p_mbway: "" }));
      expect(await count(as.bea.from("payment_settings").select("profile_id").eq("profile_id", profileOf.admin))).toBe(0);
      expect(ok(await as.admin.from("payment_settings").select("revolut_username").eq("profile_id", profileOf.admin))).toEqual([{ revolut_username: `pay${run}` }]);
      expect(ok(await as.bea.rpc("payment_details", { p_profile_ids: [profileOf.admin] }))).toEqual([
        { profile_id: profileOf.admin, revolut_username: `pay${run}`, mbway_phone: null },
      ]);
      expect(ok(await as.dora.rpc("payment_details", { p_profile_ids: [profileOf.admin] }))).toEqual([]);
      expect(ok(await as.admin.rpc("payment_details", { p_profile_ids: [profileOf.bea] }))).toEqual([]);
      // MB WAY defaults to the person's phone.
      expect(ok(await as.bea.rpc("payment_details", { p_profile_ids: [profileOf.bea] }))[0].mbway_phone).toBe("+351 900 000 000");
      expect((await as.admin.rpc("set_payment_details", { p_revolut: "no spaces allowed", p_mbway: "" })).error?.code).toBe("23514");

      // Ticking: not the person themselves nor others; the buyer (and host) can.
      expect((await as.bea.rpc("set_paid", { p_attendee_ids: [att.Bea.id], p_paid: true })).error?.code).toBe("42501");
      expect((await as.carl.rpc("set_paid", { p_attendee_ids: [att.Bea.id], p_paid: true })).error?.code).toBe("42501");
      expect(ok(await as.admin.rpc("set_paid", { p_attendee_ids: [att.Bea.id], p_paid: true }))).toBe(1);
      ok(await as.admin.rpc("set_paid", { p_attendee_ids: [att.Bea.id], p_paid: false }));

      // The buyer must be someone of the session; members can't change it.
      expect((await as.admin.from("tickets").update({ buyer_id: profileOf.dora }).eq("id", seatOf[att.Carl.id])).error?.code).toBe("22023");
      expect(await count(as.bea.from("tickets").update({ buyer_id: profileOf.bea }).eq("id", seatOf[att.Carl.id]).select("id"))).toBe(0);
      // Bea bought Carl's seat and Carl bought Bea's: each may tick the other, and themselves
      // (only the difference is paid between them).
      ok(await as.admin.from("tickets").update({ buyer_id: profileOf.bea }).eq("id", seatOf[att.Carl.id]));
      ok(await as.admin.from("tickets").update({ buyer_id: profileOf.carl }).eq("id", seatOf[att.Bea.id]));
      expect(ok(await as.bea.rpc("payment_details", { p_profile_ids: [profileOf.carl] }))).toHaveLength(1);
      expect(ok(await as.bea.rpc("set_paid", { p_attendee_ids: [att.Carl.id, att.Bea.id], p_paid: true }))).toBe(2);
      expect(ok(await as.carl.rpc("set_paid", { p_attendee_ids: [att.Bea.id, att.Carl.id], p_paid: false }))).toBe(2);
      // …but not someone else whose seat they didn't buy.
      expect((await as.bea.rpc("set_paid", { p_attendee_ids: [att[`Guest ${run}`].id], p_paid: true })).error?.code).toBe("42501");
    } finally {
      await service.from("sessions").delete().eq("id", sid);
      await service.from("payment_settings").delete().eq("profile_id", profileOf.admin);
    }
  });
});

describe("notification topics", () => {
  it("each person turns off their own topics; only known topics", async () => {
    ok(await as.bea.rpc("set_push_muted", { p_muted: ["swaps", "reminder", "swaps"] }));
    const row = ok(await service.from("profiles").select("push_muted").eq("id", profileOf.bea).single());
    expect([...row.push_muted].sort()).toEqual(["reminder", "swaps"]);
    expect((await as.bea.rpc("set_push_muted", { p_muted: ["nope"] })).error?.code).toBe("23514");
    expect((await anon.rpc("set_push_muted", { p_muted: [] })).error).toBeTruthy();
    ok(await as.bea.rpc("set_push_muted", { p_muted: [] }));
  });
});
