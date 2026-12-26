// Demo only. Each supplier shipment starts a separate reporting window.
export const claimHours = 48;
const windowMs = claimHours * 3600000;

export function claimDeadline(deliveredAt) {
  if (!deliveredAt) return null;
  const start = new Date(deliveredAt).getTime();
  return Number.isFinite(start) ? start + windowMs : null;
}

export function canReport(deliveredAt, now = Date.now()) {
  const end = claimDeadline(deliveredAt);
  return end !== null && now >= end - windowMs && now < end;
}

export function nextStep(report) {
  if (report.status === 'OPEN') return 'Report received. Check here for a review update.';
  if (report.status === 'UNDER_REVIEW') return 'The team is reviewing your report. Check the review note for questions.';
  switch (report.outcome) {
    case 'REPLACEMENT_RECOMMENDED':
      return 'Contact support with your order and batch number to arrange a replacement. No replacement order has been created.';
    case 'REFUND_RECOMMENDED':
      return 'Contact support with your order and batch number for follow-up. No refund has been issued.';
    case 'REJECTED':
      return 'Read the decision above. Contact support with your order and batch number if you need clarification.';
    default:
      return 'Contact support with your order number for more details.';
  }
}
