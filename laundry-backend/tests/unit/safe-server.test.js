/** One bad request must never stop the server, show its inside, or allow endless password tries. */
const request = require('supertest');
require('../../src/utils/async-routes');
const express = require('express');
const { errorHandler } = require('../../src/middlewares/error.middleware');
const { passwordLimiters } = require('../../src/middlewares/rate-limit.middleware');
const { paging } = require('../../src/utils/helpers');

const app = express();
app.use(express.json());
app.get('/async', async () => { throw new TypeError('relation "users" is broken'); });
app.get('/sync', () => { throw new Error('secret table name'); });
app.get('/bad-id', async () => { throw Object.assign(new Error('invalid input syntax for type uuid: "abc"'), { original: { code: '22P02' } }); });
app.get('/twice', async () => { throw Object.assign(new Error('duplicate key value'), { original: { code: '23505' } }); });
app.get('/ours', async () => { throw Object.assign(new Error('This order is already paid'), { statusCode: 409 }); });
app.post('/login', passwordLimiters, (req, res) => res.status(401).json({ success: false }));
app.use(errorHandler);

beforeAll(() => jest.spyOn(console, 'error').mockImplementation(() => {}));
afterAll(() => jest.restoreAllMocks());

test.each(['/async', '/sync'])('an unexpected error in %s is answered, without its details', async (path) => {
  const res = await request(app).get(path);
  expect(res.status).toBe(500);
  expect(res.body).toEqual({ success: false, message: 'Something went wrong. Please try again.' });
});

test('wrong values are the visitor\'s mistake, and our own messages are kept', async () => {
  expect((await request(app).get('/bad-id')).status).toBe(422);
  expect((await request(app).get('/twice')).status).toBe(409);
  const ours = await request(app).get('/ours');
  expect([ours.status, ours.body.message]).toEqual([409, 'This order is already paid']);
  expect((await request(app).post('/login').set('Content-Type', 'application/json').send('{bad')).status).toBe(400);
});

test('ten password tries for an account, then a wait; another account still works', async () => {
  const before = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production'; // limits are off in tests
  try {
    const login = (email) => request(app).post('/login').send({ email, password: 'x' });
    for (let i = 0; i < 10; i += 1) expect((await login('owner@shop.com')).status).toBe(401);
    expect((await login(' OWNER@shop.com')).status).toBe(429);
    expect((await login('other@shop.com')).status).toBe(401);
  } finally { process.env.NODE_ENV = before; }
});

test('pages and limits are always usable numbers', () => {
  expect(paging({})).toEqual({ page: 1, limit: 20, offset: 0 });
  expect(paging({ page: '3', limit: '50' })).toEqual({ page: 3, limit: 50, offset: 100 });
  expect(paging({ page: 'abc', limit: '-5' })).toEqual({ page: 1, limit: 1, offset: 0 });
  expect(paging({ page: '0', limit: '99999999999' }, 10)).toEqual({ page: 1, limit: 1000, offset: 0 });
});
