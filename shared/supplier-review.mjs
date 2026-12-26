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

export const titleKey = title => title.trim().replace(/\s+/g, ' ').toLowerCase();

export function missingTitles(documents, category, titles, now) {
  const present = new Set(documents
    .filter(doc => doc.category === category && doc.attachment?.id && currentApproval(doc, now))
    .map(doc => titleKey(doc.title || '')));
  return titles.filter(title => !present.has(titleKey(title)));
}

export function categoryApproved(supplier, category, now) {
  const titles = supplier.appliedRequirements?.find(rule => rule.category === category)?.titles;
  return titles?.length
    ? missingTitles(supplier.authorisations, category, titles, now).length === 0
    : supplier.authorisations.some(doc => doc.category === category && currentApproval(doc, now));
}

export function coverage(supplier, now = Date.now(), registered = categories) {
  const documents = supplier.authorisations || [];

  const cleared = supplier.status === 'VERIFIED'
    ? registered.filter(category => categoryApproved(supplier, category, now)) : [];
  const expiring = cleared.filter(category => !categoryApproved(supplier, category, now + renewalDays * 86400000));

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
