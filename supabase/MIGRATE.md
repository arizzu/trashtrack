# Copying the old Sheet and Drive data to Supabase

This copies people (including who is blocked), events, memberships, pickups, reviews and photos.
It only reads the Sheet and Drive. It is safe to run more than once: finished rows are skipped.

Run it **now** as a rehearsal, and **again right before publishing** to pick up anything new.

Do all of this with the Google account that owns the Sheet and the photo folder.

## 1. Add the import function to Supabase

1. **Edge Functions → Deploy a new function → Via Editor**, named exactly `import-sheet`.
2. Paste the whole of [`functions/import-sheet/index.ts`](functions/import-sheet/index.ts), leave **Verify JWT** on, and deploy.

## 2. Add the copy script to the Sheet

1. In the Sheet: **Extensions → Apps Script**.
2. Next to **Files**, press **+ → Script** and name it `Migrate`. Leave `Code.gs` as it is.
3. Replace its contents with the whole of [`backend/Migrate.gs`](../backend/Migrate.gs) and press **Ctrl + S**.
   Don't deploy anything: this script is only run from the editor.

## 3. Connect the two

1. In the toolbar, choose the function **importToken** and press **Run**. The log shows a long token.
2. In Supabase: **Edge Functions → Secrets**. Add a secret named `IMPORT_TOKEN` with that token as its value.

Treat the token like a password until step 6: anyone who has it can add data to your project.

## 4. Copy

1. Choose **copyToSupabase** and press **Run**.
2. If the log ends with **NOT FINISHED**, press **Run** again. Google stops long scripts, so the copy works in parts.
3. When it ends with **DONE**, everything in the Sheet is in Supabase.

If it lists **DIFFERENCES**, each line names the pickup and its row. Usual reasons:

| Message | Meaning |
|---|---|
| photo could not be read / photo missing | The photo was deleted from Drive. The pickup is copied without it. |
| pending here, approved in Supabase | It was reviewed in Supabase. That review is kept. |
| missing | The row has something Supabase refuses, such as a weight over 500 kg. The problem list says what. Fix the row and run again. |

## 5. Check, and remove your tests

- Sign in to the new app with an account that used the old app. Its history and photos should be there.
  If possible, use one that has **not** signed in to the new app before: that checks copied accounts link to Google sign-in.
- The log lists pickups that are **only in Supabase**: your tests, plus anything logged in the new app.
  To delete the tests, put their IDs here and run it in the SQL Editor. This can't be undone, so check the IDs first:

  ```sql
  delete from public.pickups where id in ('first-id', 'second-id');
  ```

## 6. Publish and clean up

1. Run **copyToSupabase** one last time, then merge the branch into `main` straight away.
2. Phones switch over when the app is next opened, so a few may still upload to the Sheet at first.
   Run **copyToSupabase** again after a day or two to bring those across.
3. Then turn off the old app: in Apps Script, **Deploy → Manage deployments → Archive**.
4. Run **finishCopy**, and in Supabase delete the `import-sheet` function and the `IMPORT_TOKEN` secret.
5. Keep the Sheet and Drive folder as a backup until you're sure you don't need them.
