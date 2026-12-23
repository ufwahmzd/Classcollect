# Security

How ClassCollect handles each item of a common app-security checklist.
"Server" means the Supabase database and its rules in
[`supabase/schema.sql`](supabase/schema.sql), which apply no matter what a
browser sends.

| Checklist item | Status | How |
| --- | --- | --- |
| Hide API keys / keep secrets out of the code | ✅ | The repository holds no secret keys. `.env.production` contains only the project URL and the *publishable* key, which every browser needs. The `service_role` / secret keys are never used by the app. GitHub secret scanning with push protection is on. |
| Use the public database key | ✅ | The app uses Supabase's publishable key; on its own it can't read anything. |
| Enable row level security | ✅ | On for every table. Staff only see their own center; signed-out visitors see nothing. |
| Encrypt sensitive data | ✅ | Supabase encrypts the database at rest and all traffic uses HTTPS. Passwords are never stored by the app. |
| Enforce authorization on the server | ✅ | Staff roles are enforced by the database (`cc_can_write`): owner, admin, accountant and receptionist each have their own limits. The app hides what a role can't use, but the server is what decides. |
| Lock record access | ✅ | Students have no direct table access. They get only their own data from `cc_portal()`. Removing a staff member or revoking a student ends their access immediately. |
| Block field tampering | ✅ | The server refuses: making yourself owner, turning portal access on without the student signing up, marking staff active without them signing up, changing receipt numbers, moving the receipt counter back, centers changing their own plan, and moving records between centers. `student_id` / `group_id` are filled in by the server, not the browser. |
| InstaPay payments | ✅ | Students can't write records; they report a transfer only through `cc_submit_payment()`, which checks the enrollment is theirs, the reference format and that it hasn't been used, the date, and that the amount isn't above what's still owed. Staff can only approve or reject a pending report, not change its amount; approving needs a matching payment. Only owners and admins can change the InstaPay address. |
| Course material | ✅ | Files live in a private storage bucket. Who can read, add or remove each file is decided by the database (`cc_file_access`): a student only reads a course's files once paid (`cc_material_open`, the same rule the app shows), only adds files to their own answer folder and only until graded; only the post's instructor adds files to a post. Uploads are limited to 50 MB and to document, image, audio, video and ZIP types (no HTML or SVG), and files download as attachments. Instructors read and write only through `cc_teacher()`, `cc_save_material()`, `cc_grade_submission()` and `cc_delete_material()`; they see their students' names but no fees, payments or contact details. Staff can't post or edit in an instructor's name. |
| WhatsApp assistant | ✅ | Only messages signed by Meta are accepted (`X-Hub-Signature-256` over the raw body). Keys live in Supabase's function secrets, never in the app or this repository. The chat tables have no direct access: owners, admins and receptionists read their own center's chats through `cc_wa_*` functions, and only owners and admins change what the assistant says or delete a chat. The assistant can only save a provisional booking or call the team; it can't read or change the center's records. Its limits (conversations a month, replies a day per person) are kept by the database. |
| Subscriptions | ✅ | A center's plan and its *paid until* date can only be changed by `cc_review_subscription()` / `cc_set_plan()`, which only ClassCollect admins (`platform_admins`, with a confirmed email) can call; a center saving its settings can't change them. Owners report a payment only through `cc_request_subscription()`, which works out the amount from the plan's price, checks the reference format, that it hasn't been used, the date, and that the center fits the plan. The plan's limit on active students is checked by the database. The subscription tables have no direct access at all. |
| Secure session storage | ⚠️ Partly | Supabase Auth keeps the session in the browser's local storage (a static site can't set server cookies). This is protected by the Content Security Policy below, which stops injected scripts; sessions expire after an hour and refresh tokens are rotated. |
| Hash passwords | ✅ | Supabase Auth stores passwords with bcrypt. Passwords need at least 8 characters with letters and numbers. (The offline demo uses a simple hash for its fictional accounts only.) |
| Rate-limit login | ✅ | Supabase limits sign-ins to 60 per 5 minutes per IP address, and limits emails and verifications. |
| Bot protection | ⏳ Ready to switch on | Cloudflare Turnstile is built in for sign-in, sign-up and password reset. It needs a free Cloudflare Turnstile site: put the site key in `VITE_TURNSTILE_SITE_KEY` (`.env.production`) and turn on CAPTCHA protection with the secret key in Supabase → Authentication → Attack Protection. Uninvited sign-ups are already refused. |
| Parameterize queries | ✅ | All database access goes through Supabase's API and SQL functions with parameters; no SQL is built from text. |
| Validate all input | ✅ | The server validates every record before saving it (`cc_records_check`): required fields, lengths, emails, dates, positive amounts, allowed values, related records existing, record size, and no payment above the remaining balance. |
| Escape user content | ✅ | React escapes all text on screen; the app never inserts raw HTML. CSV exports neutralise text that spreadsheet apps would run as a formula. |
| Restrict file uploads | ✅ | Only course material and assignment answers; see "Course material" above. |
| Trim API responses | ✅ | Students receive a trimmed copy: no staff notes, no payment notes, no instructor contact details or commissions, and no other students' attendance. |
| Security headers | ⚠️ Partly | A Content Security Policy (only the app's own scripts; connections only to its Supabase project) and a referrer policy are set in the page. GitHub Pages can't send custom headers, so `X-Frame-Options` / `frame-ancestors` and HSTS need a host that allows headers (for example Cloudflare Pages or Netlify). |
| Force HTTPS | ✅ | GitHub Pages serves the site over HTTPS and redirects plain HTTP; the CSP also upgrades any insecure request. |
| Scan dependencies | ✅ | `npm audit` runs on every deploy and blocks it on high-severity issues; Dependabot opens weekly update pull requests. |

## Reporting a problem

Please open a GitHub issue without details of the weakness and ask for a
private contact, or use GitHub's private vulnerability reporting if it is
enabled for this repository.
