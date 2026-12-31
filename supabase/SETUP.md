# TrashTrack: Supabase setup

**Status:** the published app uses Supabase. The Google Sheet is a backup.

- [x] Tables, security rules, event and review functions (`migrations/`)
- [x] `submit` Edge Function (`functions/submit/index.ts`), which needs deploying: step 5
- [x] App switched over (`src/api.js`, `src/cloud.js`, `src/config.js`)
- [x] Tests (`npm test`)
- [x] Tried with two real accounts: step 7
- [x] Admin review page: step 6
- [x] First copy of the Sheet and Drive data: [MIGRATE.md](MIGRATE.md)
- [x] Final copy and publish
- [ ] Badges on the leaderboard: run the four files from 20261228 in `migrations/` (step 2)
- [ ] Copy once more for phones that updated late, then clean up: [MIGRATE.md](MIGRATE.md) step 6

Menu names in the Supabase dashboard may differ slightly from the ones below.

## 1. Create the project

1. Sign in at <https://supabase.com/dashboard> with the organisers' account.
2. **New project**: name it `TrashTrack` and choose the region closest to your users (Singapore for Malaysia).
3. Save the database password in a password manager. The app never needs it.

## 2. Install the database

1. Open **SQL Editor** and start a new query.
2. Paste the whole of [`migrations/20261225000000_init.sql`](migrations/20261225000000_init.sql) and press **Run**. Run it once only.
   Then do the same, in this order, with [`20261228000000_badges.sql`](migrations/20261228000000_badges.sql),
   [`20261228000001_more_badges.sql`](migrations/20261228000001_more_badges.sql),
   [`20261228000002_trusted_ignores_photo_date.sql`](migrations/20261228000002_trusted_ignores_photo_date.sql),
   [`20261228000003_banned_badge.sql`](migrations/20261228000003_banned_badge.sql)
   and [`20261231000000_block_from_dashboard_only.sql`](migrations/20261231000000_block_from_dashboard_only.sql).
3. Open **Security Advisor** and check that it reports no table without Row Level Security.
   It may warn that signed-in users can call `SECURITY DEFINER` functions. That is intended for
   `set_name`, `create_event`, `join_event`, `event_stats`, `keep_streak` and `review_pickup`: each checks the caller itself.

## 3. Turn on Google sign-in only

1. **Authentication → Sign In / Providers → Google**: enable it and add the client ID from `src/config.js` to **Client IDs**.
   The app signs in with a Google ID token, so the client secret isn't needed.
2. In the same place, turn **Email** off, so nobody can register without Google.

## 4. Values the app will need

From **Project Settings → API Keys**:

| Value | Where it goes |
|---|---|
| Project URL | `src/config.js`, safe to publish |
| Publishable key (`sb_publishable_…`) | `src/config.js`, safe to publish |
| Secret key (`sb_secret_…`) | **Never** in the app, GitHub or a chat. It bypasses every security rule. |

## 5. Deploy the upload function

Without this, sign-in and events work but pickups stay "waiting to upload".

In the dashboard:

1. **Edge Functions → Deploy a new function → Via Editor**.
2. Name it exactly `submit`.
3. Replace the sample code with the whole of [`functions/submit/index.ts`](functions/submit/index.ts) and deploy.
4. Leave **Verify JWT** turned on. No secrets need adding: Supabase provides them to the function.

Or from a terminal in the project folder: `npx supabase login`, then `npx supabase functions deploy submit`.

## 6. Add admins

Each admin signs in to the app once. Then run this in the SQL Editor with their email:

```sql
insert into public.admins (user_id) select id from public.profiles where email = 'admin@example.com';
```

Only someone with access to the Supabase dashboard can add admins. Give dashboard access to as few people as possible:
it bypasses the security rules. Status changes made there are still logged, with no reviewer name.

Admins then see **Review pickups** on their Profile tab (reopen the app if it isn't there). On that page they can:

- approve or reject pickups, or mark a photo as broken. The person sees the reason in their History. **Undo** puts it back in review.
- compare photos when a pickup is flagged as a duplicate

Admins can't block people in the app. Only someone with dashboard access can, in the SQL Editor:

```sql
update public.profiles set blocked = true where email = 'person@example.com';
```

Use `false` to unblock. The `profiles` table lists everyone who has signed in and who is blocked. Blocked people are signed out at their next refresh and can't upload. Their pickups stay.

To remove an admin:

```sql
delete from public.admins where user_id = (select id from public.profiles where email = 'admin@example.com');
```

## 7. Try it with two accounts

Run `npm run dev`, open <http://localhost:5173/trashtrack/>, and sign in with two Google accounts (one in a private window).

- Log a pickup with a photo in each: both should change from waiting to **In review**.
- Each account sees only its own pickups in History.
- One starts an event and the other joins with the code: both see both names.
- Approve a pickup on the review page, then refresh the event: the total goes up.
- Sign out and in again: the history comes back with photos.
- Block one account in Supabase (step 6): it's signed out at its next refresh.

## Free plan

- Projects pause after a week without activity. Open the dashboard a day or two before an event.
- There are no automatic backups. Export the tables after each event.

## Changing the database later

Add a new file to `migrations/` rather than editing one that has already been run, then run `npm test`.
