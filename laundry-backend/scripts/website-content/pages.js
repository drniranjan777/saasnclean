/** The first pages of the website, as designed. Texts are changed in the Super Admin afterwards, not here. */
const seo = (title, description, keywords, extra) => ({ title, description, keywords, image: '', noindex: false, ...extra });

const T = {
  global: {
    signup: '/signup', home: '/',
    hero: { heading: 'Laundry management software for shops worldwide', text: 'Customers order online, riders pick up and deliver, and you manage every order from one dashboard.', primaryLabel: 'Start 7-day free trial', secondaryLabel: 'Choose your location', secondaryHref: '#products', note: 'No credit card. Just verify your email.' },
    board: { title: 'Today’s orders', store: 'City Centre store', counters: ['New orders', 'In washing', 'Ready to deliver'], names: ['Maria Silva', 'David Okoro', 'Emma Wilson', 'Kenji Sato', 'Lucas Martin', 'Aisha Bello', 'Chloe Dubois', 'Daniel Kim'], items: ['Shirt', 'Dress', 'Trousers'], statuses: ['New', 'Pickup', 'Washing', 'Ready', 'Delivered'], note: 'Screens show sample data.', pause: 'Pause animation', play: 'Play animation' },
    garments: [{ icon: 'shirt', name: 'Shirt', detail: 'Wash and iron', qty: 2 }, { icon: 'dress', name: 'Dress', detail: 'Wash and iron', qty: 4 }, { icon: 'trousers', name: 'Trousers', detail: 'Wash and iron', qty: 1 }],
    stops: [['Pickup', '12 Park Street', '6:00 pm'], ['Delivery', '8 Lake View', '6:30 pm'], ['Pickup', '40 Station Road', '7:15 pm']],
    stores: [['City Centre store', 55], ['Riverside store', 41], ['Station Road store', 32]],
    firstQuestion: ['Can I use NClean in my country?', 'Yes. NClean Global is open to laundries in any country. If your laundry is in the UAE, choose NClean UAE.'],
  },
  uae: {
    signup: '/uae/signup', home: '/uae',
    hero: { heading: 'Laundry management software for the UAE', text: 'Customers order online, riders pick up and deliver, and you manage every order from one dashboard.', primaryLabel: 'Start 7-day free trial', secondaryLabel: 'See how it works', secondaryHref: '#how', note: 'No credit card. Just verify your email.' },
    board: { title: 'Today’s orders', store: 'Al Barsha store', counters: ['New orders', 'In washing', 'Ready to deliver'], names: ['Omar Khalid', 'Sara Ahmed', 'James Reid', 'Fatima Noor', 'Khalid Saeed', 'Mariam Ali', 'Priya Nair', 'Hassan Yousef'], items: ['Kandura', 'Shirt', 'Trousers'], statuses: ['New', 'Pickup', 'Washing', 'Ready', 'Delivered'], note: 'Screens show sample data.', pause: 'Pause animation', play: 'Play animation' },
    garments: [{ icon: 'kandura', name: 'Kandura', detail: 'AED 10 each', qty: 2 }, { icon: 'shirt', name: 'Shirt', detail: 'AED 6 each', qty: 4 }, { icon: 'trousers', name: 'Trousers', detail: 'AED 7 each', qty: 1 }],
    stops: [['Pickup', 'Al Barsha 1', '6:00 pm'], ['Delivery', 'Marina Walk', '6:30 pm'], ['Pickup', 'Jumeirah 2', '7:15 pm']],
    stores: [['Al Barsha store', 55], ['Deira store', 41], ['Jumeirah store', 32]],
    firstQuestion: ['Does NClean UAE work in Arabic?', 'Yes. You can use the UAE site, sign-up and screens in English or Arabic.'],
  },
};

