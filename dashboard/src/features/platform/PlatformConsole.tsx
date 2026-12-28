import React, { useCallback, useEffect, useState } from 'react';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Store,
} from '../../components/ui/Icon';
import { PlatformOwner, PlatformShop, PlatformShopAdmin } from '../../types';
import { api } from '../../services/api';

interface PlatformConsoleProps {
  onLogout: () => void;
}

export function PlatformConsole({ onLogout }: PlatformConsoleProps) {
  const { success, error } = useToast();
  const [admin, setAdmin] = useState<PlatformOwner | null>(null);
  const [shops, setShops] = useState<PlatformShop[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyShopId, setBusyShopId] = useState<string | null>(null);
  const [shopFormOpen, setShopFormOpen] = useState(false);
  const [adminFormOpen, setAdminFormOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [shopForm, setShopForm] = useState({ businessId: '', businessName: '', shopName: '', address: '', phone: '' });
  const [adminForm, setAdminForm] = useState({ businessId: '', fullName: '', email: '', password: '' });

  const [resetTarget, setResetTarget] = useState<PlatformShopAdmin | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [meRes, shopsRes] = await Promise.all([
        api.platform.me(),
        api.platform.shops(),
      ]);
      setAdmin(meRes.admin);
      setShops(shopsRes.shops);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to load platform data.';
      error(msg);
      if (!localStorage.getItem('pos_platform_token')) {
        onLogout();
      }
    } finally {
      setLoading(false);
    }
  }, [error, onLogout]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleToggleShopStatus = async (shop: PlatformShop) => {
    try {
      setBusyShopId(shop.id);
      const nextActive = !shop.isActive;
      await api.platform.setShopStatus(shop.id, nextActive);
      setShops((prev) =>
        prev.map((item) => (item.id === shop.id ? { ...item, isActive: nextActive } : item)),
      );
      success(`${shop.name} is now ${nextActive ? 'active' : 'suspended'}.`);
    } catch (err: unknown) {
      error(err instanceof Error ? err.message : 'Could not update shop status.');
    } finally {
      setBusyShopId(null);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError(null);
    if (newPassword.length < 8) {
      setResetError('New password must be at least 8 characters long.');
      return;
    }

    try {
      setResetting(true);
      await api.platform.resetAdminPassword(resetTarget.id, newPassword);
      success(`Password reset for ${resetTarget.fullName}. Existing sessions revoked.`);
      setResetTarget(null);
      setNewPassword('');
      setShowPassword(false);
    } catch (err: unknown) {
      setResetError(err instanceof Error ? err.message : 'Could not reset password.');
    } finally {
      setResetting(false);
    }
  };

  const handleCreateShop = async (event: React.FormEvent) => {
    event.preventDefault();
    setCreateError(null);
    try {
      setCreating(true);
      const { businessId, businessName, ...details } = shopForm;
      const { shop } = await api.platform.createShop({
        ...details,
        ...(businessId ? { businessId } : { businessName }),
      });
      setShops((previous) => [...previous, shop]);
      setShopFormOpen(false);
      setShopForm({ businessId: '', businessName: '', shopName: '', address: '', phone: '' });
      success(`${shop.name} registered.`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Could not register the shop.');
    } finally {
      setCreating(false);
    }
  };

  const handleCreateAdmin = async (event: React.FormEvent) => {
    event.preventDefault();
    setCreateError(null);
    try {
      setCreating(true);
      const { admin: newAdmin } = await api.platform.createAdmin(adminForm);
      setShops((previous) => previous.map((shop) => (
        shop.businessId === newAdmin.businessId
          ? { ...shop, admins: [...shop.admins, newAdmin] }
          : shop
      )));
      setAdminFormOpen(false);
      setAdminForm({ businessId: '', fullName: '', email: '', password: '' });
      success(`Admin account created for ${newAdmin.email}.`);
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Could not create the admin account.');
    } finally {
      setCreating(false);
    }
  };

  const handleSignOut = () => {
    localStorage.removeItem('pos_platform_token');
    onLogout();
  };

  const businesses = Array.from(
    new Map(shops.map((shop) => [shop.businessId, { id: shop.businessId, name: shop.businessName }])).values(),
  );

  return (
    <div style={{ minHeight: '100vh', background: '#f4f7f9' }}>
      <div
        style={{
          background: '#102c45',
          color: '#ffffff',
          padding: '16px 32px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span className="auth-logo-mark" aria-hidden="true">P</span>
          <div>
            <strong style={{ display: 'block', font: '800 18px Manrope, sans-serif' }}>
              pesa<span style={{ color: '#5fd6b5' }}>POS</span> Platform Console
            </strong>
            <small style={{ color: '#9bb6cb', fontSize: 11.5 }}>
              {admin?.email || 'Platform Owner'} · Shop &amp; admin access controls
            </small>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            onClick={() => { setCreateError(null); setShopFormOpen(true); }}
            style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #2b5474', background: '#183c5b', color: '#e5eef5', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
          >
            Register Shop
          </button>
          <button
            type="button"
            disabled={!businesses.length}
            onClick={() => {
              setCreateError(null);
              setAdminForm((form) => ({ ...form, businessId: businesses[0]?.id ?? '' }));
              setAdminFormOpen(true);
            }}
            style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #2b5474', background: '#183c5b', color: '#e5eef5', fontSize: 12, fontWeight: 600, cursor: businesses.length ? 'pointer' : 'not-allowed' }}
          >
            Create Admin
          </button>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 12px',
              borderRadius: 8,
              border: '1px solid #2b5474',
              background: '#183c5b',
              color: '#e5eef5',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 12px',
              borderRadius: 8,
              border: '1px solid #3c6586',
              background: 'transparent',
              color: '#ffffff',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <LogOut size={14} />
            Sign out
          </button>
        </div>
      </div>

      <div style={{ maxWidth: 1040, margin: '0 auto', padding: '28px 24px 48px', display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '12px 16px',
            background: '#eaf5f2',
            border: '1px solid #c3e6dc',
            borderRadius: 10,
            color: '#115e54',
            fontSize: 12.5,
          }}
        >
          <ShieldCheck size={17} />
          <span>
            Platform owner access is isolated from store operations: register shops, create or reset admin accounts, and suspend or reactivate shops. Platform owners cannot sell or edit shop products or sales.
          </span>
        </div>

        {loading && !shops.length ? (
          <div className="panel" style={{ padding: 36, textAlign: 'center', color: '#6b7f90' }}>
            <Loader2 size={20} className="spin" />
            <p style={{ margin: '10px 0 0', fontSize: 13 }}>Loading shops…</p>
          </div>
        ) : !shops.length ? (
          <div className="panel" style={{ padding: 36, textAlign: 'center', color: '#6b7f90' }}>
            No shops registered yet.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {shops.map((shop) => (
              <div
                key={shop.id}
                className="panel"
                style={{
                  background: '#ffffff',
                  borderRadius: 12,
                  border: '1px solid #e2e8ed',
                  padding: 20,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 14,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                    <span
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 10,
                        background: shop.isActive ? '#e6f5f0' : '#fdeeed',
                        color: shop.isActive ? '#147c70' : '#c5281b',
                        display: 'grid',
                        placeItems: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <Store size={18} />
                    </span>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: 15, color: '#102c45' }}>{shop.name}</strong>
                        <Badge variant={shop.isActive ? 'success' : 'danger'}>
                          {shop.isActive ? 'ACTIVE' : 'SUSPENDED'}
                        </Badge>
                      </div>
                      <small style={{ display: 'block', color: '#6a7c8b', fontSize: 12, marginTop: 2 }}>
                        {shop.businessName}
                        {shop.address ? ` · ${shop.address}` : ''}
                        {shop.phone ? ` · ${shop.phone}` : ''}
                      </small>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busyShopId === shop.id}
                    onClick={() => handleToggleShopStatus(shop)}
                    style={{
                      padding: '8px 14px',
                      borderRadius: 8,
                      border: shop.isActive ? '1px solid #f3c1bd' : '1px solid #147c70',
                      background: shop.isActive ? '#fff5f4' : '#147c70',
                      color: shop.isActive ? '#b42318' : '#ffffff',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: busyShopId === shop.id ? 'not-allowed' : 'pointer',
                    }}
                  >
                    {busyShopId === shop.id
                      ? 'Updating…'
                      : shop.isActive
                      ? 'Suspend Shop'
                      : 'Reactivate Shop'}
                  </button>
                </div>

                <div style={{ borderTop: '1px solid #edf2f5', paddingTop: 12 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#788b9a', letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                    Admin &amp; Shop Owner Accounts
                  </span>
                  {!shop.admins.length ? (
                    <p style={{ margin: '8px 0 0', fontSize: 12, color: '#8898a6' }}>
                      No admin accounts found for this business.
                    </p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
                      {shop.admins.map((adm) => (
                        <div
                          key={adm.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 12,
                            padding: '10px 12px',
                            background: '#f8fafc',
                            border: '1px solid #edf2f5',
                            borderRadius: 8,
                            flexWrap: 'wrap',
                          }}
                        >
                          <div>
                            <strong style={{ fontSize: 13, color: '#13283b' }}>{adm.fullName}</strong>
                            <small style={{ display: 'block', fontSize: 11.5, color: '#6b7f90' }}>
                              {adm.email || 'No email'} · {adm.role.toUpperCase()}
                              {!adm.isActive ? ' · INACTIVE' : ''}
                            </small>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(adm);
                              setNewPassword('');
                              setShowPassword(false);
                              setResetError(null);
                            }}
                            style={{
                              padding: '6px 12px',
                              borderRadius: 7,
                              border: '1px solid #d5dfe6',
                              background: '#ffffff',
                              color: '#102c45',
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Reset Password
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {shopFormOpen && (
        <Modal
          isOpen={shopFormOpen}
          onClose={() => setShopFormOpen(false)}
          title="Register Shop"
          subtitle="Add a branch to an existing business or register a new business."
          maxWidth={480}
        >
          <form onSubmit={handleCreateShop} className="auth-form">
            {createError && <div className="auth-alert" role="alert"><AlertCircle size={16} /><span>{createError}</span></div>}
            <label className="auth-field">Existing business (optional)
              <select value={shopForm.businessId} onChange={(event) => setShopForm({ ...shopForm, businessId: event.target.value })}>
                <option value="">Register a new business</option>
                {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
              </select>
            </label>
            {!shopForm.businessId && (
              <label className="auth-field">New business name
                <input required maxLength={160} value={shopForm.businessName} onChange={(event) => setShopForm({ ...shopForm, businessName: event.target.value })} />
              </label>
            )}
            <label className="auth-field">First branch name
              <input required maxLength={160} value={shopForm.shopName} onChange={(event) => setShopForm({ ...shopForm, shopName: event.target.value })} />
            </label>
            <label className="auth-field">Address (optional)
              <input maxLength={250} value={shopForm.address} onChange={(event) => setShopForm({ ...shopForm, address: event.target.value })} />
            </label>
            <label className="auth-field">Phone (optional)
              <input maxLength={40} value={shopForm.phone} onChange={(event) => setShopForm({ ...shopForm, phone: event.target.value })} />
            </label>
            <button type="submit" className="auth-submit" disabled={creating}>{creating ? 'Registering…' : 'Register Shop'}</button>
          </form>
        </Modal>
      )}

      {adminFormOpen && (
        <Modal
          isOpen={adminFormOpen}
          onClose={() => setAdminFormOpen(false)}
          title="Create Admin Account"
          subtitle="Create a shop owner login for an active business."
          maxWidth={480}
        >
          <form onSubmit={handleCreateAdmin} className="auth-form">
            {createError && <div className="auth-alert" role="alert"><AlertCircle size={16} /><span>{createError}</span></div>}
            <label className="auth-field">Business
              <select required value={adminForm.businessId} onChange={(event) => setAdminForm({ ...adminForm, businessId: event.target.value })}>
                {businesses.map((business) => <option key={business.id} value={business.id}>{business.name}</option>)}
              </select>
            </label>
            <label className="auth-field">Full name
              <input required maxLength={120} value={adminForm.fullName} onChange={(event) => setAdminForm({ ...adminForm, fullName: event.target.value })} />
            </label>
            <label className="auth-field">Email
              <input required type="email" maxLength={254} value={adminForm.email} onChange={(event) => setAdminForm({ ...adminForm, email: event.target.value })} />
            </label>
            <label className="auth-field">Temporary password (8+ characters)
              <input required type="password" minLength={8} maxLength={128} autoComplete="new-password" value={adminForm.password} onChange={(event) => setAdminForm({ ...adminForm, password: event.target.value })} />
            </label>
            <button type="submit" className="auth-submit" disabled={creating}>{creating ? 'Creating…' : 'Create Admin'}</button>
          </form>
        </Modal>
      )}

      {resetTarget && (
        <Modal
          isOpen={!!resetTarget}
          onClose={() => setResetTarget(null)}
          title="Reset Admin Password"
          subtitle={`Set a new password for ${resetTarget.fullName} (${resetTarget.email || resetTarget.role}). Active sessions will be revoked.`}
          maxWidth={440}
        >
          <form
            onSubmit={handleResetPassword}
            noValidate
            style={{ width: '100%', padding: 0, background: 'transparent', display: 'flex', flexDirection: 'column', gap: 14 }}
          >
            {resetError && (
              <div className="auth-alert" role="alert" style={{ marginTop: 0 }}>
                <AlertCircle size={16} />
                <span>{resetError}</span>
              </div>
            )}

            <div className="auth-field">
              <div className="auth-label-row">
                <label htmlFor="platform-reset-password" style={{ margin: 0 }}>New password</label>
                <span className="auth-label-meta">At least 8 characters</span>
              </div>
              <div className="auth-input-wrap">
                <span className="auth-input-icon" aria-hidden="true">
                  <Lock size={15} />
                </span>
                <input
                  id="platform-reset-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Enter new password"
                  className="has-toggle"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (resetError) setResetError(null);
                  }}
                  style={{ marginTop: 0, minHeight: 42 }}
                />
                <button
                  type="button"
                  className="auth-visibility-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                disabled={resetting}
                style={{
                  flex: 1,
                  minHeight: 42,
                  borderRadius: 9,
                  border: '1px solid #d5dfe6',
                  background: '#ffffff',
                  color: '#3f5161',
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="auth-submit"
                disabled={resetting}
                style={{ flex: 1.5, marginTop: 0, minHeight: 42, fontSize: 13.5 }}
              >
                {resetting ? 'Resetting…' : 'Reset Password'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
