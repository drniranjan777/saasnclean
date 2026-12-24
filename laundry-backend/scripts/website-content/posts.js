/** The first blog articles. Changed in the Super Admin afterwards, not here. */
const post = (slug, key, site, p) => ({
  path: `${site === 'uae-ar' ? '/uae/ar' : ''}/blog/${slug}`, site, kind: 'post', locked: false, translationKey: key,
  doc: {
    title: p.title, category: p.category, excerpt: p.excerpt, author: site === 'uae-ar' ? 'فريق NClean' : 'NClean team', cover: '', art: p.art, tone: p.tone,
    seo: { title: `${p.seoTitle || p.title} | NClean`, description: p.description, keywords: p.keywords, image: '', noindex: false },
    blocks: [
      { type: 'sections', heading: '', intro: p.intro, dateLabel: '', tocTitle: site === 'uae-ar' ? 'في هذا الدليل' : 'In this guide', items: p.items.map(([heading, body]) => ({ heading, body })) },
      site === 'uae-ar'
        ? { type: 'cta', heading: 'جرّب الطلب عبر الإنترنت في مغسلتك', text: 'NClean مجاني لمدة 7 أيام بدون بطاقة ائتمان.', primaryLabel: 'ابدأ تجربة مجانية 7 أيام', primaryHref: '/uae/ar/signup' }
        : { type: 'cta', heading: p.cta || 'Try online orders in your own laundry', text: 'NClean is free for 7 days. No credit card.', primaryLabel: 'Start 7-day free trial', primaryHref: '/signup' },
    ],
  },
});

const ONLINE = 'Online orders'; const DELIVERY = 'Pickup and delivery'; const SHOP = 'Running a shop';

