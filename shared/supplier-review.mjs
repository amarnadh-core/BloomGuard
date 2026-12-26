// Demo review policy only. These labels are not a list of statutory licences.
export const categoryNames = {
  PREDATOR_MITE: 'Predator mites',
  TRICHOGRAMMA_CARD: 'Trichogramma cards',
  PHEROMONE_TRAP: 'Pheromone traps'
};
export const categories = Object.keys(categoryNames);
export const renewalDays = 30;

export function currentApproval(doc, now) {
  return doc.status === 'APPROVED' && new Date(doc.expiresAt).getTime() > now;
}

export function coverage(supplier, now = Date.now(), registered = categories) {
  const documents = supplier.authorisations || [];
  const valid = documents.filter(doc => currentApproval(doc, now));
  const cleared = supplier.status === 'VERIFIED'
    ? registered.filter(category => valid.some(doc => doc.category === category)) : [];
  const expiring = cleared.filter(category => !valid.some(doc => doc.category === category &&
    Date.parse(doc.expiresAt) > now + renewalDays * 86400000));
  const missing = documents.filter(doc => doc.status !== 'REJECTED' && !doc.attachment?.id);
  const expired = documents.filter(doc => doc.status !== 'REJECTED' && Date.parse(doc.expiresAt) <= now);
  const pending = documents.filter(doc => doc.status === 'PENDING');
  return { cleared, expiring, missing, expired, pending };
}

// Preserve existing reference-only records until renewal. Clients cannot supply attachment IDs.
export function needsUpload(doc, prior) {
  // A pending edit cannot relabel an already stored file for subsequent approval.
  if (doc.status !== 'APPROVED' && !prior?.attachment?.id) return false;
  if (!prior) return true;
  if (doc.title !== prior.title) return true;
  if (doc.category !== prior.category || doc.reference !== prior.reference ||
      Date.parse(doc.expiresAt) !== new Date(prior.expiresAt).getTime()) return true;
  return !prior.attachment?.id && prior.status !== 'APPROVED';
}
