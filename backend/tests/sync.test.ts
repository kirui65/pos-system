import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';

const syncSaleItemSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid().nullable().optional(),
  quantity: z.number().positive(),
  unitPriceMinor: z.number().int().nonnegative().optional(),
  discountMinor: z.number().int().nonnegative().default(0),
});

const syncPaymentSchema = z.object({
  method: z.enum(['cash', 'mobile_money']),
  amountMinor: z.number().int().positive(),
  reference: z.string().max(100).optional(),
});

const syncSaleSchema = z.object({
  clientId: z.string().uuid(),
  customerId: z.string().uuid().nullable().optional(),
  shiftId: z.string().uuid().nullable().optional(),
  receiptNumber: z.string().max(50).optional(),
  soldAt: z.string().datetime().optional(),
  discountMinor: z.number().int().nonnegative().default(0),
  taxMinor: z.number().int().nonnegative().default(0),
  items: z.array(syncSaleItemSchema).min(1),
  payments: z.array(syncPaymentSchema).min(1),
  notes: z.string().max(500).optional(),
});

const syncCustomerSchema = z.object({
  clientId: z.string().uuid(),
  name: z.string().min(1).max(100),
  phone: z.string().max(25).optional(),
  creditLimitMinor: z.number().int().nonnegative().default(0),
});

const syncPushSchema = z.object({
  deviceId: z.string().uuid().optional(),
  sales: z.array(syncSaleSchema).default([]),
  customers: z.array(syncCustomerSchema).default([]),
});

// Idempotent sync engine simulation
class MockSyncEngine {
  private syncedSales = new Map<string, { serverId: string; receiptNumber: string }>();
  private syncedCustomers = new Map<string, { serverId: string; name: string }>();

  processPush(payload: z.infer<typeof syncPushSchema>) {
    const saleResults = [];
    for (const sale of payload.sales) {
      if (this.syncedSales.has(sale.clientId)) {
        const existing = this.syncedSales.get(sale.clientId)!;
        saleResults.push({
          clientId: sale.clientId,
          serverId: existing.serverId,
          receiptNumber: existing.receiptNumber,
          status: 'already_synced' as const,
        });
      } else {
        const serverId = `srv-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
        const receiptNumber = sale.receiptNumber || `RS-OFF-${Date.now().toString().slice(-6)}`;
        this.syncedSales.set(sale.clientId, { serverId, receiptNumber });
        saleResults.push({
          clientId: sale.clientId,
          serverId,
          receiptNumber,
          status: 'created' as const,
        });
      }
    }

    const customerResults = [];
    for (const cust of payload.customers) {
      if (this.syncedCustomers.has(cust.clientId)) {
        const existing = this.syncedCustomers.get(cust.clientId)!;
        customerResults.push({
          clientId: cust.clientId,
          serverId: existing.serverId,
          status: 'already_synced' as const,
        });
      } else {
        const serverId = `cust-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
        this.syncedCustomers.set(cust.clientId, { serverId, name: cust.name });
        customerResults.push({
          clientId: cust.clientId,
          serverId,
          status: 'created' as const,
        });
      }
    }

    return { sales: saleResults, customers: customerResults };
  }
}

test('Sync: Schema validates push payload with sales and customers', () => {
  const payload = {
    deviceId: '11111111-1111-1111-1111-111111111111',
    sales: [
      {
        clientId: '22222222-2222-2222-2222-222222222222',
        soldAt: new Date().toISOString(),
        items: [
          {
            productId: '33333333-3333-3333-3333-333333333333',
            quantity: 2,
            unitPriceMinor: 9000,
          },
        ],
        payments: [
          { method: 'cash' as const, amountMinor: 18000 },
        ],
      },
    ],
    customers: [
      {
        clientId: '44444444-4444-4444-4444-444444444444',
        name: 'Faith Mwangi',
        phone: '+254 712 345 678',
        creditLimitMinor: 500000,
      },
    ],
  };

  const parsed = syncPushSchema.parse(payload);
  assert.equal(parsed.sales.length, 1);
  assert.equal(parsed.customers.length, 1);
  assert.equal(parsed.sales[0].payments[0].method, 'cash');
});

test('Sync: Idempotency prevents duplicate sales on network retries', () => {
  const engine = new MockSyncEngine();
  const clientId = '22222222-2222-2222-2222-222222222222';
  const pushBatch = {
    sales: [
      {
        clientId,
        items: [
          { productId: '33333333-3333-3333-3333-333333333333', quantity: 1, unitPriceMinor: 5000 },
        ],
        payments: [{ method: 'cash' as const, amountMinor: 5000 }],
      },
    ],
    customers: [],
  };

  // First sync attempt: created
  const res1 = engine.processPush(pushBatch);
  assert.equal(res1.sales[0].status, 'created');
  const serverId1 = res1.sales[0].serverId;
  assert.ok(serverId1.length > 0);

  // Network retry with exact same payload
  const res2 = engine.processPush(pushBatch);
  assert.equal(res2.sales[0].status, 'already_synced');
  assert.equal(res2.sales[0].serverId, serverId1); // Must reference original transaction
});

test('Sync: Delta timestamp filtering correctly identifies updated records', () => {
  const now = Date.now();
  const records = [
    { id: '1', name: 'Product A', updatedAt: new Date(now - 100000) },
    { id: '2', name: 'Product B', updatedAt: new Date(now - 50000) },
    { id: '3', name: 'Product C', updatedAt: new Date(now - 10000) },
  ];

  const since = new Date(now - 30000);
  const delta = records.filter((r) => r.updatedAt >= since);

  assert.equal(delta.length, 1);
  assert.equal(delta[0].id, '3');
});