const sideItems = ['7 days free, no credit card', 'Customer app for online orders', 'Delivery partner app for riders', 'Admin dashboard for 1 store'];
const english = (t, site) => [
  { type: 'hero', anchor: 'top', ...t.hero, primaryHref: t.signup, board: t.board },
  ...(site === 'global' ? [{ type: 'products', anchor: 'products', heading: 'Our products', text: 'Choose where your laundry is. Each product has its own sign-up and its own trial.', cards: [
    { title: 'NClean Global', text: 'For laundries in any country. Sign up with your country and mobile number, and use NClean in English.', look: 'globe', primaryLabel: 'Start Global trial', primaryHref: '/signup' },
    { title: 'NClean UAE', text: 'For laundries in Dubai and across the Emirates. Prices in dirhams, screens in English and Arabic.', look: 'skyline', primaryLabel: 'Start UAE trial', primaryHref: '/uae/signup', secondaryLabel: 'Visit UAE site', secondaryHref: '/uae' },
  ] }] : []),
  { type: 'features', anchor: 'features', heading: 'Two mobile apps and one dashboard, working together',
    customer: { title: 'Customer app', text: 'Your customers choose their clothes, set a pickup time and place the order from their phone.', screenTitle: 'New order', items: t.garments, pickupLabel: 'Pickup', pickupValue: 'Today, 6–8 pm', button: 'Place order', buttonDone: 'Order placed' },
    rider: { title: 'Delivery partner app', text: 'Riders see every pickup and delivery for the day, with the address and time, and update each one as they go.', screenTitle: 'Today’s stops', stops: t.stops.map(([kind, place, time]) => ({ kind, place, time })), button: 'Mark as picked up' } },
  { type: 'dashboard', anchor: 'stores', title: 'Admin dashboard', text: 'Store staff accept orders, bill at the counter, assign riders and follow each order until it is delivered.', moreTitle: 'More than one store?', moreText: 'The owner signs in once and manages all stores together. The number of stores depends on your plan.', boardTitle: 'Owner login: all stores today', stores: t.stores.map(([name, orders]) => ({ name, orders })), ordersLabel: '{n} orders' },
  { type: 'journey', anchor: 'how', heading: 'How an order moves', steps: [
    { scene: 'phone', title: 'Customer orders', text: 'Clothes and pickup time are chosen in the app.' }, { scene: 'van', title: 'Rider picks up', text: 'The order appears in the rider’s list for the day.' },
    { scene: 'washer', title: 'Store cleans', text: 'Staff bill the order and update its status.' }, { scene: 'door', title: 'Rider delivers', text: 'Clean clothes go back to the customer’s door.' }] },
  { type: 'trial', anchor: 'trial', heading: 'Start your trial in three steps', steps: [{ title: 'Sign up', text: 'Tell us your name, laundry and email.' }, { title: 'Verify your email', text: 'Enter the 6-digit code we send you.' }, { title: 'Open your dashboard', text: 'Your 7-day trial starts right away.' }],
    primaryLabel: 'Start 7-day free trial', primaryHref: t.signup, trialTitle: 'In the trial', trialItems: ['1 store', 'Customer app ordering', 'Rider pickup and delivery', 'Order dashboard'], planTitle: 'In a full plan', planItems: ['Multiple stores under one owner login', 'Counter billing (POS)', 'Setup help from our team'], planNote: 'Pricing depends on your number of stores.' },
  { type: 'blogTeasers', anchor: 'blog', heading: 'From the blog', linkLabel: 'See all articles', linkHref: '/blog', count: 3 },
  { type: 'faq', anchor: 'faq', heading: 'Common questions', items: [t.firstQuestion, ['Do I need a credit card for the trial?', 'No. Sign up, verify your email and the 7-day trial starts.'],
    ['What is included in NClean?', 'A customer app for online orders, a delivery partner app for pickups and deliveries, and an admin dashboard for your stores.'],
    ['Can I manage more than one store?', 'Yes. The owner uses one login for all stores. The number of stores depends on your plan.'],
    ['What happens after 7 days?', 'You choose a plan to keep going. Our team can help you pick one for your number of stores.']].map(([question, answer]) => ({ question, answer })) },
  { type: 'cta', heading: 'See your laundry in NClean today', text: 'No credit card. Just verify your email.', primaryLabel: 'Start 7-day free trial', primaryHref: t.signup },
];

