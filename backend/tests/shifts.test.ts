import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';

const openShiftSchema = z.object({
  openingFloatMinor: z.number().int().nonnegative().default(0),
  notes: z.string().max(300).optional(),
});

const closeShiftSchema = z.object({
  shiftId: z.string().uuid(),
  countedCashMinor: z.number().int().nonnegative(),
  notes: z.string().max(300).optional(),
});

function reconcileShift(
  openingFloatMinor: number,
  salesPayments: Array<{ method: 'cash' | 'mobile_money'; amountMinor: number }>,
  countedCashMinor: number,
) {
  // Only physical cash affects drawer expected cash
  const cashSalesMinor = salesPayments
    .filter((p) => p.method === 'cash')
    .reduce((sum, p) => sum + p.amountMinor, 0);

  const expectedCashMinor = openingFloatMinor + cashSalesMinor;
  const differenceMinor = countedCashMinor - expectedCashMinor;

  return {
    cashSalesMinor,
    expectedCashMinor,
    countedCashMinor,
    differenceMinor,
    isBalanced: differenceMinor === 0,
    isShortage: differenceMinor < 0,
    isOverage: differenceMinor > 0,
  };
}

test('Shifts: Till balances cleanly when counted cash equals expected cash', () => {
  const openingFloat = 500000; // KES 5,000 float
  const salesPayments = [
    { method: 'cash' as const, amountMinor: 150000 },        // KES 1,500 cash
    { method: 'mobile_money' as const, amountMinor: 250000 }, // KES 2,500 M-Pesa (not in cash drawer)
    { method: 'cash' as const, amountMinor: 200000 },        // KES 2,000 cash
  ];
  // Expected cash = 500000 + 150000 + 200000 = 850000
  const countedCash = 850000;

  const result = reconcileShift(openingFloat, salesPayments, countedCash);
  assert.equal(result.cashSalesMinor, 350000);
  assert.equal(result.expectedCashMinor, 850000);
  assert.equal(result.differenceMinor, 0);
  assert.equal(result.isBalanced, true);
  assert.equal(result.isShortage, false);
  assert.equal(result.isOverage, false);
});

test('Shifts: Till discrepancy detects cash shortage', () => {
  const openingFloat = 500000; // KES 5,000 float
  const salesPayments = [
    { method: 'cash' as const, amountMinor: 200000 }, // KES 2,000 cash
  ];
  // Expected = 700000. Cashier counts 680000 (short by KES 200)
  const countedCash = 680000;

  const result = reconcileShift(openingFloat, salesPayments, countedCash);
  assert.equal(result.expectedCashMinor, 700000);
  assert.equal(result.differenceMinor, -20000);
  assert.equal(result.isBalanced, false);
  assert.equal(result.isShortage, true);
});

test('Shifts: Till discrepancy detects cash overage', () => {
  const openingFloat = 500000;
  const salesPayments = [{ method: 'cash' as const, amountMinor: 100000 }];
  // Expected = 600000. Cashier counts 610000 (extra KES 100)
  const countedCash = 610000;

  const result = reconcileShift(openingFloat, salesPayments, countedCash);
  assert.equal(result.expectedCashMinor, 600000);
  assert.equal(result.differenceMinor, 10000);
  assert.equal(result.isOverage, true);
});

test('Shifts: Open shift schema validation rejects negative float', () => {
  assert.throws(() => {
    openShiftSchema.parse({ openingFloatMinor: -500 });
  });

  const valid = openShiftSchema.parse({ openingFloatMinor: 10000, notes: 'Morning till' });
  assert.equal(valid.openingFloatMinor, 10000);
  assert.equal(valid.notes, 'Morning till');
});

test('Shifts: Close shift schema requires valid UUID shiftId', () => {
  assert.throws(() => {
    closeShiftSchema.parse({
      shiftId: 'non-uuid-string',
      countedCashMinor: 50000,
    });
  });

  const valid = closeShiftSchema.parse({
    shiftId: '12345678-1234-1234-1234-123456789012',
    countedCashMinor: 50000,
  });
  assert.equal(valid.countedCashMinor, 50000);
});
