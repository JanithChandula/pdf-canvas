// Supabase Google OAuth with PKCE. Tokens and the account's last access check
// stay in extension-origin IndexedDB. Video pages only receive feature flags.
(() => {
  const config = globalThis.SIDEPDF_AUTH_CONFIG;
  const SESSION = 'sidepdf-auth-session';
  const DAY = 24 * 60 * 60 * 1000;
  const signedOut = () => ({signedIn:false, user:null, pro:false, plan:null, validUntil:null});
  const bytesToUrl = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  let generation = 0, signingIn = false, refreshing, checking;

  async function request(path, body, token, method = 'POST') {
    const response = await fetch(config.url + path, {
      method,
      headers: {apikey:config.publishableKey, ...(body && {'Content-Type':'application/json'}), ...(token && {Authorization:'Bearer ' + token})},
      ...(body && {body:JSON.stringify(body)}),
      signal:AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      const error = Error(response.status === 401 ? 'Your session expired. Please sign in again.' : 'Could not connect to SidePDF. Please try again.');
      error.status = response.status;
      throw error;
    }
    return response.status === 204 ? null : response.json();
  }

  async function saveSession(token, epoch, previous) {
    if (!token.access_token || !token.refresh_token || !Number.isFinite(token.expires_in)) throw Error('Invalid sign-in response.');
    const user = previous && token.user?.id ? token.user : await request('/auth/v1/user', null, token.access_token, 'GET');
    if (!user?.id || (previous && previous.user.id !== user.id)) throw Error('Could not verify your account.');
    return videoNotebooks.change(SESSION, saved => {
      if (generation !== epoch || (previous && previous.refreshToken !== saved?.refreshToken)) throw Error('Account changed.');
      return {
        id:SESSION, user:{id:user.id, email:user.email || '', name:user.user_metadata?.full_name || ''},
        accessToken:token.access_token, refreshToken:token.refresh_token, expiresAt:Date.now() + token.expires_in * 1000,
        ...(saved?.user?.id === user.id && {access:saved.access, nextCheckAt:saved.nextCheckAt}),
      };
    });
  }

  async function refreshSession(saved, epoch) {
    try {
      const token = await request('/auth/v1/token?grant_type=refresh_token', {refresh_token:saved.refreshToken});
      return await saveSession(token, epoch, saved);
    } catch (error) {
      if ([400,401].includes(error.status)) {
        await videoNotebooks.change(SESSION, current => {
          if (generation !== epoch || current?.refreshToken !== saved.refreshToken) throw Error('Account changed.');
          return {id:SESSION};
        });
        await globalThis.sidePDFPurchasePolling?.complete(saved.user.id);
        return null;
      }
      throw error;
    }
  }

  async function session(renew = false) {
    const epoch = generation;
    const saved = await videoNotebooks.get(SESSION);
    if (!saved?.accessToken) return null;
    if (!renew && saved.expiresAt > Date.now() + 60000) return saved;
    if (refreshing?.token === saved.refreshToken && refreshing.epoch === epoch) return refreshing.promise;
    const task = {epoch, token:saved.refreshToken, promise:refreshSession(saved, epoch)};
    refreshing = task;
    try { return await task.promise; }
    finally { if (refreshing === task) refreshing = null; }
  }

  function snapshot(saved) {
    if (!saved?.accessToken) return signedOut();
    const {access} = saved;
    const pro = access?.pro === true && Date.now() < access.checkedAt + 2 * DAY &&
      (access.plan === 'lifetime' || Date.parse(access.validUntil) > Date.now());
    return {signedIn:true, user:saved.user, pro, plan:pro ? access.plan : null, validUntil:pro ? access.validUntil : null};
  }

  function updateAccount(userId, epoch, update) {
    return videoNotebooks.change(SESSION, saved => {
      if (epoch !== generation || saved?.user?.id !== userId) throw Error('Account changed.');
      return update(saved);
    });
  }

  async function lookupAccess(userId, epoch) {
    let current = await session();
    if (current?.user.id !== userId || generation !== epoch) throw Error('Account changed.');
    const lookup = token => request('/rest/v1/rpc/sidepdf_my_access', {}, token);
    try {
      return await lookup(current.accessToken);
    } catch (error) {
      if (error.status !== 401) throw error;
      current = await session(true);
      if (current?.user.id !== userId || generation !== epoch) throw Error('Account changed.');
      return lookup(current.accessToken);
    }
  }

  async function fetchAccess(userId, epoch) {
    // Persist the routine retry time so worker restarts and repeated toolbar
    // requests cannot hammer Supabase while offline. Checkout and Refresh bypass it.
    const previous = await updateAccount(userId, epoch, saved => ({...saved, nextCheckAt:Date.now() + DAY}));
    let result;
    try {
      result = await lookupAccess(userId, epoch);
    } catch (error) {
      if ([401,403].includes(error.status)) {
        await updateAccount(userId, epoch, saved => ({...saved, access:null}));
      }
      throw error;
    }
    if (typeof result?.pro !== 'boolean' || (result.pro && !(result.plan === 'lifetime' && result.valid_until === null ||
        ['monthly','annual'].includes(result.plan) && Number.isFinite(Date.parse(result.valid_until))))) {
      throw Error('Could not read your purchase status.');
    }
    const checkedAt = Date.now();
    const paidThrough = result.pro && Date.parse(result.valid_until);
    const nextCheckAt = paidThrough > checkedAt ? Math.min(paidThrough, checkedAt + DAY) : checkedAt + DAY;
    const saved = await updateAccount(userId, epoch, currentSession => ({
      ...currentSession,
      access:{pro:result.pro, plan:result.plan, validUntil:result.valid_until, checkedAt},
      nextCheckAt,
    }));
    const state = snapshot(saved);
    if (state.pro !== snapshot(previous).pro) {
      // Open settings can repaint as soon as verified access is recorded.
      void chrome.runtime.sendMessage?.({type:'sidepdf-pro-access-changed'}).catch(() => {});
    }
    if (state.pro) {
      // A welcome or polling storage failure must not affect paid access.
      await globalThis.sidePDFPurchasePolling?.complete(userId, {
        confirmed:true, previouslyPro:previous.access?.pro === true,
      }).catch(() => {});
    }
    if (epoch !== generation) throw Error('Account changed.');
    return state;
  }

  async function checkAccess(force, expectedUserId) {
    const epoch = generation;
    const saved = await videoNotebooks.get(SESSION);
    if (!saved?.accessToken) return signedOut();
    const userId = saved.user.id;
    if (expectedUserId && expectedUserId !== userId) {
      const error = Error('Account changed.');
      error.code = 'ACCOUNT_CHANGED';
      throw error;
    }
    if (epoch !== generation) throw Error('Account changed.');
    if (checking?.userId === userId && checking.epoch === epoch) return checking.promise;
    if (!force && saved.nextCheckAt > Date.now()) return snapshot(saved);
    const task = {userId, epoch, promise:fetchAccess(userId, epoch)};
    checking = task;
    try { return await task.promise; }
    finally { if (checking === task) checking = null; }
  }

  const syncPro = expectedUserId => checkAccess(true, expectedUserId);

  async function status() {
    try { return await checkAccess(false); }
    catch { return snapshot(await videoNotebooks.get(SESSION)); }
  }

  async function signIn() {
    if (signingIn) throw Error('Sign-in is already open.');
    signingIn = true;
    const epoch = ++generation;
    try {
      if (!await chrome.permissions.contains({permissions:['identity']})) throw Error('Allow sign-in permission to continue.');
      const verifier = bytesToUrl(crypto.getRandomValues(new Uint8Array(48)));
      const challenge = bytesToUrl(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
      const redirect = chrome.identity.getRedirectURL('supabase');
      const authorize = new URL(config.url + '/auth/v1/authorize');
      for (const [key,value] of Object.entries({provider:'google', redirect_to:redirect, code_challenge:challenge, code_challenge_method:'s256', scopes:'email profile'})) authorize.searchParams.set(key,value);
      const finalUrl = await chrome.identity.launchWebAuthFlow({url:authorize.href, interactive:true});
      if (!finalUrl) throw Error('Sign-in was cancelled.');
      const callback = new URL(finalUrl), expected = new URL(redirect);
      if (callback.origin !== expected.origin || callback.pathname !== expected.pathname) throw Error('Invalid sign-in redirect.');
      const code = callback.searchParams.get('code');
      if (!code || code.length > 4096) throw Error('Google sign-in did not finish. Check Supabase redirect settings.');
      const token = await request('/auth/v1/token?grant_type=pkce', {auth_code:code, code_verifier:verifier});
      const old = await videoNotebooks.get(SESSION);
      const current = await saveSession(token, epoch);
      if (old?.user && old.user.id !== current.user.id) await globalThis.sidePDFPurchasePolling?.complete(old.user.id);
      try { return await syncPro(current.user.id); }
      catch {
        const saved = await videoNotebooks.get(SESSION);
        if (saved?.user?.id !== current.user.id || generation !== epoch) throw Error('Account changed.');
        return {...snapshot(saved), notice:'Signed in. Purchase status is unavailable. Try Refresh access later.'};
      }
    } finally { signingIn = false; }
  }

  async function signOut() {
    const epoch = ++generation;
    let old;
    await videoNotebooks.change(SESSION, saved => {
      if (generation !== epoch) throw Error('Account changed.');
      old = saved;
      return {id:SESSION};
    });
    if (old?.user) await globalThis.sidePDFPurchasePolling?.complete(old.user.id);
    if (old?.accessToken) request('/auth/v1/logout?scope=local', null, old.accessToken).catch(() => {});
    return signedOut();
  }

  async function createCheckout({uid, priceId, utm}) {
    const epoch = generation;
    const current = await session();
    if (!current || current.user.id !== uid || generation !== epoch) throw Error('Sign in to the same SidePDF account to continue.');
    if (typeof priceId !== 'string' || !/^pri_[a-z0-9]{26}$/.test(priceId)) throw Error('Select a SidePDF plan.');
    const result = await request('/functions/v1/sidepdf-checkout', {priceId, utm}, current.accessToken);
    const saved = await videoNotebooks.get(SESSION);
    if (saved?.user?.id !== uid || generation !== epoch) throw Error('Account changed.');
    if (typeof result?.transactionId !== 'string' || !/^txn_[a-z0-9]{26}$/.test(result.transactionId)) throw Error('Paddle could not start checkout. Please try again.');
    return {transactionId:result.transactionId};
  }

  async function currentUserId() {
    const saved = await videoNotebooks.get(SESSION);
    return saved?.accessToken ? saved.user.id : null;
  }

  globalThis.sidePDFAccount = {signIn, signOut, status, syncPro, createCheckout, currentUserId};
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (!['account-status','account-sign-in','account-sign-out','account-sync','account-checkout-return','account-pricing','account-upgrade'].includes(message?.type)) return;
    const editor = sender.id === chrome.runtime.id && sender.frameId === 0 &&
      sender.url?.split(/[?#]/)[0] === chrome.runtime.getURL('viewer/viewer.html');
    const videoPage = ['account-upgrade','account-checkout-return'].includes(message.type) && sender.tab && sender.frameId === 0 && /^https?:/.test(sender.url || '');
    if (!editor && !videoPage) { respond({ok:false}); return; }
    (async () => {
      if (message.type === 'account-sign-in') return signIn();
      if (message.type === 'account-sign-out') return signOut();
      if (message.type === 'account-sync') return syncPro();
      if (message.type === 'account-checkout-return') {
        await globalThis.sidePDFPurchasePolling?.checkNow();
        return {};
      }
      if (message.type === 'account-pricing' || message.type === 'account-upgrade') {
        const current = await session();
        const url = new URL(sidePDFUpgrade.pricingFromAttribution(message.attribution));
        if (!current) {
          if (message.type === 'account-pricing') return {requiresSignIn:true};
          const viewer = new URL(chrome.runtime.getURL('viewer/viewer.html'));
          viewer.searchParams.set('upgrade','1');
          for (const [key,value] of url.searchParams) viewer.searchParams.set(key,value);
          await chrome.tabs.create({url:viewer.href, active:true});
          return {};
        }
        url.searchParams.set('uid', current.user.id);
        await chrome.tabs.create({url:url.href, active:true});
        return editor ? {opened:true, url:url.href} : {};
      }
      return status();
    })().then(state => respond({ok:true, ...state})).catch(error => respond({ok:false, error:error.message}));
    return true;
  });
})();
