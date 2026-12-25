export const arrivalConditions = {
  PREDATOR_MITE: ['Container leaking', 'Seal broken', 'Container crushed'],
  TRICHOGRAMMA_CARD: ['Cards torn', 'Cards wet', 'Cards missing'],
  PHEROMONE_TRAP: ['Trap broken', 'Lure missing', 'Lure pouch open', 'Assembly parts missing']
};

export function qualityDetails(category, condition, affectedPacks, quantity) {
  const details = {};
  if (condition !== undefined && condition !== '') {
    if (!Object.hasOwn(arrivalConditions, category) || !arrivalConditions[category].includes(condition)) {
      throw new Error('Choose a condition listed for the delivered item.');
    }
    details.condition = condition;
  }
  if (affectedPacks !== undefined && affectedPacks !== '') {
    if (!Number.isSafeInteger(quantity) || !Number.isSafeInteger(affectedPacks) ||
        affectedPacks < 1 || affectedPacks > quantity) {
      throw new Error('Affected packs must be a whole number within the delivered quantity.');
    }
    details.affectedPacks = affectedPacks;
  }
  return details;
}
