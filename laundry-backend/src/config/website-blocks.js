const { COUNTRIES } = require('./countries');

/**
 * What a website page is made of. One description for all three: the Super Admin builds its forms from it, this server
 * checks and cleans what is saved with it, and websites/src/blocks draws each type.
 *
 * Field types: text (one line), textarea, rich (paragraphs, **bold**, [links](/path), lists with "- "), link, image,
 * number, bool, select, list (of a group of fields, or of texts when it has no fields), group.
 */
const F = {
  text: (label, max = 160, extra) => ({ type: 'text', label, max, ...extra }),
  area: (label, max = 600, extra) => ({ type: 'textarea', label, max, ...extra }),
  rich: (label, extra) => ({ type: 'rich', label, max: 20000, ...extra }),
  link: (label) => ({ type: 'link', label, max: 500 }),
  image: (label) => ({ type: 'image', label, max: 500 }),
  num: (label, min, max) => ({ type: 'number', label, min, max }),
  bool: (label) => ({ type: 'bool', label }),
  pick: (label, options) => ({ type: 'select', label, options }),
  list: (label, fields, extra) => ({ type: 'list', label, fields, maxItems: 40, ...extra }),
  texts: (label, extra) => ({ type: 'list', label, max: 300, maxItems: 40, ...extra }),
  group: (label, fields) => ({ type: 'group', label, fields }),
};

const GARMENTS = { shirt: 'Shirt', trousers: 'Trousers', dress: 'Dress', kandura: 'Kandura' };
const ARTS = { phone: 'Phone', van: 'Van', shop: 'Shop', checklist: 'Checklist', tag: 'Price tag', shirt: 'Shirt' };
const TONES = { sky: 'Sky blue', mint: 'Mint', navy: 'Navy', ice: 'Light blue', teal: 'Teal', blue: 'Blue' };
const button = (label) => ({ [`${label}Label`]: F.text(`${label === 'primary' ? 'Main' : 'Second'} button`, 60), [`${label}Href`]: F.link(`${label === 'primary' ? 'Main' : 'Second'} button opens`) });

