/** Emails of our website through SMTP2GO; nothing is really sent */
const mail = require('../../src/services/website-mail.service');

const before = { ...process.env }; const realFetch = global.fetch;
const answer = (status, data) => { global.fetch = jest.fn(async () => ({ ok: status < 400, status, json: async () => ({ data }) })); };
beforeEach(() => { process.env.SMTP2GO_API_KEY = 'test-key'; process.env.SMTP_FROM = 'NClean <no-reply@ncleanpos.com>'; });
afterAll(() => { process.env = before; global.fetch = realFetch; });

const code = { to: 'a@b.test', code: '123456', purpose: 'signup', language: 'ar' };

test('the code goes to SMTP2GO with our key and sender', async () => {
  answer(200, { succeeded: 1, failed: 0 });
  await mail.sendCode(code);
  const [url, { headers, body }] = global.fetch.mock.calls[0]; const sent = JSON.parse(body);
  expect(url).toBe('https://api.smtp2go.com/v3/email/send'); expect(headers['X-Smtp2go-Api-Key']).toBe('test-key');
  expect(sent).toMatchObject({ sender: 'NClean <no-reply@ncleanpos.com>', to: ['a@b.test'] });
  expect(sent.text_body).toContain('123456'); expect(sent.html_body).toContain('dir="rtl"');
});

test('a refused email is told to whoever waits, without the reason', async () => {
  for (const [status, data] of [[400, { error: 'sender not verified' }], [200, { succeeded: 0, failed: 1, failures: ['x'] }]]) {
    answer(status, data); await expect(mail.sendCode(code)).rejects.toMatchObject({ statusCode: 502, message: expect.not.stringContaining('verified') });
  }
});

test('a key without a real sender is not ready', () => {
  expect(mail.configured()).toBe(true);
  process.env.SMTP_FROM = 'no-reply@example.com'; expect(mail.configured()).toBe(false);
  process.env.SMTP_FROM = ''; expect(mail.configured()).toBe(false);
});
