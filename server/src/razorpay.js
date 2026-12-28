import { createHmac, timingSafeEqual } from 'node:crypto';
import { fail } from './offers.js';

export function configured() {
  const { RAZORPAY_KEY_ID: key, RAZORPAY_KEY_SECRET: secret, RAZORPAY_WEBHOOK_SECRET: hook } = process.env;
  // The current catalogue uses illustrative tax and shipping. Reject live credentials.
  return process.env.RAZORPAY_MODE === 'test' && /^rzp_test_[a-zA-Z0-9]+$/.test(key || '') &&
    !!secret?.trim() && !!hook?.trim() && hook.trim() !== secret.trim();
}

export function verifySignature(body, signature, secret) {
  if (typeof signature !== 'string' || !/^[0-9a-f]{64}$/i.test(signature) || !secret) {
    throw fail(400, 'Invalid payment signature.');
  }
  const digest = createHmac('sha256', secret).update(body).digest();
  if (!timingSafeEqual(digest, Buffer.from(signature, 'hex'))) throw fail(400, 'Invalid payment signature.');
}

export function gatewayId(id, prefix) {
  if (typeof id !== 'string' || !new RegExp('^' + prefix + '_[A-Za-z0-9]{1,60}$').test(id)) {
    throw fail(400, 'Invalid Razorpay reference.');
  }
  return id;
}

export async function razorpay(path, body, refundKey) {
  if (!configured()) throw fail(503, 'Razorpay test checkout is unavailable.');
  const auth = Buffer.from(process.env.RAZORPAY_KEY_ID + ':' + process.env.RAZORPAY_KEY_SECRET).toString('base64');
  try {
    const response = await fetch('https://api.razorpay.com/v1/' + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json',
        ...(refundKey ? { 'X-Refund-Idempotency': refundKey } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    if (response.ok) return await response.json();
  } catch { /* Keep provider details and credentials out of API errors. */ }
  throw fail(502, 'Razorpay could not confirm the request. Check payment status before retrying.');
}
