# encounter-builder-web

**New here? Read `docs/LANE.md` first**: what this repo and encounter-builder-api own, traps, checks before a merge and a
release, what is waiting.

GM single-page app for the Encounter Builder, part of the 521 cluster. Authenticates
against auth-service (Authorization Code + PKCE) and calls
encounter-builder-api at `/api/app/*`. Architecture:
`../521-architect/docs/architecture/encounter-treasure-cluster.md`.

## Status

Vite + React SPA, live on staging and prod. Built: OIDC login, campaign/chapter/
encounter authoring (Config/Encounter/Exits tabs, one ordered content list of every
item type), pfsrd2-display stat blocks, treasure budget + pools, skill checks, XP,
chapter map (React Flow), release to party-treasure, print sheet, and an anon
no-sign-in builder. All reads/writes go through one store (`src/store/store.js`)
with an optimistic autosave flush layer. Open work lives in beads (bd_521Studios).

Modules and runs (oxgu.2): the signed-in app works in a module (authored content,
`?module=`) or a run (one group's play-through, `?run=`); `src/context.js` builds
both and registers their API paths with the store. A run saves content to
`/modules/{id}` then play state to `/runs/{id}`, since a run refuses authored edits.
Linking a run to a Let's Roll game is opt-in, on its settings page.
Let's Roll's `?campaign=<game_id>` link opens the run linked to that game.

`?view=reports[&report=<id>]` is the admins' page for problem reports from every app
(tpp4w.3). The page is report-service's, installed by commit; report-service decides
who is an admin. The Report a problem button in the band is the same package, on where
`VITE_REPORTS=1`. Mark anything that shows an email `data-report-hide`, so it stays out of
the picture a report takes.

E2E (`npm run e2e`) runs against deployed staging and needs `EB_EMAIL` /
`EB_PASSWORD` (the staging GM login) in env; CI reads them from repo secrets.

Two people saving one room (65f2k): the API's answers carry `rev`, and `revs.js` keeps on each page's copy of a room its
line (`BASE`, which `{...rec}` takes along): the newest answer its own saves made, and what the page had then. A save is
what the page changed since, merged into the newest version (`mergeSaves.js`). Anything that saves a room must pass the
copy it came from (`{ from }`), and a list whose rows are saved must `fork` them: two copies sharing a line undo each
other. Changes that lost to someone else's on the same field stay with the room (`bothChanged.js`, `BothChanged.jsx`)
until the GM chooses. Rows merge by `id`, so a new list in a save body needs ids, or it's one field.

Sharing (65f2k): a module with `access: 'read'` is someone else's; `isReadOnly(context)` locks
every page of it, and a new editing control must respect it (`App.sharing.test.js` opens one full
of hostile text and fails on any live control). A link is `/#join=<token>` (`src/invites.js`):
never put the token in a query string, a path or a log.
What a reader sees, there and in a released room, is text (fdh8c): `Reading.jsx` and `Facts.jsx`, never a disabled field. A new field
needs its words there too, or a reader loses it.

A module's and a chapter's own text and pictures (qkv8e) are `Story.jsx`, which is a room's `EncounterContent` with three row types.
They're saved as `content` in the settings and the chapter, so `settingsInput` and `chapterInput` always send it. They aren't printed: only rooms are.

Example modules (r8kxw, module-sharing.md section 11): an admin opens their own module to everyone from its settings page
(`OpenModule.jsx`). Someone reading it only because it's open has `via: 'open'`. `Licences.jsx` is the "Licences and credits"
page of an open module and of any copy of one; its words, and the text the owner ticks (`OPEN_TERMS`, a version the API checks
too), are section 11's: don't reword them here. It reads the `license` of every entry the rooms name (`licences.js`).
Signed out, an example's address opens to read (`api/anon.js` `setReading`): the signed-in shell, reading the API with no token.
Anything new there that calls a route needing an account must be skipped while `isReading()`; `App.signedout.test.js` fails if one is called.

## Auth

Login uses `oidc-client-ts` (`src/auth/oidc.js`) against auth-service
(authority = `VITE_OIDC_AUTHORITY`, baked per-env at build). It issues
**RS256 JWT access tokens** (aud = the client_id, `encounter-builder-web-<env>`),
so the bearer sent to the API is `user.access_token`. It rides in **`X-Access-Token`**
(not `Authorization`, which CloudFront OAC overwrites) — the client attaches it via
`setTokenProvider`. Access tokens expire in 15 min; refresh tokens drive
`automaticSilentRenew`. The redirect URI is derived from `window.location.origin`,
so one build works on localhost/staging/prod.

Who sees the app (04mpl.6, `../521-architect/docs/architecture/admin-app.md` section 3; `src/access.js`): `start()` in App.jsx
asks `@521studios/access` before it draws anything, and again after Try again or an accepted invite (which needs a new token
first). Never while someone is working: a change the API refuses as `not_open` shows ClosedNotice above their page, and that
save goes again only with their next edit. Links to other apps ask `sees(app)`. In tests, `test/support/open-apps.mjs`.

## Layout
```
encounter-builder-web/
├── src/             # React SPA (config, auth/oidc, api/client, App)
├── terraform/       # S3 bucket that holds the SPA (app layer owns it)
├── scripts/         # upload-site.sh (syncs dist/), invalidate.sh
└── .github/workflows/  # ci.yml (SPA build+test, terraform fmt/validate/shellcheck), deploy.yml
```

## Dev
```bash
npm install
npm run dev     # http://localhost:5173 — auths against staging auth-service,
                # proxies /api to the staging edge (vite.config.js)
npm test        # node --test — pure logic AND React component/hook tests (no Jest/Vitest;
                # jsdom + @testing-library/react via test/support/setup-dom.mjs).
                # test/run.sh: one run per checkout (flock), 2 workers, 2 GB heap each
npm test -- src/foo.test.js   # one file, same limits (prefer this to bare node --test)
.reviewers/bin/mutant.sh <src> <sed-expr> <test>...  # one mutant: scratch copy, 2G scope, 120 s; OOM/timeout = killed
npm run build   # dist/ (needs VITE_OIDC_AUTHORITY)
tofu fmt -check -recursive terraform  # on ares the IaC CLI is tofu; terraform isn't installed
```

## Edge

The bucket is fronted by infra-frontend's `encounter-builder-cf` module (owns the
CloudFront distribution + DNS + `/api/*` routing to Lambda Function URLs via OAC).
This repo SHALL NOT own CloudFront/DNS — see the layering in `../infra-frontend`.
`encounter-builder-cf` reads this repo's `s3_bucket_*` outputs from remote state.

## Deploy

Staging auto-deploys on merge to `main`; production is manual `workflow_dispatch`
(main only). Deploy = `terraform apply` (bucket) → sync `dist/` (Vite build) to `s3://.../current`
→ CloudFront invalidation (soft-fails until the edge exists). Domains:
`encounters.staging.521studios.com`, `encounters.521studios.com`.
