// Derive the intended account and attribution from the top-level pricing
// tab. The authenticated Supabase user and server price list decide ownership.
(() => {
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type !== 'sidepdf-create-checkout') return;
    let url;
    try { url = new URL(sender.url); } catch { /* Unknown sender. */ }
    if (!sender.tab || sender.frameId !== 0 || url?.origin !== 'https://jotlayer.com' ||
        url.pathname !== '/sidepdf/pricing') {
      respond({ok: false, error: 'Open checkout from the SidePDF pricing page.'});
      return;
    }
    const uid = url.searchParams.get('uid');
    if (!uid || typeof message.priceId !== 'string' || !/^pri_[a-z0-9]{1,64}$/.test(message.priceId)) {
      respond({ok: false, error: 'Reopen pricing from your signed-in SidePDF extension.'});
      return;
    }
    (async () => {
      const result = await sidePDFAccount.createCheckout({
        uid, priceId: message.priceId, utm: sidePDFUpgrade.attributionFromUrl(url.href),
      });
      await sidePDFPurchasePolling.start(uid);
      return {ok: true, transactionId: result.transactionId};
    })().then(respond, error => respond({ok: false, error: error.message || 'Could not start checkout.'}));
    return true;
  });
})();
