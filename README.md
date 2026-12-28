# POS System

Foundation for a multi-business, multi-shop POS. The current release includes an Express/PostgreSQL API, authentication, product and inventory endpoints, plus a responsive React dashboard preview.

## Local setup

1. Create a local database: `createdb pos_system` (or create it through `psql`).
2. Copy `backend/.env.example` to `backend/.env`, then set a valid local `DATABASE_URL` and long JWT secrets.
3. From the repository root run `npm install`.
4. Run `npm --workspace backend run migrate:up`.
5. Run `npm --workspace backend run seed`.
6. Start the API with `npm --workspace backend run dev`, then check `curl http://localhost:3000/health`.
7. In another terminal, start the dashboard with `npm --workspace dashboard run dev`. Open `http://localhost:5173` in your browser.

The demo seed outputs these credentials: owner/manager password `DemoPass123!`, cashier PIN `1234`, and super-admin password `DemoPass123!`. It refuses in production and skips an existing demo business.

## Authentication API

All authenticated requests use `Authorization: Bearer <accessToken>`. `POST /auth/login` accepts `{ "email", "password", "shopId", "deviceId?" }`; `POST /auth/pin-login` accepts `{ "userId", "pin", "shopId", "deviceId?" }`. Both return access and refresh tokens plus the selected shop context. `POST /auth/refresh` accepts `{ "refreshToken" }` and rotates it; `POST /auth/logout` revokes the supplied refresh token; `GET /auth/me` returns the active authenticated context.

## Products and inventory API

`GET /products` lists products in the authenticated business. Owners and managers can add products with `POST /products` and update them with `PATCH /products/:id`.

`GET /inventory` returns stock levels for the shop selected in the access token. `GET /inventory/low-stock` returns tracked products whose quantity is at or below their reorder level. The dashboard uses this endpoint when `pos_access_token` is available in browser local storage.

## Sales and checkout API

`POST /sales` registers checkout transactions atomically. It accepts `{ customerId?, shiftId?, items: [{ productId, quantity, unitPriceMinor?, discountMinor? }], payments: [{ method: 'cash' | 'mobile_money', amountMinor, reference? }], discountMinor?, taxMinor? }`. It validates line items, deducts inventory from `stock_levels`, logs append-only audit entries in `stock_movements`, handles customer store credit if partially paid, and returns receipt data. `GET /sales` lists sales history with pagination, and `GET /sales/:id` returns itemized transaction and tender breakdowns.

## Shops and customers API

`GET /shops` returns accessible shops for the authenticated user, and `POST /auth/switch-shop` switches the user's active shop context. `GET /auth/cashiers` lists active cashiers for quick terminal login. `GET /customers` searches registered customers, `POST /customers` creates customer records with phone contacts and credit limits, and `GET /customers/:id` retrieves customer credit balances.

## Offline sync API

- `GET /sync/pull?since=<iso8601>`: Returns latest products, categories, active shop stock levels, customers, and active shift updated since the specified timestamp.
- `POST /sync/push`: Accepts `{ deviceId?, sales: [...], customers: [...] }`. Validates sales, checks idempotency using `clientId` to prevent duplicate transaction recording on retries, deducts shop inventory atomically, registers append-only entries in `stock_movements`, updates customer store credit balances if underpaid, and returns processed server IDs and receipt numbers.

## Mobile terminal app

The Expo / React Native mobile cashier terminal (`mobile/App.tsx`) connects directly to the backend API:
1. **Live Network Awareness**: Automatic connectivity detection with online/offline badge in the terminal header.
2. **Server Configuration**: Built-in modal to point the terminal to localhost, Android emulator (`10.0.2.2:3000`), or remote server IP.
3. **Cashier PIN Authentication**: Authenticates cashiers via `/auth/pin-login` with offline demo fallback.
4. **Resilient POS & Offline Queue**: Registers sales against live backend `/sales` when online; automatically queues sales locally if offline and displays a 1-tap `Sync Now` banner that syncs queued sales via `/sync/push`.
5. **Shift Drawer Management**: Opens and closes register till shifts directly against `/shifts/open` and `/shifts/close` with real-time discrepancy calculation.

## Automated tests

Run the automated test suite across all modules:
```bash
npm test
```
The test suite covers:
- JWT access and refresh token lifecycle, verification, expiration, and cashier PIN hashing (`tests/tokens.test.ts`).
- Sales calculation, line items, discounts, tax, multi-tender settlement (cash & M-Pesa), customer credit, and negative total rejection (`tests/sales-calc.test.ts`).
- Shift opening float validation, expected cash tally, and physical cash variance/shortage/overage calculation (`tests/shifts.test.ts`).
- Offline sync schema validation, client-id idempotency on network retries, and delta timestamp filtering (`tests/sync.test.ts`).
- HTTP API integration: Health endpoint, Helmet security headers, and authentication route protection (`tests/api.test.ts`).

Run the migration reversibility check with `npm --workspace backend run migrate:up && npm --workspace backend run migrate:down && npm --workspace backend run migrate:up`.

## Render deployment

The production Express service serves the compiled dashboard at `/` and the API on the same origin. Leave `VITE_API_BASE_URL` unset. Set `CORS_ORIGINS` only for separate web clients. The free web service in `render.yaml` uses an existing Supabase database. Deploys are manual.

1. Use the Supabase session pooler on port 5432. Keep the administrator and application URLs separate. Set `DATABASE_URL` for the migration process to the administrator URL with `?sslmode=verify-full`. From the repository root run the following before deploying schema changes.

   ```bash
   NODE_EXTRA_CA_CERTS="$PWD/backend/certs/supabase-ca.crt" npm --workspace backend run migrate:up -- --schema pos --create-schema --reject-unauthorized
   ```

2. For a new installation, create a dedicated PostgreSQL login named `pos_app` with a unique password. Apply `backend/src/db/pos-access.sql` as the migration owner. Keep the `pos` schema private and provision the first owner, business and shop separately. Never run the demo seed on a hosted database.
3. Set the Render service's `DATABASE_URL` to the session pooler URL for `pos_app.<project-ref>` without SSL query parameters. The backend verifies the pooler certificate with the Supabase root CA in `backend/certs`. Supply independent `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` values using Render secrets. The Blueprint can generate these for new installations.
4. Run `npm ci --include=dev --workspace backend --workspace dashboard && npm run build`, then `npm --workspace backend run start` with the production environment. Check `/health` and sign in at `/`.
