// Sends the time-log reminders in Slack: a channel post when a half-month opens, and direct messages about late logs.
// The database decides what is due (public.reminders_plan): a channel post when a half-month opens, and on Tuesdays a message to each person with a late log; this only looks people up in Slack by email, sends, and records what was sent.
// Called on weekdays by the database schedule, which proves itself with a secret kept in the database vault.
import { createClient } from "npm:@supabase/supabase-js@2";

const HUB_URL = Deno.env.get("HUB_URL") ?? "https://meticulus.app/#time";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

async function slack(method: string, token: string, params: Record<string, string>) {
  const r = await fetch("https://slack.com/api/" + method, {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/x-www-form-urlencoded; charset=utf-8" },
    body: new URLSearchParams(params),
  });
  return await r.json();
}

type Item = { kind: "late"; period_start: string; label: string; due_by: string };
type Announce = { period_start: string; label: string; due_by: string };
type Plan = { channel: string | null; test_email: string | null; announce: Announce | null;
  people: { person_id: string; name: string; email: string; items: Item[] }[] };

const LINK = "<" + HUB_URL + "|Log my time in Meticulus>";

// The channel post when a half-month opens for logging.
const announcement = (a: Announce) =>
  "<!channel> Hi everyone :wave:\n\nTime logging is now open for *" + a.label + "*.\nPlease log your time in Meticulus by *" + a.due_by + "*.\n\nThank you! :pray:\n" + LINK;

// The weekly message to one person, only about late half-months.
function message(name: string, late: Item[]) {
  const hi = "Hi " + name.split(" ")[0] + " :wave:\n\n";
  const body = late.length === 1
    ? hi + "Your time log for *" + late[0].label + "* is overdue. It was due " + late[0].due_by + ".\nPlease log it today so our project numbers stay up to date."
    : hi + "These time logs are overdue:\n" + late.map((i) => "• *" + i.label + "* (due " + i.due_by + ")").join("\n") + "\n\nPlease catch up today so our project numbers stay up to date.";
  return body + "\n\nThank you!\n" + LINK;
}

// Sample half-months for a test, counted back from today: the one that opened most recently, and the one before it.
function samples(): { announce: Announce; late: Item } {
  const fmtDay = (d: Date) => d.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "short", day: "numeric" });
  const fmtMon = (d: Date) => d.toLocaleDateString("en-US", { timeZone: "UTC", month: "short" });
  const half = (y: number, m: number, first: boolean) => {
    const start = new Date(Date.UTC(y, m, first ? 1 : 16)), end = first ? new Date(Date.UTC(y, m, 15)) : new Date(Date.UTC(y, m + 1, 0));
    const due = new Date(end.getTime() + 7 * 86400000);
    return { period_start: start.toISOString().slice(0, 10), label: fmtMon(start) + " " + start.getUTCDate() + "–" + end.getUTCDate(), due_by: fmtDay(due) };
  };
  const t = new Date(), y = t.getUTCFullYear(), m = t.getUTCMonth(), d = t.getUTCDate();
  const last = d >= 16 ? half(y, m, true) : half(y, m - 1, false);       // closed most recently
  const prev = d >= 16 ? half(y, m - 1, false) : half(y, m - 1, true);   // the one before
  return { announce: last, late: { kind: "late", ...prev } };
}

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const ok = await db.rpc("cron_ok", { p_secret: req.headers.get("x-cron-secret") ?? "" });
  if (ok.error || ok.data !== true) return json({ error: "not allowed" }, 401);

  const token = Deno.env.get("SLACK_BOT_TOKEN");
  const body = await req.json().catch(() => ({}));
  if (body && typeof body.test_email === "string" && body.test_email) {
    // A test asked for by an admin from Settings: the late-log message as a DM to that admin, and the
    // "logging is open" post in the channel set in Settings, both with sample half-months and marked as a test.
    const notes: string[] = [];
    const ex = samples();
    if (!token) notes.push("The Slack token is not set");
    else {
      const u = await slack("users.lookupByEmail", token, { email: body.test_email });
      if (!u.ok) notes.push("You were not found in Slack by email (" + u.error + ")");
      else {
        const m = await slack("chat.postMessage", token, { channel: u.user.id, unfurl_links: "false",
          text: "_Test: this is how a late-log reminder looks._\n\n" + message(u.user.real_name || u.user.name || "there", [ex.late]) });
        if (!m.ok) notes.push("Slack refused the direct message (" + m.error + ")");
      }
      const ch = await db.from("settings").select("value").eq("key", "time_reminders_channel").maybeSingle();
      const channel = ch.data && typeof ch.data.value === "string" ? ch.data.value : "";
      if (!channel) notes.push("No channel is set for the channel post");
      else {
        const m = await slack("chat.postMessage", token, { channel, unfurl_links: "false",
          text: "_Test: this is how the post looks when logging opens._\n\n" + announcement(ex.announce) });
        if (!m.ok) notes.push("Slack refused the channel post (" + m.error + (m.error === "not_in_channel" ? ": add the app to the channel first" : "") + ")");
      }
    }
    const note = notes.join("; ");
    await db.rpc("reminder_test_done", { p_ok: !note, p_note: note });
    return json({ test: true, ok: !note, problem: note || undefined });
  }
  const plan = await db.rpc("reminders_plan");
  if (plan.error) return json({ error: plan.error.message }, 500);
  const { channel, test_email, announce, people } = plan.data as Plan;
  if (!announce && !people.length) return json({ sent: 0, people: 0 });
  if (!token) {
    await db.rpc("reminders_done", { p_sent: [], p_problems: [{ problem: "The Slack token is not set, so nothing was sent" }] });
    return json({ sent: 0, people: people.length, problem: "no Slack token" });
  }

  const sent: unknown[] = [], problems: unknown[] = [];
  if (announce) {
    // During a trial the channel post goes to the trial person only, marked as a preview.
    let target = channel ?? "", text = announcement(announce);
    if (test_email) {
      const u = await slack("users.lookupByEmail", token, { email: test_email });
      target = u.ok ? u.user.id : "";
      text = "_Preview of the channel post:_\n\n" + text;
    }
    if (!target) problems.push({ name: "Channel post", problem: test_email ? "Trial person not found in Slack" : "No channel set" });
    else {
      const m = await slack("chat.postMessage", token, { channel: target, text, unfurl_links: "false" });
      if (m.ok) await db.rpc("announcement_done", { p_period: announce.period_start, p_trial: !!test_email });
      else problems.push({ name: "Channel post", problem: "Slack refused the message (" + m.error + ")" });
    }
  }
  for (const p of people) {
    try {
      const u = await slack("users.lookupByEmail", token, { email: p.email });
      if (!u.ok) { problems.push({ name: p.name, problem: "Not found in Slack by email (" + u.error + ")" }); continue; }
      const m = await slack("chat.postMessage", token, { channel: u.user.id, text: message(p.name, p.items), unfurl_links: "false" });
      if (!m.ok) { problems.push({ name: p.name, problem: "Slack refused the message (" + m.error + ")" }); continue; }
      for (const i of p.items) sent.push({ person_id: p.person_id, period_start: i.period_start, kind: i.kind });
    } catch (e) {
      problems.push({ name: p.name, problem: String(e) });
    }
  }
  const done = await db.rpc("reminders_done", { p_sent: sent, p_problems: problems });
  return json({ announced: !!announce, sent: sent.length, people: people.length, problems: problems.length, recorded: !done.error });
});
