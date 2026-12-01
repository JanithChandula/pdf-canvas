const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {randomUUID} = require('node:crypto');
const vm = require('node:vm');

const source = readFileSync(join(__dirname, '../video/purchase-polling.js'), 'utf8');
const settle = () => new Promise(setImmediate);
const alice = {signedIn:true, user:{id:'alice'}, pro:false};

function browser() {
  const records = new Map(), alarms = new Map(), calls = [];
  let clock = 1_800_000_000_000;
  let alarmListener, worker, userId = 'alice', sync = async () => alice;
  function launch() {
    worker = vm.createContext({
      Date:{now:() => clock}, crypto:{randomUUID},
      videoNotebooks:{
        get:async id => records.get(id),
        change:async (id, update) => records.set(id, update(records.get(id))),
        remove:async id => records.delete(id),
        async proWelcome(id, pending) {
          const key = 'welcome:' + id;
          if (!records.has(key)) records.set(key, pending);
        },
      },
      chrome:{alarms:{
        onAlarm:{addListener:callback => { alarmListener = callback; }},
        get:async id => alarms.get(id),
        create:async (id, schedule) => alarms.set(id, schedule),
        clear:async id => alarms.delete(id),
      }},
      sidePDFAccount:{
        currentUserId:async () => userId,
        async syncPro(expectedId) { calls.push(expectedId); return sync(expectedId); },
      },
    });
    vm.runInContext(source, worker);
    return worker.sidePDFPurchasePolling;
  }
  const polling = launch();
  return {
    records, alarms, calls, polling, launch,
    syncWith(callback) { sync = callback; },
    signInAs(id) { userId = id; },
    advance(ms) { clock += ms; },
    async tick() {
      for (const name of alarms.keys()) alarmListener({name});
      await settle();
    },
  };
}

test('only pending checkouts poll, and a confirmed purchase stops future checks', async () => {
  const b = browser();
  await b.polling.checkNow();
  assert.equal(b.calls.length, 0);
  await b.polling.start('alice');
  assert.equal(b.alarms.size, 1);
  assert.equal([...b.alarms.values()][0].periodInMinutes, 0.5);
  await b.tick();
  b.advance(30_000);
  await b.tick();
  assert.deepEqual(b.calls, ['alice','alice']);
  b.syncWith(async () => ({...alice, pro:true}));
  b.advance(30_000);
  await b.tick();
  await b.polling.checkNow();
  assert.equal(b.calls.length, 3);
  assert.equal(b.alarms.size, 0);
  assert.equal(b.records.size, 0);
});

test('a first paid checkout queues a durable, account-specific welcome', async () => {
  const b = browser();
  await b.polling.start('alice');
  assert.equal(b.records.has('welcome:alice'), false);
  await b.polling.complete('alice', {confirmed:true});
  assert.equal(b.records.get('welcome:alice'), true);
  assert.equal(b.alarms.size, 0);
  await b.launch().complete('alice', {confirmed:true, previouslyPro:true});
  assert.equal(b.records.get('welcome:alice'), true);
  assert.equal(b.records.has('welcome:bob'), false);
});

test('restored Pro access, renewals and incomplete checkout never queue a welcome', async () => {
  const b = browser();
  await b.polling.complete('alice', {confirmed:true});
  assert.equal(b.records.get('welcome:alice'), false);
  await b.polling.start('alice');
  await b.polling.complete('alice', {confirmed:true});
  assert.equal(b.records.get('welcome:alice'), false);
  b.signInAs('bob');
  await b.polling.start('bob');
  await b.polling.complete('bob');
  assert.equal(b.records.has('welcome:bob'), false);
  await b.polling.start('bob');
  await b.polling.complete('bob', {confirmed:true, previouslyPro:true});
  assert.equal(b.records.get('welcome:bob'), false);
});