const BLOCKS = {
  hero: { label: 'Top of the page, with the live order board', fields: {
    heading: F.text('Heading (H1)'), text: F.area('Text'), ...button('primary'), ...button('secondary'), note: F.text('Small note'),
    board: F.group('Order board (sample data)', {
      title: F.text('Title', 60), store: F.text('Store name', 60), counters: F.texts('Counter names (3)', { maxItems: 3, max: 40 }),
      names: F.texts('Customer names', { maxItems: 8, max: 40 }), items: F.texts('Garments', { maxItems: 6, max: 30 }), statuses: F.texts('Order stages (5)', { maxItems: 5, max: 30 }),
      note: F.text('Note under the board'), pause: F.text('Pause button', 40), play: F.text('Play button', 40),
    }),
  } },
  products: { label: 'Product cards', fields: {
    heading: F.text('Heading'), text: F.area('Text'),
    cards: F.list('Cards', { title: F.text('Title', 80), text: F.area('Text'), look: F.pick('Look', { globe: 'Navy with a globe', skyline: 'Green with a skyline' }), ...button('primary'), ...button('secondary') }, { itemLabel: 'title', maxItems: 4 }),
  } },
  features: { label: 'Customer app and rider app', fields: {
    heading: F.text('Heading'),
    customer: F.group('Customer app', {
      title: F.text('Title', 80), text: F.area('Text'), screenTitle: F.text('Screen title', 40),
      items: F.list('Garments on the screen', { icon: F.pick('Picture', GARMENTS), name: F.text('Name', 40), detail: F.text('Detail', 60), qty: F.num('Quantity', 0, 99) }, { itemLabel: 'name', maxItems: 4 }),
      pickupLabel: F.text('Pickup label', 40), pickupValue: F.text('Pickup time', 40), button: F.text('Button', 40), buttonDone: F.text('Button after the order', 40),
    }),
    rider: F.group('Rider app', {
      title: F.text('Title', 80), text: F.area('Text'), screenTitle: F.text('Screen title', 40),
      stops: F.list('Stops on the screen', { kind: F.text('Kind', 40), place: F.text('Place', 60), time: F.text('Time', 20) }, { itemLabel: 'place', maxItems: 4 }), button: F.text('Button', 40),
    }),
  } },
  dashboard: { label: 'Dashboard and stores', fields: {
    title: F.text('Title'), text: F.area('Text'), moreTitle: F.text('Second title'), moreText: F.area('Second text'), boardTitle: F.text('Board title', 80),
    stores: F.list('Stores (sample data)', { name: F.text('Name', 60), orders: F.num('Orders', 0, 999) }, { itemLabel: 'name', maxItems: 5 }), ordersLabel: F.text('Orders text ({n} is the number)', 40),
  } },
  journey: { label: 'How an order moves', fields: {
    heading: F.text('Heading'),
    steps: F.list('Steps', { scene: F.pick('Scene', { phone: 'Phone', van: 'Van', washer: 'Washing machine', door: 'Delivery at the door' }), title: F.text('Title', 80), text: F.area('Text', 300) }, { itemLabel: 'title', maxItems: 4 }),
  } },
  trial: { label: 'Trial steps and what is included', fields: {
    heading: F.text('Heading'), steps: F.list('Steps', { title: F.text('Title', 80), text: F.area('Text', 300) }, { itemLabel: 'title', maxItems: 6 }), ...button('primary'),
    trialTitle: F.text('First list title', 60), trialItems: F.texts('First list'), planTitle: F.text('Second list title', 60), planItems: F.texts('Second list'), planNote: F.text('Note under it'),
  } },
  pricing: { label: 'Prices from Plans by country', fields: {
    heading: F.text('Heading'), text: F.area('Text'), country: F.pick('Country', Object.fromEntries(Object.entries(COUNTRIES).map(([k, c]) => [k, c.name]))), ...button('primary'),
  } },
  blogTeasers: { label: 'Newest blog articles', fields: { heading: F.text('Heading'), linkLabel: F.text('Link text', 60), linkHref: F.link('Link opens'), count: F.num('How many', 1, 9) } },
  blogList: { label: 'All blog articles, with topics', fields: { heading: F.text('Heading (H1)'), text: F.area('Text'), allLabel: F.text('"All" button', 40), readLabel: F.text('Link on the first article', 60) } },
  faq: { label: 'Questions and answers', fields: { heading: F.text('Heading'), items: F.list('Questions', { question: F.text('Question', 200), answer: F.area('Answer', 1500) }, { itemLabel: 'question' }) } },
  cta: { label: 'Banner with a button', fields: { heading: F.text('Heading'), text: F.area('Text'), ...button('primary') } },
  richText: { label: 'Text', fields: { heading: F.text('Heading'), body: F.rich('Text') } },
  imageText: { label: 'Picture beside text', fields: { heading: F.text('Heading'), body: F.rich('Text'), image: F.image('Picture'), alt: F.text('What the picture shows (for Google and screen readers)', 200), side: F.pick('Picture on the', { end: 'Right (left in Arabic)', start: 'Left (right in Arabic)' }), ...button('primary') } },
  image: { label: 'Picture', fields: { image: F.image('Picture'), alt: F.text('What the picture shows (for Google and screen readers)', 200), caption: F.text('Caption', 200) } },
  sections: { label: 'Long text with a list of its sections', fields: {
    heading: F.text('Heading (H1; leave empty in an article)'), intro: F.area('Introduction', 1500), dateLabel: F.text('Text before the last update (empty: no date)', 60), tocTitle: F.text('Title of the list', 60),
    items: F.list('Sections', { heading: F.text('Heading', 200), body: F.rich('Text') }, { itemLabel: 'heading' }),
  } },
  deleteAccount: { label: 'Form to delete an account', fields: {
    heading: F.text('Heading'), body: F.rich('Text'), formTitle: F.text('Title of the form', 80), apps: F.texts('Apps to choose from, named as in the Play Store', { maxItems: 12, max: 80 }),
    doneTitle: F.text('Heading after it is sent', 80), doneText: F.area('Text after it is sent', 400),
  } },
  signup: { label: 'Sign-up form', only: true, fields: { heading: F.text('Heading (H1)'), text: F.text('Text') } },
  demo: { label: 'Demo form', only: true, fields: { heading: F.text('Heading (H1)'), text: F.area('Text', 300), doneTitle: F.text('Heading when the demo store can’t open', 80), doneText: F.area('Text when the demo store can’t open', 300) } },
  login: { label: 'Log-in form', only: true, fields: { heading: F.text('Heading (H1)'), text: F.text('Text') } },
};
const COMMON = { anchor: F.text('Name for links to this block, e.g. faq', 40), hidden: F.bool('Hide this block') };

