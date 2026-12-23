// ClassCollect's legal pages: privacy, terms, refunds and cookies, in English
// and Arabic. Written for how the app actually works today (Supabase for data
// and sign-in, Brevo for email, GitHub Pages for the site, Zoom only when a
// person opens it, WhatsApp and Claude for centers with the WhatsApp
// assistant, PostHog for product analytics; no ads).
//
// These are a starting point, not legal advice: have them checked by a lawyer
// in Egypt before relying on them, and fill in the business details below.

/** Who runs ClassCollect. Fill in the address and registration when available; empty ones aren't shown. */
export const OPERATOR = {
  name: "ClassCollect",
  email: "Classcollectorg@gmail.com",
  country: { en: "Arab Republic of Egypt", ar: "جمهورية مصر العربية" },
  address: "",
  registration: "", // e.g. commercial register or tax card number
  updated: "2026-12-23",
};

export type LegalPage = "privacy" | "terms" | "refunds" | "cookies";
interface Section { h: string; p?: string[]; list?: string[] }
interface Doc { title: string; intro: string; sections: Section[] }

const E = OPERATOR.email;

const en: Record<LegalPage, Doc> = {
  privacy: {
    title: "Privacy policy",
    intro: "This policy explains what information ClassCollect keeps, why, who it is shared with, and the choices you have. ClassCollect is software that training centers use to manage their students, courses, attendance and payments.",
    sections: [
      { h: "Who is responsible", p: [
        "Each training center decides what it records about its students, instructors and staff, and is responsible for that information. ClassCollect stores and processes it on the center's behalf and only to run the service.",
        `For the accounts of center owners and for ClassCollect's own subscriptions, ClassCollect is responsible. You can reach us at ${E}.`,
      ] },
      { h: "What we keep", list: [
        "Accounts: name, email address and a password (stored only as a secure hash by our sign-in provider).",
        "What a center enters: students' names, phone numbers and email addresses, enrollments, course fees, payments, installments, receipts, attendance, test scores, monthly reports, notes, course material and files that are uploaded.",
        "Instructors' clock-in and clock-out times.",
        "InstaPay payments reported in the app: the amount, the transaction reference and the sender's name.",
        "QR attendance with the location check turned on: the instructor's location when the QR is opened is kept with that attendance session. A student's location is only compared with it to check they're in the room; it is never stored.",
        "Zoom meeting links that a center or instructor adds to a group.",
        "At centers that use the WhatsApp assistant: the messages people exchange with the center's number, their WhatsApp name and number, and the bookings and requests made there. Photos, voice notes and files stay with WhatsApp; we fetch one only when the center's team opens it, and don't store it.",
      ] },
      { h: "Why we use it", list: [
        "To provide the service the center signed up for (our agreement with the center).",
        "To send account emails: confirming an email address, invitations and password resets.",
        "To keep the service secure, for example limiting repeated sign-in attempts.",
        "Location is only used when an instructor turns the location check on, and the phone asks for permission first.",
        "At centers that use the WhatsApp assistant: to answer questions about courses and note bookings. An AI writes these replies, not a person. It can't confirm a booking or decide anything about you; the center's team does that, and you can ask for a person in the chat at any time.",
      ], p: ["We do not sell information or show ads. We use PostHog to understand how the app is used (which pages are opened and which buttons are tapped) so we can improve it. Text on the screen and what you type are hidden from it."] },
      { h: "Who we share it with", p: ["Only the providers needed to run ClassCollect, each under their own privacy terms:"], list: [
        "Supabase: our database, file storage and sign-in provider. Its servers may be outside Egypt.",
        "Brevo: sends our account emails (it receives the email address and the email).",
        "GitHub Pages: hosts the website, so it receives visitors' IP addresses like any web server.",
        "Zoom and WhatsApp: when someone taps a Zoom link or a WhatsApp reminder, that app opens under its own terms.",
        "Meta (WhatsApp): at centers that use the WhatsApp assistant, it carries the messages to and from the center's number.",
        "Anthropic (Claude): at those centers, it writes the assistant's replies. It receives the text of the chat and the number written from, on servers outside Egypt, and normally keeps them for up to 30 days. It doesn't receive photos, voice notes or files, or anything else from the center's records.",
        "PostHog: product analytics, hosted in the EU. It receives your account id (not your name or email), the pages you open, the buttons you tap, your device and browser type and your IP address.",
      ] },
      { h: "How long we keep it", p: [
        "As long as the center uses ClassCollect. Centers can edit or delete records at any time and can download a full copy (Settings → Import & backup).",
        "WhatsApp chats stay until the center deletes them; its owner or admin can delete a chat with its messages and bookings.",
        "Expired QR and online-class sessions are removed automatically. When a center asks us to close its account, we delete its data within 30 days, except what the law requires us to keep.",
      ] },
      { h: "Your rights", p: [
        "You can ask to see, correct or delete your information, or object to how it is used. Students and staff should first ask their training center, which controls their records. You can also write to us and we will help or pass the request on.",
        "Egypt's Personal Data Protection Law (No. 151 of 2020) gives you these rights; you may also complain to the Personal Data Protection Center.",
      ] },
      { h: "Children", p: ["Many students are under 18. Centers must have a parent's or guardian's agreement before adding a child's details or inviting the child to the student portal."] },
      { h: "Security", p: ["Connections are encrypted, each role only sees what it needs (for example instructors never see fees, and students only see their own records), and passwords are never stored in readable form. No system is perfectly secure; tell us at once if you suspect a problem."] },
      { h: "Changes", p: ["If this policy changes, we update the date at the top. Important changes are announced in the app."] },
    ],
  },
  terms: {
    title: "Terms and conditions",
    intro: "These terms apply to everyone who uses ClassCollect: training centers and their staff, instructors and students. By creating an account or using the app you agree to them.",
    sections: [
      { h: "The service", p: ["ClassCollect helps training centers manage students, courses, timetables, attendance, course material, payments, installments and reports, in Arabic and English. Features may change as the app improves."] },
      { h: "Accounts", list: [
        "Give correct details and keep your password private. You're responsible for what's done with your account.",
        "A center owner controls the center's account and decides who on the staff can do what.",
        "Students, staff and instructors join only by invitation from their center.",
      ] },
      { h: "The center's responsibilities", list: [
        "Only record information it is allowed to keep, with the people's agreement (and a parent's or guardian's for anyone under 18).",
        "Keep its records correct and answer its students' requests about their information.",
        "Handle its own course fees and refunds with its students. ClassCollect records payments but does not hold or transfer the money.",
      ] },
      { h: "Acceptable use", list: [
        "Don't upload anything illegal, harmful, or that you don't have the right to share.",
        "Don't try to reach other centers' data, get around the limits of your role, or disrupt the service.",
        "Don't use ClassCollect to send spam.",
      ] },
      { h: "Plans and payment", list: [
        "Free plan: up to 25 active students. Paid plans (Starter, Growth, Pro) allow more and are priced per month in Egyptian pounds, as shown in Settings → Subscription.",
        "Plans are paid in advance by InstaPay for 1, 3, 6 or 12 months. A plan starts once we confirm the transfer and lasts until the date shown in the app.",
        "If a plan isn't renewed, the center moves back to the Free plan. No data is deleted, but no more students can be added above the Free limit.",
        "Refunds are covered by our refund policy.",
      ] },
      { h: "Your data", p: ["Your center's data belongs to your center. You can download it at any time, and we only use it to provide the service, as described in our privacy policy."] },
      { h: "Availability and liability", p: [
        "We work to keep ClassCollect available and correct, but it is provided as it is, without a guarantee that it will always be uninterrupted or error-free. Keep regular backups (the app reminds you).",
        "As far as the law allows, ClassCollect is not responsible for indirect losses, and our total responsibility is limited to what the center paid us in the 12 months before the problem. Nothing in these terms limits rights you have under Egyptian consumer protection law.",
      ] },
      { h: "Ending", p: ["You can stop using ClassCollect at any time. We may suspend an account that breaks these terms, after warning it where possible."] },
      { h: "Law", p: ["These terms are governed by the laws of the Arab Republic of Egypt."] },
      { h: "Changes", p: ["We may update these terms; the date at the top shows the latest version. Important changes are announced in the app before they apply."] },
    ],
  },
  refunds: {
    title: "Refund policy",
    intro: "This policy covers payments made to ClassCollect for a center's subscription plan.",
    sections: [
      { h: "Subscription plans", list: [
        "First payment for a plan: a full refund if you ask within 14 days of our confirming it.",
        "Renewals and later payments: you can ask for a refund of the full months that haven't started yet. The month in progress isn't refunded.",
        "A payment we approved by mistake, or one sent twice, is refunded in full.",
        "When a refund is made, the plan's end date moves back to match.",
      ] },
      { h: "How to ask", p: [`Email ${E} from the center owner's email address with the center name, the amount and the InstaPay reference. We answer within 5 working days, and send approved refunds back by InstaPay within 14 days.`] },
      { h: "Course fees", p: ["Fees that students pay to their training center (in cash, by card or by InstaPay to the center) go to the center, not to ClassCollect. Refunds of course fees are decided by each center under its own policy; ask your center."] },
    ],
  },
  cookies: {
    title: "Cookie policy",
    intro: "ClassCollect does not use cookies for advertising. It uses PostHog analytics, which stores an anonymous id in your browser so it can tell visits apart and see how the app is used.",
    sections: [
      { h: "What the app stores in your browser", p: ["The app keeps a few things in your browser's local storage, which works like cookies and is needed for the app to work:"], list: [
        "Your sign-in, so you stay signed in.",
        "Your language and light or dark mode.",
        "Changes waiting to be saved while you're offline.",
        "In the demo: the sample data you try things with.",
        "If you install the app: its files, so it opens quickly and works offline.",
        "Analytics: a PostHog cookie and local-storage entry with an anonymous id and your session.",
      ] },
      { h: "Your choices", p: ["You can clear these at any time in your browser's settings, or by signing out. Clearing them signs you out and resets your language and theme; it doesn't delete anything from your center's records."] },
      { h: "Other services", p: ["Zoom, WhatsApp and InstaPay links open those services, which use their own cookies under their own policies."] },
    ],
  },
};

