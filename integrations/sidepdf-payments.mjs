// Used by the pricing website. The extension verifies its signed-in user and
// creates the transaction server-side. The page only receives its Paddle ID.
/** @param {string} priceId @returns {Promise<string>} */
export function requestSidePDFTransaction(priceId) {
  return new Promise((resolve, reject) => {
    const {port1, port2} = new MessageChannel();
    let timeout;
    function finish(callback, value) {
      clearTimeout(timeout);
      port1.close();
      callback(value);
    }
    function deadline(ms, message) {
      clearTimeout(timeout);
      timeout = setTimeout(() => finish(reject, new Error(message)), ms);
    }
    port1.onmessage = ({data}) => {
      if (data?.ready) {
        deadline(45000, 'Checkout took too long. Choose your plan to try again.');
      } else if (typeof data?.transactionId === 'string' && /^txn_[a-z0-9]+$/.test(data.transactionId)) {
        finish(resolve, data.transactionId);
      } else {
        finish(reject, new Error(data?.error || 'Could not start SidePDF checkout.'));
      }
    };
    deadline(3000, 'Open this page from Upgrade to Pro in the latest SidePDF extension, then choose your plan again.');
    window.postMessage({type: 'sidepdf-request-checkout', priceId}, window.location.origin, [port2]);
  });
}