const SEO = {
  title: F.text('Meta title', 120, { good: [30, 60] }), description: F.area('Meta description', 320, { good: [70, 160] }), keywords: F.text('Keywords, with commas', 300),
  image: F.image('Picture when the link is shared'), noindex: F.bool('Keep this page out of Google'),
};
const PAGE = { title: F.text('Name of the page', 160), seo: F.group('Google and sharing', SEO) };
const POST = {
  ...PAGE, title: F.text('Title (H1)', 160), category: F.text('Topic', 60), excerpt: F.area('Short text on the blog page', 300), author: F.text('Written by', 80),
  cover: F.image('Picture (instead of the drawing)'), art: F.pick('Drawing', ARTS), tone: F.pick('Colour', TONES),
};

const links = (label, extra) => F.list(label, { label: F.text('Text', 60), href: F.link('Opens') }, { itemLabel: 'label', ...extra });
const SETTINGS = {
  contact: F.group('Contact and company', {
    email: F.text('Support email', 120), whatsapp: F.text('WhatsApp number, with +', 30), phone: F.text('Phone, with +', 30), companyName: F.text('Company legal name', 120), address: F.area('Registered address', 300),
    hosting: F.text('Country where the data is stored', 80), providers: F.text('Service providers named in the privacy policy', 300), keepDays: F.text('Days an ended trial is kept', 10),
    instagram: F.link('Instagram page'), facebook: F.link('Facebook page'), linkedin: F.link('LinkedIn page'),
    owner: F.text('NClean is a product of', 60), ownerUrl: F.link('Its website'),
    customerApp: F.link('Customer app download'), riderApp: F.link('Rider app download'), storePanel: F.link('Store sign-in (stores.ncleanpos.com)'),
  }),
  seo: F.group('Google', { image: F.image('Picture when a link is shared (1200 × 630)'), google: F.text('Google Search Console code', 120), bing: F.text('Bing Webmaster code', 120) }),
};
const SITE = {
  name: F.text('Name', 60), topNote: F.text('Line at the top', 100), switchLabel: F.text('Link to the other site', 60), switchHref: F.link('It opens'),
  productsLabel: F.text('Products menu', 40), products: F.list('Products', { name: F.text('Name', 60), text: F.text('Text', 120), href: F.link('Opens'), flag: F.bool('Show the UAE flag') }, { itemLabel: 'name', maxItems: 6 }),
  menu: links('Menu', { maxItems: 8 }), loginLabel: F.text('Log in', 40), loginHref: F.link('Log in opens'), trialLabel: F.text('Green button', 40), trialHref: F.link('Green button opens'),
  footerText: F.area('Text in the footer', 300), columns: F.list('Footer columns', { title: F.text('Title', 60), links: links('Links', { maxItems: 12 }) }, { itemLabel: 'title', maxItems: 5 }), companyTitle: F.text('Title of the company column (its links come from Contact and company)', 60), productOf: F.text('Text before the company name', 60), legal: links('Links in the last line', { maxItems: 6 }),
};
const SITES = { global: { label: 'NClean Global (English)', lang: 'en', hreflang: 'en', dir: 'ltr', home: '/' }, uae: { label: 'NClean UAE (English)', lang: 'en', hreflang: 'en-AE', dir: 'ltr', home: '/uae' }, 'uae-ar': { label: 'NClean UAE (Arabic)', lang: 'ar', hreflang: 'ar-AE', dir: 'rtl', home: '/uae/ar' } };
Object.entries(SITES).forEach(([key, s]) => { SETTINGS[key] = F.group(`Menu and footer: ${s.label}`, SITE); });

