'use client';

let loading;
async function loadCheckout() {
  if (window.Razorpay) return;
  if (!loading) loading = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timeout = setTimeout(failed, 15000);
    function failed() {
      clearTimeout(timeout);
      loading = null;
      script.remove();
      reject(new Error('Razorpay did not load. Check your connection and try again.'));
    }
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onerror = failed;
    script.onload = () => { clearTimeout(timeout); if (window.Razorpay) resolve(); else failed(); };
    document.head.appendChild(script);
  });
  await loading;
}

// Standard Checkout mounts outside the native order dialog. Release the top layer while it is open.
export async function checkoutWithRazorpay(options, dialog) {
  await loadCheckout();
  if (!dialog?.open) throw new Error('Open My orders to resume checkout.');
  dialog.close();
  try {
    return await new Promise((resolve, reject) => {
      const checkout = new window.Razorpay({
        ...options, name: 'BloomGuard', description: 'Test order ' + options.receipt,
        theme: { color: '#174736' }, retry: { enabled: false },
        handler: result => resolve({ result }),
        modal: { ondismiss: () => resolve({ dismissed: true }) }
      });
      checkout.on('payment.failed', () => {
        checkout.close();
        resolve({ failed: true });
      });
      try { checkout.open(); } catch { reject(new Error('Unable to open checkout. Retry from My orders.')); }
    });
  } finally {
    if (dialog.isConnected && !dialog.open) dialog.showModal();
  }
}
