# Handoff

Where VAULT stands on 22 Dec 2026, on branch `evolve/foundation`. Current state only: change a line when it stops being true. The rules are in [`LAW.md`](LAW.md); how the repo is laid out is in [`AGENTS.md`](../AGENTS.md); the order of work is in the [roadmap](superpowers/plans/2026-12-22-evolve-0-roadmap.md).

`main` is what is live. Nothing on this branch is merged or live.

## Built on this branch

**1. Trust.** A row keeps its number for good, through undo, reload and a merge. Two tabs, or a tab and the PC helper, put their changes together, and a field that loses goes to snapshots. Claude's rows end in a blue `←` and look like any other. A task typed with no folder goes to `unsorted/`. Below 900px the directory is the page.

**2. One app.**
- The five-lane board is gone. `/classic/` sends you to `/`; its last commit is tagged `classic-last`.
- One module, `src/model/verbs.ts`, decides what Claude may change, for the helper and the connector alike.
- `inbox/` holds, top down: changes that want a `y` or `n`, reports agents left, pasted drafts, and notes written before there was an inbox (five show, then `+ 12 more`). A note opens in full, and files as a task or a subtask.
- One page of law, and these docs.

**3. The connector.** Built and reviewed, not live.
- One private file with dated copies, sign-in with one passphrase, and Claude's five tools: `vault_push`, `vault_status`, `vault_read`, `vault_report`, `vault_tidy`. The skill in `skills/vault` teaches Claude "vault it".
- In the app: `online` (sign in, first connection, devices, earlier copies, unlock), `set up claude` (three steps with copy buttons) and `while you were out` (what Claude did since, each line with `take back`).
- With both the online board and the PC helper on, they meet in the browser and the online board wins.
- Tested with two browsers, a real MCP client and a real helper, over a store in memory. Never run on Vercel.

**4. The look.** Seven screens are drawn and wait for Jake's pick. What is agreed is listed at the end of the law.

## Waiting on Jake

1. **Export the board** (`Ctrl+S`) before anything is merged, and keep the file.
2. **Set the repo to private**, on GitHub.
3. **The mocks:** yes or no to each, for the lanes, the task card and the pictures.
4. **Yes to merge** this branch into `main`, after a look at it on his PC.
5. **Yes to go live** with the connector, then the list below.

Smaller, when he has a minute:

- Press `open in cowork` on a task with a long description, on his PC. The link is long, and nobody has seen Windows take it. If nothing opens, the text is on the clipboard.
- Say what folder each Claude Project belongs to.

## Run it

On his PC, in the repo:

```
npm install
npm run dev -- --port 5180     # then open http://localhost:5180
```

It answers this machine only, which is right: leave `--host` off. The board belongs to the address, so keep using the same port. The helper already accepts 5180.

**After pulling this branch:**

1. Stop `vault-agent` and start it again from the new code. The save format is now **schema 3** (it adds the counter that keeps a row's number from being used twice). A page refuses an older helper, sends it nothing, and says so.
2. Reload every open VAULT tab.

An older board opens as it is and is brought up to date on the first save. An export from before opens too.

## Going live

In this order, on Jake's yes. He types the passphrase and the secret himself, only into Vercel.

1. **Storage:** a private Blob store for the site, and a second one for previews.
2. **Environment variables**, for Production: `VAULT_PASSPHRASE` (five or more random words, used nowhere else), `VAULT_SECRET` (32 or more random characters), `VAULT_ORIGIN` (the site's address, nothing after it). Preview gets different ones. [`wire/env.ts`](../wire/env.ts) says what each must be. Redeploy after any change.
3. **Firewall, one rule:** request path is any of `/authorize`, `/token`, `/register`, `/api/session`, `/api/oauth`; rate limit 60 in 10 minutes by IP; answer 429.
4. **Deployment Protection:** Vercel Authentication on, Standard Protection. Node.js 24.
5. **On the preview**, check what could not be checked here: the store refuses a stale write, the headers on `/` and `/authorize`, Connect from claude.ai, the 30 second stop, "vault it" from the phone with the PC off.
6. **Export the board.** Sign in on the PC and the phone, press `put this board online` on the PC, then connect Claude.
7. Remove the test connector and its project.

## Checks

`npm run ci` runs the lot. By hand, the browser tests need `npx playwright install chromium` once. `scripts/docs.test.ts` checks the links between docs and the colours in `DESIGN.md`; `src/home/actions.table.test.ts` holds the app to `ACTIONS.md`.

## Known issues

- **`one slot free`**, the words in the empty active slot, reads at about 2:1 where the picture is bright. The floor is 4.5:1. The slot's glass wants darkening, with the lanes.
- **Between 900 and about 1180px** with the directory open, subtasks are squeezed.
- **The bridge test** "a helper started before the board gained fields" can time out when the machine is loaded, and passes on its own.

- **After a lost answer** from the online board, a task changed elsewhere in the same moment can show twice. Nothing is lost.
- **An import while online** goes to every device. The server keeps the copy before it.

- **One browser test is flaky on GitHub:** `journey.e2e.ts`, a click on the board right after a drag. It passes on retry. Nobody has seen the app itself miss that click.
- The branch `lab/speed` on GitHub held measuring scripts and can be deleted.

## Parked

Not refused; nobody is on them.

- A phone app of its own, after the connector is live.
- Light by the hour and a dark directory at night: with the pictures.
- One task waiting on another, the trail as a log, a receipt for a folder, a cap other than three. Their rows are in `ACTIONS.md`, marked `P4`.
