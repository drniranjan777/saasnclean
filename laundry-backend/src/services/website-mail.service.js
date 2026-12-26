const env = require('../config/env');
const logger = require('../utils/logger');
const { emailSent } = require('./usage.service');

/**
 * Emails of our website: through SMTP2GO's API when SMTP2GO_API_KEY is in .env, else through SMTP_*.
 * Unlike the store's emails, a failure is told to whoever is waiting.
 */
const SMTP2GO = 'https://api.smtp2go.com/v3/email/send';
const apiKey = () => (process.env.SMTP2GO_API_KEY || '').trim();
/** SMTP2GO only sends from an address it has verified, so there is nothing to guess */
const sender = () => { const from = (process.env.SMTP_FROM || '').trim(); return /@/.test(from) && !/@example\./i.test(from) ? from : ''; };
const configured = () => {
  if (apiKey()) return !!sender();
  const user = process.env.SMTP_USER || '';
  return !!(process.env.SMTP_HOST && user && process.env.SMTP_PASS && !/^your[_-]/i.test(user));
};
let transport = null;
const sendByApi = async ({ to, subject, text, html }) => {
  const res = await fetch(SMTP2GO, {
    method: 'POST', signal: AbortSignal.timeout(15000), headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Smtp2go-Api-Key': apiKey() },
    body: JSON.stringify({ sender: sender(), to: [to], subject, text_body: text, ...(html && { html_body: html }) }),
  });
  const { data = {} } = await res.json().catch(() => ({}));
  if (res.ok && data.succeeded > 0) return;
  throw new Error(`SMTP2GO ${res.status}: ${data.error || JSON.stringify(data.failures || 'no answer')}`.slice(0, 300));
};
const send = async (message) => {
  if (apiKey()) return sendByApi(message);
  const port = Number(process.env.SMTP_PORT) || 587;
  transport = transport || require('nodemailer').createTransport({
    host: process.env.SMTP_HOST, port, secure: port === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
  });
  return transport.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, ...message });
};

const TEXT = {
  en: { dir: 'ltr', signup: 'Your NClean code', reset: 'Change your NClean password', demo: 'Your NClean demo code', demoLine: 'Enter this code on our website to open the NClean demo.', signupLine: 'Enter this code to verify your email and start your 7-day trial.', resetLine: 'Enter this code to choose a new password.', end: 'The code works for 15 minutes. If you did not ask for it, you can ignore this email.' },
  ar: { dir: 'rtl', signup: 'رمز NClean الخاص بك', reset: 'تغيير كلمة مرور NClean', demo: 'رمز عرض NClean', demoLine: 'أدخل هذا الرمز في موقعنا لفتح عرض NClean.', signupLine: 'أدخل هذا الرمز لتأكيد بريدك وبدء تجربة 7 أيام.', resetLine: 'أدخل هذا الرمز لاختيار كلمة مرور جديدة.', end: 'الرمز صالح لمدة 15 دقيقة. إذا لم تطلبه فتجاهل هذه الرسالة.' },
};

/** The 6-digit code. Without email set up, a development server writes it in its log; a live one says it can't. */
const sendCode = async ({ to, code, purpose, language }) => {
  const t = TEXT[language] || TEXT.en;
  if (!configured()) {
    if (env.NODE_ENV === 'production') throw Object.assign(new Error('We can’t send emails right now. Please try again later.'), { statusCode: 503 });
    if (env.NODE_ENV !== 'test') console.log(`[website] ${purpose} code for ${to}: ${code}  (email is not set in .env, so no email was sent)`);
    return;
  }
  const line = t[`${purpose}Line`];
  try {
    await send({
      to, subject: `${t[purpose]}: ${code}`, text: `${line}\n\n${code}\n\n${t.end}`,
      html: `<div dir="${t.dir}" style="font-family:'Segoe UI',Tahoma,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;color:#0d2a52;font-size:16px;line-height:1.55"><p style="margin:0 0 24px;font-size:20px;font-weight:600;color:#072c5a">NClean</p><p style="margin:0 0 20px">${line}</p><p dir="ltr" style="margin:0 0 20px;padding:18px;border-radius:12px;background:#e8f4fb;text-align:center;font-size:32px;font-weight:600;letter-spacing:.3em;color:#072c5a">${code}</p><p style="margin:0;font-size:14px;color:#48617f">${t.end}</p></div>`,
    });
    emailSent('sent');
  } catch (error) {
    emailSent('failed');
    logger.error(`Website email failed: ${error.message}`);
    throw Object.assign(new Error('The email could not be sent. Please check the address and try again.'), { statusCode: 502 });
  }
};

