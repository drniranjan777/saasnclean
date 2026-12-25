/**
 * The website once offered a free trial; now a laundry books a demo. [the first text, what it is now]
 * scripts/setup-website.js puts these into the pages already in the database. A text changed in the Super Admin is not
 * in the first column any more, so it is never touched: the script lists what still speaks of a trial.
 */
const LINKS = { '/signup': '/demo', '/uae/signup': '/uae/demo', '/uae/ar/signup': '/uae/ar/demo' };

const TEXTS = [
  // Buttons and small lines
  ['Start 7-day free trial', 'Book a demo'], ['Start free trial', 'Book a demo'], ['Start Global trial', 'Book a Global demo'], ['Start UAE trial', 'Book a UAE demo'],
  ['7-day free trial. No credit card.', 'See NClean in a 15-minute demo.'], ['No credit card. Just verify your email.', '15 minutes on a call, with our team.'],
  ['ابدأ تجربة مجانية 7 أيام', 'احجز عرضًا توضيحيًا'], ['ابدأ التجربة المجانية', 'احجز عرضًا توضيحيًا'],
  ['تجربة مجانية 7 أيام بدون بطاقة ائتمان.', 'شاهد NClean في عرض مدته 15 دقيقة.'], ['بدون بطاقة ائتمان. فقط أكّد بريدك الإلكتروني.', '15 دقيقة في مكالمة مع فريقنا.'],
  // Home
  ['Choose where your laundry is. Each product has its own sign-up and its own trial.', 'Choose where your laundry is, and we will show you NClean for your country.'],
  ['For laundries in any country. Sign up with your country and mobile number, and use NClean in English.', 'For laundries in any country, with your own currency and tax, in English.'],
  ['Yes. You can use the UAE site, sign-up and screens in English or Arabic.', 'Yes. You can use the UAE site and the screens in English or Arabic.'],
  ['Start your trial in three steps', 'Start in three steps'], ['Sign up', 'Book a demo'], ['Tell us your name, laundry and email.', 'Tell us your name, your laundry and your mobile number.'],
  ['Verify your email', 'See it on a call'], ['Enter the 6-digit code we send you.', 'We call you and show NClean on our demo store in 15 minutes.'],
  ['Open your dashboard', 'Get your own store'], ['Your 7-day trial starts right away.', 'Choose a monthly or yearly plan and we set up your store.'],
  ['In the trial', 'What we show you'], ['1 store', 'Counter billing and garment tags'], ['Customer app ordering', 'Orders from the customer app'], ['Order dashboard', 'Order dashboard and reports'],
  ['In a full plan', 'What you get'],
  ['Do I need a credit card for the trial?', 'How do I get a demo?'], ['No. Sign up, verify your email and the 7-day trial starts.', 'Fill in the short form. We call you, agree on a time and show you NClean in about 15 minutes. It is free.'],
  ['What happens after 7 days?', 'What happens after the demo?'], ['You choose a plan to keep going. Our team can help you pick one for your number of stores.', 'If NClean suits your laundry, you choose a monthly or yearly plan and we set up your store with you.'],
  ['ابدأ تجربتك في ثلاث خطوات', 'ابدأ في ثلاث خطوات'], ['سجّل', 'احجز عرضًا'], ['أدخل اسمك واسم المغسلة وبريدك الإلكتروني.', 'أخبرنا باسمك واسم المغسلة ورقم هاتفك.'],
  ['أكّد بريدك', 'شاهده في مكالمة'], ['أدخل الرمز المكوّن من 6 أرقام الذي نرسله إليك.', 'نتصل بك ونعرض NClean على متجرنا التجريبي في 15 دقيقة.'],
  ['افتح لوحة التحكم', 'احصل على متجرك'], ['تبدأ تجربتك لمدة 7 أيام مباشرة.', 'اختر باقة شهرية أو سنوية ونجهّز متجرك.'],
  ['ضمن التجربة', 'ما نعرضه عليك'], ['متجر واحد', 'الفوترة في المتجر وبطاقات الملابس'], ['الطلب عبر تطبيق العملاء', 'الطلبات من تطبيق العملاء'], ['لوحة الطلبات', 'لوحة الطلبات والتقارير'], ['ضمن الباقة الكاملة', 'ما تحصل عليه'],
  ['نعم. الموقع والتسجيل والشاشات متاحة بالعربية والإنجليزية.', 'نعم. الموقع والشاشات متاحة بالعربية والإنجليزية.'],
  ['هل أحتاج إلى بطاقة ائتمان للتجربة؟', 'كيف أحصل على عرض توضيحي؟'], ['لا. سجّل وأكّد بريدك الإلكتروني لتبدأ تجربة 7 أيام.', 'املأ النموذج القصير. نتصل بك ونتفق على موعد ونعرض عليك NClean في نحو 15 دقيقة مجانًا.'],
  ['ماذا يحدث بعد 7 أيام؟', 'ماذا يحدث بعد العرض؟'], ['تختار باقة للاستمرار، ويساعدك فريقنا في اختيار المناسب لعدد متاجرك.', 'إذا ناسب NClean مغسلتك، تختار باقة شهرية أو سنوية ونجهّز متجرك معك.'],
  // Google
  ['NClean is laundry management software with a customer app, delivery partner app and admin dashboard. Start a 7-day free trial, no credit card.', 'NClean is laundry management software with a customer app, delivery partner app and admin dashboard. Book a free 15-minute demo.'],
  ['Laundry management software for Dubai and the UAE, in English and Arabic. Online orders, riders and billing. 7-day free trial, no credit card.', 'Laundry management software for Dubai and the UAE, in English and Arabic. Online orders, riders and billing. Book a free 15-minute demo.'],
  ['برنامج لإدارة المغاسل في دبي والإمارات بالعربية والإنجليزية: طلبات إلكترونية ومندوبون وفواتير. تجربة مجانية 7 أيام بدون بطاقة ائتمان.', 'برنامج لإدارة المغاسل في دبي والإمارات بالعربية والإنجليزية: طلبات إلكترونية ومندوبون وفواتير. احجز عرضًا توضيحيًا مجانيًا مدته 15 دقيقة.'],
  // The form's own pages
  ['Sign up, Global', 'Book a demo, Global'], ['Sign up, UAE in English', 'Book a demo, UAE in English'], ['Sign up, UAE in Arabic', 'Book a demo, UAE in Arabic'],
  ['Start your free trial | NClean', 'Book a demo | NClean'], ['Start your free trial | NClean UAE', 'Book a demo | NClean UAE'], ['ابدأ التجربة المجانية | NClean الإمارات', 'احجز عرضًا توضيحيًا | NClean الإمارات'],
  ['Start a 7-day NClean trial for your laundry: online orders, riders and one dashboard. No credit card, just verify your email.', 'See NClean at work in a free 15-minute demo: counter billing, online orders, riders and reports for your laundry.'],
  ['Start a 7-day NClean UAE trial for your laundry in Dubai or any Emirate. No credit card, just verify your email.', 'See NClean UAE at work in a free 15-minute demo, for laundries in Dubai and every Emirate, in English or Arabic.'],
  ['ابدأ تجربة NClean الإمارات لمدة 7 أيام بدون بطاقة ائتمان. فقط أكّد بريدك الإلكتروني وافتح لوحة تحكم مغسلتك.', 'شاهد NClean الإمارات في عرض توضيحي مجاني مدته 15 دقيقة: الفوترة والطلبات الإلكترونية والمندوبون والتقارير.'],
  ['laundry software free trial, laundry app trial', 'laundry software demo, laundry app demo'], ['laundry software Dubai free trial, laundry app UAE trial', 'laundry software Dubai demo, laundry app UAE demo'], ['تجربة برنامج مغاسل, برنامج مغسلة مجاني', 'عرض برنامج مغاسل, برنامج إدارة مغسلة'],
  ['Start your 7-day free trial', 'Book a demo'], ['No credit card needed.', 'We call you and show you NClean in 15 minutes. It is free.'], ['ابدأ تجربتك المجانية لمدة 7 أيام', 'احجز عرضًا توضيحيًا'], ['لا حاجة إلى بطاقة ائتمان.', 'نتصل بك ونعرض عليك NClean في 15 دقيقة مجانًا.'],
  ['Log in to your NClean trial, or open your store panel with your Company Code.', 'Log in to your NClean account, or open your store panel with your Company Code.'],
  ['Log in to your NClean UAE trial, or open your store panel with your Company Code.', 'Log in to your NClean UAE account, or open your store panel with your Company Code.'],
  ['سجّل الدخول إلى تجربة NClean، أو افتح لوحة متجرك برمز الشركة.', 'سجّل الدخول إلى حسابك في NClean، أو افتح لوحة متجرك برمز الشركة.'],
  // Privacy policy and terms
  ['When you sign up: your name, laundry name, country, mobile number, email and password. When you use NClean: your stores, staff, price lists, orders, and the customer names, addresses and phone numbers that are entered for those orders.',
    'When you book a demo: your name, laundry name, country, city, mobile number, how many stores and orders you have, and when you want to start. When we open an account for you: also your email and password. When you use NClean: your stores, staff, price lists, orders, and the customer names, addresses and phone numbers that are entered for those orders.'],
  ['To open and run your account, send your verification code, process orders in the apps, give support and keep the service secure. We will ask before using your details for marketing.',
    'To call or message you about the demo you asked for, open and run your account, process orders in the apps, give support and keep the service secure. We will ask before using your details for marketing.'],
  ['We keep data while your account is open.\n\nIf a trial ends without a plan, we delete its data after {{keepDays}} days.', 'We keep data while your account is open.\n\nIf a trial ends without a plan, we delete its data after {{keepDays}} days.\n\nYou can ask us to delete your demo request at any time.'],
  ['Free trial', 'Trials'], ['The trial lasts 7 days from the time you verify your email. It needs no credit card and includes a limited set of features. It does not turn into a paid plan on its own.',
    'We may open a trial for you after a demo. It lasts 7 days, or as long as we agree with you, and needs no payment. It does not turn into a paid plan on its own.'],
  ['The terms for using NClean and its 7-day free trial: your account, paid plans, fair use and your data.', 'The terms for using NClean: your account, trials, paid plans, fair use and your data.'],
  ['These terms apply when you use NClean, including the free trial. By creating an account you agree to them.', 'These terms apply when you use NClean, including a trial. By using an account you agree to them.'],
  // Blog
  ['NClean is free for 7 days. No credit card.', 'We show you how in a free 15-minute demo.'], ['جرّب الطلب عبر الإنترنت في مغسلتك', 'شاهد الطلب عبر الإنترنت لمغسلتك'], ['NClean مجاني لمدة 7 أيام بدون بطاقة ائتمان.', 'نعرض عليك ذلك في عرض مجاني مدته 15 دقيقة.'],
  ['Try online orders in your own laundry', 'See online orders for your own laundry'], ['Test it with your own orders', 'Ask us these questions in a demo'],
  ['A demo always looks smooth. The real test is a busy Saturday with a queue at the counter. Use a trial to try the things below with your own prices and your own orders.',
    'A demo always looks smooth. The real test is a busy Saturday with a queue at the counter. Ask to see the things below done live, with prices and orders like your own.'],
  ['Send a question to support during the trial, on a weekend if you work weekends. The answer tells you more than the sales call.', 'Send a question to support before you buy, on a weekend if you work weekends. The answer tells you more than the sales call.'],
];

