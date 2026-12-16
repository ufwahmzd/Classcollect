# ClassCollect

A management platform for training centers: students, courses, attendance,
payments and installments, in Arabic and English, priced in EGP.

**Live demo:** https://ufwahmzd.github.io/Classcollect/

| Demo account | Email | Password |
| --- | --- | --- |
| Center staff (owner) | `demo@classcollect.app` | `Demo@ClassCollect2026` |
| Student portal | `student@classcollect.app` | `Demo@Student2026` |

The sign-in page also has one-click buttons for both.

## Install it as an app

ClassCollect installs like a normal app: it gets its own icon, opens
full-screen without the browser bars, and opens even without internet (the
demo works offline; real center data needs a connection).

- **Android (Chrome):** open the site, tap **Install app** at the top (or the
  browser menu → **Install app** / **Add to Home screen**).
- **iPhone / iPad (Safari):** tap **Install app** for the steps: **Share** →
  **Add to Home Screen** → **Add**.
- **Windows / Mac (Chrome or Edge):** click **Install app** at the top, or the
  install icon in the address bar.

Updates arrive automatically: the next time the app opens online it uses the
newest version.

## What it does

**For the center's staff**

- **Dashboard:** active students, active courses, money collected this month,
  outstanding balances, overdue installments, a 12-month revenue chart,
  upcoming classes and recent transactions.
- **Students:** search by name, phone or email; filter by status, balance and
  registration date; add, edit, delete (or deactivate when payments exist);
  export to CSV.
- **Import from Excel:** bring existing students in from an `.xlsx` or `.csv`
  file (Settings → Import & backup, or **Import from Excel** on Students).
  Columns are matched from English or Arabic headings, rows are checked first
  (missing phone, bad email, paid more than the price …) and shown before
  anything is added. A row can also enroll the student in a course and group,
  with what they've already paid recorded as an opening payment. Phone numbers
  Excel shortened (1012345678) get their 0 back, and a phone number already in
  ClassCollect is matched to that student instead of adding them twice.
- **WhatsApp reminders:** a Reminders page lists students with overdue
  installments, installments due soon and classes tomorrow. One tap opens
  WhatsApp with the message typed in (English or Arabic, editable in
  Settings → Reminders), and the app notes who sent it so colleagues don't
  send it twice.
- **Backups and full export:** download every table as one Excel file, or a
  backup file that can be restored later (it puts back students, courses,
  groups, enrollments, payments, installments, attendance, expenses and
  instructors). Owners see a reminder on the dashboard if they haven't made a
  backup in a week.
- **Student profile:** fees, paid, balance and attendance %, with tabs for
  enrollments, payments, installments and attendance; enroll in a group;
  invite the student to the portal by copying the message or sending it on WhatsApp.
- **Courses and groups:** price, duration and instructor; several groups per
  course, each with its own weekly schedule, room, capacity and dates.
- **Attendance:** pick a group and date, mark each student present, late or
  absent, and review history and attendance % per student.
- **QR attendance:** an instructor opens a QR for today's class from their
  page. Students scan it from the student portal (or with their phone's camera,
  or type the 6-digit code) and are marked present, or late after a time the
  instructor picks. The code changes every 20 seconds, so a photo of it soon
  stops working. Finishing marks everyone else absent, and it all lands in the
  group's normal attendance.
  An optional **location check** (within 50, 100 or 200 m) records where the
  instructor is when they start the QR, and only accepts check-ins from phones
  that close, allowing for GPS error. Students' locations are checked, never
  saved.
- **Payments:** cash, InstaPay, card, bank transfer or mobile wallet, full or partial.
  Shows the agreed price, already paid and remaining balance, and blocks
  overpayment. Each payment gets a receipt number that is never reused.
- **InstaPay from students:** turn it on in Settings → Center with your
  InstaPay address (and optionally your ipn.eg payment link). Payments that
  students report appear at the top of Payments, with a count in the menu.
  Check the transfer reached your account, then **Approve** (records the
  payment and issues a receipt) or **Reject** with a reason the student sees.
- **Receipts:** printable receipt with the center's details, in English or
  Arabic; "Print / Save as PDF" uses the browser's print dialog.
