import { useMemo, useState } from 'react';
import { Product } from '../../types';
import { api } from '../../services/api';
import { useToast } from '../../components/ui/Toast';
import { formatKES } from '../../utils/formatters';
import { Search, ShoppingBag } from '../../components/ui/Icon';

interface SellViewProps {
  products: Product[];
  hasOpenShift: boolean;
  taxRateBps: number;
  onRefresh: () => Promise<void>;
  onOpenShifts: () => void;
}

export function SellView({ products, hasOpenShift, taxRateBps, onRefresh, onOpenShifts }: SellViewProps) {
  const { success, error } = useToast();
  const [query, setQuery] = useState('');
  const [cart, setCart] = useState<Array<{ product: Product; quantity: number }>>([]);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'mobile_money'>('cash');
  const [submitting, setSubmitting] = useState(false);

  const matchingProducts = useMemo(() => {
    const search = query.trim().toLowerCase();
    return products.filter((product) => (
      !search ||
      product.name.toLowerCase().includes(search) ||
      product.sku?.toLowerCase().includes(search) ||
      product.barcode?.toLowerCase().includes(search)
    ));
  }, [products, query]);

  const subtotalMinor = cart.reduce(
    (total, line) => total + Math.round(line.product.sellingPriceMinor * line.quantity),
    0,
  );
  const totalMinor = subtotalMinor + Math.round(subtotalMinor * taxRateBps / 10_000);

  const addProduct = (product: Product) => {
    setCart((items) => {
      const current = items.find((item) => item.product.id === product.id);
      if (current) {
        return items.map((item) => (
          item.product.id === product.id ? { ...item, quantity: item.quantity + 1 } : item
        ));
      }
      return [...items, { product, quantity: 1 }];
    });
  };

  const changeQuantity = (productId: string, quantity: number) => {
    setCart((items) => items
      .map((item) => item.product.id === productId ? { ...item, quantity } : item)
      .filter((item) => item.quantity > 0));
  };

  const submitSale = async () => {
    if (!hasOpenShift) {
      onOpenShifts();
      return;
    }
    if (!cart.length) return;
    try {
      setSubmitting(true);
      const result = await api.sales.create({
        items: cart.map(({ product, quantity }) => ({ productId: product.id, quantity })),
        payments: [{ method: paymentMethod, amountMinor: totalMinor }],
      });
      success(`Sale ${result.sale.receiptNumber} completed.`);
      setCart([]);
      await onRefresh();
    } catch (err) {
      error(err instanceof Error ? err.message : 'Unable to complete sale.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ padding: '0 36px 36px', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <section className="heading" style={{ paddingLeft: 0, paddingRight: 0, paddingBottom: 0 }}>
        <div>
          <em>POINT OF SALE</em>
          <h1>Sell</h1>
          <span>Search products by name, SKU, or barcode and add them to the sale.</span>
        </div>
      </section>

      {!hasOpenShift && (
        <section
          role="status"
          style={{
            padding: 18,
            background: '#fff8e6',
            border: '1px solid #f3d48b',
            borderRadius: 10,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 16,
          }}
        >
          <div>
            <strong>Open a shift before making a sale</strong>
            <div style={{ fontSize: 13, marginTop: 4 }}>Your sales and receipts are recorded against your own active shift.</div>
          </div>
          <button className="primary" onClick={onOpenShifts}>Open shift</button>
        </section>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.5fr) minmax(280px, 0.9fr)', gap: 20 }}>
        <section className="panel" style={{ padding: 20, background: '#fff', borderRadius: 12 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
            <Search size={16} color="#75879a" />
            <input
              aria-label="Search products"
              placeholder="Search products, SKU, or barcode"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              style={{ width: '100%', padding: 11, border: '1px solid #dce4e8', borderRadius: 7 }}
            />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 10 }}>
            {matchingProducts.map((product) => {
              const outOfStock = product.trackStock && Number(product.stockQuantity) <= 0;
              return (
                <button
                  type="button"
                  key={product.id}
                  disabled={outOfStock || !hasOpenShift}
                  onClick={() => addProduct(product)}
                  style={{
                    textAlign: 'left',
                    padding: 14,
                    border: '1px solid #e1e7ec',
                    borderRadius: 9,
                    background: outOfStock ? '#f5f7f9' : '#fff',
                    cursor: outOfStock || !hasOpenShift ? 'not-allowed' : 'pointer',
                    opacity: outOfStock ? 0.6 : 1,
                  }}
                >
                  <strong style={{ display: 'block', color: '#18334a', marginBottom: 8 }}>{product.name}</strong>
                  <span style={{ display: 'block', color: '#107c6f', fontWeight: 700 }}>{formatKES(product.sellingPriceMinor)}</span>
                  <small style={{ color: '#718096' }}>
                    {product.trackStock ? `${product.stockQuantity} in stock` : 'Stock not tracked'}
                  </small>
                </button>
              );
            })}
            {!matchingProducts.length && <p>No matching products.</p>}
          </div>
        </section>

        <section className="panel" style={{ padding: 20, background: '#fff', borderRadius: 12, alignSelf: 'start' }}>
          <h2 style={{ margin: '0 0 16px', display: 'flex', alignItems: 'center', gap: 8, fontSize: 17 }}>
            <ShoppingBag size={18} /> Current sale
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {cart.map(({ product, quantity }) => (
              <div key={product.id} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 8, borderBottom: '1px solid #edf1f4', paddingBottom: 10 }}>
                <div>
                  <strong>{product.name}</strong>
                  <div style={{ fontSize: 12, color: '#718096' }}>{formatKES(product.sellingPriceMinor)} each</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <button aria-label={`Decrease ${product.name}`} onClick={() => changeQuantity(product.id, quantity - 1)}>-</button>
                  <span>{quantity}</span>
                  <button aria-label={`Increase ${product.name}`} onClick={() => changeQuantity(product.id, quantity + 1)}>+</button>
                </div>
              </div>
            ))}
            {!cart.length && <p style={{ color: '#718096', fontSize: 13 }}>Add products to start a sale.</p>}
          </div>
          <label style={{ display: 'block', marginTop: 18, fontSize: 13 }}>
            Payment method
            <select
              value={paymentMethod}
              onChange={(event) => setPaymentMethod(event.target.value as 'cash' | 'mobile_money')}
              style={{ display: 'block', width: '100%', marginTop: 6, padding: 10, border: '1px solid #dce4e8', borderRadius: 7 }}
            >
              <option value="cash">Cash</option>
              <option value="mobile_money">M-Pesa</option>
            </select>
          </label>
          {taxRateBps > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 12, color: '#718096', fontSize: 13 }}>
              <span>Tax</span><span>{formatKES(totalMinor - subtotalMinor)}</span>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 20, fontSize: 17, fontWeight: 800 }}>
            <span>Total</span><span>{formatKES(totalMinor)}</span>
          </div>
          <button
            type="button"
            className="primary"
            disabled={!cart.length || !hasOpenShift || submitting}
            onClick={() => { void submitSale(); }}
            style={{ width: '100%', marginTop: 14 }}
          >
            {submitting ? 'Completing sale…' : 'Complete sale'}
          </button>
        </section>
      </div>
    </div>
  );
}
