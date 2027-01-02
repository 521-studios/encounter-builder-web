# Encounter Builder: lane document

For anyone who picks up a ticket here with no history. It covers this repo and `encounter-builder-api`.
The display library and the Rules Reference have their own: `docs/LANE.md` in `pfsrd2-display`.

Checked on 2027-01-02 against:

| Repo | `main` | In production |
|---|---|---|
| encounter-builder-web | `01b302e90e24ac52b7c2e45060c4f4006b45dbb4` | `9b9289fc541a8255f13be5a9ba47c1a9569d23b0` |
| encounter-builder-api | `6661200290c3e859da241caca4b19f2c23e20f95` | `4a4311bc72306722199c55cf6b4294ecba8748ad` |

Staging always runs `main`. To see what production runs now:

```bash
gh run list --workflow deploy.yml --event workflow_dispatch --limit 5 --json headSha,conclusion,createdAt
```

Ticket ids like `04mpl.6` are in the studio's ticket store (`bd show bd_521Studios-04mpl.6`), which is private. This
repo is public: see [What stays out of public text](#what-stays-out-of-public-text).

## What this lane owns

- **encounter-builder-web**: the GM's app, React and Vite, at encounters.521studios.com.
- **encounter-builder-api**: a Go Lambda behind `/api/app/*`, with one DynamoDB table and one bucket for pictures.

Not ours:

| What | Who |
|---|---|
| CloudFront, DNS, certificates, `/api/*` routing | infra-frontend |
| Sign-in, accounts, which apps a person can see | auth-service, and the shared `access` package for the page's side |
| Rules data and applying templates or runes | pfsrd2-data-api. The web asks it directly; our API never does |
| Stat blocks, item cards, search boxes | pfsrd2-display, pinned by commit in `package.json` |
| The creature editor inside a room | monster-lab, pinned by commit |
| Initiative, hit points, running a fight | lets-roll |
| Who is in which game | membership-service |
| Treasure after it is released | party-treasure |
| The problem report page and button | report-service, pinned by commit. Web #351 (the button in production) is that work's, not ours |

## Where to read how it works

- `CLAUDE.md` in each repo: layout, auth, storage, sharing. The API's is the fuller one.
- `openapi.yaml` in the API: every route. A test fails if one is missing.
- In `521-architect/docs/architecture/`: `encounter-treasure-cluster.md`, `modules-and-parties.md`, `module-sharing.md`
  (sections 11 to 15 are examples, licences and print), `admin-app.md` section 3 (closed apps), `content-ref.md`
  (the shape of a stored creature or item), `encounter-lifecycle-bridge.md` (Let's Roll), `monster-lab-in-eb.md`,
  `public-api.md`, `light-dark.md`.
- `docs/runbooks/m4-prod-release.md` in the API is a record of one release. Only its "Rolling back now" is current.

### What the code doesn't say plainly

- **A module is what's written, a run is one group playing it.** A run's page shows both merged. The web saves content
  to the module first, then play state to the run. The run refuses a body whose authored fields differ from the
  module's, so anything the API adds on a module save must also be in what the web sends the run.
- **The API refuses unknown fields** (`decodeBody`). So a new field needs the API live before the web that sends it.
- **Lists in a saved body need an `id` on every row.** Two people's saves are merged row by row; a list without ids is
  one field, and one person's version wins.
- **Autosave is in `src/store/store.js`**: 0.8 s after the last change, at once when you leave, with a failure banner.
  Use it for any new field.
- **A chapter save** sends `map_image` as `{key,width,height,rotation,scale}`, never a URL. **A room save** always sends
  `map_region` and `map_image`; `null` clears. Left out means kept.
- **The token goes in `X-Access-Token`**, and a POST or PUT through CloudFront needs `x-amz-content-sha256` (hex SHA-256
  of the body). Without it CloudFront answers 403 "signature does not match" before the app runs.
- **One save is at most 1 MiB**, for a whole room, and a 400 blocks every later edit in that room. See the first
  decision below.
- **Rows are looked up by entry id first**, then game id. Two kinds of record can share a game id; the rules API then
  answers 409 with the candidates (`src/entryIds.js`).
- **At most 16 rules entries are asked for at once** (`AT_ONCE` in `src/useEntries.js`). Don't raise it without asking.
- **A monster row has no count.** Two goblins are two rows.

### What other apps depend on

- Let's Roll: our `/lets-roll/...` routes (list, read, pull, receipt, put-back, kill reports) and the body of our combat
  push. Its stored fights keep our encounter ids.
- Party Treasure: the release push.
- auth-service: our API calls it when someone accepts an invite, and reads the `apps` claim it puts in the token.
- Anyone with a personal API token: `/me`, `/modules`, `/runs`.

Tell those owners, and the PM, before you change any of it.

## Devon's decisions

- **Show, don't block** (2026-12-14): "our job isn't to restrict a GM, our job is to make their job easier." Warn in the
  page; never refuse or nag. The API too: a 400 is only for broken ids, references and malformed bodies, never for a
  GM's choice. One-way release is data safety, so it stays.
- **Useful alone, and ignorable** (2026-12-16): "every feature we add is supposed to enable a person who wants it and be
  entirely ignorable for anyone else." Encounter Builder must work with no Let's Roll game.
- **Let's Roll runs the fight, we hold prep and progress** (2026-11-10).
- **Straight from the book** (2026-12-27): "a user using this app should be able to go straight from a book and make the
  thing they want to make, not have to adapt to our weird data".
- **Sharing** (2026-12-31): invite people to read or write; comments come later. A guest runs only their own copy.
- **Example modules** (2026-12-31): "I want to be able to mark a module as shareable to anyone, so it's there as
  something people can copy as an example adventure." Admins only, for now.
- **An invite lets a new person into a closed app**, that app only (2027-01-01).
- **On opening day** the Rules Reference and Monster Lab are open to everyone; Encounter Builder, Party Treasure and
  Let's Roll start closed (2027-01-01). Encounter Builder is the next target after that.
- **Light and dark** (2027-01-02): "follow computer with a switch at the account level". Encounter Builder stays dark
  until its light colors are approved.
- **One header for every app** (2027-01-02, "Yes, build it"), from the `access` package. Not in this app yet: `q0bjn`.
- **How pages behave:** changes save as they happen, no Save button. Clicking a name opens it. No settings links. No
  form that asks for a name first: create, then open. Totals are always visible, grouped by title and by chapter. Use the
  width on wide screens; one column on a phone. Headers stay put when you scroll.
- **Before 1.0** saved data may change without a migration (2026-12-24). Say so in the PR.
- **Server code is Go**, no Node on servers, no new packages without asking (2026-11-13, 2026-12-31).
- **No external review bots.** `.reviewers/` holds our own reviewers.

Texts Devon approved go in word for word: the example page's terms (`OPEN_TERMS` in the web, `OpenTerms` in the API,
changed together), the licence notices, and everything in `module-sharing.md` sections 11 to 14.

## Traps

**Git and packages**
- **Merging a PR deletes its branch, and GitHub then closes any PR based on it.** Point stacked PRs at `main` first:
  `gh pr edit <n> --base main`. If it happened: push the base branch back at its old commit, reopen the PR, change its
  base, delete the branch again.
- Our PRs are squashed. After a squash, a stacked branch conflicts with its own parent's commits. Merge `main` in and
  keep the newer side, then read the diff against `main` before pushing.
- Worktrees on the shared box borrow `node_modules` through a link. Never run `npm install` through the link. After a
  pull that changes `package-lock.json`, run `npm ci` in the checkout that owns it. A test that fails only there and
  passes in CI is probably this.
- Renovate's open PRs here (#31 to #142, #389) are not part of any plan. Don't merge them in passing.

**Tests**
- Never compare two page elements with `assert.equal`: a failure makes Node print React's whole tree and eat gigabytes.
  Use `assert.ok(a === b)`. `test/support/setup-dom.mjs` guards this here.
- A cap on Node's heap doesn't stop that growth. On the shared box, wrap every run as shown below.
- `getByLabel(/count/)` also matches "encounter name".
- A cancelled e2e run leaves its rooms behind; the next run's setup removes those over an hour old.
- Don't judge a select or a checkbox from a headless screenshot. Read its computed style.

**Wrong turns, so nobody takes them again**
- Filling a creature's equipment from its printed gear before the data has quantity and variant: it's done once per
  creature, so wrong gear would stay for good (`xilm`).
- Copying the licence code from pfsrd2-display into this repo (#388): the library exports it now, so `dsl49` replaces
  that PR.
- Enforcing a room's preconditions. Devon refused it.

**Known faults** have tickets: list the open ones with
`bd list --status open --limit 0 | grep -iE 'encounter.builder|EB'`.
Two worth knowing early: two people changing only play state in one run overwrite each other (`65f2k`), and after write
access is taken away the page stays editable until a reload (`lk0qv`).

## Before a merge

The PM merges; nobody else does. All work goes through a PR.

Web:

```bash
npm ci
VITE_OIDC_AUTHORITY=https://auth.staging.521studios.com npm run build
npm test
tofu fmt -check -recursive terraform     # only if you touched it
```

API:

```bash
cd service
test -z "$(gofmt -l .)" && go vet ./... && go test ./...      # CI adds -race
```

On the shared box every one of these goes under a memory cap, at most two at a time:

```bash
systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 nice -n 19 npm test
cd service && GOFLAGS=-p=4 GOMAXPROCS=4 nice -n 19 ionice -c3 \
  systemd-run --user --scope -q -p MemoryMax=2G -p MemorySwapMax=0 go test ./...
```

Then:

1. CI is green on the exact head you name.
2. Someone who didn't write it has read it. Docs are the only exception.
3. Anything a user sees has a design PASS on that head, with pictures at 1440 and 390 wide. A new head, even from
   merging `main`, needs it confirmed.
4. Access, sharing, invites, tokens and `cmd/forget` are read by whoever owns auth-service. A new kind of data about a
   person goes into `store.PersonData` and its test.
5. A new route is in `openapi.yaml`, and the access tests that walk every route pass.
6. The PR says what changes for saved data, and whether the API or the web must be live first.
7. The merge request names the repo, PR, full commit, review result, CI, and the design verdict.

To look at a page before it's merged: `npm run dev`, then open `http://localhost:5173` (that exact address is the one
sign-in accepts). Signed in, you change real staging data. Without an account the one-off builder works, and keeps its
work in the browser.

## Releasing

1. A merge to `main` deploys to staging by itself. Check it: the deploy run is green, then the "Staging E2E" run that
   follows, then the changed page itself.
2. Production needs Devon's yes, through the PM, who starts the "Deploy" workflow with `production`. It always takes the
   tip of `main`, so check that nothing else went in with it.
3. Look at production signed out, and at the API's `https://encounters.521studios.com/api/app/healthz`. Don't test a
   delete, a release or a push to somebody's game there.

**Order.** If the web sends something new, the API goes first. If the API starts refusing something, the web that
explains it goes first. Going back is always the other way round. For a big change, check that the old web works against
the new API, and the other way.

**Going back.** The safe way is to revert the PR and deploy `main` again. For the web, the previous build is still in the
site's bucket under its commit, and `current/` is what's served. The API keeps no published versions, so whoever deploys
saves the running Lambda package first. Keep the sign-in settings as they are in `deploy.yml`, whatever is reverted.

What is lost if the API goes back:
- to `c4c057ec` or older: a module renamed meanwhile loses its example status, credits and where it was copied from;
- before #144, once that is live: saving a chapter or settings drops its text and pictures.

The table can be restored to any moment of the last 35 days. The picture bucket keeps no old versions.

## What is waiting

State on 2027-01-02. Each ticket has a handoff comment with the details and the next steps in order.

### Release now held: closed pages

Web #392 (Vite 6) and #402 (the "isn't open yet" page) and API #147 (the 403) are on `main` and staging, not in
production. **First** the check with the app really closed on staging, `04mpl.6`:

- the closed page, signed out and signed in without access;
- the API answers 403 `not_open`;
- an invite lets that person in;
- the app closes while someone is working: nothing typed is lost, and the page says so.

Then production: web first or together, then the API. The way back is the API first. **Before the API goes, check that a
fresh production sign-in's token has an `apps` claim that names `encounter-builder`.** The API reads a missing claim as an
empty list, so without it everybody is refused.

### Open PRs, in merge order

None of them may go to production before the release above is out, and none is part of it.

| Order | PR | Head | Based on | Condition |
|---|---|---|---|---|
| 1 | web #403, ask again when busy | `1d333d3ed206dee52cae249e517d48f18e130a3d` | main | Merge `main` in (conflicts: `App.closed.test.js`, `api/errors.js`) |
| 2 | web #394, print never shows an id | `e9bfa7967dd03797406d094aaf14e15bf7ade68b` | main | Merge `main` in (conflicts: `errors.js`, `ItemComposeView.jsx`, `entryIds.js` and its test) |
| 3 | web #395, a press isn't lost | `aaa5363b8496e73e31c223d6f51f8320052b1cf7` | main | No conflict; any time |
| 4 | web #396, reading view | `e462627cc095e444ca5eaa758419906d7caf0fbc` | main | Merge `main` in (conflict: `EncounterEditor.jsx`) |
| 5 | web #397, typed asterisks | `de57f1eff50d5f9adcec54c91a002033c858c713` | #396 | Merge the new #396 in, not `main`, until #396 is merged |
| 6 | web #398, the same in tables and print | `44677e3d823a6313b5b29d0924fa3f2e6018d7f0` | #397 | As above |
| 7 | web #399, a refused save says why | `a8aa8ffa67c6f334f27508fe1f5322a000f0ea6e` | #398 | In `errors.js` keep both #394's and #399's additions |
| 8 | API #143, hidden picture data | `9e03a0ff8d19f958e6ec855c8b15cae61887325c` | main | Live after #399, or together |
| 9 | API #144, text on modules and chapters | `dadd3970fc918c5303a1d85e1c544246c1681e8c` | API #143 | Live before #401 |
| 10 | web #401, the same in the web | `53afb3053b2b5c09fdd5f8b86dc0eac1da1bbbbe` | #399 | Needs #144 live |
| 11 | API #145, adapted modules | `b18644b80717f8b30fd114ab202fb6b79fdf6229` | API #144 | Not ready: what to fix first is on `x7072` |
| 12 | web branch `feat/adapted-from`, no PR | `1139ef09764cc6088aa098eedd713db5254e4460` | #401 | Not ready: see `x7072` |

Any time: web #400 (`c934a5ea55d5beecd6b97cbe6b7972da2b16791a`, docs: running it on your own computer).
To close, not merge: web #388 (`a25a6eb68b8ecc0100f3e7e4e56c004981e37b36`), once `dsl49` is done.
#394 to #399, #401 and API #143 and #144 were reviewed and had a design PASS at an earlier head or this one. Merging
`main` makes a new head, so each needs CI, a look at the merge itself, and the PASS confirmed.

### Example modules: the rule before opening one

Opening a module to everyone can't be taken back: people may have copied it. So before the first one is opened in
production (`r8kxw`):

1. Open the copy on staging, never the module somebody plays.
2. Fetch every room of it from the API **with no token**.
3. **A person reads that raw answer**, not the page. It can hold things the page doesn't show: switched-off creature
   changes and the creature they started from (`lab_record`), old notes, descriptions and text blocks.
4. Only then open it in production, with Devon's yes.

A module adapted from someone else's work waits for `x7072` as well.

### After that

- Encounter Builder takes the shared header, and stays dark: `q0bjn`, then light colors under `vdsu5`.
- Take a newer pfsrd2-display and the licence code from it: `h9xdj`, `dsl49`, with the spelling "License" (`mu2yr`).
- A licence for each section, then a PDF of a whole module: `x7072.1`, `x7072.2`.
- A pass over this app's pages and navigation is under way by someone else (`dyym6`). It becomes small tickets once Devon
  agrees to the direction. Ask there before you redesign a page or move navigation; the PRs above change several of the
  same pages.

## What stays out of public text

PRs, commits, code comments and this file are public. These go in a ticket instead:

- a security fault that isn't fixed everywhere yet, and how to reproduce it;
- login names, where secrets are kept, account numbers, function URLs;
- an invite link's token: never in a path, a query, a log or a screenshot;
- anything about a real person, and the story, maps or art of a published adventure.

The staging logins, staging's habits, and the recipe for checking a push to Let's Roll are in the ticket "Encounter
Builder and Rules Reference: private notes for workers" (`bd_521Studios-zca2f.1`).

## Documents known to be out of date

- This repo's `README.md` ("skeleton stage"): web #400 fixes it.
- `encounter-builder-web/CLAUDE.md` says "campaign" in places where the app now says module or run.
- API `docs/plans/oxgu1-module-run-split.md` and most of `docs/runbooks/m4-prod-release.md` are records, not instructions.