const MAP = new Map([...TEXTS, ...Object.entries(LINKS)]);
/** The same document with every first text replaced; anything else as it was */
const toDemo = (value) => {
  if (typeof value === 'string') return MAP.get(value) ?? value;
  if (Array.isArray(value)) return value.map(toDemo);
  if (value && typeof value === 'object') {
    const out = Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toDemo(v)]));
    if (out.type === 'signup') {
      const ar = /[\u0600-\u06ff]/.test(out.heading || '');
      return { ...out, type: 'demo', doneTitle: ar ? 'شكرًا، سنتصل بك' : 'Thank you. We will call you.', doneText: ar ? 'سيتصل بك فريقنا أو يراسلك عبر واتساب لتحديد موعد مناسب.' : 'Our team will call or WhatsApp you to agree on a time that suits you.' };
    }
    return out;
  }
  return value;
};
/** Texts that still speak of a trial, for the person who runs the script to look at */
const stillTrial = (value, found = []) => {
  if (typeof value === 'string') { if (/free trial|7-day|start.{0,12}trial|تجربة مجانية|تجربتك المجانية|\/signup\b/i.test(value)) found.push(value); } else if (value && typeof value === 'object') Object.values(value).forEach((v) => stillTrial(v, found));
  return found;
};

module.exports = { LINKS, TEXTS, toDemo, stillTrial };
