// Keep checkout checks running when the viewer closes or the MV3 worker sleeps.
(() => {
  const key = 'sidepdf-checkout-poll';
  const interval = 30_000;
  const pollWindow = 10 * 60_000;
  const catchUpWindow = 2 * 60_000;
  const returnWindow = 24 * 60 * 60_000;
  let pendingChanges = Promise.resolve();
  let inFlight;

  // Serialize changes to the IndexedDB record and its matching browser alarm.
  // Supabase requests run outside this queue so sign-out can cancel immediately.
  function change(operation) {
    const result = pendingChanges.then(operation);
    pendingChanges = result.catch(() => {});
    return result;
  }

  async function discard() {
    await videoNotebooks.remove(key);
    await chrome.alarms.clear(key);
  }

  async function arm() {
    if (!await chrome.alarms.get(key)) {
      await chrome.alarms.create(key, {periodInMinutes: interval / 60_000});
    }
  }

  function start(userId) {
    return change(async () => {
      if (!userId || await sidePDFAccount.currentUserId() !== userId) throw Error('Account changed. Reopen pricing from SidePDF.');
      const now = Date.now();
      await videoNotebooks.change(key, () => ({
        id: key, cycle: crypto.randomUUID(), userId,
        pollUntil: now + pollWindow, returnUntil: now + returnWindow,
      }));
      await arm();
    });
  }

  function complete(userId, {confirmed = false, previouslyPro = false} = {}) {
    return change(async () => {
      const record = await videoNotebooks.get(key);
      const sameCheckout = record?.userId === userId;
      if (confirmed) {
        // Remember the first verified access for the account. Only a recent
        // checkout can queue the welcome, and later checks preserve it.
        await videoNotebooks.proWelcome(userId, !previouslyPro && sameCheckout && Date.now() < record.returnUntil);
      }
      if (sameCheckout) await discard();
    });
  }

  async function sync(record) {
    try {
      const state = await sidePDFAccount.syncPro(record.userId);
      if (state.signedIn && state.user?.id === record.userId && !state.pro) return;
    } catch (error) {
      if (error.code !== 'ACCOUNT_CHANGED') throw error;
    }
    await change(async () => {
      if ((await videoNotebooks.get(key))?.cycle === record.cycle) await discard();
    });
  }

  function check(onReturn) {
    return change(async () => {
      let record = await videoNotebooks.get(key);
      if (!record) return;
      const now = Date.now();
      const windowEnded = now > record.pollUntil;
      if (now >= record.returnUntil || (record.catchingUp && windowEnded)) {
        await discard();
        return;
      }
      if (windowEnded) {
        if (!onReturn) {
          await chrome.alarms.clear(key);
          return;
        }
        // The user may return from a long checkout before its webhook arrives.
        record = {...record, catchingUp:true, pollUntil:Math.min(record.returnUntil, now + catchUpWindow)};
        await videoNotebooks.change(key, () => record);
        await arm();
      }
      if (inFlight?.cycle === record.cycle) return inFlight;
      if (onReturn) {
        if (now - (record.lastReturn || 0) < interval) return;
        await videoNotebooks.change(key, () => ({...record, lastReturn: now}));
      }
      const promise = sync(record).finally(() => {
        if (inFlight?.cycle === record.cycle) inFlight = null;
      });
      // Wrap the promise so the queue can release before the fetch finishes.
      inFlight = {cycle: record.cycle, promise};
      return inFlight;
    }).then(result => result?.promise);
  }

  globalThis.sidePDFPurchasePolling = {start, complete, checkNow: () => check(true)};
  chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm.name === key) void check(false).catch(() => {});
  });
  // Chrome may clear alarms on browser restart. Preserve the original deadline.
  void change(async () => {
    const record = await videoNotebooks.get(key);
    if (record && (Date.now() >= record.returnUntil || (record.catchingUp && Date.now() > record.pollUntil))) await discard();
    else if (record && Date.now() <= record.pollUntil) await arm();
    else await chrome.alarms.clear(key);
  }).catch(() => {});
})();
