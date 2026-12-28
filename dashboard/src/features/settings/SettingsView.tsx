import React, { useMemo, useState } from 'react';
import { Badge, BadgeVariant } from '../../components/ui/Badge';
import { Plus, Store, Users } from '../../components/ui/Icon';
import { Shop, StaffMember, User } from '../../types';
import { api } from '../../services/api';
import { useToast } from '../../components/ui/Toast';
import { CreateStaffModal } from './CreateStaffModal';

interface SettingsViewProps {
  currentUser: User | null;
  shops: Shop[];
  currentShop: Shop | null;
  staffList: StaffMember[];
  onUpdateShop: (shop: Shop) => void;
  onStaffCreated: (member: StaffMember) => void;
  onStaffStatusChanged: (staffId: string, isActive: boolean) => void;
  onOpenShopModal: () => void;
}

function getRoleMeta(role: string): { label: string; variant: BadgeVariant } {
  switch (role.toLowerCase()) {
    case 'owner':
      return { label: 'OWNER', variant: 'success' };
    case 'manager':
      return { label: 'ADMIN', variant: 'success' };
    case 'cashier':
      return { label: 'CASHIER', variant: 'info' };
    case 'stock_clerk':
      return { label: 'STOCK CLERK', variant: 'neutral' };
    default:
      return { label: role.toUpperCase(), variant: 'default' };
  }
}

