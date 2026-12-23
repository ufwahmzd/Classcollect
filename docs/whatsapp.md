# WhatsApp assistant: setup guide

A student writes to a training center's WhatsApp number. Claude answers from the
courses, prices and times the center wrote in ClassCollect, notes provisional
bookings, and passes anything else to the center's team, who answer from the
**WhatsApp assistant** page.

```
Student ⇄ WhatsApp (Meta) ⇄ function "whatsapp" (Supabase) ⇄ database ⇄ ClassCollect
                                       ⇅
                                     Claude
```

Do parts 1 to 4 once. Repeat part 5 for each center. Meta moves its menus
around; if a name is different, look for the closest one.

**Never put a key or token in this repository, in a chat or in ClassCollect.**
They only go into Supabase's secrets (part 3).

## 1. Turn on the database and the function

Whoever has access to the Supabase project does this once, and again after a change:

1. Run [`supabase/schema.sql`](../supabase/schema.sql) in the SQL Editor (safe to re-run).
2. Deploy the function: `npx supabase functions deploy whatsapp --remote=gndmqeundmeimypedbgz --use-api`
   (`supabase/config.toml` already says it checks callers itself).

## 2. Create the Meta app

1. Sign in at [developers.facebook.com](https://developers.facebook.com), then
   **My Apps → Create app**, and choose the WhatsApp use case. Connect it to
   your business portfolio.
2. **WhatsApp → API Setup** shows a free **test number**. Add your own phone
   (up to 5) under **To**. Only those phones can chat with the test number.
3. From the same page note the **Phone number ID** and the **WhatsApp Business
   Account ID**. These two aren't secret.
4. **App settings → Basic → App secret** is the first secret you need.
5. The access key: in **Business settings → Users → System users**, add a system
   user, give it the app and the WhatsApp account with full control, then
   **Generate token** with `whatsapp_business_messaging` and
   `whatsapp_business_management`. The temporary token on the API Setup page
   works too, but stops after about a day.

## 3. Save the secrets

In Supabase: **Edge Functions → Secrets**.

| Name | What it is |
| --- | --- |
| `ANTHROPIC_API_KEY` | Claude API key, from [platform.claude.com](https://platform.claude.com). Set a monthly spending limit there. |
| `WHATSAPP_TOKEN` | The access key from part 2. |
| `WHATSAPP_APP_SECRET` | The app secret from part 2. |
| `WHATSAPP_VERIFY_TOKEN` | Any long random text you make up. You type it again in part 4. |
| `WHATSAPP_ALERT_TEMPLATE` | Optional: the name of the notice template below. |
| `WHATSAPP_ALERT_LANGUAGE` | Optional: that template's language code. Without it, `ar`. |

`CLAUDE_MODEL` and `WHATSAPP_API_VERSION` can be set to change the model or
Meta's API version without touching the code.

### The notice to reception

WhatsApp only lets a business start a chat with wording Meta approved. In
**WhatsApp Manager → Message templates** create a **Utility** template in Arabic
named `staff_alert`, and use that name as `WHATSAPP_ALERT_TEMPLATE`:

```
تنبيه من مساعد واتساب: {{1}}
الاسم: {{2}}
الموبايل: {{3}}
التفاصيل: {{4}}
افتح ClassCollect لمتابعة الطلب.
```

Without a template the notice only arrives if reception's phone wrote to the
center's number in the last 24 hours. Bookings always show in ClassCollect.

## 4. Send Meta's messages to ClassCollect

In the app: **WhatsApp → Configuration → Webhook**.

- Callback URL: `https://gndmqeundmeimypedbgz.supabase.co/functions/v1/whatsapp`
- Verify token: the text you saved as `WHATSAPP_VERIFY_TOKEN`
- Then subscribe to the **messages** field.

If Meta says messages only arrive once the app is published, publish it. It asks
for a privacy policy: `https://ufwahmzd.github.io/Classcollect/#/privacy`.

## 5. Connect a center

1. For the test number, skip to step 3. For a real one: **WhatsApp Manager →
   Phone numbers → Add**, and confirm it with the code Meta sends. A number that
   is already on WhatsApp has to be deleted there first, which ends its chats,
   so **use a new number** and keep the center's old one.
2. Add a payment method to the WhatsApp account. Meta stops sending without one.
3. In ClassCollect: **ClassCollect admin → Centers → WhatsApp**. Enter the phone
   number ID, the number students see and the monthly limit.
4. Enter the WhatsApp Business Account ID and, for a real number the first time,
   a new 6-digit PIN. Press **Check the connection** until every line is green,
   then **Save**. Keep the PIN somewhere safe.
5. The center's owner opens **WhatsApp assistant → What it says**, writes the
   courses, prices and rules, and turns the assistant on.
6. Write to the number from another phone. Try a price, a booking, a wrong
   number, a photo and "عايز أكلم حد".

A new business portfolio can hold 2 numbers. Meta raises that to 20 by itself
once the business is verified.

## How it behaves

- One person over 24 hours is one **conversation**. At the monthly limit, people
  are told the team will reply and the chat goes to **To do**. Raise the limit in
  the admin page.
- It waits a few seconds before answering, so three quick messages get one reply.
- After 40 replies to one person in a day, or if Claude is down, the team gets the chat.
- When someone on the team replies or presses **Take over**, the assistant stays
  quiet until they hand the chat back or 24 hours pass without a team reply.
- WhatsApp allows replies only within 24 hours of the person's last message.
- It can't hear voice notes or see photos. It says so, and the team can open them
  for 7 days.
- The accountant role doesn't see chats.

## What it costs

- **Claude:** each reply is charged by its length. The admin page shows each
  center's cost this month.
- **WhatsApp:** Meta charges for each delivered reply after the first 1,000 a
  month per number, and for each notice to reception. See
  [Meta's pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing).
- **Supabase:** the function fits in the free plan.

## If something is wrong

| What you see | What to do |
| --- | --- |
| Meta won't save the webhook | The verify token differs from the secret, or the function isn't deployed. |
| Messages never arrive | Run **Check the connection** with the Business Account ID; check the **messages** field and that the app is published. |
| "WhatsApp's access key has expired" | Make a new token (part 2) and replace `WHATSAPP_TOKEN`. |
| "Isn't on the test number's list" | Add that phone under **To** on the API Setup page, or use a real number. |
| Everything goes to **To do** | Usually the Claude key or its credit. See **Edge Functions → whatsapp → Logs**. |

To stop one center, turn the assistant off on its page, or clear its phone number
ID in the admin page. To stop all of them, remove the webhook in the Meta app.
Chats stay until the center deletes them.

## Rules to keep

- Meta bans using WhatsApp to offer an AI product as the main service. This
  assistant answers a center's own customers about that center's courses; keep it
  to that. Read section 4.7 of
  [Meta's terms](https://www.facebook.com/legal/Meta-Terms-for-WhatsApp-Business-Platform).
- Students' chats are personal data (Law 151/2020). The center should tell people
  that an assistant answers and link its privacy policy.
- The default Claude model needs 30-day data retention in your Claude organization.
