import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { resolve } from 'node:path';
import { env } from './config/env';
import { errorHandler } from './middleware/errorHandler';
import { requestLogger } from './middleware/requestLogger';
import { healthRouter } from './modules/health/routes';
import { authRouter } from './modules/auth/routes';
import { platformRouter } from './modules/platform/routes';
import { inventoryRouter } from './modules/inventory/routes';
import { productsRouter } from './modules/products/routes';
import { shopsRouter } from './modules/shops/routes';
import { customersRouter } from './modules/customers/routes';
import { salesRouter } from './modules/sales/routes';
import { shiftsRouter } from './modules/shifts/routes';
import { reportsRouter } from './modules/reports/routes';
import { settingsRouter } from './modules/settings/routes';
import { syncRouter } from './modules/sync/routes';

const dashboardPaths = ['/overview', '/sell', '/sales', '/inventory', '/shifts', '/reports', '/settings'];

export function createApp(dashboardDir?: string) {
  const app = express();
  app.use(requestLogger);
  app.use(helmet());
  if (dashboardDir) {
    app.use(express.static(dashboardDir));
    app.get(dashboardPaths, (request, response, next) => {
      // Some tabs share URLs with API endpoints. Keep JSON as the default for */* requests.
      response.vary('Accept');
      if (request.accepts('json', 'html') !== 'html') return next();
      response.sendFile('index.html', { root: dashboardDir });
    });
  }
  app.use(cors({ origin: env.CORS_ORIGINS.split(',').map((origin) => origin.trim()) }));
  app.use(express.json());
  app.use(healthRouter);
  app.use(authRouter);
  app.use(platformRouter);
  app.use(shopsRouter);
  app.use(productsRouter);
  app.use(inventoryRouter);
  app.use(customersRouter);
  app.use(salesRouter);
  app.use(shiftsRouter);
  app.use(reportsRouter);
  app.use(settingsRouter);
  app.use(syncRouter);
  app.use(errorHandler);
  return app;
}

export const app = createApp(env.NODE_ENV === 'production' ? resolve(__dirname, '../../dashboard/dist') : undefined);


