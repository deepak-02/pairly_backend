import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { Timestamp } from 'firebase-admin/firestore';
import { createApp } from '../src/app.js';
import { getEnv } from '../src/config/env.js';
import { closeFirebase, initFirebase } from '../src/config/firebase.js';

test('GET /matches authenticates, filters by UID and returns a direct array', async t => {
  Object.assign(process.env, {
    NODE_ENV: 'test', FIREBASE_PROJECT_ID: 'demo-pairly', GOOGLE_APPLICATION_CREDENTIALS: '',
    LOG_LEVEL: 'silent', ENABLE_SWAGGER: 'false',
  });
  const env = getEnv();
  const { db, auth } = initFirebase(env);
  const server = createApp(env).listen(0, '127.0.0.1');
  t.after(async () => {
    server.close();
    await closeFirebase();
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const url = 'http://127.0.0.1:' + address.port + '/matches';
  const headers = { Authorization: 'Bearer valid-test-token' };
  t.mock.method(auth, 'verifyIdToken', async (token: string) => {
    if (token !== 'valid-test-token') throw new Error('Invalid token');
    return { uid: 'a' };
  });
  t.mock.method(db, 'getAll', async () => [
    { exists: true, data: () => ({ eligible: true, profileComplete: true, dob: '1990-05-06' }) },
    { exists: true, data: () => ({ active: true }) },
  ]);
  const resetUrl = new URL('/decisions/reset', url);
  assert.equal((await fetch(resetUrl, { method: 'POST' })).status, 401);
  const docs: object[] = [];
  const query = {
    doc: (id: string) => ({ id }),
    where(field: string, op: string, uid: string) {
      assert.deepEqual([field, op, uid], ['participantIds', 'array-contains', 'a']);
      return this;
    },
    orderBy() { return this; },
    get: async () => ({ docs }),
  };
  t.mock.method(db, 'collection', () => query);
  for (const body of [{ confirm: false }, { confirm: true, uid: 'b' }]) {
    const response = await fetch(resetUrl, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, 400);
  }
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(url, { headers: { Authorization: 'Bearer invalid-test-token' } })).status, 401);
  assert.deepEqual(await (await fetch(url, { headers })).json(), []);
  docs.push({
    id: 'ab',
    data: () => ({
      participantIds: ['a','b'], matchedAt: Timestamp.now(),
      participants: { b: { firstName: 'Riya', age: 28, city: 'Kochi', imageId: null, email: 'private' } },
    }),
  });
  const matches = await (await fetch(url, { headers })).json();
  assert.equal(matches.length, 1);
  assert.equal(matches[0].firstName, 'Riya');
  assert.equal('email' in matches[0], false);
  t.mock.method(query, 'get', async () => { throw new Error('database unavailable'); });
  const error = await fetch(url, { headers });
  assert.ok(error.status >= 500);
  assert.ok((await error.json()).error.message);
});
