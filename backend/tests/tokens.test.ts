import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import { createToken, verifyToken } from '../src/utils/tokens';

const TEST_SECRET = 'super-secret-jwt-key-for-automated-testing-12345';

test('Tokens: Access token generation and verification', () => {
  const payload = {
    userId: '11111111-1111-1111-1111-111111111111',
    businessId: '22222222-2222-2222-2222-222222222222',
    shopId: '33333333-3333-3333-3333-333333333333',
    role: 'cashier',
    type: 'access' as const,
  };

  const token = createToken(payload, TEST_SECRET, 900);
  assert.ok(typeof token === 'string' && token.length > 20);

  const decoded = verifyToken(token, TEST_SECRET, 'access');
  assert.ok(decoded !== null);
  assert.equal(decoded.userId, payload.userId);
  assert.equal(decoded.businessId, payload.businessId);
  assert.equal(decoded.shopId, payload.shopId);
  assert.equal(decoded.role, payload.role);
  assert.equal(decoded.type, 'access');
  assert.ok(decoded.exp > Math.floor(Date.now() / 1000));
});

test('Tokens: Refresh token generation and verification', () => {
  const payload = {
    userId: '11111111-1111-1111-1111-111111111111',
    businessId: '22222222-2222-2222-2222-222222222222',
    shopId: '33333333-3333-3333-3333-333333333333',
    role: 'manager',
    type: 'refresh' as const,
  };

  const token = createToken(payload, TEST_SECRET, 3600);
  assert.ok(typeof token === 'string' && token.length > 20);

  const decoded = verifyToken(token, TEST_SECRET, 'refresh');
  assert.ok(decoded !== null);
  assert.equal(decoded.userId, payload.userId);
  assert.equal(decoded.type, 'refresh');
});

test('Tokens: Type mismatch rejects token', () => {
  const payload = {
    userId: '11111111-1111-1111-1111-111111111111',
    businessId: '22222222-2222-2222-2222-222222222222',
    shopId: '33333333-3333-3333-3333-333333333333',
    role: 'cashier',
    type: 'access' as const,
  };

  const token = createToken(payload, TEST_SECRET, 900);
  // Verifying access token as refresh token should fail
  const decoded = verifyToken(token, TEST_SECRET, 'refresh');
  assert.equal(decoded, null);
});

test('Tokens: Wrong secret rejects token', () => {
  const payload = {
    userId: '11111111-1111-1111-1111-111111111111',
    businessId: '22222222-2222-2222-2222-222222222222',
    shopId: '33333333-3333-3333-3333-333333333333',
    role: 'cashier',
    type: 'access' as const,
  };

  const token = createToken(payload, TEST_SECRET, 900);
  const decoded = verifyToken(token, 'different-wrong-secret', 'access');
  assert.equal(decoded, null);
});

test('Tokens: Expired token returns null', () => {
  const payload = {
    userId: '11111111-1111-1111-1111-111111111111',
    businessId: '22222222-2222-2222-2222-222222222222',
    shopId: '33333333-3333-3333-3333-333333333333',
    role: 'cashier',
    type: 'access' as const,
  };

  // Create token with lifetime of -10 seconds (already expired)
  const token = createToken(payload, TEST_SECRET, -10);
  const decoded = verifyToken(token, TEST_SECRET, 'access');
  assert.equal(decoded, null);
});

test('PIN: Cashier PIN hashing and verification via bcrypt', async () => {
  const pin = '1234';
  const hashed = await bcrypt.hash(pin, 10);

  assert.ok(hashed.startsWith('$2'));
  const isValid = await bcrypt.compare(pin, hashed);
  assert.equal(isValid, true);

  const isInvalid = await bcrypt.compare('9999', hashed);
  assert.equal(isInvalid, false);
});
