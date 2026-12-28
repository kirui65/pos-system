import {
  Product,
  Customer,
  Shop,
  SaleRecord,
  SaleDetail,
  Shift,
  StockMovement,
  DashboardSummary,
  DailyTrendPoint,
  TopProductItem,
  StaffMember,
  CreateStaffPayload,
  PlatformOwner,
  PlatformShop,
  PlatformShopAdmin,
  User,
} from '../types';

const API_BASE = import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? 'http://localhost:3000' : '');

function getHeaders(): HeadersInit {
  const token = localStorage.getItem('pos_access_token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers: {
      ...getHeaders(),
      ...(options.headers || {}),
    },
  });

  if (!res.ok) {
    if (res.status === 401 && !['/auth/login', '/auth/pin-login'].includes(endpoint) && localStorage.getItem('pos_access_token')) {
      localStorage.removeItem('pos_access_token');
      localStorage.removeItem('pos_refresh_token');
      window.location.reload();
    }
    let errMessage = `Request failed: ${res.statusText}`;
    try {
      const errData = await res.json();
      errMessage = errData.error?.message || errData.message || errMessage;
    } catch {
      // ignore
    }
    throw new Error(errMessage);
  }

  return res.status === 204 ? undefined as T : res.json();
}

async function platformRequest<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('pos_platform_token');
  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });

  if (!res.ok) {
    let errMessage = `Request failed: ${res.statusText}`;
    try {
      const errData = await res.json();
      errMessage = errData.error?.message || errData.message || errMessage;
    } catch {
      // ignore
    }
    if (res.status === 401) {
      localStorage.removeItem('pos_platform_token');
    }
    throw new Error(errMessage);
  }

  return res.status === 204 ? undefined as T : res.json();
}

