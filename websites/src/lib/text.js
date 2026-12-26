/** Words of the forms and buttons. The pages' own texts are kept in the Super Admin. */
export const T = {
  en: {
    skip: 'Skip to the page', mainMenu: 'Main', menu: 'Menu', email: 'Email', phone: 'Phone', home: 'Home', by: 'By', minutes: (n) => `${n} min read`, topic: 'Topic',
    name: 'Your name', laundry: 'Laundry name', country: 'Country', emirate: 'Emirate', mobile: 'Mobile number', workEmail: 'Work email', newPassword: 'Create a password', passwordHint: 'At least 8 characters.',
    agree: ['I agree to the ', 'Terms and conditions', ' and the ', 'Privacy policy'], agreeData: 'I agree that NClean may store my laundry’s data to run this trial.', next: 'Continue',
    haveAccount: 'Already have an account?', login: 'Log in', inUae: 'Laundry in the UAE?', useUae: 'Use UAE sign-up', outsideUae: 'Laundry outside the UAE?', useGlobal: 'Use Global sign-up',
    checkEmail: 'Check your email', sentTo: 'We sent a 6-digit code to', code: 'Verification code', codeShort: 'Enter all 6 digits of the code.', verify: 'Verify and start trial', resend: 'Send a new code', resent: 'New code sent', changeEmail: 'Change email', spam: 'Can’t find it? Look in your spam folder.',
    ready: 'Your 7-day trial is ready', readyText: 'Your email is verified and your account is open. No payment details needed.', openDashboard: 'Open dashboard', opening: 'Opening your store', openingText: 'The first time, this takes a few seconds. Please keep this page open.', openStore: 'Open my store', getApps: 'Get the mobile apps', customerApp: 'Customer app', riderApp: 'Delivery partner app', download: 'Download',
    password: 'Password', forgot: 'Forgot password?', show: 'Show', hide: 'Hide', wait: 'Please wait…',
    forgotTitle: 'Forgot your password?', forgotText: 'Enter your work email. If it has an account, we will send it a code.', sendCode: 'Send code', choosePassword: 'New password', resetTitle: 'Choose a new password', resetSent: 'If this email has an account, a 6-digit code is on its way:', savePassword: 'Save and log in', backLogin: 'Back to log in',
    loginEmail: 'Email', newHere: 'New to NClean?', storeTitle: 'Have a Company Code?', storeOpen: 'Log in to your store',
    notFound: 'This page isn’t here', notFoundText: 'It may have moved, or the address has a typing mistake.', goHome: 'Go to the home page', seeBlog: 'Read the blog', perMonth: 'a month', perYear: 'a year', plusTax: (n, p) => `+ ${p}% ${n}`, noTax: 'All taxes included', updated: 'Updated',
    del: { app: 'Which app?', shop: 'Your laundry’s name', email: 'Email (optional)', mobile: 'Account mobile number', what: 'What should we delete?', account: 'My account and all its data', data: 'Only some data, and keep my account', which: 'Which data?', more: 'Anything we should know? (optional)', send: 'Ask to delete', use: ['We use these details only for your request. See our ', 'Privacy policy', '.'] },
    demo: {
      book: 'See the demo', shop: 'Laundry or store name', email: 'Email', city: 'City', mobile: 'Mobile number (WhatsApp)', stores: 'How many stores?', orders: 'Orders in a day', starts: 'When do you want to start?', choose: 'Choose one', send: 'Send my code', verify: 'Open the demo', opening: 'Opening the demo', openingText: 'This can take up to a minute. Please keep this page open.', again: 'Open the demo again',
      choices: {
        stores: [['1', '1 store'], ['2-3', '2 to 3 stores'], ['4-10', '4 to 10 stores'], ['10+', 'More than 10']], orders: [['0-20', 'Up to 20'], ['20-50', '20 to 50'], ['50-100', '50 to 100'], ['100+', 'More than 100']],
        starts: [['now', 'This month'], ['quarter', 'In 1 to 3 months'], ['later', 'Only looking for now']],
      },
      consent: ['We send a code to your email, and will call or WhatsApp you about the demo. See our ', 'Privacy policy', '.'], useUae: 'See the UAE demo', useGlobal: 'See the Global demo',
    },
  },
  ar: {
    skip: 'انتقل إلى المحتوى', mainMenu: 'القائمة الرئيسية', menu: 'القائمة', email: 'البريد', phone: 'الهاتف', home: 'الرئيسية', by: 'بقلم', minutes: (n) => `مدة القراءة: ${n} د`, topic: 'الموضوع',
    name: 'اسمك', laundry: 'اسم المغسلة', country: 'الدولة', emirate: 'الإمارة', mobile: 'رقم الهاتف المتحرك', workEmail: 'البريد الإلكتروني للعمل', newPassword: 'أنشئ كلمة مرور', passwordHint: '8 أحرف على الأقل.',
    agree: ['أوافق على ', 'الشروط والأحكام', ' و', 'سياسة الخصوصية'], agreeData: 'أوافق على أن يحفظ NClean بيانات مغسلتي لتشغيل هذه التجربة.', next: 'متابعة',
    haveAccount: 'لديك حساب بالفعل؟', login: 'تسجيل الدخول', inUae: 'مغسلتك في الإمارات؟', useUae: 'التسجيل في الإمارات', outsideUae: 'مغسلتك خارج الإمارات؟', useGlobal: 'التسجيل العالمي',
    checkEmail: 'تحقق من بريدك الإلكتروني', sentTo: 'أرسلنا رمزًا من 6 أرقام إلى', code: 'رمز التحقق', codeShort: 'أدخل أرقام الرمز الستة كاملة.', verify: 'تأكيد وبدء التجربة', resend: 'إرسال رمز جديد', resent: 'تم إرسال رمز جديد', changeEmail: 'تغيير البريد', spam: 'لم تجده؟ ابحث في مجلد الرسائل غير المرغوب فيها.',
    ready: 'تجربتك لمدة 7 أيام جاهزة', readyText: 'تم تأكيد بريدك وفتح حسابك دون أي بيانات دفع.', openDashboard: 'افتح لوحة التحكم', opening: 'جارٍ فتح متجرك', openingText: 'يستغرق ذلك بضع ثوانٍ في المرة الأولى. أبقِ هذه الصفحة مفتوحة.', openStore: 'افتح متجري', getApps: 'حمّل تطبيقات الهاتف', customerApp: 'تطبيق العملاء', riderApp: 'تطبيق مندوب التوصيل', download: 'تحميل',
    password: 'كلمة المرور', forgot: 'نسيت كلمة المرور؟', show: 'إظهار', hide: 'إخفاء', wait: 'يرجى الانتظار…',
    forgotTitle: 'نسيت كلمة المرور؟', forgotText: 'أدخل بريد العمل. إذا كان له حساب فسنرسل إليه رمزًا.', sendCode: 'إرسال الرمز', choosePassword: 'كلمة المرور الجديدة', resetTitle: 'اختر كلمة مرور جديدة', resetSent: 'إذا كان لهذا البريد حساب فالرمز في الطريق إليه:', savePassword: 'حفظ وتسجيل الدخول', backLogin: 'العودة إلى تسجيل الدخول',
    loginEmail: 'البريد الإلكتروني', newHere: 'جديد على NClean؟', storeTitle: 'لديك رمز الشركة؟', storeOpen: 'سجّل الدخول إلى متجرك',
    notFound: 'هذه الصفحة غير موجودة', notFoundText: 'ربما نُقلت أو أن العنوان غير صحيح.', goHome: 'الصفحة الرئيسية', seeBlog: 'اقرأ المدونة', perMonth: 'شهريًا', perYear: 'سنويًا', plusTax: (n, p) => `+ ${p}% ${n === 'VAT' ? 'ضريبة القيمة المضافة' : n}`, noTax: 'شامل جميع الضرائب', updated: 'آخر تحديث',
    del: { app: 'أي تطبيق؟', shop: 'اسم المغسلة', email: 'البريد الإلكتروني (اختياري)', mobile: 'رقم الهاتف المتحرك للحساب', what: 'ماذا نحذف؟', account: 'حسابي وكل بياناته', data: 'بعض البيانات فقط مع إبقاء حسابي', which: 'أي بيانات؟', more: 'هل تود إضافة شيء؟ (اختياري)', send: 'اطلب الحذف', use: ['نستخدم هذه البيانات لطلبك فقط. اطّلع على ', 'سياسة الخصوصية', '.'] },
    demo: {
      book: 'شاهد العرض التوضيحي', shop: 'اسم المغسلة أو المتجر', email: 'البريد الإلكتروني', city: 'المدينة', mobile: 'رقم الهاتف المتحرك (واتساب)', stores: 'كم عدد متاجرك؟', orders: 'عدد الطلبات في اليوم', starts: 'متى تريد أن تبدأ؟', choose: 'اختر', send: 'أرسل الرمز', verify: 'افتح العرض', opening: 'جارٍ فتح العرض', openingText: 'قد يستغرق ذلك دقيقة. أبقِ هذه الصفحة مفتوحة.', again: 'افتح العرض مرة أخرى',
      choices: {
        stores: [['1', 'متجر واحد'], ['2-3', 'من 2 إلى 3 متاجر'], ['4-10', 'من 4 إلى 10 متاجر'], ['10+', 'أكثر من 10 متاجر']], orders: [['0-20', 'حتى 20'], ['20-50', 'من 20 إلى 50'], ['50-100', 'من 50 إلى 100'], ['100+', 'أكثر من 100']],
        starts: [['now', 'هذا الشهر'], ['quarter', 'خلال شهر إلى 3 أشهر'], ['later', 'أستكشف فقط حاليًا']],
      },
      consent: ['نرسل رمزًا إلى بريدك، وسنتصل بك أو نراسلك عبر واتساب بشأن العرض. اطّلع على ', 'سياسة الخصوصية', '.'], useUae: 'شاهد عرض الإمارات', useGlobal: 'شاهد العرض العالمي',
    },
  },
};
export const EMIRATES_AR = { Dubai: 'دبي', 'Abu Dhabi': 'أبوظبي', Sharjah: 'الشارقة', Ajman: 'عجمان', 'Umm Al Quwain': 'أم القيوين', 'Ras Al Khaimah': 'رأس الخيمة', Fujairah: 'الفجيرة' };