const arabic = [
  { type: 'hero', anchor: 'top', heading: 'برنامج إدارة المغاسل في الإمارات', text: 'العملاء يطلبون عبر الإنترنت، والمندوبون يستلمون ويوصلون، وأنت تدير كل الطلبات من لوحة واحدة.', primaryLabel: 'ابدأ تجربة مجانية 7 أيام', primaryHref: '/uae/ar/signup', secondaryLabel: 'شاهد كيف يعمل', secondaryHref: '#how', note: 'بدون بطاقة ائتمان. فقط أكّد بريدك الإلكتروني.',
    board: { title: 'طلبات اليوم', store: 'متجر البرشاء', counters: ['طلبات جديدة', 'قيد الغسيل', 'جاهزة للتوصيل'], names: ['عمر خالد', 'سارة أحمد', 'جيمس ريد', 'فاطمة نور', 'خالد سعيد', 'مريم علي', 'بريا ناير', 'حسن يوسف'], items: ['كندورة', 'قميص', 'بنطال'], statuses: ['جديد', 'استلام', 'غسيل', 'جاهز', 'تم التوصيل'], note: 'الشاشات تعرض بيانات تجريبية.', pause: 'إيقاف الحركة', play: 'تشغيل الحركة' } },
  { type: 'features', anchor: 'features', heading: 'تطبيقان للهاتف ولوحة تحكم واحدة تعمل معًا',
    customer: { title: 'تطبيق العملاء', text: 'يختار عملاؤك ملابسهم ويحددون وقت الاستلام ويرسلون الطلب من هواتفهم.', screenTitle: 'طلب جديد', items: [{ icon: 'kandura', name: 'كندورة', detail: '10 درهم للقطعة', qty: 2 }, { icon: 'shirt', name: 'قميص', detail: '6 درهم للقطعة', qty: 4 }, { icon: 'trousers', name: 'بنطال', detail: '7 درهم للقطعة', qty: 1 }], pickupLabel: 'الاستلام', pickupValue: 'اليوم، 6–8 مساءً', button: 'إرسال الطلب', buttonDone: 'تم إرسال الطلب' },
    rider: { title: 'تطبيق مندوب التوصيل', text: 'يرى المندوب جميع عمليات الاستلام والتوصيل لليوم مع العنوان والوقت، ويحدّث حالة كل طلب.', screenTitle: 'محطات اليوم', stops: [{ kind: 'استلام', place: 'البرشاء 1', time: '6:00 م' }, { kind: 'توصيل', place: 'ممشى المارينا', time: '6:30 م' }, { kind: 'استلام', place: 'جميرا 2', time: '7:15 م' }], button: 'تأكيد الاستلام' } },
  { type: 'dashboard', anchor: 'stores', title: 'لوحة تحكم الإدارة', text: 'يستقبل موظفو المتجر الطلبات ويصدرون الفواتير ويعيّنون المندوبين ويتابعون كل طلب حتى تسليمه.', moreTitle: 'لديك أكثر من متجر؟', moreText: 'يسجّل المالك الدخول مرة واحدة ويدير جميع المتاجر معًا. عدد المتاجر يعتمد على باقتك.', boardTitle: 'حساب المالك: جميع المتاجر اليوم', stores: [{ name: 'متجر البرشاء', orders: 55 }, { name: 'متجر ديرة', orders: 41 }, { name: 'متجر جميرا', orders: 32 }], ordersLabel: 'الطلبات: {n}' },
  { type: 'journey', anchor: 'how', heading: 'رحلة الطلب', steps: [{ scene: 'phone', title: 'العميل يطلب', text: 'يختار الملابس ووقت الاستلام في التطبيق.' }, { scene: 'van', title: 'المندوب يستلم', text: 'يظهر الطلب في قائمة المندوب لليوم.' }, { scene: 'washer', title: 'المتجر ينظّف', text: 'يصدر الموظفون الفاتورة ويحدّثون حالة الطلب.' }, { scene: 'door', title: 'المندوب يوصل', text: 'تعود الملابس النظيفة إلى باب العميل.' }] },
  { type: 'trial', anchor: 'trial', heading: 'ابدأ تجربتك في ثلاث خطوات', steps: [{ title: 'سجّل', text: 'أدخل اسمك واسم المغسلة وبريدك الإلكتروني.' }, { title: 'أكّد بريدك', text: 'أدخل الرمز المكوّن من 6 أرقام الذي نرسله إليك.' }, { title: 'افتح لوحة التحكم', text: 'تبدأ تجربتك لمدة 7 أيام مباشرة.' }], primaryLabel: 'ابدأ تجربة مجانية 7 أيام', primaryHref: '/uae/ar/signup',
    trialTitle: 'ضمن التجربة', trialItems: ['متجر واحد', 'الطلب عبر تطبيق العملاء', 'الاستلام والتوصيل عبر المندوب', 'لوحة الطلبات'], planTitle: 'ضمن الباقة الكاملة', planItems: ['عدة متاجر بحساب مالك واحد', 'الفوترة في المتجر (نقاط البيع)', 'مساعدة فريقنا في الإعداد'], planNote: 'السعر يعتمد على عدد المتاجر.' },
  { type: 'blogTeasers', anchor: 'blog', heading: 'من المدونة', linkLabel: 'عرض كل المقالات', linkHref: '/uae/ar/blog', count: 3 },
  { type: 'faq', anchor: 'faq', heading: 'الأسئلة الشائعة', items: [['هل يعمل NClean الإمارات باللغة العربية؟', 'نعم. الموقع والتسجيل والشاشات متاحة بالعربية والإنجليزية.'], ['هل أحتاج إلى بطاقة ائتمان للتجربة؟', 'لا. سجّل وأكّد بريدك الإلكتروني لتبدأ تجربة 7 أيام.'], ['ماذا يشمل NClean؟', 'تطبيقًا للعملاء للطلب عبر الإنترنت، وتطبيقًا لمندوب التوصيل، ولوحة تحكم لمتاجرك.'], ['هل يمكنني إدارة أكثر من متجر؟', 'نعم. يستخدم المالك حسابًا واحدًا لجميع المتاجر، ويعتمد عددها على باقتك.'], ['ماذا يحدث بعد 7 أيام؟', 'تختار باقة للاستمرار، ويساعدك فريقنا في اختيار المناسب لعدد متاجرك.']].map(([question, answer]) => ({ question, answer })) },
  { type: 'cta', heading: 'شاهد مغسلتك على NClean اليوم', text: 'بدون بطاقة ائتمان. فقط أكّد بريدك الإلكتروني.', primaryLabel: 'ابدأ تجربة مجانية 7 أيام', primaryHref: '/uae/ar/signup' },
];

