'use client';
import { useState } from 'react';
import { money } from './ShipmentPricing';
import { checkoutWithRazorpay } from './RazorpayCheckout';

const labels = {
  OPEN: 'Payment pending', FAILED: 'Payment failed. You can retry this order.',
  AUTHORIZED: 'Awaiting capture. Check status before paying again.',
  CAPTURED: 'Payment received', REFUND_REQUIRED: 'Payment received after cancellation or a stock change. Refund review required.',
  REFUND_PENDING: 'Refund pending', REFUND_FAILED: 'Refund failed. Contact support.',
  REFUNDED: 'Refund completed', REVIEW: 'Payment needs review. Contact support before making another payment.'
};

function historyLabel(event) {
  if (event.state === 'REFUND_PENDING') {
    return event.source === 'ADMIN' ? 'Refund requested' : 'Razorpay accepted the refund request';
  }
  return event.state.replaceAll('_', ' ');
}

export default function PaymentPanel({ order, enabled, admin = false, request, refresh, disabled, onBusy }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [refund, setRefund] = useState(false);
  const payment = order.payment;
  const pending = order.status === 'PENDING_PAYMENT';
  const cancelledUnpaid = order.status === 'CANCELLED' && ['OPEN', 'FAILED'].includes(payment?.state);
  const label = cancelledUnpaid ? 'Order cancelled. No payment confirmed.' : labels[payment?.state || 'OPEN'];
  const path = '/orders/' + order._id + '/payment';
  if (!payment && (!pending || !enabled || admin)) return null;
  const canPay = !admin && pending && enabled && !payment?.paymentId && payment?.state !== 'AUTHORIZED';
  const canRefund = admin && (payment?.state === 'REFUND_REQUIRED' ||
    (payment?.state === 'CAPTURED' && order.status === 'CONFIRMED' && order.splits.every(s => s.status === 'CONFIRMED')) ||
    (payment?.state === 'REFUND_PENDING' && !payment.refundId));
  async function perform(action) {
    if (busy || disabled) return;
    setBusy(true);
    onBusy?.(true);
    setError(''); setMessage('');
    try { await action(); }
    catch (err) { setError(err.message); }
    finally {
      await refresh().catch(() => setError('Could not refresh the order. Reopen order history before paying again.'));
      setBusy(false);
      onBusy?.(false);
    }
  }
  function pay(event) {
    const dialog = event.currentTarget.closest('dialog');
    perform(async () => {
      const options = await request(path, { method: 'POST' });
      const { result, failed } = await checkoutWithRazorpay(options, dialog);
      if (result) {
        try {
          const verified = await request(path + '/verify', { method: 'POST', body: JSON.stringify(result) });
          if (verified.status === 'PENDING_PAYMENT') setMessage('Waiting for capture. Check status before retrying.');
        } catch {
          throw new Error('Confirmation delayed. Check payment status before trying again.');
        }
      } else {
        await request(path + '/sync', { method: 'POST' });
        setMessage(failed ? 'The payment attempt failed.' : 'Checkout closed. Your order is saved.');
      }
    });
  }
  return <section className="payment-panel" aria-label="Razorpay test payment">
    <strong>Razorpay · Test mode</strong>
    <p>No real money moves. {label}</p>
    {payment?.paymentId && <p>Payment {payment.paymentId} · {money(payment.amount)}</p>}
    {payment?.refundId && <p>Refund {payment.refundId}</p>}
    {!!payment?.refunded && <p>Refunded {money(payment.refunded)}</p>}
    {payment?.gatewayOrderId && <small>Razorpay order {payment.gatewayOrderId}</small>}
    {admin && payment?.reason && <p>Refund reason · {payment.reason}</p>}
    {admin && payment?.stockReview && <p role="alert">Check the original batches before returning stock.</p>}
    {error && <p role="alert">{error}</p>}
    {message && !cancelledUnpaid && <p role="status">{message}</p>}
    {busy && <p role="status">Checking with Razorpay…</p>}
    <div className="payment-buttons">
      {canPay && <button className="primary-btn" disabled={busy || disabled} onClick={pay}>
        {payment?.state === 'FAILED' ? 'Retry' : 'Pay'} {money(order.totalPaise)} with Razorpay
      </button>}
      {payment?.gatewayOrderId && payment.state !== 'REFUNDED' &&
        <button disabled={busy || disabled} onClick={() => perform(async () => {
          await request(path + '/sync', { method: 'POST' });
          setMessage('Payment status checked.');
        })}>Check payment status</button>}
      {canRefund && <button disabled={busy} onClick={() => setRefund(!refund)}>
        {payment.state === 'REFUND_PENDING' ? 'Retry refund request' : 'Cancel and refund'}
      </button>}
    </div>
    {canRefund && refund && <form onSubmit={event => {
      event.preventDefault();
      const reason = new FormData(event.currentTarget).get('reason');
      perform(async () => {
        await request(path + '/refund', { method: 'POST', body: JSON.stringify({ reason }) });
        setRefund(false);
      });
    }}>
      <label>Refund reason <input name="reason" required maxLength={300} defaultValue={payment.reason || ''} /></label>
      <button disabled={busy}>Confirm full test refund of {money(order.totalPaise)}</button>
    </form>}
    {payment?.history?.length > 0 && <details><summary>Payment history</summary>
      <ul>{payment.history.map((event, i) => <li key={i}>{historyLabel(event)} · {new Date(event.at).toISOString().slice(0, 16).replace('T', ' ')} UTC</li>)}</ul>
    </details>}
  </section>;
}
