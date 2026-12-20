import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availabilityText, type Availability } from '../src/common/replies';

const lac = (n: number) => n * 100_000;
const blockB10: Availability = {
  block: 'B',
  sizeMarla: 10,
  total: 4,
  plots: [
    { plotId: 'B-126', sizeMarla: 10, listPrice: lac(79) },
    { plotId: 'B-129', sizeMarla: 10, listPrice: lac(81) },
    { plotId: 'B-144', sizeMarla: 10, listPrice: lac(76) },
    { plotId: 'B-147', sizeMarla: 10, listPrice: lac(78) },
  ],
};

test('availability reply: plots found (Roman Urdu)', () => {
  assert.equal(
    availabilityText(blockB10, true),
    'Ji haan, Block B mein 10 marla ke 4 plot available hain: B-126 (79 lac), B-129 (81 lac), B-144 (76 lac), B-147 (78 lac). Hamari team booking ke liye aap se rabta karegi.',
  );
});

test('availability reply: plots found (English)', () => {
  assert.equal(
    availabilityText(blockB10, false),
    'Yes, 4 plots of 10 marla are available in Block B: B-126 (79 lac), B-129 (81 lac), B-144 (76 lac), B-147 (78 lac). Our team will contact you about booking.',
  );
});

test('availability reply: one plot, budget, and more plots than listed', () => {
  const one: Availability = { sizeMarla: 5, budgetMax: lac(40), total: 1, plots: [{ plotId: 'A-101', sizeMarla: 5, listPrice: lac(38.5) }] };
  assert.equal(availabilityText(one, true), 'Ji haan, 5 marla ke 1 plot available hai (budget 40 lac tak): A-101 (38.5 lac). Hamari team booking ke liye aap se rabta karegi.');
  const many: Availability = { ...blockB10, total: 9 };
  assert.match(availabilityText(many, true), /^Ji haan, Block B mein 10 marla ke 9 plot available hain\. Kuch yeh hain: B-126/);
});

test('availability reply: block only lists the plot sizes', () => {
  const blockOnly: Availability = { block: 'C', total: 1, plots: [{ plotId: 'C-12', sizeMarla: 7, listPrice: lac(60) }] };
  assert.equal(availabilityText(blockOnly, true), 'Ji haan, Block C mein 1 plot available hai: C-12 (7 marla, 60 lac). Hamari team booking ke liye aap se rabta karegi.');
});

test('availability reply: nothing matches, nearest options offered', () => {
  const none: Availability = {
    block: 'E',
    sizeMarla: 10,
    total: 0,
    plots: [],
    alternatives: { relaxed: 'block', plots: [{ plotId: 'B-126', sizeMarla: 10, listPrice: lac(79) }] },
  };
  assert.equal(
    availabilityText(none, true),
    'Maazrat, is waqt Block E mein 10 marla ka koi plot available nahi. Doosre blocks mein yeh available hain: B-126 (79 lac). Hamari team aap se rabta karegi.',
  );
  assert.equal(
    availabilityText({ ...none, alternatives: undefined }, false),
    'Sorry, no 10-marla plot is available in Block E right now. Our team will contact you.',
  );
  const overBudget: Availability = { sizeMarla: 5, budgetMax: lac(20), total: 0, plots: [], alternatives: { relaxed: 'budget', plots: [{ plotId: 'A-110', sizeMarla: 5, listPrice: lac(36) }] } };
  assert.equal(
    availabilityText(overBudget, true),
    'Maazrat, is waqt 5 marla ka koi plot available nahi (budget 20 lac tak). Thore zyada budget mein yeh available hain: A-110 (36 lac). Hamari team aap se rabta karegi.',
  );
});