const form = (type, heading, text, sideTitle = 'Everything you need to test your laundry online', items = sideItems) => [{ type, heading, text, sideTitle, sideItems: items }];
const arSide = ['كل ما تحتاجه لتجربة مغسلتك عبر الإنترنت', ['7 أيام مجانًا بدون بطاقة ائتمان', 'تطبيق للعملاء للطلب الإلكتروني', 'تطبيق لمندوبي التوصيل', 'لوحة تحكم لمتجر واحد']];

const page = (path, site, key, title, s, blocks) => ({ path, site, kind: 'page', locked: true, translationKey: key, doc: { title, seo: s, blocks } });

const privacy = [
  ['Data we collect', 'When you sign up: your name, laundry name, country, mobile number, email and password. When you use NClean: your stores, staff, price lists, orders, and the customer names, addresses and phone numbers that are entered for those orders.'],
  ['How we use it', 'To open and run your account, send your verification code, process orders in the apps, give support and keep the service secure. We will ask before using your details for marketing.'],
  ['Your customers’ data', 'You decide what customer data goes into NClean. We handle it on your behalf, only to provide the service to you.'],
  ['Who we share it with', 'Service providers that host NClean or send our emails and messages. They may use the data only to provide that service. We also share data when the law requires it.\n\nThese providers are: {{providers}}.'],
  ['Where data is stored', 'Data is stored in {{hosting}}.\n\nIf data moves to another country, we apply the safeguards that the law asks for.'],
  ['How long we keep it', 'We keep data while your account is open.\n\nIf a trial ends without a plan, we delete its data after {{keepDays}} days.'],
  ['Your rights', 'You can ask to see, correct, download or delete your data. We reply within the time set by the data protection law in your country.\n\nWrite to {{email}}.'],
  ['Cookies', 'We use a cookie to keep you logged in. We will ask before setting any others.'],
  ['Contact', '{{companyName}}\n\n{{address}}\n\n{{email}}'],
];
// Liability and Governing law are for a lawyer to write: they are added in the Super Admin
const terms = [
  ['Your account', 'Give correct details when you sign up and keep your password private. You are responsible for what your staff do with the logins you give them.'],
  ['Free trial', 'The trial lasts 7 days from the time you verify your email. It needs no credit card and includes a limited set of features. It does not turn into a paid plan on its own.'],
  ['Paid plans', 'The number of stores and features depends on your plan. Your price and billing dates are agreed before you pay.'],
  ['Fair use', 'Do not use NClean to break the law, send spam, copy the software or enter data you have no right to use.'],
  ['Your data', 'Your business data stays yours. You give us permission to store and process it to provide the service, as described in our [Privacy policy](/privacy-policy).'],
  ['Orders and payments', 'NClean is a tool for running your laundry. Your customers’ orders, clothes, prices and refunds are between you and them.'],
  ['Service changes', 'We may update features. If a change removes something important from your paid plan, we will tell you beforehand.'],
  ['Ending your account', 'You can close your account at any time. We may suspend accounts that break these terms.'],
  ['Contact', '{{companyName}}\n\n{{address}}\n\n{{email}}'],
];
const legal = (heading, intro, items) => [{ type: 'sections', heading, intro, dateLabel: 'Last updated:', tocTitle: 'On this page', items: items.map(([h, body]) => ({ heading: h, body })) }];