const problem = (message) => Object.assign(new Error(message), { statusCode: 422 });

// javascript:, data: and the like never reach a page
const okLink = (v) => /^(https?:\/\/[^\s]+|mailto:[^\s]+|tel:[+\d\s()-]+|\/(?!\/)[^\s\\]*|#[\w-]*)$/i.test(v);
const okImage = (v) => /^(https:\/\/[^\s"'<>\\]+|\/(uploads|images)\/[\w./-]+)$/i.test(v) && !v.includes('..');

/** Only the known fields, each of its own type and length. Unknown ones are left out; a wrong one is refused by name. */
const cleanField = (f, value, where) => {
  if (f.type === 'group') return clean(f.fields, value, where);
  if (f.type === 'list') {
    if (value == null) return [];
    if (!Array.isArray(value)) throw problem(`${where}: must be a list`);
    if (value.length > f.maxItems) throw problem(`${where}: at most ${f.maxItems}`);
    if (!f.fields) return value.map((v, i) => cleanField({ type: 'text', max: f.max }, v, `${where} ${i + 1}`)).filter(Boolean);
    return value.map((v, i) => clean(f.fields, v, `${where} ${i + 1}`));
  }
  if (f.type === 'bool') return value === true;
  if (f.type === 'number') {
    const n = Number(value);
    if (value === '' || value == null || !Number.isFinite(n)) return f.min;
    return Math.min(f.max, Math.max(f.min, Math.round(n)));
  }
  if (value != null && typeof value !== 'string') throw problem(`${where}: must be text`);
  let text = String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f]/g, ' ').trim();
  if (f.type !== 'rich' && f.type !== 'textarea') text = text.replace(/\n+/g, ' ');
  if (f.type === 'select') return Object.hasOwn(f.options, text) ? text : Object.keys(f.options)[0];
  if (text.length > f.max) throw problem(`${where}: at most ${f.max} letters`);
  if (text && f.type === 'link' && !okLink(text)) throw problem(`${where}: must start with / or # or https://`);
  if (text && f.type === 'image' && !okImage(text)) throw problem(`${where}: choose a picture, or give an address that starts with https://`);
  return text;
};
const clean = (fields, value, where) => {
  const v = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, cleanField(f, v[k], where ? `${where} › ${f.label}` : f.label)]));
};

const cleanBlocks = (blocks) => {
  if (!Array.isArray(blocks)) throw problem('The page has no blocks');
  if (blocks.length > 40) throw problem('At most 40 blocks on a page');
  return blocks.map((b, i) => {
    const def = Object.hasOwn(BLOCKS, b?.type) ? BLOCKS[b.type] : null;
    if (!def) throw problem(`Block ${i + 1}: unknown type`);
    const out = { type: b.type, ...clean({ ...COMMON, ...def.fields }, b, `Block ${i + 1}`) };
    out.anchor = out.anchor.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    return out;
  });
};
const cleanDoc = (kind, doc) => {
  const out = clean(kind === 'post' ? POST : PAGE, doc, '');
  if (!out.title) throw problem('Give the page a name');
  return { ...out, blocks: cleanBlocks(doc?.blocks ?? []) };
};
const cleanSettings = (data) => clean(SETTINGS, data, '');

module.exports = { BLOCKS, COMMON, PAGE, POST, SETTINGS, SITES, cleanDoc, cleanSettings };