export function SettingsView({
  currentUser,
  shops,
  currentShop,
  staffList,
  onUpdateShop,
  onStaffCreated,
  onStaffStatusChanged,
  onOpenShopModal,
}: SettingsViewProps) {
  const { success, error } = useToast();
  const [name, setName] = useState(currentShop?.name ?? '');
  const [address, setAddress] = useState(currentShop?.address ?? '');
  const [phone, setPhone] = useState(currentShop?.phone ?? '');
  const [receiptFooter, setReceiptFooter] = useState(
    currentShop?.receiptFooter ?? ''
  );
  const [taxRatePct, setTaxRatePct] = useState(
    ((currentShop?.taxRateBps ?? 0) / 100).toString()
  );
  const [saving, setSaving] = useState(false);
  const [createStaffOpen, setCreateStaffOpen] = useState(false);
  const [togglingStaffId, setTogglingStaffId] = useState<string | null>(null);

  const isOwner = currentUser?.role?.toLowerCase() === 'owner';
  const isManager = currentUser?.role?.toLowerCase() === 'manager';

  const handleToggleStaffStatus = async (member: StaffMember) => {
    try {
      setTogglingStaffId(member.id);
      const nextActive = !member.isActive;
      await api.settings.setStaffStatus(member.id, nextActive);
      onStaffStatusChanged(member.id, nextActive);
      success(`${member.fullName} ${nextActive ? 'reactivated' : 'deactivated'}. Sales history is preserved.`);
    } catch (err: unknown) {
      error(err instanceof Error ? err.message : 'Could not update staff status.');
    } finally {
      setTogglingStaffId(null);
    }
  };

  const shopNamesById = useMemo(
    () => new Map(shops.map((shop) => [shop.id, shop.name])),
    [shops],
  );

  const handleSaveShopSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setSaving(true);
      const taxRateBps = Math.round(Number(taxRatePct) * 100);
      const res = await api.settings.updateShop({
        name,
        address,
        phone,
        receiptFooter,
        taxRateBps,
      });
      if (res.shop) onUpdateShop(res.shop);
      success('Shop configuration and tax settings saved.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to save settings';
      error(msg);
    } finally {
      setSaving(false);
    }
  };

  const defaultStaff: StaffMember[] = [
    { id: '1', fullName: 'Demo Manager', role: 'manager', email: 'manager@demo.local', phone: null, isActive: true },
    { id: '2', fullName: 'Cashier One', role: 'cashier', email: null, phone: '+254 711 111 111', isActive: true },
    { id: '3', fullName: 'Cashier Two', role: 'cashier', email: null, phone: '+254 722 222 222', isActive: true },
  ];

  const displayStaff = import.meta.env.DEV && !staffList.length ? defaultStaff : staffList;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24, padding: '0 36px 36px' }}>
      {/* Header */}
      <section className="heading" style={{ paddingLeft: 0, paddingRight: 0, paddingBottom: 0 }}>
        <div>
          <em>ADMINISTRATIVE CONTROLS</em>
          <h1>Shop Settings & Staff</h1>
          <span>Manage store identity, receipt footer templates, tax rates, and authorized personnel.</span>
        </div>
        <button
          onClick={onOpenShopModal}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            border: '1px solid #147c70',
            background: '#e9f6f3',
            color: '#147c70',
            borderRadius: 8,
            padding: '9px 14px',
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          <Store size={14} />
          Switch Branch Location
        </button>
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: 20 }}>
        {/* Branch Profile & Tax */}
        <div className="panel" style={{ background: '#ffffff', borderRadius: 12, padding: 24, border: '1px solid #e3e8ec' }}>
          <h3 style={{ margin: '0 0 16px', fontSize: 16, fontWeight: 700, color: '#13283b' }}>
            Store Profile & Tax Setup
          </h3>

          <form onSubmit={handleSaveShopSettings} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <label style={{ fontSize: 12, fontWeight: 700, color: '#334455' }}>
              Store / Branch Name *
              <input
                required
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                style={{ width: '100%', marginTop: 6, padding: '9px 12px', border: '1px solid #dce4e8', borderRadius: 7, fontSize: 13 }}
              />
            </label>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <label style={{ fontSize: 12, fontWeight: 700, color: '#334455' }}>
                Physical Address
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  style={{ width: '100%', marginTop: 6, padding: '9px 12px', border: '1px solid #dce4e8', borderRadius: 7, fontSize: 13 }}
                />
              </label>

              <label style={{ fontSize: 12, fontWeight: 700, color: '#334455' }}>
                Contact Phone
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  style={{ width: '100%', marginTop: 6, padding: '9px 12px', border: '1px solid #dce4e8', borderRadius: 7, fontSize: 13 }}
                />
              </label>
            </div>

            <label style={{ fontSize: 12, fontWeight: 700, color: '#334455' }}>
              Standard VAT Tax Rate (%)
              <input
                type="number"
                step="0.1"
                min="0"
                max="100"
                value={taxRatePct}
                onChange={(e) => setTaxRatePct(e.target.value)}
                style={{ width: '100%', marginTop: 6, padding: '9px 12px', border: '1px solid #dce4e8', borderRadius: 7, fontSize: 13 }}
              />
              <span style={{ fontSize: 11, color: '#8899a6', marginTop: 4, display: 'block' }}>
                Applied to sales receipts where VAT is configured.
              </span>
            </label>

            <label style={{ fontSize: 12, fontWeight: 700, color: '#334455' }}>
              Customer Receipt Footer Text
              <textarea
                rows={3}
                value={receiptFooter}
                onChange={(e) => setReceiptFooter(e.target.value)}
                style={{ width: '100%', marginTop: 6, padding: '8px 12px', border: '1px solid #dce4e8', borderRadius: 7, fontSize: 12 }}
              />
            </label>

            <button
              type="submit"
              className="primary"
              disabled={saving}
              style={{ padding: 12, marginTop: 8 }}
            >
              {saving ? 'Saving Changes...' : 'Save Store Settings'}
            </button>
          </form>
        </div>

        {/* Authorized Staff & Roles */}
        <div className="panel" style={{ background: '#ffffff', borderRadius: 12, padding: 24, border: '1px solid #e3e8ec', display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#13283b' }}>
                Authorized Staff
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: 12, color: '#7a8a97' }}>
                Team members across your business
              </p>
            </div>
            {isOwner ? (
              <button
                type="button"
                className="primary"
                onClick={() => setCreateStaffOpen(true)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '8px 12px',
                  fontSize: 12,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <Plus size={14} />
                Add Staff
              </button>
            ) : (
              <Users size={18} color="#8898a6" />
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 8 }}>
            {displayStaff.map((st) => {
              const roleMeta = getRoleMeta(st.role);
              const targetRole = st.role.toLowerCase();
              const isAllShops = targetRole === 'owner' || targetRole === 'manager';
              const branchLabel = isAllShops
                ? 'All branches'
                : st.shopIds && st.shopIds.length > 0
                ? st.shopIds.map((id) => shopNamesById.get(id)).filter(Boolean).join(', ')
                : null;
              const canToggleStatus =
                st.id !== currentUser?.id &&
                targetRole !== 'owner' &&
                (isOwner || (isManager && targetRole === 'cashier'));

              return (
                <div
                  key={st.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    padding: '12px 14px',
                    background: st.isActive ? '#f8fafc' : '#fcf6f6',
                    border: st.isActive ? '1px solid #edf2f5' : '1px solid #f4d9d7',
                    borderRadius: 8,
                    opacity: st.isActive ? 1 : 0.82,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <strong style={{ fontSize: 13, color: '#13283b' }}>{st.fullName}</strong>
                      {!st.isActive && <Badge variant="danger">INACTIVE</Badge>}
                    </div>
                    <small style={{ fontSize: 11, color: '#7a8a97', display: 'block', marginTop: 2 }}>
                      {st.email ? st.email : 'Security PIN Access'}
                      {branchLabel ? ` · ${branchLabel}` : ''}
                    </small>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                    <Badge variant={roleMeta.variant}>
                      {roleMeta.label}
                    </Badge>
                    {canToggleStatus && (
                      <button
                        type="button"
                        disabled={togglingStaffId === st.id}
                        onClick={() => handleToggleStaffStatus(st)}
                        style={{
                          border: st.isActive ? '1px solid #f3c1bd' : '1px solid #b9dfd5',
                          background: '#ffffff',
                          color: st.isActive ? '#b42318' : '#147c70',
                          borderRadius: 6,
                          padding: '4px 8px',
                          fontSize: 11,
                          fontWeight: 600,
                          cursor: togglingStaffId === st.id ? 'not-allowed' : 'pointer',
                        }}
                      >
                        {st.isActive ? 'Deactivate' : 'Reactivate'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {!displayStaff.length && (
              <div className="empty" style={{ padding: '24px 12px', fontSize: 12 }}>
                No staff accounts found yet.
              </div>
            )}
          </div>

          <div style={{ marginTop: 'auto', paddingTop: 16, borderTop: '1px solid #edf2f5', fontSize: 11, color: '#8898a6' }}>
            {isOwner
              ? 'As owner, you can create admin (manager) accounts with email sign-in and cashier accounts with PIN sign-in.'
              : 'Only the business owner can create new admin or cashier accounts.'}
          </div>
        </div>
      </div>

      {isOwner && (
        <CreateStaffModal
          isOpen={createStaffOpen}
          shops={shops}
          currentShop={currentShop}
          onClose={() => setCreateStaffOpen(false)}
          onCreated={onStaffCreated}
        />
      )}
    </div>
  );
}
