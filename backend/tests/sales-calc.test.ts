import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';

// Replicate schemas from sales module to test validation rules independently
const saleItemInputSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid().nullable().optional(),
  quantity: z.number().positive(),
  unitPriceMinor: z.number().int().nonnegative().optional(),
  discountMinor: z.number().int().nonnegative().default(0),
});

const paymentInputSchema = z.object({
  method: z.enum(['cash', 'mobile_money']),
  amountMinor: z.number().int().positive(),
  reference: z.string().max(100).optional(),
});

const createSaleSchema = z.object({
  customerId: z.string().uuid().nullable().optional(),
  shiftId: z.string().uuid().nullable().optional(),
  discountMinor: z.number().int().nonnegative().default(0),
  taxMinor: z.number().int().nonnegative().default(0),
  items: z.array(saleItemInputSchema).min(1),
  payments: z.array(paymentInputSchema).min(1),
  notes: z.string().max(500).optional(),
});

function calculateSaleTotals(
  items: Array<{ quantity: number; unitPriceMinor: number; discountMinor?: number }>,
  saleDiscountMinor = 0,
  taxMinor = 0,
) {
  let subtotalMinor = 0;
  for (const item of items) {
    const lineTotalMinor = Math.round(item.unitPriceMinor * item.quantity) - (item.discountMinor ?? 0);
    subtotalMinor += lineTotalMinor;
  }
  const totalMinor = subtotalMinor - saleDiscountMinor + taxMinor;
  if (totalMinor < 0) {
    throw new Error('Sale total cannot be negative.');
  }
  return { subtotalMinor, totalMinor };
}

function settleTender(
  totalMinor: number,
  payments: Array<{ method: 'cash' | 'mobile_money'; amountMinor: number }>,
  customerId?: string | null,
) {
  const paidMinor = payments.reduce((sum, p) => sum + p.amountMinor, 0);
  const changeMinor = paidMinor > totalMinor ? paidMinor - totalMinor : 0;
  const debtMinor = totalMinor > paidMinor ? totalMinor - paidMinor : 0;

  if (paidMinor < totalMinor && !customerId) {
    throw new Error('Total payment is less than sale total and no customer specified for credit.');
  }

  return { paidMinor, changeMinor, debtMinor };
}

test('Sales: Exact payment calculation', () => {
  const items = [
    { quantity: 2, unitPriceMinor: 9000 }, // Milk 500ml x 2 = 18000 (KES 180.00)
    { quantity: 1, unitPriceMinor: 7000 }, // Bread 800g x 1 = 7000 (KES 70.00)
  ];

  const { subtotalMinor, totalMinor } = calculateSaleTotals(items);
  assert.equal(subtotalMinor, 25000); // KES 250.00
  assert.equal(totalMinor, 25000);

  const settlement = settleTender(totalMinor, [{ method: 'cash', amountMinor: 25000 }]);
  assert.equal(settlement.paidMinor, 25000);
  assert.equal(settlement.changeMinor, 0);
  assert.equal(settlement.debtMinor, 0);
});

test('Sales: Overpayment with cash change due', () => {
  const items = [{ quantity: 1, unitPriceMinor: 16500 }]; // Sugar 1kg = 16500 (KES 165.00)
  const { totalMinor } = calculateSaleTotals(items);

  // Customer hands KES 200 note (20000 minor)
  const settlement = settleTender(totalMinor, [{ method: 'cash', amountMinor: 20000 }]);
  assert.equal(settlement.paidMinor, 20000);
  assert.equal(settlement.changeMinor, 3500); // KES 35.00 change
  assert.equal(settlement.debtMinor, 0);
});

test('Sales: Item discounts and overall sale discount', () => {
  const items = [
    { quantity: 3, unitPriceMinor: 10000, discountMinor: 1000 }, // 30000 - 1000 = 29000
    { quantity: 1, unitPriceMinor: 5000, discountMinor: 500 },   // 5000 - 500 = 4500
  ];
  // Subtotal = 33500, overall discount = 1500, tax = 2000
  const { subtotalMinor, totalMinor } = calculateSaleTotals(items, 1500, 2000);
  assert.equal(subtotalMinor, 33500);
  assert.equal(totalMinor, 34000);
});

test('Sales: Multi-tender payment (Cash + M-Pesa split)', () => {
  const totalMinor = 50000; // KES 500.00
  const payments = [
    { method: 'cash' as const, amountMinor: 20000 },        // KES 200.00 cash
    { method: 'mobile_money' as const, amountMinor: 30000 }, // KES 300.00 M-Pesa
  ];

  const settlement = settleTender(totalMinor, payments);
  assert.equal(settlement.paidMinor, 50000);
  assert.equal(settlement.changeMinor, 0);
  assert.equal(settlement.debtMinor, 0);
});

test('Sales: Customer credit settlement when underpaid', () => {
  const totalMinor = 40000; // KES 400.00
  const customerId = '99999999-9999-9999-9999-999999999999';

  // Customer pays KES 100 in cash, remaining KES 300 as store credit
  const settlement = settleTender(totalMinor, [{ method: 'cash', amountMinor: 10000 }], customerId);
  assert.equal(settlement.paidMinor, 10000);
  assert.equal(settlement.changeMinor, 0);
  assert.equal(settlement.debtMinor, 30000); // KES 300.00 added to customer balance
});

test('Sales: Underpayment without customer rejects', () => {
  const totalMinor = 20000;
  assert.throws(
    () => settleTender(totalMinor, [{ method: 'cash', amountMinor: 15000 }], null),
    /Total payment is less than sale total/,
  );
});

test('Sales: Schema rejects empty items or payments', () => {
  // Empty items
  assert.throws(() => {
    createSaleSchema.parse({
      items: [],
      payments: [{ method: 'cash', amountMinor: 1000 }],
    });
  });

  // Empty payments
  assert.throws(() => {
    createSaleSchema.parse({
      items: [{ productId: '11111111-1111-1111-1111-111111111111', quantity: 1 }],
      payments: [],
    });
  });

  // Negative quantity
  assert.throws(() => {
    createSaleSchema.parse({
      items: [{ productId: '11111111-1111-1111-1111-111111111111', quantity: -2 }],
      payments: [{ method: 'cash', amountMinor: 1000 }],
    });
  });
});