const PAGES = [
  page('/', 'global', 'home', 'Home, Global', seo('Laundry management software | NClean', 'NClean is laundry management software with a customer app, delivery partner app and admin dashboard. Start a 7-day free trial, no credit card.', 'laundry management software, laundry software, laundry POS, laundry app, pickup and delivery software, dry cleaning software'), english(T.global, 'global')),
  page('/uae', 'uae', 'home', 'Home, UAE in English', seo('Laundry software in Dubai and UAE | NClean', 'Laundry management software for Dubai and the UAE, in English and Arabic. Online orders, riders and billing. 7-day free trial, no credit card.', 'laundry software Dubai, laundry software UAE, laundry POS Dubai, laundry management system UAE, laundry app Abu Dhabi'), english(T.uae, 'uae')),
  page('/uae/ar', 'uae-ar', 'home', 'Home, UAE in Arabic', seo('برنامج إدارة المغاسل في الإمارات | NClean', 'برنامج لإدارة المغاسل في دبي والإمارات بالعربية والإنجليزية: طلبات إلكترونية ومندوبون وفواتير. تجربة مجانية 7 أيام بدون بطاقة ائتمان.', 'برنامج مغاسل, برنامج إدارة مغسلة, نظام مغاسل دبي, برنامج مغسلة ملابس, تطبيق مغسلة الإمارات'), arabic),
  page('/signup', 'global', 'signup', 'Sign up, Global', seo('Start your free trial | NClean', 'Start a 7-day NClean trial for your laundry: online orders, riders and one dashboard. No credit card, just verify your email.', 'laundry software free trial, laundry app trial'), form('signup', 'Start your 7-day free trial', 'No credit card needed.')),
  page('/uae/signup', 'uae', 'signup', 'Sign up, UAE in English', seo('Start your free trial | NClean UAE', 'Start a 7-day NClean UAE trial for your laundry in Dubai or any Emirate. No credit card, just verify your email.', 'laundry software Dubai free trial, laundry app UAE trial'), form('signup', 'Start your 7-day free trial', 'No credit card needed.')),
  page('/uae/ar/signup', 'uae-ar', 'signup', 'Sign up, UAE in Arabic', seo('ابدأ التجربة المجانية | NClean الإمارات', 'ابدأ تجربة NClean الإمارات لمدة 7 أيام بدون بطاقة ائتمان. فقط أكّد بريدك الإلكتروني وافتح لوحة تحكم مغسلتك.', 'تجربة برنامج مغاسل, برنامج مغسلة مجاني'), form('signup', 'ابدأ تجربتك المجانية لمدة 7 أيام', 'لا حاجة إلى بطاقة ائتمان.', ...arSide)),
  page('/login', 'global', 'login', 'Log in, Global', seo('Log in | NClean', 'Log in to your NClean trial, or open your store panel with your Company Code.', '', { noindex: true }), form('login', 'Log in to NClean', 'Use the email you signed up with.')),
  page('/uae/login', 'uae', 'login', 'Log in, UAE in English', seo('Log in | NClean UAE', 'Log in to your NClean UAE trial, or open your store panel with your Company Code.', '', { noindex: true }), form('login', 'Log in to NClean', 'Use the email you signed up with.')),
  page('/uae/ar/login', 'uae-ar', 'login', 'Log in, UAE in Arabic', seo('تسجيل الدخول | NClean الإمارات', 'سجّل الدخول إلى تجربة NClean، أو افتح لوحة متجرك برمز الشركة.', '', { noindex: true }), form('login', 'تسجيل الدخول إلى NClean', 'استخدم البريد الذي سجّلت به.', ...arSide)),
  page('/blog', 'global', 'blog', 'Blog', seo('Laundry business blog | NClean', 'Guides for laundry owners on online orders, pickup and delivery, pricing, garment tagging and managing more than one store.', 'laundry business tips, how to run a laundry, laundry pricing, laundry pickup and delivery'), [{ type: 'blogList', heading: 'Laundry business blog', text: 'Practical guides on online orders, pickup and delivery, and running a laundry shop.', allLabel: 'All', readLabel: 'Read the guide' }]),
  page('/uae/ar/blog', 'uae-ar', 'blog', 'Blog in Arabic', seo('مدونة أصحاب المغاسل | NClean الإمارات', 'أدلة عملية لأصحاب المغاسل عن الطلب عبر الإنترنت، والاستلام والتوصيل، وإدارة أكثر من متجر في الإمارات.', 'إدارة مغسلة, نصائح المغاسل, توصيل الملابس'), [{ type: 'blogList', heading: 'مدونة أصحاب المغاسل', text: 'أدلة عملية عن الطلب عبر الإنترنت والاستلام والتوصيل وإدارة المغسلة.', allLabel: 'الكل', readLabel: 'اقرأ الدليل' }]),
  page('/privacy-policy', 'global', '', 'Privacy policy', seo('Privacy policy | NClean', 'How NClean collects, uses and protects your data and your customers’ data, and what choices you have.', ''), legal('Privacy policy', 'This policy explains what data NClean collects, why we need it and what choices you have.\n\nNClean is run by {{companyName}}.', privacy)),
  page('/terms', 'global', '', 'Terms and conditions', seo('Terms and conditions | NClean', 'The terms for using NClean and its 7-day free trial: your account, paid plans, fair use and your data.', ''), legal('Terms and conditions', 'These terms apply when you use NClean, including the free trial. By creating an account you agree to them.', terms)),
];

