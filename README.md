# ClassCollect

A management platform for training centers: students, courses, attendance,
payments and installments, in Arabic and English, priced in EGP.

**Live demo:** https://ufwahmzd.github.io/Classcollect/

| Demo account | Email | Password |
| --- | --- | --- |
| Center staff (owner) | `demo@classcollect.app` | `Demo@ClassCollect2026` |
| Student portal | `student@classcollect.app` | `Demo@Student2026` |

The sign-in page also has one-click buttons for both.

## What it does

**For the center's staff**

- **Dashboard:** active students, active courses, money collected this month,
  outstanding balances, overdue installments, a 12-month revenue chart,
  upcoming classes and recent transactions.
- **Students:** search by name, phone or email; filter by status, balance and
  registration date; add, edit, delete (or deactivate when payments exist);
  export to CSV.
- **Student profile:** fees, paid, balance and attendance %, with tabs for
  enrollments, payments, installments and attendance; enroll in a group;
  invite the student to the portal by copying the message or sending it on WhatsApp.
- **Courses and groups:** price, duration and instructor; several groups per
  course, each with its own weekly schedule, room, capacity and dates.
- **Attendance:** pick a group and date, mark each student present, late or
  absent, and review history and attendance % per student.
- **Payments:** cash, card, bank transfer or mobile wallet, full or partial.
  Shows the agreed price, already paid and remaining balance, and blocks
  overpayment. Each payment gets a receipt number that is never reused.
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
  admin, accountant, receptionist), and subscription plans (Free, Starter
  299 EGP, Growth 499 EGP).

**For students:** a read-only portal with their balance, total paid, next
installment, attendance, courses with schedules, payments with receipts, and
installments.

How a student gets in:

1. On the student's profile, staff click **Invite to portal** and confirm the
   student's email.
2. The profile shows the sign-up link, with buttons to copy an invitation
   message or send it on WhatsApp.
3. The student opens the link, which fills in their email, and creates a password.
   Emails that weren't invited are refused.
4. From then on the student signs in on the normal sign-in page. **Revoke
   access** on their profile signs them out and blocks them straight away.

**Everywhere:** full Arabic right-to-left layout, dark mode, and a layout
that works on phones.

## How the demo stores data

This version has no server, so a student invitation link only works in the
same browser that created it. The demo center ("Nile Bridge Training Academy")
and all its students, payments and amounts are **fictional**, generated in the
browser and saved in that browser's local storage. Changes you make stay on
your device only. **Settings → Center → Reset demo data** starts over.

Portal passwords are hashed before they are stored, but the hash is for the
demo only; real student accounts need a proper backend such as Supabase Auth.

All data access goes through `src/lib/store.ts`, so a real database (for
example Supabase with Postgres and row-level security) can replace it without
changing the screens.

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
│   ├── store.ts      demo backend and sign-in (swap for a real backend here)
│   ├── i18n.tsx      language, number, date and money formatting
│   └── ar.ts         Arabic translations
├── components/       layout, shared UI and forms
└── pages/            one file per screen; pages/portal/ is the student portal
```

## Built with

React, TypeScript, Vite, Tailwind CSS, React Router and Lucide icons.

## License

Released under the [MIT License](LICENSE).
