// Sends the time-log reminders as Slack direct messages.
// The database decides who is due one (public.reminders_due); this only looks people up in Slack by email, sends, and records what was sent.
// Called every Monday by the database schedule, which proves itself with a secret kept in the database vault.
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

type Item = { kind: "open" | "late" | "soon"; period_start: string; label: string; opens: string; due_by: string };
// One message a week, on Monday. Late first, then the half-month that opened last week, then the one opening this week.
function message(name: string, items: Item[]) {
  const first = name.split(" ")[0], of = (k: string) => items.filter((i) => i.kind === k);
  const late = of("late"), open = of("open"), soon = of("soon");
  const lines = ["Hi " + first + ","];
  if (late.length === 1) lines.push("Your time log for *" + late[0].label + "* is late. It was due " + late[0].due_by + ".");
  if (late.length > 1) lines.push("Your time logs for these half-months are late:\n" + late.map((i) => "• *" + i.label + "* (was due " + i.due_by + ")").join("\n"));
  for (const i of open.concat(soon)) lines.push("Your time log for *" + i.label + "* " +
    (i.opens === "today" ? "opens today" : i.kind === "open" ? "has been open since " + i.opens : "opens on " + i.opens) +
    ". Please log it by " + i.due_by + ".");
  lines.push("<" + HUB_URL + "|Open My time in Meticulus>");
  return lines.join("\n");
}

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const ok = await db.rpc("cron_ok", { p_secret: req.headers.get("x-cron-secret") ?? "" });
  if (ok.error || ok.data !== true) return json({ error: "not allowed" }, 401);

  const token = Deno.env.get("SLACK_BOT_TOKEN");
  const body = await req.json().catch(() => ({}));
  if (body && typeof body.test_email === "string" && body.test_email) {
    // a test asked for by an admin from Settings: one message, to that admin only
    let note = "";
    if (!token) note = "The Slack token is not set";
    else {
      const u = await slack("users.lookupByEmail", token, { email: body.test_email });
      if (!u.ok) note = "Not found in Slack by email (" + u.error + ")";
      else {
        const m = await slack("chat.postMessage", token, { channel: u.user.id, unfurl_links: "false",
          text: "This is a test from Meticulus. Reminders to log time will arrive like this, as a direct message. <" + HUB_URL + "|Open My time>" });
        if (!m.ok) note = "Slack refused the message (" + m.error + ")";
      }
    }
    await db.rpc("reminder_test_done", { p_ok: !note, p_note: note });
    return json({ test: true, ok: !note, problem: note || undefined });
  }
  const due = await db.rpc("reminders_due");
  if (due.error) return json({ error: due.error.message }, 500);
  const people = (due.data ?? []) as { person_id: string; name: string; email: string; items: Item[] }[];
  if (!people.length) return json({ sent: 0, people: 0 });
  if (!token) {
    await db.rpc("reminders_done", { p_sent: [], p_problems: [{ problem: "The Slack token is not set, so nothing was sent", people: people.length }] });
    return json({ sent: 0, people: people.length, problem: "no Slack token" });
  }

  const sent: unknown[] = [], problems: unknown[] = [];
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
  return json({ sent: sent.length, people: people.length, problems: problems.length, recorded: !done.error });
});