module.exports = [
  post('take-laundry-orders-online', 'post-online-orders', 'global', {
    title: 'How to take laundry orders online', category: ONLINE, art: 'phone', tone: 'sky',
    excerpt: 'What to set up before your first online order comes in, from your price list to pickup times.',
    description: 'Five things to set up before you take laundry orders online: prices, pickup times, delivery area, counting and telling customers.', keywords: 'take laundry orders online, online laundry booking, laundry app for customers',
    intro: 'Taking orders online saves phone calls and gives customers a record of what they sent. It also shows every gap in how you work today. Fix these five things first and the change will feel easy for your staff and your customers.',
    items: [
      ['Start with a clear price list', 'Customers order faster when they can see the price of each item. List your ten most common garments first, such as shirts, trousers, dresses and bed sheets. Give each one a price for every service you offer: wash, iron, or dry clean.\n\nUse the names your customers use. If they say “bed sheet”, do not list it as “linen, flat”.'],
      ['Set pickup times you can keep', 'Offer time slots, not exact times. Two-hour slots give your rider room for traffic and late customers. Begin with two or three slots a day, and add more when they fill up.\n\nDecide on a cut-off too. For example, orders placed after 5 pm move to the next morning.'],
      ['Choose your delivery area', 'Start close to your shop. A small area means short trips and faster returns. Write down the streets or districts you cover, so customers outside the area know before they order.\n\nWhen you are ready to grow, read [how to plan pickup and delivery without wasted trips](/blog/plan-laundry-pickup-and-delivery).'],
      ['Agree on how you count clothes', 'Most disputes start with a count. Ask the rider to count items with the customer at the door and record the number before leaving. Count again when the bag reaches the store. If the numbers differ, call the customer the same day.'],
      ['Tell the customers you already have', 'Your first online orders will likely come from people who know you. Put a QR code for your app at the counter, print it on your bills, and mention it when customers collect their clothes.'],
    ],
  }),
  post('plan-laundry-pickup-and-delivery', 'post-delivery', 'global', {
    title: 'Plan pickup and delivery without wasted trips', category: DELIVERY, art: 'van', tone: 'mint', cta: 'Give your riders one clear list',
    excerpt: 'Group stops by area and time so riders cover more in a day.',
    description: 'How a laundry can plan pickup and delivery: group stops by area, set time slots, combine trips, charge fairly and handle missed pickups.', keywords: 'laundry pickup and delivery, laundry delivery route, laundry rider app',
    intro: 'A rider who crosses the city for one bag costs more than the bag earns. A little planning each morning changes that. You do not need a map expert, only a few habits.',
    items: [
      ['Split your area into zones', 'Draw three to five zones around your shop, each small enough to finish in one round. Use borders people know: a main road, a bridge, a metro station.\n\nGive each zone its own days or slots. If the north zone is picked up on Monday, Wednesday and Friday, customers there soon learn the pattern.'],
      ['Make every trip carry both ways', 'An empty bag on the way out is a wasted trip. Before a rider leaves, check which clean orders are ready for the same zone and send them along. Then the rider delivers and collects in one round.'],
      ['Put the stops in order', 'List stops in the order they will be driven, not the order they were booked. Start with the farthest and work back towards the shop, or make a loop. Keep a few minutes free between slots for parking, lifts and stairs.'],
      ['Set a fair delivery charge', 'Work out what a trip really costs: rider time, fuel and parking, divided by the stops in the round. Then choose one simple rule, for example free delivery above a minimum order and a small fixed charge below it.\n\nShow the rule before the customer places the order. Surprises at the door lose customers.'],
      ['Decide what happens when nobody is home', 'Agree on one routine: call, wait five minutes, then move the pickup to the next slot for that zone. Write the missed stop down at once, so the customer hears from you before they call you.'],
      ['Look at one number every week', 'Count stops per rider per hour. If it goes up, your zones and slots work. If it goes down, look for the zone where riders spend most of their time driving.'],
    ],
  }),
  post('manage-multiple-laundry-stores', 'post-stores', 'global', {
    title: 'Managing more than one laundry store', category: SHOP, art: 'shop', tone: 'navy', cta: 'See all your stores in one place',
    excerpt: 'Keep prices, orders and staff in line as you grow.',
    description: 'What changes when a laundry opens a second store: shared prices, clear staff roles, one place for orders, and the numbers to compare.', keywords: 'manage multiple laundry stores, multi store laundry software, laundry franchise management',
    intro: 'With one shop you see everything yourself. With two, you depend on what others write down. These habits keep a second or third store from becoming a second or third way of working.',
    items: [
      ['Keep one price list', 'Start with the same price list everywhere and change it in one place. Allow a different price only when there is a reason, such as higher rent or a different kind of customer, and write that reason down.\n\nA customer who pays more for the same shirt across town will ask why.'],
      ['Give each person their own login', 'Shared passwords hide mistakes. When each staff member signs in with their own account, you know who accepted an order, who changed a bill and who took the payment.\n\nGive people only what they need. Counter staff bill and hand over. Managers see reports. Settings stay with the owner.'],
      ['Decide where clothes are washed', 'Some owners wash in every store. Others collect at small shops and wash in one workshop. A shared workshop makes better use of machines, but only if every bag carries a clear tag with its store and order number.'],
      ['Compare stores on the same numbers', 'Pick a short list and look at it on the same day each week:\n\n- orders and sales\n- orders delivered later than promised\n- lost or damaged items\n- unpaid bills\n\nWhen one store does better, find out what it does differently and copy it.'],
      ['Visit without a plan', 'Numbers do not show a dusty counter or a customer who waits. Go to each store at a normal hour, stand where customers stand, and watch for ten minutes.'],
    ],
  }),
  post('choose-laundry-software', 'post-choose', 'global', {
    title: 'What to check before buying laundry software', category: SHOP, art: 'checklist', tone: 'ice', cta: 'Test it with your own orders',
    excerpt: 'Questions to ask in any demo or trial.',
    description: 'A checklist for choosing laundry software: billing speed, garment tags, customer app, rider app, tax invoices, reports, support and price.', keywords: 'best laundry software, laundry software checklist, laundry POS features',
    intro: 'A demo always looks smooth. The real test is a busy Saturday with a queue at the counter. Use a trial to try the things below with your own prices and your own orders.',
    items: [
      ['Can staff make a bill quickly?', 'Time it. Bill a customer with five garments and two services. If it takes longer than writing on paper, your staff will go back to paper.'],
      ['Can you follow one garment?', 'Ask how a single shirt is found again. Good systems print a tag for each item and show where the order is: received, washing, ready or delivered. Read our [simple tagging routine](/blog/laundry-garment-tagging-routine) before you test this.'],
      ['Do customers and riders have their own app?', 'Customers want to book a pickup and see their order. Riders need a list of stops with addresses. Check that both apps change the same order your counter sees.'],
      ['Are the bills right for your country?', 'Print a bill and check the tax name, the tax number and the currency. In India that means GST, in the UAE VAT with your TRN.'],
      ['Who can see what?', 'Ask whether counter staff can open reports or change prices. Each role should see only its own work.'],
      ['What does it cost in a full year?', 'Add up everything: the plan, extra stores, messages, printers and setup. Ask what happens to your data if you stop, and whether you can take it with you.'],
      ['Who answers when it stops working?', 'Send a question to support during the trial, on a weekend if you work weekends. The answer tells you more than the sales call.'],
    ],
  }),
  post('laundry-pricing-per-piece-or-per-kilo', 'post-pricing', 'global', {
    title: 'Per piece or per kilo: pricing your laundry', category: SHOP, art: 'tag', tone: 'teal', cta: 'Put your price list online',
    excerpt: 'Where each method works, and how to mix them.',
    description: 'Should a laundry charge per piece or per kilo? When each works, how to work out your cost, and how to combine both in one price list.', keywords: 'laundry pricing, per kilo laundry price, per piece laundry price, how to price laundry services',
    intro: 'Pricing decides which customers come to you and how much work each order brings. Most laundries end up using two methods side by side. Here is how to choose.',
    items: [
      ['When a price per piece works', 'Charge per piece when each item needs its own care: shirts to iron, suits, dresses, curtains. The customer knows the total before leaving, and you are paid for the work and not the weight.\n\nThe cost is time at the counter, since every item is counted and named.'],
      ['When a price per kilo works', 'Charge per kilo for everyday clothes that are washed and folded together. Weighing is quick, and families and students like a simple price.\n\nSet a minimum weight, so a very small bag still pays for its machine.'],
      ['Work out your cost first', 'Take one normal week. Add water, power, detergent, wages, rent and packing. Divide by the pieces you ironed or the kilos you washed. That number is your floor.\n\nFor example, if a week costs 3,000 and you process 1,000 pieces, each piece costs 3 before any profit.'],
      ['Combine both in one list', 'A simple mix works for many shops: wash and fold per kilo, wash and iron per piece, dry cleaning per piece. Keep the three groups apart on the list so customers do not compare them.'],
      ['Charge for speed and extras', 'Same-day service, stain treatment and hangers take effort. Give each its own small price. Customers who need them will pay, and the others keep a low bill.'],
      ['Review prices twice a year', 'Costs move slowly and are easy to miss. Look at your floor every six months. Small changes with a week’s notice are easier to accept than one big jump.'],
    ],
  }),
  post('laundry-garment-tagging-routine', 'post-tagging', 'global', {
    title: 'Stop losing garments: a simple tagging routine', category: DELIVERY, art: 'shirt', tone: 'blue', cta: 'Tag and track every order',
    excerpt: 'Count, tag and check at three points in the order.',
    description: 'A garment tagging routine for laundries: count at the door, tag at the store, check before packing, and what to do when an item is missing.', keywords: 'garment tagging, laundry tags, lost clothes laundry, laundry barcode tags',
    intro: 'Clothes rarely vanish in the machine. They get mixed up between bags, shelves and people. Three short checks catch almost every mistake while it can still be fixed.',
    items: [
      ['Check one: count at the door', 'The rider counts the clothes with the customer and writes the number on the order before leaving. No sorting is needed, only one number both sides agree on.'],
      ['Check two: tag at the store', 'Open one bag at a time on a clear table. Count again. Then put a tag on every item with the order number and its place in the order, such as 3 of 7.\n\nNote stains and tears now, with a photo if you can. It protects you and the customer.'],
      ['Check three: match before packing', 'When an order is dry and ironed, collect all its tags. If the order has seven items, you need seven tags. Pack only when the numbers match.'],
      ['Choose tags that survive the wash', 'Use tags made for laundry, fixed with a pin or a heat seal in a place that does not show, like a care label or an inside seam. Keep one colour for each day so late orders stand out on the shelf.'],
      ['When an item is missing', 'Look in this order: the machine drum, the orders tagged just before and after, the ironing table, the rider’s bag. Call the customer the same day with what you know. People forgive a delay more easily than silence.'],
    ],
  }),
  post('receive-laundry-orders-online', 'post-online-orders', 'uae-ar', {
    title: 'كيف تستقبل طلبات المغسلة عبر الإنترنت', category: 'الطلب عبر الإنترنت', art: 'phone', tone: 'sky', excerpt: 'ما تحتاج إلى إعداده قبل أول طلب إلكتروني.',
    description: 'خمسة أمور تجهّزها قبل استقبال طلبات المغسلة عبر الإنترنت: الأسعار، وأوقات الاستلام، ومنطقة التوصيل، وعدّ الملابس، وإبلاغ العملاء.', keywords: 'طلبات مغسلة عبر الإنترنت, تطبيق مغسلة, حجز غسيل ملابس',
    intro: 'الطلب عبر الإنترنت يقلل المكالمات ويعطي العميل سجلًا بما أرسله. ابدأ بهذه الأمور الخمسة ليكون الانتقال سهلًا على موظفيك وعملائك.',
    items: [
      ['ابدأ بقائمة أسعار واضحة', 'يطلب العميل أسرع عندما يرى سعر كل قطعة. ابدأ بأكثر عشر قطع شيوعًا مثل الكندورة والقميص والبنطال وملاءات السرير، وحدد سعرًا لكل خدمة: غسيل أو كي أو تنظيف جاف.\n\nاستخدم الأسماء التي يعرفها عملاؤك.'],
      ['حدد أوقات استلام يمكنك الالتزام بها', 'اعرض فترات زمنية لا أوقاتًا دقيقة. فترة من ساعتين تعطي المندوب وقتًا كافيًا مع الزحام. ابدأ بفترتين أو ثلاث في اليوم.'],
      ['اختر منطقة التوصيل', 'ابدأ بالمناطق القريبة من متجرك. اكتب أسماء المناطق التي تغطيها ليعرف العميل ذلك قبل الطلب.'],
      ['اتفق على طريقة عدّ الملابس', 'اطلب من المندوب أن يعدّ القطع مع العميل عند الباب ويسجل العدد، ثم أعد العدّ في المتجر. إذا اختلف العدد فاتصل بالعميل في اليوم نفسه.'],
      ['أخبر عملاءك الحاليين', 'ستأتي أولى طلباتك غالبًا ممن يعرفونك. ضع رمز QR للتطبيق عند الاستقبال واطبعه على الفواتير.'],
    ],
  }),
  post('plan-pickup-and-delivery', 'post-delivery', 'uae-ar', {
    title: 'نظّم الاستلام والتوصيل دون رحلات ضائعة', category: 'الاستلام والتوصيل', art: 'van', tone: 'mint', excerpt: 'اجمع المحطات حسب المنطقة والوقت.',
    description: 'كيف تنظم المغسلة الاستلام والتوصيل: تقسيم المناطق، وترتيب المحطات، ودمج الرحلات، ورسوم توصيل عادلة.', keywords: 'توصيل ملابس, استلام وتوصيل مغسلة, مندوب مغسلة',
    intro: 'المندوب الذي يقطع المدينة من أجل كيس واحد يكلّفك أكثر مما تربح. قليل من التخطيط كل صباح يغيّر ذلك.',
    items: [
      ['قسّم منطقتك', 'ارسم من ثلاث إلى خمس مناطق حول متجرك، تكفي كل منها لجولة واحدة، وخصص لكل منطقة أيامًا أو فترات ثابتة.'],
      ['اجعل كل رحلة في الاتجاهين', 'قبل خروج المندوب راجع الطلبات الجاهزة للمنطقة نفسها، فيوصل ويستلم في جولة واحدة.'],
      ['رتّب المحطات', 'رتّب المحطات حسب الطريق لا حسب وقت الحجز، واترك دقائق إضافية للمواقف والمصاعد.'],
      ['حدد رسوم توصيل عادلة', 'احسب تكلفة الجولة ثم اختر قاعدة بسيطة، مثل التوصيل المجاني فوق حد أدنى للطلب، واعرضها قبل إرسال الطلب.'],
      ['عندما لا يكون العميل في المنزل', 'اتصل، وانتظر خمس دقائق، ثم انقل الاستلام إلى الفترة التالية وأبلغ العميل فورًا.'],
    ],
  }),
  post('manage-multiple-stores', 'post-stores', 'uae-ar', {
    title: 'إدارة أكثر من متجر غسيل', category: 'إدارة المغسلة', art: 'shop', tone: 'navy', excerpt: 'حافظ على توحيد الأسعار والطلبات والموظفين.',
    description: 'ما الذي يتغير عند افتتاح متجر غسيل ثانٍ: قائمة أسعار واحدة، وصلاحيات واضحة للموظفين، وأرقام تقارن بها متاجرك كل أسبوع.', keywords: 'إدارة عدة مغاسل, برنامج مغاسل متعدد الفروع, فروع مغسلة',
    intro: 'في متجر واحد ترى كل شيء بنفسك، أما مع متجرين فأنت تعتمد على ما يسجله الآخرون. هذه العادات تبقي العمل موحدًا.',
    items: [
      ['قائمة أسعار واحدة', 'ابدأ بالأسعار نفسها في كل المتاجر وغيّرها من مكان واحد، ولا تسمح بسعر مختلف إلا لسبب واضح.'],
      ['حساب خاص لكل موظف', 'عندما يدخل كل موظف بحسابه تعرف من استلم الطلب ومن عدّل الفاتورة ومن استلم المبلغ. امنح كل شخص ما يحتاجه فقط.'],
      ['حدد مكان الغسيل', 'يمكنك الغسيل في كل متجر أو في ورشة واحدة، بشرط أن يحمل كل كيس بطاقة باسم المتجر ورقم الطلب.'],
      ['قارن المتاجر بالأرقام نفسها', 'راجع كل أسبوع:\n\n- الطلبات والمبيعات\n- الطلبات المتأخرة\n- القطع المفقودة أو التالفة\n- الفواتير غير المدفوعة'],
    ],
  }),
];
