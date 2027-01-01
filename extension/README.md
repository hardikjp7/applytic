# Applytic Browser Extension

Add a job to your [Applytic](https://hardikjp7.com/applytic) tracker straight from the job posting - no copy and paste.

Open a job on LinkedIn, Indeed, or Glassdoor and a small card appears in the corner offering to add it. One click and the company, role, and link are filled in for you. Prefer the toolbar? The popup works too.

**Version:** 1.1.0 | **Works in:** Chrome, Edge, Brave and other Chromium browsers (tested in Brave) | **License:** Apache 2.0

---

## Supported sites

| Site | Where it works |
|---|---|
| LinkedIn | Job pages under `linkedin.com/jobs` - a job's own page, or search results with a job selected |
| Indeed | A job's own page (`/viewjob`), or search results with a job selected. All regional sites such as `in.indeed.com` |
| Glassdoor | Job listing pages and job panels on `glassdoor.com`, `.co.in`, `.co.uk`, `.ca`, `.com.au`, `.de`, `.fr`, `.ie`, `.sg` |

---

## Install

The extension isn't on the Chrome Web Store yet, so it installs through Developer mode. It takes about a minute.

1. Download `applytic-extension.zip` from the [latest release](https://github.com/hardikjp7/applytic/releases/latest).
2. Unzip it somewhere you won't delete, for example `Documents/applytic-extension`. The browser loads the extension from this folder, so keep it there.
3. Open your browser's extensions page:
   - Chrome: `chrome://extensions`
   - Edge: `edge://extensions`
   - Brave: `brave://extensions`
4. Turn on **Developer mode** (top right).
5. Click **Load unpacked** and select the unzipped folder - the one that contains `manifest.json`.
6. Click the puzzle-piece icon in your toolbar and pin **Applytic**.

Your browser may show a "developer mode extensions" notice now and then. That is normal for extensions installed outside the store.

---

## Getting started

1. Click the Applytic icon and choose **Sign in**. A sign-in window opens - use the same account as the Applytic web app (email or Google).
2. Open any job posting on a supported site.
3. A card appears in the bottom-right corner showing the job's title and company. Click **Add to Applytic**. The job lands on your board with the status **Applied**, the right source, today's date (in your local time zone), and a link back to the posting.

The toolbar popup shows **Connected** at the top when you're signed in.

### The card

- It appears once per job. **Dismiss** (or the x) and it won't come back for that job.
- If you ignore it, it shrinks to a small **Add to Applytic** pill after a few seconds. Click the pill to bring it back. Hovering over the card keeps it open.
- Added jobs are remembered too, so you are never prompted twice for the same posting.
- A **+** badge on the toolbar icon also shows when a job is detected on the current tab.

### Already tracked?

If the job is already on your board, the card shows an amber note such as *Already tracked - Interview*, with an **Add anyway** button. Add is never blocked - you can still add it again if you want to. The toolbar popup shows the same note.

### Using the toolbar popup instead

Click the Applytic icon on any job page, or press **Alt+Shift+A**. The popup works exactly as before, whether or not the card is turned on. You can change the shortcut at `chrome://extensions/shortcuts`.

### Turning the card off

Right-click the Applytic icon, choose **Options**, and under **Job prompt** select **Off**. That stops the card and the toolbar badge; the popup keeps working.

### Signed out or offline?

You can still click Add. The job shows **Queued** and is saved on your device. It syncs automatically the next time you sign in, or the next time you add a job while connected. The same job is only queued once.

To check or manage queued jobs, click **Manage** in the popup (it appears when something is waiting), or right-click the extension icon and choose **Options**. There you can:
- see everything waiting to sync,
- remove an item you don't want,
- press **Sync now** to retry.

---

## Permissions

| Permission | Why it's needed |
|---|---|
| `identity` | Opens the browser's sign-in window for your Applytic account |
| `storage` | Keeps your sign-in session, settings, the seen-jobs list and the offline queue on your device |
| `activeTab` | Lets the toolbar popup read the job posting on the tab you are looking at |
| Access to LinkedIn, Indeed and Glassdoor job pages | A small script runs on these pages to detect a job posting, show the card, and read the job title and company |
| Access to the Applytic API and sign-in service | To add your jobs and check for duplicates |

---

## Privacy

**What changed in 1.1.0:** earlier versions only read a job page when you opened the popup. Version 1.1.0 reads the job title, company and link of supported job pages **automatically as you browse them**, so it can show the card. That reading happens inside your browser; nothing is sent anywhere until you click Add (or Add anyway).

- **What leaves your device:** only the job you choose to add (company, role, link, source and the date you added it), sent to your own Applytic account. There is no analytics and no third-party service.
- **Duplicate check:** when the card or popup appears and you are signed in, the extension fetches **your own application list** from Applytic and compares it with the job on screen locally. No job data from the page is sent for this check. The list is cached in memory for about a minute.
- **Stored locally in your browser:** your sign-in session, the prompt on/off setting, the offline queue, and a **seen-jobs list** (up to 200 recent jobs, each stored as the job link plus title so the card is not shown twice). None of this is sent anywhere.
- **Sign out** removes the session. The seen-jobs list and queued jobs stay until you remove the extension or, for the queue, until they sync or you remove them in Options.
- To remove everything, remove the extension from your extensions page.
- If you would rather it never read pages automatically, set **Job prompt** to **Off**. With the prompt off, the extension reads a page only when you open the popup, as in 1.0.

---

## Troubleshooting

**The card doesn't appear**
Check that **Job prompt** isn't set to Off in Options. On search pages, click a job so its details are showing - the card appears for a selected job, not for a list. A job you already added or dismissed won't prompt again. If you just updated the extension, refresh the job page once.

**The card covers something on the page**
It sits in the bottom-right corner. Dismiss it, or turn the prompt off in Options and use the popup.

**The popup says "Visit a job posting..."**
Make sure a job is actually open, not just a list. On search pages, click a job so its details appear, then open the popup again. If it still shows nothing, refresh the page once.

**It worked before but doesn't now**
LinkedIn, Indeed and Glassdoor change their pages from time to time, which can break reading the job details. Please [open an issue](https://github.com/hardikjp7/applytic/issues) with the site and the link to the posting.

**The sign-in window closes without signing me in**
Try again and finish the sign-in in the same window. If it keeps failing, check that the extension ID on your extensions page is `fgmjgnncbdddpnaghpekhdkfkacnbghf` (installs from the earlier 1.0 zip show `eghmfcibiaehpeaekkpnogbfbnelfakj`; both are accepted). Any other ID means the folder was altered and sign-in will not work.

**It says Queued, not Added**
You are signed out or offline. Sign in and the job syncs by itself, or use **Sync now** in Options.

**My Glassdoor country isn't supported**
Only the domains listed above are included. Open an issue with your Glassdoor domain and it can be added.

---

## Updating

1. Download the new `applytic-extension.zip` from the [releases page](https://github.com/hardikjp7/applytic/releases).
2. Replace the contents of your existing extension folder with the new files.
3. Open your extensions page and click the reload icon on the Applytic card.

You stay signed in across updates.

---

## For developers and self-hosters

If you run your own Applytic backend, the extension needs three things changed:

1. In `background.js`, set `COGNITO_DOMAIN`, `CLIENT_ID` and `API_BASE` to your deployment, and update `host_permissions` in `manifest.json` to match.
2. The extension ID is fixed by the `key` field in `manifest.json` (`fgmjgnncbdddpnaghpekhdkfkacnbghf`, the same ID as the Chrome Web Store listing). Register `https://fgmjgnncbdddpnaghpekhdkfkacnbghf.chromiumapp.org/` as a callback URL on your Cognito app client.
3. Add `chrome-extension://fgmjgnncbdddpnaghpekhdkfkacnbghf` to your API's CORS allowed origins, then deploy.

Source and issues: [github.com/hardikjp7/applytic](https://github.com/hardikjp7/applytic)