export const api = {
  // Auth
  auth: {
    logout: (refreshToken: string) => request<void>('/auth/logout', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    }),
    me: () => request<{ user: User; businessId: string; shopId: string; shop: Shop }>('/auth/me'),
    shops: () => request<{ shops: Array<Pick<Shop, 'id' | 'name'>> }>('/auth/shops'),
    cashiers: (shopId: string) =>
      request<{ cashiers: Array<{ id: string; fullName: string; role: string }> }>(
        `/auth/cashiers?shopId=${encodeURIComponent(shopId)}`,
      ),
    login: (email: string, password: string) =>
      request<{ accessToken: string; refreshToken: string; user: User }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      }),
    pinLogin: (userId: string, pin: string, shopId: string) =>
      request<{ accessToken: string; refreshToken: string; user: User }>('/auth/pin-login', {
        method: 'POST',
        body: JSON.stringify({ userId, pin, shopId }),
      }),
    switchShop: (shopId: string) =>
      request<{ accessToken: string; refreshToken: string; user: User }>('/auth/switch-shop', {
        method: 'POST',
        body: JSON.stringify({ shopId }),
      }),
  },

  // Shops
  shops: {
    list: () => request<{ shops: Shop[] }>('/shops'),
  },

  // Products & Inventory
  products: {
    list: () => request<{ products: Product[] }>('/products'),
    create: (data: Partial<Product>) =>
      request<{ product: Product }>('/products', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    update: (id: string, data: Partial<Product>) =>
      request<{ product: Product }>(`/products/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    delete: (id: string) => request<{ message: string; id: string }>(`/products/${id}`, { method: 'DELETE' }),
  },

  inventory: {
    list: () => request<{ inventory: Array<{ id: string; name: string; sku: string | null; barcode: string | null; quantity: number; reorderLevel: number }> }>('/inventory'),
    lowStock: () => request<{ products: Array<{ id: string; name: string; sku: string | null; quantity: number; reorderLevel: number }> }>('/inventory/low-stock'),
    adjust: (data: { productId: string; quantityChange: number; type: string; reason?: string }) =>
      request<{ productId: string; newQuantity: number }>('/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    movements: () => request<{ movements: StockMovement[] }>('/inventory/movements'),
  },

  // Sales
  sales: {
    list: (limit = 50) => request<{ sales: SaleRecord[] }>(`/sales?limit=${limit}`),
    getById: (id: string) => request<{ sale: SaleDetail }>(`/sales/${id}`),
    create: (data: {
      items: Array<{ productId: string; quantity: number }>;
      payments: Array<{ method: 'cash' | 'mobile_money'; amountMinor: number }>;
    }) =>
      request<{ sale: { id: string; receiptNumber: string; totalMinor: number; paidMinor: number; changeMinor: number } }>('/sales', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    void: (id: string, reason?: string) =>
      request<{ sale: { id: string; receiptNumber: string; status: string; totalMinor: number } }>(`/sales/${id}/void`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }),
    refund: (id: string, reason?: string) =>
      request<{ sale: { id: string; receiptNumber: string; status: string; totalMinor: number } }>(`/sales/${id}/refund`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }),
  },

  // Shifts & Till
  shifts: {
    current: () => request<{ shift: Shift | null }>('/shifts/current'),
    list: () => request<{ shifts: Shift[] }>('/shifts'),
    open: (openingFloatMinor: number) =>
      request<{ shift: Shift }>('/shifts/open', {
        method: 'POST',
        body: JSON.stringify({ openingFloatMinor }),
      }),
    close: (shiftId: string, countedCashMinor: number, notes?: string) =>
      request<{ shift: Shift; differenceMinor: number }>('/shifts/close', {
        method: 'POST',
        body: JSON.stringify({ shiftId, countedCashMinor, notes }),
      }),
  },

  // Reports
  reports: {
    summary: (range: 'today' | 'week' | 'month' | 'all' = 'today') =>
      request<{ summary: DashboardSummary }>(`/reports/summary?range=${range}`),
    topProducts: () => request<{ topProducts: TopProductItem[] }>('/reports/top-products'),
    dailyTrend: () => request<{ trend: DailyTrendPoint[] }>('/reports/daily-trend'),
  },

  // Settings
  settings: {
    get: () => request<{ shop: Shop }>('/settings'),
    updateShop: (data: Partial<Shop>) =>
      request<{ shop: Shop }>('/settings/shop', {
        method: 'PATCH',
        body: JSON.stringify(data),
      }),
    staff: () => request<{ staff: StaffMember[] }>('/staff'),
    createStaff: (data: CreateStaffPayload) =>
      request<{ member: StaffMember }>('/staff', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    setStaffStatus: (id: string, isActive: boolean) =>
      request<{ member: StaffMember }>(`/staff/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
  },

  // Platform Owner (Super Admin) — uses isolated platform token
  platform: {
    login: async (email: string, password: string) => {
      const res = await fetch(`${API_BASE}/platform/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        let msg = `Login failed: ${res.statusText}`;
        try {
          const data = await res.json();
          msg = data.error?.message || data.message || msg;
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      return res.json() as Promise<{ accessToken: string; admin: PlatformOwner }>;
    },
    me: () => platformRequest<{ admin: PlatformOwner }>('/platform/auth/me'),
    shops: () => platformRequest<{ shops: PlatformShop[] }>('/platform/shops'),
    createShop: (data: { businessId?: string; businessName?: string; shopName: string; address?: string; phone?: string }) =>
      platformRequest<{ shop: PlatformShop }>('/platform/shops', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    createAdmin: (data: { businessId: string; fullName: string; email: string; password: string }) =>
      platformRequest<{ admin: PlatformShopAdmin }>('/platform/admins', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    setShopStatus: (shopId: string, isActive: boolean) =>
      platformRequest<{ shop: { id: string; isActive: boolean; name: string } }>(`/platform/shops/${shopId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      }),
    resetAdminPassword: (adminId: string, password: string) =>
      platformRequest<{ message: string }>(`/platform/admins/${adminId}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ password }),
      }),
  },

  // Offline Sync
  sync: {
    pull: (since?: string) =>
      request<{
        serverTime: string;
        products: Product[];
        categories: any[];
        stockLevels: any[];
        customers: Customer[];
        activeShift: Shift | null;
      }>(`/sync/pull${since ? `?since=${encodeURIComponent(since)}` : ''}`),
    push: (data: { deviceId?: string; sales?: any[]; customers?: any[] }) =>
      request<{
        serverTime: string;
        processed: {
          customers: any[];
          sales: any[];
        };
      }>('/sync/push', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
  },
};
