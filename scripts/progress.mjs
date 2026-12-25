import { readFileSync } from 'node:fs';

const checklist = readFileSync(new URL('../PROGRESS.md', import.meta.url), 'utf8');
const rows = checklist.split(/\r?\n/).filter(line => line.startsWith('- ['));
const ids = new Set();
let done = 0;
let held = 0;
for (const row of rows) {
  const match = /^- \[([ x])\] ([A-Z]\d{2}) (\[HOLD\] )?\S/.exec(row);
  if (!match) throw new Error('Invalid checklist row: ' + row);
  const [, mark, id, hold] = match;
  if (ids.has(id)) throw new Error('Repeated milestone ' + id);
  ids.add(id);
  if (hold && mark === 'x') throw new Error('Completed milestone still on hold: ' + id);
  if (hold) held++;
  if (mark === 'x') done++;
}
if (!ids.size) throw new Error('No milestones found.');

function summary(total) {
  if (!total) return 'No active milestones';
  return `${done}/${total} (${(100 * done / total).toFixed(1)}%)`;
}

console.log('Active scope', summary(ids.size - held));
console.log('Full scope', summary(ids.size));
console.log('Open', ids.size - held - done, '· On hold', held);