const LINK = {
  en: { dir: 'ltr', subject: 'Choose a new password', of: (s) => `for the store panel and owner app of ${s}`, any: 'for your store panel and owner app', line: (w) => `You asked to choose a new password ${w}.`, button: 'Choose a new password', copy: 'If the button does not work, open this link:', end: (m) => `The link works once, for ${m} minutes. If you did not ask for it, you can ignore this email: your password stays as it is.` },
  ar: { dir: 'rtl', subject: 'اختر كلمة مرور جديدة', of: (s) => `للوحة المتجر وتطبيق المالك الخاصين بـ ${s}`, any: 'للوحة المتجر وتطبيق المالك', line: (w) => `لقد طلبت اختيار كلمة مرور جديدة ${w}.`, button: 'اختيار كلمة مرور جديدة', copy: 'إذا لم يعمل الزر، فافتح هذا الرابط:', end: (m) => `يعمل الرابط مرة واحدة ولمدة ${m} دقيقة. إذا لم تطلبه فتجاهل هذه الرسالة، وستبقى كلمة مرورك كما هي.` },
};
const escape = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The link to choose a new password for a store (panel-password.service.js) */
const sendPasswordLink = async ({ to, link, store, minutes, language }) => {
  const t = LINK[language] || LINK.en;
  if (!configured()) {
    if (env.NODE_ENV === 'production') throw Object.assign(new Error('We can’t send emails right now. Please try again later.'), { statusCode: 503 });
    if (env.NODE_ENV !== 'test') console.log(`[panel] password link for ${to}: ${link}  (email is not set in .env, so no email was sent)`);
    return;
  }
  const line = t.line(store ? t.of(store) : t.any); const end = t.end(minutes);
  try {
    await send({
      to, subject: store ? `${t.subject} - ${store}` : t.subject, text: `${line}\n\n${link}\n\n${end}`,
      html: `<div dir="${t.dir}" style="font-family:'Segoe UI',Tahoma,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;color:#0d2a52;font-size:16px;line-height:1.55"><p style="margin:0 0 24px;font-size:20px;font-weight:600;color:#072c5a">NClean</p><p style="margin:0 0 24px">${escape(line)}</p><p style="margin:0 0 24px"><a href="${escape(link)}" style="display:inline-block;padding:14px 26px;border-radius:12px;background:#00857a;color:#ffffff;font-weight:600;text-decoration:none">${t.button}</a></p><p style="margin:0 0 6px;font-size:14px;color:#48617f">${t.copy}</p><p dir="ltr" style="margin:0 0 20px;font-size:12px;word-break:break-all"><a href="${escape(link)}" style="color:#0b6fb8">${escape(link)}</a></p><p style="margin:0;font-size:14px;color:#48617f">${end}</p></div>`,
    });
    emailSent('sent');
  } catch (error) {
    emailSent('failed');
    logger.error(`Password link email failed: ${error.message}`);
    throw Object.assign(new Error('The email could not be sent. Please try again.'), { statusCode: 502 });
  }
};

/** A line to our own support address; nobody waits for it */
const tellUs = async (to, subject, text) => {
  if (!to || !configured()) return;
  try { await send({ to, subject, text }); } catch (error) { logger.error(`Website notice failed: ${error.message}`); }
};

module.exports = { configured, send, sendCode, sendPasswordLink, tellUs };