const enSite = (site) => {
  const uae = site === 'uae'; const home = uae ? '/uae' : '/';
  const at = (a) => (uae ? `/uae#${a}` : `/#${a}`);
  const trial = uae ? '/uae/signup' : '/signup'; const login = uae ? '/uae/login' : '/login';
  const link = (label, href) => ({ label, href });
  return {
    name: uae ? 'NClean UAE' : 'NClean Global', topNote: '7-day free trial. No credit card.', switchLabel: uae ? 'Go to Global site' : 'Go to UAE site', switchHref: uae ? '/' : '/uae',
    productsLabel: 'Our products', products: [{ name: 'NClean Global', text: 'For laundries in every country', href: '/', flag: false }, { name: 'NClean UAE', text: 'For Dubai and all Emirates, in English and Arabic', href: '/uae', flag: true }],
    menu: [link('Features', at('features')), link('How it works', at('how')), link('Blog', '/blog'), link('FAQ', at('faq'))],
    loginLabel: 'Log in', loginHref: login, trialLabel: 'Start free trial', trialHref: trial,
    footerText: 'Laundry management software with a customer app, a delivery partner app and an admin dashboard.',
    columns: [
      { title: 'Our products', links: [link('NClean Global', '/'), link('NClean UAE', '/uae'), link('Start free trial', trial), link('Log in', login)] },
      { title: 'Features', links: [link('Customer app', at('features')), link('Delivery partner app', at('features')), link('Admin dashboard', at('stores')), link('Multi-store login', at('stores'))] },
      { title: 'Learn', links: [link('Blog', '/blog'), link('How it works', at('how')), link('FAQ', at('faq'))] },
    ],
    companyTitle: 'Company', productOf: 'A product of', legal: [link('Privacy policy', '/privacy-policy'), link('Terms and conditions', '/terms')],
    home,
  };
};
const ar = (label, href) => ({ label, href });
const SETTINGS = {
  contact: { storePanel: 'https://stores.ncleanpos.com', owner: 'Nexonweb', ownerUrl: 'https://www.nexonweb.com' },
  seo: {},
  global: enSite('global'), uae: enSite('uae'),
  'uae-ar': {
    name: 'NClean الإمارات', topNote: 'تجربة مجانية 7 أيام بدون بطاقة ائتمان.', switchLabel: 'الموقع العالمي', switchHref: '/',
    productsLabel: 'منتجاتنا', products: [{ name: 'NClean العالمي', text: 'للمغاسل في كل دول العالم', href: '/', flag: false }, { name: 'NClean الإمارات', text: 'لدبي وجميع الإمارات، بالعربية والإنجليزية', href: '/uae/ar', flag: true }],
    menu: [ar('الميزات', '/uae/ar#features'), ar('كيف يعمل', '/uae/ar#how'), ar('المدونة', '/uae/ar/blog'), ar('الأسئلة', '/uae/ar#faq')],
    loginLabel: 'دخول', loginHref: '/uae/ar/login', trialLabel: 'ابدأ التجربة المجانية', trialHref: '/uae/ar/signup',
    footerText: 'برنامج لإدارة المغاسل يضم تطبيقًا للعملاء وتطبيقًا لمندوب التوصيل ولوحة تحكم للإدارة.',
    columns: [
      { title: 'منتجاتنا', links: [ar('NClean العالمي', '/'), ar('NClean الإمارات', '/uae/ar'), ar('ابدأ التجربة المجانية', '/uae/ar/signup'), ar('تسجيل الدخول', '/uae/ar/login')] },
      { title: 'الميزات', links: [ar('تطبيق العملاء', '/uae/ar#features'), ar('تطبيق المندوب', '/uae/ar#features'), ar('لوحة التحكم', '/uae/ar#stores'), ar('إدارة عدة متاجر', '/uae/ar#stores')] },
      { title: 'تعرّف أكثر', links: [ar('المدونة', '/uae/ar/blog'), ar('كيف يعمل', '/uae/ar#how'), ar('الأسئلة الشائعة', '/uae/ar#faq')] },
    ],
    companyTitle: 'الشركة', productOf: 'أحد منتجات', legal: [ar('سياسة الخصوصية', '/privacy-policy'), ar('الشروط والأحكام', '/terms')],
  },
};

module.exports = { PAGES, SETTINGS };