- **Installments:** payments are applied to installments in due-date order, so
  each one shows as paid, partial, upcoming or overdue (with days late).
- **Expenses:** monthly running costs and net profit.
- **Instructors:** fixed (per student) or percentage commission; earned, paid
  out and still owed.
- **Reports:** monthly revenue, outstanding balances, payment history,
  attendance, course profitability and instructor earnings, each exportable to CSV.
- **Settings:** center details and receipt footer, staff with roles (owner,
  admin, accountant, receptionist), and the center's subscription (below).

**Subscriptions** (Settings → Subscription): centers pay ClassCollect for a
plan with InstaPay, the same way students pay their center.

| Plan | Price | Active students |
| --- | --- | --- |
| Free | 0 | 25 |
| Starter | 299 EGP / month | 150 |
| Growth | 499 EGP / month | 1,000 |
| Pro | 999 EGP / month | 5,000 |

- The owner picks a plan and 1, 3, 6 or 12 months, sends the amount to
  ClassCollect's InstaPay address, and reports the transaction reference. The
  amount is worked out by the server from the plan's price.
- A ClassCollect admin checks the transfer arrived and **approves** it (the
  plan starts, or a renewal is added to the end of the current one) or
  **rejects** it with a reason the owner sees.
- A paid plan lasts until its *paid until* date; after that the center is back
  on Free. Students already active keep working, but the center can't add or
  reactivate students past its plan's limit. Owners get a reminder in the last
  7 days.
- Only the server changes a center's plan; owners can't set it themselves.

**For ClassCollect admins** (the people running ClassCollect, not a center):
an admin page with the payments to check, every center with its plan and
student count, the payment history, monthly recurring revenue, and where
centers send the money. Admins can also set a plan by hand, for a free trial
or to fix a mistake.

**For students:** a portal with their balance, total paid, next
installment, attendance, courses with schedules, payments with receipts, and
installments. When the center accepts InstaPay, **Pay with InstaPay** shows
the amount and the center's InstaPay address to copy; after sending the money
in the InstaPay app, the student enters the transaction reference and sees
it as *waiting*, then *confirmed* with a receipt, or *not accepted* with the
reason.

> InstaPay has no public API that lets a website confirm transfers
> automatically, so a person at the center confirms each one. The server
> stops the same reference being used twice and payments above what's owed.

**For instructors:** their own side menu with these pages:

- **Today:** clock in/out, classes today, students, answers to grade, QR
  attendance, upcoming classes and their courses.
- **My courses:** post **material** (files, a link, notes), **assignments**
  (due date, maximum score) and **tests** (date, maximum score) for the whole
  course or one group. They see who handed in, grade answers with feedback,
  and enter each student's test score.
- **My students:** everyone in their groups with attendance, assignments
  handed in and average grade, and a page per student.
- **Monthly reports:** a report per student per month. Attendance,
  assignments and test scores are filled in; the instructor adds a comment,
  saves a draft or shares it, and can print it or save it as PDF. Students
  see shared reports in their portal; staff see all of them on the student's
  profile (owners and admins can delete one).
- **Time clock:** clock in and out (the server stamps the time) and see
  shifts and hours per month. Staff see each instructor's hours on
  **Instructors**; owners and admins can correct a shift. A shift left open
  over 16 hours is closed automatically at the next clock-in.

An instructor can teach several courses: they lead a course (Courses →
instructor) or teach single groups of other courses (the group's
instructor). Instructors never see fees, payments or students' contact
details.

**Course material and assignments** (Course material tab in the student
portal):

- Only the course's instructor can upload. Staff see the posts on the course
  page; owners and admins can take one down.
- A student sees a course's material only once they're **enrolled and have
  paid**: after the first payment, paused while an installment is overdue.
  A center can choose "only when fully paid" instead (Settings → Center).
- Students download the files and hand in assignments (files and a note);
  they can change their answer until it's graded.
- Files are PDF, Word, PowerPoint, Excel, images, audio, video, text or ZIP,
  up to 50 MB each (10 MB in the demo). They're stored privately and only
  reachable through short-lived download links.
- To give an instructor an account: **Instructors** → click their
  **Account** badge → **Invite to ClassCollect**, then send them the link.

**Accounts** (once connected to Supabase, see below):

