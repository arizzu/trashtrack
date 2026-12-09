# TrashTrack — Google Sheets + Drive setup

This connects the app to a Google Sheet (for admins to review pickups) and a Drive folder (for photos).
Do every step while signed in to the **Google account that should own the data**
(a shared organisers' account is better than a personal one). It takes about 20 minutes.

You'll end up with two values to put in `src/config.js`:

- **Web app URL**, which ends in `/exec`
- **OAuth client ID**, which ends in `.apps.googleusercontent.com`

Both are safe to share and commit.

---

## 1. Create the admin Sheet

1. Go to <https://sheets.new> and name the sheet **TrashTrack Admin**.
2. Leave it empty. The script creates the tabs for you.

## 2. Add the script

1. In the Sheet: **Extensions → Apps Script**.
2. Delete everything in `Code.gs` and paste in the whole of [`Code.gs`](Code.gs) from this folder.
3. Click the gear icon (**Project Settings**) and tick **Show "appsscript.json" manifest file in editor**.
4. Back in the editor, open `appsscript.json`, replace its contents with [`appsscript.json`](appsscript.json) from this folder, and press **Ctrl + S**.

## 3. Create the Google sign-in client ID

1. Open <https://console.cloud.google.com/> and create a project (top bar → project picker → **New project**). Name it `TrashTrack`.
2. Left menu: **APIs & Services → OAuth consent screen** (it may be called **Google Auth Platform → Branding**). Click **Get started**.
   - App name: `TrashTrack`, User support email: your email.
   - Audience: **External**.
   - Contact email: your email. Agree and **Create**.
3. Go to **Audience** and click **Publish app**, then confirm.
   Without this, only test users you list by hand can sign in. TrashTrack only asks for name and email,
   which Google doesn't need to review.
4. Go to **Clients** (or **Credentials → Create credentials → OAuth client ID**):
   - Application type: **Web application**, Name: `TrashTrack web`.
   - **Authorized JavaScript origins**, add all four (the localhost ones are for testing on this PC):
     - `https://arizzu.github.io`
     - `http://localhost:5173`
     - `http://localhost:5174`
     - `http://localhost:4173`
   - Leave redirect URIs empty. Click **Create**.
5. Copy the **Client ID**.
6. In Apps Script `Code.gs`, near the top, replace `PASTE_YOUR_CLIENT_ID.apps.googleusercontent.com` with it. Save.

## 4. Set up the sheets

1. Reload the Google Sheet tab. A **TrashTrack** menu appears after a few seconds.
2. **TrashTrack → Set up sheets**.
3. Google asks for permission: choose your account → **Advanced → Go to TrashTrack (unsafe)** → **Allow**.
   ("Unsafe" only means Google hasn't reviewed your own script.)
4. You now have the tabs **Pickups, Users, Events, Members** and a Drive folder **TrashTrack Photos**.

## 5. Deploy the web app

1. In Apps Script: **Deploy → New deployment**.
2. Gear icon next to "Select type" → **Web app**.
   - Description: `TrashTrack v1`
   - Execute as: **Me**
   - Who has access: **Anyone**
3. **Deploy** → authorise again if asked → copy the **Web app URL** (ends in `/exec`).
4. Check it: open the URL in a browser. You should see `{"ok":true,"app":"TrashTrack",...}`.

## 6. Connect the app

Put both values in `src/config.js`:

```js
export const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbxb96jWRZquD5TerzJxFaEAl7LiUxtjB7BBtrgrpJp8QLHKOf-jDESWX2UgXT_-FI03bA/exec";
export const GOOGLE_CLIENT_ID = "1234…apps.googleusercontent.com";
```

Then commit and push. GitHub Actions publishes the update. (Or send both values to Claude.)

## 7. Add the other admins

- Share the **Sheet** with each admin as **Editor**.
- Share the **TrashTrack Photos** folder with them as **Viewer** (or Editor if they should delete photos).

---

## Reviewing pickups (for admins)

Open the **Pickups** tab. New pickups arrive as **Pending**.

- **Orange rows** were flagged automatically. The **Flags** column says why:
  duplicate photo, old photo, no photo date, over 25 kg, or many pickups in one hour.
- Look at the photo thumbnail (or **Open photo**), then set **Status** to **Approved** or **Rejected**.
  When rejecting, write a short **Reason**. The user sees it in the app.
- If the photo won't open or looks corrupted, set **Status** to **Broken photo**. It doesn't count, and the user is told
  "The photo didn't upload properly. Please log this pickup again." (or your own Reason, if you write one).
  Uploads that don't look like a complete JPEG are flagged **Photo may be broken** automatically.
- **Reviewed by / Reviewed at** fill in automatically when you change the Status.
- Only **Approved** pickups from the event's **members** count toward event totals and leaderboards.
  A pickup sent to an event by someone who never joined it is saved without the event and flagged
  **Not a member of event …**. Deleting someone's row in **Members** takes them off that event's leaderboard.
- **Upload limit:** after **20 uploads in an hour** (`HARD_LIMIT_PER_HOUR`), further uploads from that person are refused
  before anything is saved. Their phone keeps them and uploads them later. The orange flag still appears from 10 an hour.
- Names and event names can't contain formulas: a leading `=`, `+`, `-` or `@` is removed before anything is written to the Sheet.
  Check the **Events** and **Members** tabs once for names saved before this change that start with one of those.
- **Block a user:** tick **Blocked** in the **Users** tab. They're signed out and can't upload.
- **Delete photos of rejected pickups:** **TrashTrack → Trash photos of rejected pickups**.
  Photos go to Drive trash, where they can be restored for 30 days.
- Prefer **Rejected** to deleting rows, so there's a record of what was removed and why.
  Version history (**File → Version history**) can undo mistakes.

The hidden **Thumb** column keeps a small copy of each photo. The app uses it to rebuild a user's history when they sign in again or their phone loses its saved data. Leave it in place.

Thresholds such as 25 kg or 6 hours are in the `CONFIG` block at the top of `Code.gs`.

## Updating the script later

After pasting a new `Code.gs`:

1. Press **Ctrl + S**. Saving alone does **not** change what the app talks to.
2. **Deploy → Manage deployments**, select the existing deployment, click the **pencil icon**.
3. **Version** dropdown → **New version** → **Deploy**.

Don't use **Deploy → New deployment**: it creates a second URL, and the app keeps using the old one.

To check, open the web app URL (ends in `/exec`) in a browser. It shows `"version":3` (or higher)
when the new script is live. If the app shows "History can't be restored yet", the old script is still running.
