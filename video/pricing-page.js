// Only the pricing page gets this bridge. Its reply contains a Paddle
// transaction ID. Supabase credentials stay inside the extension worker.
(() => {
  const origin = 'https://jotlayer.com';
  if (window.top !== window || location.origin !== origin) return;
  window.addEventListener('message', async event => {
    if (event.source !== window || event.origin !== origin ||
        location.pathname !== '/sidepdf/pricing' ||
        event.data?.type !== 'sidepdf-request-checkout') return;
    const port = event.ports[0];
    if (!port) return;
    port.postMessage({ready: true});
    try {
      const reply = await chrome.runtime.sendMessage({
        type: 'sidepdf-create-checkout',
        priceId: event.data.priceId,
      });
      if (!reply?.ok) throw Error(reply?.error || 'Could not start checkout.');
      port.postMessage({transactionId: reply.transactionId});
    } catch (error) {
      port.postMessage({error: error.message || 'Reopen pricing from the SidePDF extension.'});
    } finally {
      port.close();
    }
  });
})();
