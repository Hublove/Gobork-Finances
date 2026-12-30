# Finances

A private dashboard for seeing where your money goes, from the CSV files your banks give you. It runs on your own server and is only reachable over Tailscale.

> **Never commit bank files or the database.** `.gitignore` blocks them. Your data lives in a Docker volume on your server.

## Put it on your server

You need Docker and Tailscale on the server.

```sh
git clone https://github.com/Hublove/Gobork-Finances.git
cd Gobork-Finances
docker compose up -d --build
tailscale serve --bg 3000
```

The last command prints the private `https://…ts.net` address. Open it on any device signed in to your Tailscale network. The first time, Tailscale may ask you to turn on HTTPS for your network.

Use `tailscale serve`, never `tailscale funnel`. Funnel puts it on the public internet, and the site has no password: anyone on your Tailscale network can open it.

**Update:** `git pull && docker compose up -d --build`. **Back up:** Plan, then Download backup. **Restore**, with the backup in the current folder as `backup.db`:

```sh
docker compose down
docker run --rm -v finances-data:/data -v "$PWD":/from node:24-bookworm-slim \
  sh -c 'rm -f /data/finances.db-* && cp /from/backup.db /data/finances.db && chown node:node /data/finances.db'
docker compose up -d
```

## Bank files that import by themselves

Save CSV files to `bank-files/` next to `compose.yaml`, and they're imported within a minute. To use another folder, such as one your server already shares with your computer, put its full path in a `.env` file and run `docker compose up -d` again:

```sh
BANK_FILES=/srv/share/bank-files
```

- The first file from each account waits for you to check it once, under Import. So does any file with something unclear in it, such as dates that could be read two ways.
- The app only reads the folder. It never moves or deletes your files, and it won't import the same file twice, so clear it out whenever you like. After removing an import, add that file again through the Import page.
- Files must be readable by other users on the server (`chmod 644`), because the app runs without special access.
- On payday (Thursday unless you change it under Plan), the dashboard asks for files from any account that hasn't had one that week.

## How it works

- **Import** reads AMEX, Wealthsimple and CIBC files, shows what it understood, and saves nothing until you say so. Rows you already have are ignored.
- **Not counted as spending:** card payments and money moved between your own accounts. They stay visible under Purchases.
- **Dashboard** components each have their own accounts, dates, filters and grouping. Desktop, tablet and phone keep separate layouts.
- **Rules** set a category or add tags, on old and new purchases. Anything you changed by hand is never overwritten. It goes to "Check these" instead. Changes can be undone, newest first, including your own edits.
- **Student loan:** type the balance once. Payments after that date come off it, after any interest.
- **Accounts** are either debit (money you have) or credit (money you owe). What each type does is in `shared/accounts.ts`. Banks are one list in `shared/banks.ts`, and how their files are recognised is in `FORMATS` in `server/parse.ts`. One bank can have several accounts.
- **Net worth** needs one balance for each account, typed in under Plan. Every other day is worked out from the files. The student loan counts too, and you can add things that aren't in a bank file.
- **Renewals** are spotted from charges that repeat weekly, monthly or yearly. Rent and other bills from **Plan** are listed apart, so the total is subscriptions only.

### Bank file formats

None of the banks publish an exact column list, so the importer recognises columns by name and the preview lets you fix a wrong guess.

| Bank | What it expects | Checked against a real file |
| --- | --- | --- |
| AMEX | Header row, charges positive | Not yet |
| CIBC | No header: date, description, out, in, and a card number for cards | Not yet |
| Wealthsimple | Header row with date, type, payee, amount, currency. Canadian dollars only | Not yet |

## Work on it

Needs Node 22 or newer.

```sh
npm install
npm run dev        # http://localhost:5173, data in ./data
npm test
npm run typecheck
```

`shared/` holds the money maths and types, `server/` the Hono API and SQLite store, `src/` the React app. To import from server code, call `store.preview({ text, filename })` or `store.import({ text, filename })` in `server/store.ts`. Both detect the bank and skip duplicates.
