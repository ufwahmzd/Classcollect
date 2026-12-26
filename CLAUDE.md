# ClassCollect: notes for Claude

Read this first in every session. Keep it up to date when something here changes.

## Working with the owner

- They study Business Information Systems (accounting, e-commerce, macroeconomics,
  corporate finance this semester). Explain in plain words; link ideas to those
  subjects when it helps.
- **Send a push notification (PushNotification tool) when a long change is done**
  (feature merged and deployed) or when you need their decision. Not for quick answers.
- Shipping: work on the session's `claude/...` branch, open a pull request to `main`
  with `gh api`, merge it when they ask, then wait for the "Deploy ClassCollect"
  workflow and check the live site. After a merge, restart the branch from `main`.
- They like changes tested for real: Playwright against the live site
  (https://ufwahmzd.github.io/Classcollect/) using the demo buttons on the sign-in
  page, in English and Arabic, desktop and phone.

## The app

- React 18 + Vite + Tailwind 4 + TypeScript, `HashRouter` (#/path) on GitHub Pages.
  `npm run build` type-checks and builds; CI also runs `npm audit --audit-level=high`.
- Data and sign-in: Supabase project `gndmqeundmeimypedbgz`. Public keys are in
  `.env.production`. All rules live in `supabase/schema.sql` (safe to re-run).
  Students and instructors have **no table access**: they go through `cc_*`
  security-definer functions. Staff roles (owner, admin, accountant, receptionist)
  are in `src/lib/roles.ts` and mirrored by `cc_can_write` in SQL.
- **Changing `schema.sql` is not enough: the live database must be updated too.**
  Ask first, then run the new SQL through the Supabase Management API
  (`POST https://api.supabase.com/v1/projects/gndmqeundmeimypedbgz/database/query`,
  the proxy adds the auth). Test database changes inside a `do $$ ... raise exception $$`
  block so everything rolls back, and never print real people's data.
- Demo mode keeps sample data in the browser (`classcollect.demo.*` in localStorage);
  demo accounts are listed in README.md.
- Every screen string goes through `t()`; add the Arabic in `src/lib/ar.ts`.
- Legal pages (privacy, terms, refunds, cookies, English + Arabic) are in
  `src/lib/legal.ts`. Update them, and `OPERATOR.updated`, whenever data
  handling changes. They're meant to be checked by a lawyer in Egypt (Law 151/2020).
- **Phone rules (check new screens at 375px wide):** tables use `className="table"`,
  which turns rows into labelled cards under 640px (`src/lib/tableCards.ts` copies
  header names onto cells), so never make a table that needs a sideways swipe.
  Money comes from `money()` (non-breaking space) and big numbers use `.figure`, so
  amounts never wrap. Number fields get `inputMode`, phone fields `type="tel"`.
  On touch screens buttons, fields and tabs are at least 44px tall (CSS does it; a
  mouse keeps the compact size). Never set a min-width on all buttons: it overrides
  the browser's "don't shrink below the text" rule and squashes tab rows. Anything fixed to the bottom of the screen pads for
  `env(safe-area-inset-bottom)`.
- Security headers are `<meta>` tags built in `vite.config.ts`; any new outside
  service must be added to its Content Security Policy or the browser blocks it.

## Decisions so far

- **No subscription plans (26 Dec 2026):** the owner removed the paid plans (Free,
  Starter, Growth, Pro) and with them the limit on active students. ClassCollect is
  free for centers; the terms and refund pages say so. Students paying their center
  by InstaPay is a different feature and stays.
- **PostHog analytics (Dec 2026):** EU cloud, key in `.env.production`, code in
  `src/lib/analytics.ts`. The owner chose to track everyone with no consent banner;
  legal pages say so. Screen text and inputs are masked; people are identified by
  account id only. Headless browsers are dropped as bots, so tests must hide
  `navigator.webdriver` to see events. Demo visitors are counted too (not yet tagged).
- **My account tab (Dec 2026):** Settings → My account for every role
  (`src/components/Account.tsx`). Staff can edit their name; students and
  instructors their phone, through `cc_update_me` (live). Email and student or
  instructor names stay with the center. Password change uses Supabase
  `updateUser`; not yet tried with a real account.
- **WhatsApp assistant (Dec 2026):** students write to a center's WhatsApp number,
  Claude answers from what the center wrote, and staff take over on `#/whatsapp`.
  Code: `supabase/functions/whatsapp/` (Deno; Meta webhook, replies, media, admin
  check), the last section of `schema.sql` (`wa_*` tables, `cc_wa_*` functions),
  `src/lib/whatsapp.ts`, `src/pages/WhatsApp.tsx` and a dialog in `Platform.tsx`.
  Setup steps for the owner: `docs/whatsapp.md`. Keys live only in Supabase's
  function secrets. A change to the function goes live only with
  `npx supabase functions deploy whatsapp --remote=gndmqeundmeimypedbgz --use-api`, not with the GitHub deploy:
  ask first, like the database (add `--yes`, and set `SUPABASE_ACCESS_TOKEN` to any
  `sbp_` + 40 zeros; the proxy swaps in the real one). Database and function are
  live since 23 Dec 2026; the Meta and Claude keys aren't in yet, so no real message
  has been tried. A conversation is one person over 24 hours; the
  monthly limit is per center. Since October 2026 Meta charges for replies after
  the first 1,000 a month per number.
