# Weekly Grocery and Meal Plan

A small, mobile-first website for the weekly grocery list (Regular + Patel stores)
and the dishes planned for the week. It is plain HTML/CSS/JavaScript with no
build step and no external dependencies, so it can be hosted as-is on
GitHub Pages.

**Warning: there is no password. Anyone who has the link can view and edit
everything** — add, rename, check off, and delete items and dishes. Only share
the link with people you trust, and don't post it publicly.

## How it works

- The whole plan (week label, Regular items, Patel items, dishes) is stored as
  one JSON document in a Supabase table called `weekly_plan_state`, in the row
  with `id = 'main'`, in a `jsonb` column called `data`.
- The page talks to Supabase directly over its REST API using `fetch`
  (no SDK):
  - Read: `GET {SUPABASE_URL}/rest/v1/weekly_plan_state?id=eq.main&select=data`
  - Save: `PATCH` to the same URL with `{ data, updated_at }`
  - Both send the anon key as the `apikey` header and as a Bearer token.
- Edits are saved automatically (debounced by about 600 ms after you stop
  typing). The banner at the top shows whether you are connected and when the
  list was last saved.
- The page polls Supabase roughly every 6 seconds for changes made by other
  people, and re-renders when the shared data changes. It skips polling while
  you are typing or editing so it doesn't clobber what you're doing.
- Because the whole document is saved at once, if two people edit at exactly
  the same moment, the last save wins. For a household/friends list this is
  fine, but don't expect merge behaviour.
- If the shared data is empty (`{}`) on first load, the page seeds it with
  this week's starting list and dishes, then saves that back.

## Local-only fallback

If `config.js` still contains `REPLACE_ME` placeholders, or Supabase can't be
reached, the page falls back to `localStorage` on that device and shows a
"Local only — not connected" banner. Editing still works, but changes are not
shared with anyone else. Once the connection works again, the banner switches
to "Shared — everyone with the link can edit".

## Setting up Supabase (one time)

1. Create a free project at [supabase.com](https://supabase.com).
2. In the SQL editor, create the table and allow public read/write for the
   anon role (this is what makes no-password editing work — see the warning
   above):

   ```sql
   create table if not exists public.weekly_plan_state (
     id text primary key,
     data jsonb not null default '{}'::jsonb,
     updated_at timestamptz not null default now()
   );

   insert into public.weekly_plan_state (id, data)
   values ('main', '{}'::jsonb)
   on conflict (id) do nothing;

   alter table public.weekly_plan_state enable row level security;

   create policy "anyone can read the weekly plan"
     on public.weekly_plan_state for select
     to anon using (true);

   create policy "anyone can update the weekly plan"
     on public.weekly_plan_state for update
     to anon using (true) with check (true);
   ```

3. In the Supabase dashboard, go to **Project Settings → API** and copy:
   - the **Project URL**
   - the **anon / public** key (never the `service_role` secret key — that one
     must never go in a website)
4. Fill in `config.js`:

   ```js
   window.APP_CONFIG = {
     SUPABASE_URL: "https://YOUR-PROJECT.supabase.co",
     SUPABASE_ANON_KEY: "YOUR-ANON-PUBLIC-KEY"
   };
   ```

   The anon key is designed to be public in browser apps; the row-level
   security policies above are what actually control access. With the policies
   above, anyone who knows the project URL and anon key can read and overwrite
   the list even without the website link — that's the trade-off of
   no-password editing.

## Hosting on GitHub Pages

1. Put `index.html`, `styles.css`, `app.js`, and `config.js` in a GitHub
   repository (with `config.js` filled in as above).
2. In the repo, go to **Settings → Pages** and deploy from the `main` branch,
   root folder.
3. Share the resulting `https://<username>.github.io/<repo>/` link with
   friends. Everyone opening it sees and edits the same shared list.

## What you can do on the page

- Edit the week label.
- Add, edit, delete, and check off items in the Regular and Patel lists,
  including quantity/note and a "tentative" flag.
- Add, edit, and delete dishes; assign each dish to Monday–Sunday or leave it
  Unassigned; mark dishes tentative or done.
- Clear all checked-off items (asks for confirmation first).
- Search/filter across items and dishes.
- Copy the whole shopping list and dishes as plain text.
