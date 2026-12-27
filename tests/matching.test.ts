import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { Timestamp } from 'firebase-admin/firestore';
import { closeFirebase, initFirebase } from '../src/config/firebase.js';
import { parseEnv } from '../src/config/env.js';
import { resetDecisions, submitDecision } from '../src/modules/decisions/decision.service.js';
import { generatePairId } from '../src/shared/utils.js';
import { parseQuery } from '../src/middleware/validation.middleware.js';
import { z } from 'zod';

const { db } = initFirebase(parseEnv({ FIREBASE_PROJECT_ID: 'demo-pairly', NODE_ENV: 'test' }));
after(closeFirebase);

// Use real document paths but replace transaction I/O. No cloud writes or credentials.
function setup(t: import('node:test').TestContext) {
  const docs = new Map<string, any>();
  for (const uid of ['a', 'b']) {
    docs.set('users/' + uid, { eligible: true, profileComplete: true, dob: '1995-05-03' });
    docs.set('profiles/' + uid, { firstName: uid, active: true, city: 'Kochi', imageId: null });
  }
  t.mock.method(db, 'runTransaction', (run) => run({
    get: (collection: {path: string}) => {
      const found = [...docs.keys()].filter(path => path.startsWith(collection.path + '/'));
      const rows = found.map(path => ({ id: path.split('/').at(-1), ref: { path } }));
      return { docs: rows, size: rows.length, empty: !rows.length };
    },
    delete: (ref: {path: string}) => docs.delete(ref.path),
    getAll: (...refs: {path: string}[]) => refs.map(ref => ({ data: () => docs.get(ref.path) })),
    set: (ref: {path: string}, data: Record<string, unknown>) => {
      if (data.matchedAt) data.matchedAt = Timestamp.now();
      docs.set(ref.path, data);
    },
  }));
  return docs;
}

test('only mutual accepts create one match, repeated taps return the same ID', async t => {
  const docs = setup(t);
  assert.equal((await submitDecision('a', 'b', 'accept')).matched, false);
  assert.equal((await submitDecision('b', 'a', 'accept')).matched, true);
  const id = generatePairId('a', 'b');
  const original = docs.get('matches/' + id);
  assert.deepEqual(original.participantIds, ['a', 'b']);
  assert.equal((await submitDecision('a', 'b', 'accept')).matchId, id);
  assert.equal(docs.get('matches/' + id), original);
  assert.equal([...docs.keys()].filter(key => key.startsWith('matches/')).length, 1);
});

test('declines are final and never result in a match', async t => {
  const docs = setup(t);
  await submitDecision('b', 'a', 'decline');
  assert.equal((await submitDecision('a', 'b', 'accept')).matched, false);
  await assert.rejects(submitDecision('b', 'a', 'accept'), { code: 'DECISION_CONFLICT' });
  assert.equal(docs.has('matches/' + generatePairId('a', 'b')), false);
});

test('self decisions and underage targets are rejected before writing', async t => {
  const docs = setup(t);
  docs.get('users/b').dob = '2020-01-01';
  await assert.rejects(submitDecision('a', 'a', 'accept'));
  await assert.rejects(submitDecision('a', 'b', 'accept'));
  assert.equal(docs.size, 4);
});

test('query parsing rejects repeated and unknown parameters', () => {
  const schema = z.strictObject({ limit: z.coerce.number() });
  assert.deepEqual(parseQuery(schema, { limit: '2' }), { limit: 2 });
  assert.throws(() => parseQuery(schema, { limit: ['2'] }));
  assert.throws(() => parseQuery(schema, { limit: '2', extra: 'x' }));
});

test('reset clears skips and matches, keeps incoming choices and permits a fresh match', async t => {
  const docs = setup(t);
  docs.set('users/c', docs.get('users/b'));
  docs.set('profiles/c', docs.get('profiles/b'));
  await submitDecision('a', 'b', 'accept');
  await submitDecision('b', 'a', 'accept');
  await submitDecision('a', 'c', 'decline');
  await submitDecision('b', 'c', 'accept');
  await submitDecision('c', 'b', 'accept');
  assert.deepEqual(await resetDecisions('a'), { cleared: 2 });
  assert.equal(docs.has('matches/' + generatePairId('a', 'b')), false);
  assert.equal(docs.has('matches/' + generatePairId('b', 'c')), true);
  assert.equal(docs.has('users/a/decisions/c'), false);
  assert.equal(docs.get('users/b/decisions/a').decision, 'accept');
  assert.deepEqual(await resetDecisions('a'), { cleared: 0 });
  assert.equal((await submitDecision('a', 'c', 'accept')).matched, false);
  assert.equal((await submitDecision('a', 'b', 'accept')).matched, true);
});