test('returns and alarms share concurrent checks; positive auth callback can clear the poll during sync', async () => {
  const b = browser();
  await b.polling.start('alice');
  let release;
  b.syncWith(async () => {
    await new Promise(resolve => { release = resolve; });
    await b.polling.complete('alice');
    return {...alice, pro:true};
  });
  const first = b.polling.checkNow();
  await b.tick();
  const second = b.polling.checkNow();
  await settle();
  assert.equal(b.calls.length, 1);
  release();
  await Promise.all([first, second]);
  assert.equal(b.alarms.size, 0);
});

test('worker restart preserves the deadline; one late return can still catch a delayed webhook', async () => {
  const b = browser();
  await b.polling.start('alice');
  b.advance(9 * 60_000);
  b.alarms.clear();
  const restarted = b.launch();
  await settle();
  assert.equal(b.alarms.size, 1);
  b.advance(60_001);
  await b.tick();
  assert.equal(b.alarms.size, 0);
  assert.equal(b.calls.length, 0);
  await restarted.checkNow();
  await restarted.checkNow();
  assert.deepEqual(b.calls, ['alice']);
  assert.equal(b.alarms.size, 1);
  b.advance(30_000);
  b.syncWith(async () => ({...alice, pro:true}));
  await b.tick();
  assert.deepEqual(b.calls, ['alice','alice']);
  assert.equal(b.records.size, 0);
});

test('late-return polling stops after two minutes and cannot be restarted by tab focus', async () => {
  const b = browser();
  await b.polling.start('alice');
  b.advance(11 * 60_000);
  await b.polling.checkNow();
  b.advance(2 * 60_000 + 1);
  await b.tick();
  await b.polling.checkNow();
  assert.equal(b.calls.length, 1);
  assert.equal(b.alarms.size, 0);
  assert.equal(b.records.size, 0);
});

test('a sign-out before checkout returns prevents an old pricing tab from starting a poll', async () => {
  const b = browser();
  b.signInAs(null);
  await assert.rejects(b.polling.start('alice'), /Account changed/);
  b.signInAs('bob');
  await assert.rejects(b.polling.start('alice'), /Account changed/);
  assert.equal(b.alarms.size, 0);
  assert.equal(b.records.size, 0);
});

test('a replacement checkout survives a stale request finishing for an old account', async () => {
  const b = browser();
  let release;
  b.syncWith(() => new Promise(resolve => { release = resolve; }));
  await b.polling.start('alice');
  const original = b.polling.checkNow();
  await settle();
  b.signInAs('bob');
  await b.polling.start('bob');
  release({...alice, pro:true});
  await original;
  await b.polling.complete('alice');
  assert.equal(b.alarms.size, 1);
  b.syncWith(async () => ({signedIn:false,pro:false}));
  await b.polling.checkNow();
  assert.deepEqual(b.calls, ['alice','bob']);
  assert.equal(b.alarms.size, 0);
});

test('a worker restarted after an interrupted account switch discards the stale checkout', async () => {
  const b = browser();
  await b.polling.start('alice');
  b.signInAs('bob');
  b.syncWith(async () => { throw Object.assign(Error('Account changed.'), {code:'ACCOUNT_CHANGED'}); });
  const restarted = b.launch();
  await restarted.checkNow();
  assert.equal(b.alarms.size, 0);
  assert.equal(b.records.size, 0);
});

test('temporary service failures retry on the next alarm and repeated focus events are throttled', async () => {
  const b = browser();
  await b.polling.start('alice');
  b.syncWith(async () => { throw Error('Offline'); });
  await b.tick();
  assert.equal(b.alarms.size, 1);
  b.syncWith(async () => alice);
  await b.polling.checkNow();
  await b.polling.checkNow();
  assert.equal(b.calls.length, 2);
  b.advance(30_000);
  await b.tick();
  assert.equal(b.calls.length, 3);
  await b.polling.complete('alice');
  await b.tick();
  assert.equal(b.calls.length, 3);
});

test('abandoned purchases expire fully after a day', async () => {
  const b = browser();
  await b.polling.start('alice');
  b.advance(24 * 60 * 60_000);
  await b.polling.checkNow();
  assert.equal(b.calls.length, 0);
  assert.equal(b.alarms.size, 0);
  assert.equal(b.records.size, 0);
});
