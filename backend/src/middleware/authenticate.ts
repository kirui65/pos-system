import type { RequestHandler } from 'express';
import { env } from '../config/env';
import { pool } from '../db/pool';
import { HttpError } from '../utils/httpError';
import {
  type PlatformTokenPayload,
  type TokenPayload,
  verifyPlatformToken,
  verifyToken,
} from '../utils/tokens';

export type AuthContext = Pick<TokenPayload, 'userId' | 'businessId' | 'role' | 'shopId'>;
export type PlatformAuthContext = Pick<PlatformTokenPayload, 'adminId' | 'email'>;

export const authenticate: RequestHandler = (request, response, next) => {
  const authorization = request.header('authorization');
  if (!authorization?.startsWith('Bearer ')) return next(new HttpError(401, 'UNAUTHORIZED', 'Authentication is required.'));
  const payload = verifyToken(authorization.slice(7), env.JWT_ACCESS_SECRET, 'access');
  if (!payload) return next(new HttpError(401, 'UNAUTHORIZED', 'Invalid or expired access token.'));

  void pool.query<{
    id: string;
    business_id: string;
    role: string;
    is_active: boolean;
    business_status: string;
    business_deleted_at: Date | null;
    shop_id: string | null;
    shop_is_active: boolean | null;
    shop_deleted_at: Date | null;
  }>(
    `SELECT
       u.id,
       u.business_id,
       u.role,
       u.is_active,
       b.status AS business_status,
       b.deleted_at AS business_deleted_at,
       s.id AS shop_id,
       s.is_active AS shop_is_active,
       s.deleted_at AS shop_deleted_at
     FROM users u
     JOIN businesses b ON b.id = u.business_id
     LEFT JOIN shops s ON s.id = $3 AND s.business_id = u.business_id
     WHERE u.id = $1 AND u.business_id = $2 AND u.deleted_at IS NULL`,
    [payload.userId, payload.businessId, payload.shopId],
  ).then(async (result) => {
    const user = result.rows[0];
    if (!user?.is_active) {
      throw new HttpError(401, 'UNAUTHORIZED', 'User account is unavailable.');
    }
    if (
      user.business_status !== 'active' ||
      user.business_deleted_at ||
      !user.shop_id ||
      !user.shop_is_active ||
      user.shop_deleted_at
    ) {
      throw new HttpError(403, 'SHOP_ACCESS_DENIED', 'This business or branch is unavailable.');
    }

    if (!['owner', 'manager'].includes(user.role)) {
      const membership = await pool.query(
        `SELECT 1
         FROM user_shops
         WHERE user_id = $1 AND business_id = $2 AND shop_id = $3`,
        [user.id, user.business_id, user.shop_id],
      );
      if (!membership.rowCount) {
        throw new HttpError(403, 'SHOP_ACCESS_DENIED', 'You are not assigned to this branch.');
      }
    }

    response.locals.auth = {
      userId: user.id,
      businessId: user.business_id,
      role: user.role,
      shopId: user.shop_id,
    } satisfies AuthContext;
    next();
  }).catch(next);
};

export function requireRoles(...roles: string[]): RequestHandler {
  return (_request, response, next) => {
    try {
      const auth = authContext(response);
      if (!roles.includes(auth.role)) {
        return next(new HttpError(403, 'FORBIDDEN', 'You do not have permission to access this resource.'));
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}

export function authContext(response: { locals: { auth?: AuthContext } }) {
  if (!response.locals.auth) throw new HttpError(401, 'UNAUTHORIZED', 'Authentication is required.');
  return response.locals.auth;
}

export const authenticatePlatform: RequestHandler = (request, response, next) => {
  const authorization = request.header('authorization');
  if (!authorization?.startsWith('Bearer ')) {
    return next(new HttpError(401, 'UNAUTHORIZED', 'Platform owner authentication is required.'));
  }
  const payload = verifyPlatformToken(authorization.slice(7), env.JWT_ACCESS_SECRET);
  if (!payload) {
    return next(new HttpError(401, 'UNAUTHORIZED', 'Invalid or expired platform owner token.'));
  }
  void pool.query<{ id: string; email: string }>(
    'SELECT id, email FROM super_admins WHERE id = $1 AND LOWER(email) = LOWER($2)',
    [payload.adminId, payload.email],
  ).then((result) => {
    const admin = result.rows[0];
    if (!admin) throw new HttpError(401, 'UNAUTHORIZED', 'Platform owner account is unavailable.');
    response.locals.platformAuth = {
      adminId: admin.id,
      email: admin.email,
    } satisfies PlatformAuthContext;
    next();
  }).catch(next);
};

export function platformAuthContext(response: { locals: { platformAuth?: PlatformAuthContext } }) {
  if (!response.locals.platformAuth) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Platform owner authentication is required.');
  }
  return response.locals.platformAuth;
}
