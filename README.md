# Meticulous

Internal tool for time logging (the Time pages), quotes, project budgets, margins and capacity.

- `web/` is the app: plain HTML and JavaScript, no build step. It is published by the workflow in `.github/workflows/pages.yml`.
- `supabase/migrations/` is the database: tables, access rules and the functions that do the calculations. Apply with `npx supabase db push --remote`.
- `tests/*.mjs` render the screens against fake data: `node tests/projects_view.mjs` and `node tests/quotes_view.mjs`.

The repository holds no data. All data lives in the database and is only returned to a signed-in person according to their access level, which the database enforces.