/** What the server answers in English, for the Arabic site */
const SERVER_AR = {
  'Choose what we should delete': 'اختر ما تريد حذفه', 'Tell us which data to delete': 'أخبرنا بالبيانات التي تريد حذفها', 'Enter the app you use': 'اختر التطبيق', 'Choose your country': 'اختر دولتك',
  'Please fill in the form again to open the demo.': 'يرجى ملء النموذج مرة أخرى لفتح العرض.',
  'Choose how many stores you have': 'اختر عدد متاجرك', 'Choose how many orders you get in a day': 'اختر عدد الطلبات في اليوم', 'Choose when you want to start': 'اختر متى تريد أن تبدأ', 'Choose your Emirate': 'اختر الإمارة', 'Enter your city': 'أدخل المدينة',
  'Your store could not be opened. Please try again in a minute.': 'تعذر فتح متجرك. حاول مرة أخرى بعد دقيقة.',
  'Enter a valid email address': 'أدخل بريدًا إلكترونيًا صحيحًا', 'The password needs at least 8 characters': 'كلمة المرور تحتاج إلى 8 أحرف على الأقل', 'The password is too long': 'كلمة المرور طويلة جدًا', 'Enter your name': 'أدخل اسمك', 'Enter your laundry’s name': 'أدخل اسم المغسلة',
  'This email already has an account. Please log in.': 'لهذا البريد حساب بالفعل. يرجى تسجيل الدخول.', 'That code is not right. Please check it and try again.': 'الرمز غير صحيح. تحقق منه وحاول مرة أخرى.', 'This code has expired. Please ask for a new one.': 'انتهت صلاحية الرمز. اطلب رمزًا جديدًا.', 'Too many wrong codes. Please ask for a new one.': 'محاولات خاطئة كثيرة. اطلب رمزًا جديدًا.',
  'A code was just sent. Please wait a minute before asking for another.': 'أُرسل رمز للتو. انتظر دقيقة قبل طلب رمز آخر.', 'Too many codes were sent. Please start again later.': 'أُرسلت رموز كثيرة. حاول لاحقًا.', 'Too many codes were sent to this email. Please try again in an hour.': 'أُرسلت رموز كثيرة إلى هذا البريد. حاول بعد ساعة.',
  'The email or password is not right': 'البريد أو كلمة المرور غير صحيحة', 'This account is switched off. Please contact support.': 'هذا الحساب موقوف. تواصل مع الدعم.', 'Too many tries. Please wait a few minutes and try again.': 'محاولات كثيرة. انتظر بضع دقائق ثم حاول مجددًا.',
  'We can’t send emails right now. Please try again later.': 'لا يمكننا إرسال البريد الآن. حاول لاحقًا.', 'The email could not be sent. Please check the address and try again.': 'تعذر إرسال البريد. تحقق من العنوان وحاول مرة أخرى.', 'Your current password is not right': 'كلمة المرور الحالية غير صحيحة',
  'Your trial has ended. Your data is kept: choose a plan to go on.': 'انتهت تجربتك وبياناتك محفوظة. اختر باقة للاستمرار.', 'No connection. Please check your internet and try again.': 'لا يوجد اتصال. تحقق من الإنترنت وحاول مرة أخرى.',
};
export const serverText = (lang, message) => {
  if (lang !== 'ar') return message;
  if (SERVER_AR[message]) return SERVER_AR[message];
  return /^Enter a valid mobile number/.test(message) ? 'أدخل رقم هاتف متحرك صحيحًا' : 'حدث خطأ. حاول مرة أخرى.';
};