const ar: Record<LegalPage, Doc> = {
  privacy: {
    title: "سياسة الخصوصية",
    intro: "توضح هذه السياسة ما يحتفظ به ClassCollect من معلومات، ولماذا، ومع من تتم مشاركتها، والخيارات المتاحة لك. ClassCollect برنامج تستخدمه مراكز التدريب لإدارة الطلاب والكورسات والحضور والمدفوعات.",
    sections: [
      { h: "المسؤول عن البيانات", p: [
        "كل مركز تدريب يقرر ما يسجله عن طلابه ومدربيه وموظفيه، وهو المسؤول عن هذه المعلومات. يقوم ClassCollect بتخزينها ومعالجتها نيابةً عن المركز ولغرض تشغيل الخدمة فقط.",
        `أما حسابات أصحاب المراكز واشتراكات ClassCollect نفسها فـ ClassCollect هو المسؤول عنها. يمكنك التواصل معنا على ${E}.`,
      ] },
      { h: "ما نحتفظ به", list: [
        "الحسابات: الاسم والبريد الإلكتروني وكلمة المرور (تُحفظ فقط بصيغة مشفّرة لدى مزوّد تسجيل الدخول).",
        "ما يُدخله المركز: أسماء الطلاب وأرقام هواتفهم وبريدهم الإلكتروني، والتسجيل في المجموعات، والرسوم، والمدفوعات، والأقساط، والإيصالات، والحضور، ودرجات الاختبارات، والتقارير الشهرية، والملاحظات، ومحتوى الكورسات والملفات المرفوعة.",
        "أوقات تسجيل حضور وانصراف المدربين.",
        "مدفوعات InstaPay المُبلَّغ عنها في التطبيق: المبلغ ورقم العملية واسم المُرسِل.",
        "الحضور بـ QR مع تفعيل التحقق من الموقع: يُحفظ موقع المدرب عند فتح رمز QR مع جلسة الحضور. أما موقع الطالب فيُقارَن به فقط للتأكد من وجوده في القاعة ولا يُحفظ أبدًا.",
        "روابط اجتماعات Zoom التي يضيفها المركز أو المدرب للمجموعة.",
        "في المراكز التي تستخدم مساعد واتساب: الرسائل المتبادلة مع رقم المركز، واسم المُرسِل ورقمه على واتساب، والحجوزات والطلبات التي تتم في المحادثة. أما الصور والرسائل الصوتية والملفات فتبقى لدى واتساب، ولا نجلبها إلا عندما يفتحها فريق المركز ولا نحفظها.",
      ] },
      { h: "لماذا نستخدمها", list: [
        "لتقديم الخدمة التي اشترك فيها المركز (اتفاقنا مع المركز).",
        "لإرسال رسائل الحساب: تأكيد البريد الإلكتروني والدعوات وإعادة تعيين كلمة المرور.",
        "للحفاظ على أمان الخدمة، مثل الحد من محاولات تسجيل الدخول المتكررة.",
        "يُستخدم الموقع فقط عندما يفعّل المدرب التحقق من الموقع، ويطلب الهاتف الإذن أولًا.",
        "في المراكز التي تستخدم مساعد واتساب: للرد على الأسئلة عن الكورسات وتسجيل الحجوزات المبدئية. يكتب هذه الردود ذكاء اصطناعي وليس شخصًا. لا يمكنه تأكيد حجز أو اتخاذ أي قرار يخصك، فهذا دور فريق المركز، ويمكنك طلب التحدث مع موظف في أي وقت.",
      ], p: ["لا نبيع المعلومات ولا نعرض إعلانات. نستخدم PostHog لفهم طريقة استخدام التطبيق (الصفحات التي تُفتح والأزرار التي يُضغط عليها) لنحسّنه. النصوص المعروضة على الشاشة وما تكتبه مخفية عنه."] },
      { h: "مع من نشاركها", p: ["فقط مع مزوّدي الخدمات اللازمين لتشغيل ClassCollect، ولكل منهم شروط خصوصية خاصة به:"], list: [
        "Supabase: قاعدة البيانات وتخزين الملفات وتسجيل الدخول. قد تكون خوادمه خارج مصر.",
        "Brevo: يرسل رسائل الحساب (يستلم عنوان البريد والرسالة).",
        "GitHub Pages: يستضيف الموقع، لذا يستلم عناوين IP للزوار مثل أي خادم ويب.",
        "Zoom وواتساب: عندما يضغط شخص على رابط Zoom أو تذكير واتساب، يُفتح ذلك التطبيق وفق شروطه.",
        "Meta (واتساب): في المراكز التي تستخدم مساعد واتساب، تنقل الرسائل من رقم المركز وإليه.",
        "Anthropic ‏(Claude): في تلك المراكز، يكتب ردود المساعد. يستلم نص المحادثة والرقم المُرسَل منه على خوادم خارج مصر، ويحتفظ بها عادةً لمدة تصل إلى 30 يومًا. لا يستلم الصور أو الرسائل الصوتية أو الملفات، ولا أي شيء آخر من سجلات المركز.",
        "PostHog: تحليلات استخدام التطبيق، خوادمه في الاتحاد الأوروبي. يستلم معرّف حسابك (وليس اسمك أو بريدك)، والصفحات التي تفتحها، والأزرار التي تضغطها، ونوع جهازك ومتصفحك، وعنوان IP.",
      ] },
      { h: "مدة الاحتفاظ", p: [
        "طوال فترة استخدام المركز لـ ClassCollect. يمكن للمركز تعديل السجلات أو حذفها في أي وقت وتنزيل نسخة كاملة (الإعدادات ← الاستيراد والنسخ الاحتياطي).",
        "تبقى محادثات واتساب حتى يحذفها المركز، ويمكن لصاحبه أو مديره حذف المحادثة برسائلها وحجوزاتها.",
        "تُحذف جلسات QR والمحاضرات الأونلاين المنتهية تلقائيًا. وعندما يطلب المركز إغلاق حسابه نحذف بياناته خلال 30 يومًا، إلا ما يُلزمنا القانون بالاحتفاظ به.",
      ] },
      { h: "حقوقك", p: [
        "يمكنك طلب الاطلاع على معلوماتك أو تصحيحها أو حذفها أو الاعتراض على طريقة استخدامها. يجب على الطلاب والموظفين التوجه أولًا إلى مركز التدريب لأنه المتحكم في سجلاتهم، ويمكنك أيضًا مراسلتنا وسنساعدك أو نحيل الطلب.",
        "يمنحك قانون حماية البيانات الشخصية المصري (رقم 151 لسنة 2020) هذه الحقوق، ويمكنك أيضًا تقديم شكوى إلى مركز حماية البيانات الشخصية.",
      ] },
      { h: "الأطفال", p: ["كثير من الطلاب أقل من 18 عامًا. يجب أن يحصل المركز على موافقة ولي الأمر قبل إضافة بيانات الطفل أو دعوته إلى بوابة الطالب."] },
      { h: "الأمان", p: ["الاتصالات مشفّرة، وكل دور يرى فقط ما يحتاجه (مثلًا لا يرى المدربون الرسوم، ولا يرى الطالب إلا سجلاته)، ولا تُحفظ كلمات المرور بصيغة مقروءة. لا يوجد نظام آمن تمامًا؛ أبلغنا فورًا إذا اشتبهت في مشكلة."] },
      { h: "التعديلات", p: ["إذا تغيّرت هذه السياسة نحدّث التاريخ في أعلاها، ونعلن عن التغييرات المهمة داخل التطبيق."] },
    ],
  },
  terms: {
    title: "الشروط والأحكام",
    intro: "تنطبق هذه الشروط على كل من يستخدم ClassCollect: مراكز التدريب وموظفيها والمدربين والطلاب. بإنشاء حساب أو استخدام التطبيق فإنك توافق عليها.",
    sections: [
      { h: "الخدمة", p: ["يساعد ClassCollect مراكز التدريب على إدارة الطلاب والكورسات والجداول والحضور ومحتوى الكورسات والمدفوعات والأقساط والتقارير، بالعربية والإنجليزية. قد تتغير الخصائص مع تطوير التطبيق."] },
      { h: "الحسابات", list: [
        "أدخل بيانات صحيحة واحتفظ بكلمة المرور سرية. أنت مسؤول عمّا يتم من خلال حسابك.",
        "صاحب المركز يتحكم في حساب المركز ويحدد صلاحيات كل موظف.",
        "ينضم الطلاب والموظفون والمدربون بدعوة من مركزهم فقط.",
      ] },
      { h: "مسؤوليات المركز", list: [
        "تسجيل المعلومات المسموح له بالاحتفاظ بها فقط، وبموافقة أصحابها (وموافقة ولي الأمر لمن هم أقل من 18 عامًا).",
        "الحفاظ على صحة سجلاته والرد على طلبات طلابه بخصوص معلوماتهم.",
        "التعامل مع رسوم الكورسات واستردادها مع طلابه بنفسه. يسجّل ClassCollect المدفوعات لكنه لا يحتفظ بالأموال ولا يحوّلها.",
      ] },
      { h: "الاستخدام المقبول", list: [
        "لا ترفع أي محتوى غير قانوني أو ضار أو لا تملك حق مشاركته.",
        "لا تحاول الوصول إلى بيانات مراكز أخرى أو تجاوز حدود دورك أو تعطيل الخدمة.",
        "لا تستخدم ClassCollect لإرسال رسائل مزعجة.",
      ] },
      { h: "الباقات والدفع", list: [
        "الباقة المجانية: حتى 25 طالبًا نشطًا. الباقات المدفوعة (Starter وGrowth وPro) تسمح بعدد أكبر ويكون سعرها شهريًا بالجنيه المصري كما هو موضح في الإعدادات ← الاشتراك.",
        "تُدفع الباقات مقدمًا عبر InstaPay لمدة 1 أو 3 أو 6 أو 12 شهرًا. تبدأ الباقة بعد تأكيدنا للتحويل وتستمر حتى التاريخ الظاهر في التطبيق.",
        "إذا لم تُجدَّد الباقة يعود المركز إلى الباقة المجانية. لا تُحذف أي بيانات، لكن لا يمكن إضافة طلاب فوق حد الباقة المجانية.",
        "يخضع الاسترداد لسياسة الاسترداد.",
      ] },
      { h: "بياناتك", p: ["بيانات مركزك ملك لمركزك. يمكنك تنزيلها في أي وقت، ولا نستخدمها إلا لتقديم الخدمة كما هو موضح في سياسة الخصوصية."] },
      { h: "التوفر والمسؤولية", p: [
        "نعمل على أن يكون ClassCollect متاحًا ودقيقًا، لكنه يُقدَّم كما هو دون ضمان بأن يعمل دائمًا دون انقطاع أو أخطاء. احتفظ بنسخ احتياطية منتظمة (يذكّرك التطبيق بذلك).",
        "في الحدود التي يسمح بها القانون، لا يتحمل ClassCollect مسؤولية الخسائر غير المباشرة، وتقتصر مسؤوليتنا الإجمالية على ما دفعه المركز لنا خلال الـ 12 شهرًا السابقة للمشكلة. لا يحدّ أي شيء في هذه الشروط من حقوقك وفق قانون حماية المستهلك المصري.",
      ] },
      { h: "إنهاء الاستخدام", p: ["يمكنك التوقف عن استخدام ClassCollect في أي وقت. وقد نوقف حسابًا يخالف هذه الشروط بعد تنبيهه متى أمكن."] },
      { h: "القانون", p: ["تخضع هذه الشروط لقوانين جمهورية مصر العربية."] },
      { h: "التعديلات", p: ["قد نحدّث هذه الشروط، ويوضح التاريخ في أعلاها أحدث نسخة. ونعلن عن التغييرات المهمة داخل التطبيق قبل تطبيقها."] },
    ],
  },
  refunds: {
    title: "سياسة الاسترداد",
    intro: "تغطي هذه السياسة المبالغ المدفوعة لـ ClassCollect مقابل باقة اشتراك المركز.",
    sections: [
      { h: "باقات الاشتراك", list: [
        "أول دفعة لباقة: استرداد كامل إذا طلبته خلال 14 يومًا من تأكيدنا لها.",
        "التجديدات والدفعات اللاحقة: يمكنك طلب استرداد الشهور الكاملة التي لم تبدأ بعد. لا يُسترد الشهر الجاري.",
        "الدفعة التي وافقنا عليها بالخطأ أو التي أُرسلت مرتين تُسترد بالكامل.",
        "عند الاسترداد يُعدَّل تاريخ انتهاء الباقة بما يناسبه.",
      ] },
      { h: "طريقة الطلب", p: [`راسل ${E} من بريد صاحب المركز مع اسم المركز والمبلغ ورقم عملية InstaPay. نرد خلال 5 أيام عمل، ونعيد المبالغ المقبولة عبر InstaPay خلال 14 يومًا.`] },
      { h: "رسوم الكورسات", p: ["الرسوم التي يدفعها الطلاب لمركز التدريب (نقدًا أو بالبطاقة أو عبر InstaPay للمركز) تذهب إلى المركز وليس إلى ClassCollect. ويقرر كل مركز استرداد رسوم الكورسات وفق سياسته؛ تواصل مع مركزك."] },
    ],
  },
  cookies: {
    title: "سياسة ملفات تعريف الارتباط",
    intro: "لا يستخدم ClassCollect ملفات تعريف الارتباط (الكوكيز) للإعلانات. يستخدم تحليلات PostHog، التي تحفظ معرّفًا مجهولًا في متصفحك لتميّز الزيارات وتعرف كيف يُستخدم التطبيق.",
    sections: [
      { h: "ما يحفظه التطبيق في متصفحك", p: ["يحفظ التطبيق بعض الأشياء في التخزين المحلي للمتصفح، وهو يشبه الكوكيز وضروري لعمل التطبيق:"], list: [
        "تسجيل دخولك، لتظل مسجلًا.",
        "لغتك والوضع الفاتح أو الداكن.",
        "التغييرات التي تنتظر الحفظ أثناء انقطاع الإنترنت.",
        "في النسخة التجريبية: البيانات التجريبية التي تجرّب عليها.",
        "إذا ثبّتّ التطبيق: ملفاته، ليفتح بسرعة ويعمل دون إنترنت.",
        "التحليلات: ملف كوكيز وإدخال في التخزين المحلي من PostHog يحتويان على معرّف مجهول وجلستك.",
      ] },
      { h: "خياراتك", p: ["يمكنك مسحها في أي وقت من إعدادات المتصفح أو بتسجيل الخروج. مسحها يسجّل خروجك ويعيد ضبط اللغة والمظهر، ولا يحذف شيئًا من سجلات مركزك."] },
      { h: "خدمات أخرى", p: ["روابط Zoom وواتساب وInstaPay تفتح تلك الخدمات، وهي تستخدم ملفات تعريف الارتباط الخاصة بها وفق سياساتها."] },
    ],
  },
};

export const LEGAL = { en, ar };
export const LEGAL_PAGES: LegalPage[] = ["privacy", "terms", "refunds", "cookies"];
