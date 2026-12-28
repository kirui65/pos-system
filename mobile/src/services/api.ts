export interface Cashier {
  id: string;
  fullName: string;
  role: string;
}

export interface Shop {
  id: string;
  name: string;
  address?: string;
  phone?: string;
  currencyCode?: string;
  taxRateBps?: number;
}

export interface MobileProduct {
  id: string;
  name: string;
  sku: string | null;
  category: string;
  sellingPriceMinor: number;
  stock: number;
  trackStock?: boolean;
}

export interface ShiftData {
  id: string;
  openedAt: string;
  openingFloatMinor: number;
  cashSalesMinor: number;
  salesCount: number;
  cashierName: string;
}

export interface CompletedSale {
  receiptNumber: string;
  soldAt: string;
  totalMinor: number;
  paidMinor: number;
  changeMinor: number;
  paymentMethod: 'cash' | 'mobile_money';
  reference?: string;
  items: Array<{
    product: MobileProduct;
    quantity: number;
  }>;
  cashierName: string;
  synced: boolean;
}

export interface SyncPendingSale {
  clientId: string;
  items: Array<{
    productId: string;
    quantity: number;
    unitPriceMinor: number;
    discountMinor: number;
  }>;
  payments: Array<{
    method: 'cash' | 'mobile_money';
    amountMinor: number;
    reference?: string;
  }>;
  soldAt: string;
  shiftId?: string | null;
  receiptNumber: string;
  totalMinor: number;
  paidMinor: number;
  changeMinor: number;
  cashierName: string;
}

let activeToken: string | null = null;
let currentBaseUrl: string = 'http://localhost:3000';

export function setApiBaseUrl(url: string) {
  currentBaseUrl = url.replace(/\/+$/, '');
}

export function getApiBaseUrl(): string {
  return currentBaseUrl;
}

export function setAuthToken(token: string | null) {
  activeToken = token;
}

export function getAuthToken(): string | null {
  return activeToken;
}

async function apiFetch<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6000);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string> || {}),
    };

    if (activeToken) {
      headers['Authorization'] = `Bearer ${activeToken}`;
    }

    const response = await fetch(`${currentBaseUrl}${endpoint}`, {
      ...options,
      headers,
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      let message = `HTTP ${response.status}: ${response.statusText}`;
      try {
        const body = await response.json();
        if (body.message) message = body.message;
      } catch {
        // use default status message
      }
      throw new Error(message);
    }

    return (await response.json()) as T;
  } catch (err: any) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      throw new Error('Network timeout: Server did not respond in 6s.');
    }
    throw err;
  }
}

export const mobileApi = {
  // Check backend server health
  checkHealth: async (): Promise<boolean> => {
    try {
      const res = await apiFetch<{ status: string }>('/health');
      return res.status === 'ok';
    } catch {
      return false;
    }
  },

  // Auth endpoints
  getCashiers: async (shopId: string): Promise<Cashier[]> => {
    const res = await apiFetch<{ cashiers: Cashier[] }>(`/auth/cashiers?shopId=${encodeURIComponent(shopId)}`);
    return res.cashiers;
  },

  pinLogin: async (userId: string, pin: string, shopId: string) => {
    const res = await apiFetch<{
      accessToken: string;
      refreshToken: string;
      user: { id: string; fullName: string; role: string };
      shop: { id: string; name: string };
    }>('/auth/pin-login', {
      method: 'POST',
      body: JSON.stringify({ userId, pin, shopId }),
    });
    setAuthToken(res.accessToken);
    return res;
  },

  getShops: async (): Promise<Shop[]> => {
    const res = await apiFetch<{ shops: Shop[] }>('/auth/shops');
    return res.shops;
  },

  // Products and inventory
  getProducts: async (): Promise<MobileProduct[]> => {
    const res = await apiFetch<{
      products: Array<{
        id: string;
        name: string;
        sku: string;
        categoryName?: string;
        sellingPriceMinor: number;
        stockQuantity: number;
        trackStock: boolean;
      }>;
    }>('/products');

    return res.products.map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.sku || 'N/A',
      category: p.categoryName || 'Groceries',
      sellingPriceMinor: p.sellingPriceMinor,
      stock: Number(p.stockQuantity),
      trackStock: p.trackStock,
    }));
  },

  // Shifts
  getCurrentShift: async (): Promise<ShiftData | null> => {
    const res = await apiFetch<{ shift: ShiftData | null }>('/shifts/current');
    return res.shift;
  },

  openShift: async (openingFloatMinor: number, notes?: string): Promise<ShiftData> => {
    const res = await apiFetch<{ shift: ShiftData }>('/shifts/open', {
      method: 'POST',
      body: JSON.stringify({ openingFloatMinor, notes }),
    });
    return res.shift;
  },

  closeShift: async (shiftId: string, countedCashMinor: number, notes?: string) => {
    return await apiFetch<{ shift: any; differenceMinor: number }>('/shifts/close', {
      method: 'POST',
      body: JSON.stringify({ shiftId, countedCashMinor, notes }),
    });
  },

  // Sales
  createSale: async (saleData: {
    customerId?: string | null;
    shiftId?: string | null;
    items: Array<{ productId: string; quantity: number; unitPriceMinor?: number; discountMinor?: number }>;
    payments: Array<{ method: 'cash' | 'mobile_money'; amountMinor: number; reference?: string }>;
  }) => {
    return await apiFetch<{
      sale: {
        id: string;
        receiptNumber: string;
        totalMinor: number;
        paidMinor: number;
        changeMinor: number;
      };
    }>('/sales', {
      method: 'POST',
      body: JSON.stringify(saleData),
    });
  },

  // Offline Sync
  syncPush: async (sales: SyncPendingSale[]) => {
    return await apiFetch<{
      serverTime: string;
      processed: {
        customers: any[];
        sales: Array<{
          clientId: string;
          serverId: string;
          receiptNumber: string;
          status: 'created' | 'already_synced' | 'failed';
          error?: string;
        }>;
      };
    }>('/sync/push', {
      method: 'POST',
      body: JSON.stringify({ sales }),
    });
  },
};
