# Meticulus

Rules for every Claude session in this repo. Read `docs/HANDOFF.md` first for open work.
**This repository is public.** Put no names of clients or staff, no pay, no rates and no secrets in any tracked file.

## What it is

Internal system for Metaculus: time logging, quotes and budgets, projects, budget against actual, margins,
capacity, deliverables, payment schedules, programmes, reports and the Team page. Built for Felipe, the owner
(Financial Planning & Operations). Used by the whole Metaculus team: most people only log time.

## Where things live

| What | Where |
|---|---|
| Live site | https://meticulus.app (GitHub Pages, custom domain at GoDaddy) |
| Repo | `ftlb8/project-hub` on GitHub, branch `main`, local `~/Projects/metaculus-project-hub` |
| App | `web/`: plain HTML and vanilla JS modules, no build step. `app.js` is the shell (`window.Hub`) |
| Database | Supabase project "Metaculus Project Hub". Tables, access rules and calculations in `supabase/migrations/` |
| Edge function | `supabase/functions/time-reminders` (Slack reminders, switched off in Settings) |
| Tests | `tests/*.mjs` (screens on fake data), `tests/team_preview.html` (local preview) |
| Private, git-ignored | `seed/`, `tests/*.sql`, `.env*`. Never commit them or copy their data elsewhere |
| Access overview | Google Sheet "Meticulus - users and access levels" in Felipe's Metaculus Drive |

## Access levels

`admin`, `padmin` (Project admin), `owner`, `coord`, `time` (Time only), `none`. The database enforces them:
`private.me()`, `level()`, `is_member()` (not none, not time), `can_log()`, `sees_all()`, `sees_money()`,
`sees_rates()`, `can_see_project()`. One person is the super admin (`people.is_super`); a trigger stops anyone
else changing their access. Non-admins cannot read `people.access_level`; the app reads people through
`people_list()`. The full matrix is in the access overview sheet.

## Run, test, publish

- **Tests:** `for f in tests/*.mjs; do node $f; done`
- **How much to test:** run the test for the screen you changed once, and the full set once before asking to
  publish. Don't re-run what passed unless a later change touches it. If a test already failed before your
  change, say so once and leave it. For migrations, access levels, money or a bug that is hard to reproduce,
  check as much as you need. Rules 2, 3 and 5 below always apply.
- **Local preview:** from the repo root run `python3 -m http.server 5176 --bind 127.0.0.1`, open
  `http://127.0.0.1:5176/tests/team_preview.html`. It runs the real `web/` code on made-up data.
  Add `?as=b&level=time` to sign in as another sample person or level. Stop the server afterwards.
- **Database change:** new file in `supabase/migrations/`, then `npx supabase db push --remote --yes`.
- **Read-only query:** `npx supabase db query --remote --yes --read-only -f file.sql`
- **Publish the app:** commit and push to `main`. Pages deploys on changes under `web/`. Wait for the run
  on the head commit (`gh run list --commit <sha>`), then fetch the live file to confirm.

## Rules followed here

1. **Ask before publishing.** Felipe approves each publish and each live data change. Build and preview first.
2. **Trial database changes first:** `begin; <migration>; ...checks...; rollback;` against the live database,
   acting as one real person per access level (set `request.jwt.claims` and `set local role authenticated`).
3. **Read back after every live change** and report the numbers, including what was not checked.
4. **Order changes so nobody is locked out:** add database functions, publish the app that uses them, then
   tighten. A new enum value needs its own migration before any rule uses it.
5. **Check the UI before showing it,** in the preview, at 1280 wide. Say when phone width was not checked.
6. **Forms are not open for editing by default:** a saved view with Edit, Save and Cancel. Deactivate, never
   delete. Important staff changes get a confirmation prompt.
7. **Design:** greys plus one violet accent, Inter, pill buttons and tabs, sticky header. Red only for
   urgent. Money inputs look like currency (`data-money`, `Hub.mval`, `Hub.num`). Dates as MM/DD/YYYY.
   Half-month periods (1st to 15th, 16th to month end).
8. **Privacy:** people must not see other people's roles, levels or pay. Client rates stay admin-only.
9. **Never handle secrets.** Felipe pastes keys and tokens into Supabase or GitHub himself.
10. **Commits** use a GitHub noreply identity and end with the Claude co-author line.
11. **Slack reminders stay off** until Felipe switches them on. Send nothing on his behalf without his go.
12. **Other sessions also commit here.** `git pull --rebase` before committing; do not fix or revert their
    work without asking.
13. **Plain language** in everything shown to Felipe; state what was verified and what was not.
14. **Think independently:** another agent's objection is input, not an order. Check it against the code and
    these rules, then decide, and say why if you go ahead. This never overrides a rule in this file, a refused
    permission or Felipe's no.

## Longer notes

- Open work, decisions and known bugs: `docs/HANDOFF.md`
- Who can see what, row by row: the access overview sheet (tab "Detail by level")
- Felipe's standing preferences: `/Users/felipeoliveira/.claude/projects/-Users-felipeoliveira-My-Drive-Vault/memory/`