- **Create a center:** an owner signs up with the center's name, confirms
  their email and lands in an empty center of their own.
- **Invite staff:** Settings → Staff & roles → Invite staff, then copy their
  invite link. They create their account with that email and join the center.
- **Invite students:** on a student's profile, **Invite to portal**, then copy
  the message or send it on WhatsApp. The student creates a password and sees
  only their own courses, payments and attendance.
- **Sign in** on any device; **Forgot password?** emails a reset link.
- **Remove a staff member** or **Revoke access** for a student and they lose
  access straight away. Emails that weren't invited can't sign up.

**Online classes** (video inside the app):

- **Instructors:** on the Today page, **Start online class** for one of their
  groups. The class opens inside ClassCollect with camera, microphone, screen
  sharing and chat; the instructor is the host and **End class** closes it for
  everyone.
- **Students:** while a class is live, a **Join** banner shows at the top of
  their portal. Joining marks them present (late after 15 minutes) in the
  group's normal attendance. Only students enrolled in that group who are
  allowed to see its course material can join; others see **Pay to join**.
- **Screen sharing:** on a computer, the instructor taps **Share screen** at
  the top of the class to show slides, a document or any window; the screen
  fills the room for everyone and the cameras move to a strip underneath.
  **Stop sharing** (or the browser's own stop button) ends it. Only the
  instructor gets the button; phone browsers can't share their screen, so on a
  phone the instructor sees a note to use a computer instead.
- Rooms have unguessable names and each person gets a pass that only works
  for their own class, signed on the server.
- In the demo, joining opens a practice room with your own camera.

**Everywhere:** full Arabic right-to-left layout, dark mode, and a layout
that works on phones.

## Where the data is stored

- **The demo** ("Nile Bridge Training Academy") is **fictional** sample data,
  kept in your browser's local storage. Your changes stay on your device;
  **Settings → Center → Reset demo data** starts over. The demo buttons always
  open it, even after real accounts are switched on.
- **Real centers** are stored in [Supabase](https://supabase.com) (Postgres).
  The database itself enforces who can see and change what: each center only
  ever sees its own data, staff roles limit what each person can change, every
  record is validated, and students only get a trimmed copy of their own
  records. Accounts, passwords and emails are handled by Supabase Auth. See
  [SECURITY.md](SECURITY.md) for the full checklist.

**Staff roles:** owner (everything), admin (everything except paying for the plan and
owner accounts), accountant (payments, installments, expenses, instructor
payouts) and receptionist (students, enrollments, attendance, and recording
payments).

Without Supabase settings the site runs as the demo only.

## Big centers

ClassCollect is tested with a center of 3,200 students, 150 groups, 7,000 payments,
10,000 installments and a year of attendance (about 30,000 records):

- Every page opens in about 0.2 seconds on a phone-speed processor. Long lists
  show 50 rows at a time with **Show more**, and searching stays instant.
- A staff screen downloads the whole center once when someone signs in (about
  9 MB for a center that size), then only what changed since its last look.
  Changes made on one screen reach the others within a minute.
- All 3,200 students opening the portal at the same moment, and 3,556 QR
  check-ins at the same moment, were all handled without errors.
- Importing 1,500 students from one file is checked in under a second and
  saved in about 9 seconds; restoring a full backup of the center takes about
  3 seconds.

## Connect Supabase (real accounts)

1. **Create a project** at [supabase.com](https://supabase.com) (the free plan
   is enough).
2. **Create the tables:** open **SQL Editor**, paste all of
   [`supabase/schema.sql`](supabase/schema.sql) and click **Run**.
3. **Set the website address:** **Authentication → URL Configuration**:
   - Site URL: `https://ufwahmzd.github.io/Classcollect/`
   - Redirect URLs: add `https://ufwahmzd.github.io/Classcollect/**`
4. **Keep "Confirm email" on** (Authentication → Sign In / Providers → Email).
   It stops someone signing up with an invited person's email.
5. **Set up email sending:** Supabase's built-in email only reaches your own
   team's addresses and a few emails an hour. For real staff and students add
   an email provider under **Authentication → Emails → SMTP Settings** (for
   example Brevo: free for 300 emails a day, and it can send from a single
   address you verify without owning a domain). Once that's saved, the
   branded English/Arabic ClassCollect emails in
   [`supabase/auth-emails.json`](supabase/auth-emails.json) can be applied
   (Supabase only allows custom email designs with your own provider), and
   **Authentication → Rate Limits** can raise the emails-per-hour limit.
6. **Connect the app:** copy the **Project URL** and the **anon / publishable
   key** from **Project Settings → API** into `.env.production`:

   ```
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key
   ```

   These two values are public by design (every visitor's browser needs them);
   the database rules are what protect the data. **Never** put the
   `service_role` key in the app.

7. **Optional, bot protection:** create a free Cloudflare Turnstile site, add
   `VITE_TURNSTILE_SITE_KEY=<site key>` to `.env.production`, and in Supabase
   turn on CAPTCHA protection (provider Turnstile, with the secret key) under
   **Authentication → Attack Protection**. Do both together: with only one of
   them, sign-in stops working.
8. **Recommended:** under **Authentication → Sign In / Providers → Email**, set
   passwords to need letters and digits (the app already asks for this).
9. **Make yourself a ClassCollect admin** (to take subscription payments): in
   the **SQL Editor** run

   ```sql
   insert into public.platform_admins (email) values ('you@example.com');
   ```

   Then sign up at `#/join` with that email (or sign in, if it already has an
   account) and open the **ClassCollect admin** page. Under **Payment
   settings** enter your InstaPay address; until then owners see "Paying for a
   plan online isn't available yet".

### Online classes (Jitsi as a Service)

The video runs on Jitsi as a Service (JaaS) from 8x8. Its free plan covers
25 people a month who join a class; after that it is paid per person per
month (see jaas.8x8.vc for prices). Until it is set up, **Start online class**
says online classes aren't set up yet.

1. Sign up at **jaas.8x8.vc** and open your app's dashboard. Note the
   **AppID** (starts with `vpaas-magic-cookie-`).
2. Under **API keys**, click **Add API key**, generate a key pair, and
   download the private key file. Note the key's **ID** (it looks like
   `vpaas-magic-cookie-…/a1b2c3`).
3. In Supabase, open **Edge Functions → Secrets** and add:
   - `JAAS_APP_ID`: the AppID
   - `JAAS_KEY_ID`: the API key ID
   - `JAAS_PRIVATE_KEY`: the whole contents of the private key file
4. The `video-join` function in `supabase/functions/video-join` must be
   deployed (Edge Functions → Deploy, or `supabase functions deploy video-join
   --no-verify-jwt`). It checks the person with the database, so its own JWT
   check is off.

Never put the private key in the app's code or in `.env` files: it only lives
in Supabase's secrets.

After you push, the site rebuilds and **Create account** appears on the
sign-in page. To try it on your computer instead, put the same lines in
`.env.local` and run `npm run dev`. If you change `supabase/schema.sql`, run
it again in the SQL Editor; it upgrades an existing database in place.

## Run it on your computer

Requires [Node.js](https://nodejs.org) 20 or newer.

```bash
git clone https://github.com/ufwahmzd/Classcollect.git
cd Classcollect
npm install
npm run dev        # open the address it prints, e.g. http://localhost:5173
```

`npm run build` type-checks and builds the site into `dist/`. Every push to
`main` deploys it to GitHub Pages automatically.

## Project layout

```
src/
├── lib/
│   ├── types.ts      data model (centers, students, groups, payments…)
│   ├── logic.ts      balances, installment allocation, attendance, commissions
│   ├── seed.ts       fictional demo data
│   ├── store.ts      data store and sign-in (demo or Supabase)
│   ├── cloud.ts      Supabase: accounts, loading and saving
│   ├── i18n.tsx      language, number, date and money formatting
│   └── ar.ts         Arabic translations
├── components/       layout, shared UI and forms
└── pages/            one file per screen; pages/portal/ is the student portal
supabase/schema.sql   database tables, access rules and account linking
```

## Built with

React, TypeScript, Vite, Tailwind CSS, React Router, Lucide icons and Supabase.

## License

Copyright (c) 2026 ufwahmzd. All rights reserved.

ClassCollect is **proprietary software**. The code is visible here for viewing
only: you may not use, copy, modify or distribute it without written
permission. See [LICENSE](LICENSE) for the full terms.
