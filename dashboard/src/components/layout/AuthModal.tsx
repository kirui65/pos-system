import React, { useCallback, useEffect, useState } from 'react';
import { User } from '../../types';
import { api } from '../../services/api';
import { useToast } from '../ui/Toast';
import {
  AlertCircle,
  ArrowRight,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Package,
  Receipt,
  ShieldCheck,
  Store,
  Users,
} from '../ui/Icon';

interface AuthModalProps {
  onSuccess: (user: User) => void;
  onPlatformSuccess?: () => void;
}

type AuthTab = 'password' | 'pin' | 'platform';

export function AuthModal({ onSuccess, onPlatformSuccess }: AuthModalProps) {
  const { success } = useToast();
  const [authTab, setAuthTab] = useState<AuthTab>('password');
  const [email, setEmail] = useState(import.meta.env.DEV ? 'manager@demo.local' : '');
  const [password, setPassword] = useState(import.meta.env.DEV ? 'DemoPass123!' : '');
  const [showPassword, setShowPassword] = useState(false);
  const [pin, setPin] = useState(import.meta.env.DEV ? '1234' : '');
  const [showPin, setShowPin] = useState(false);
  const [shops, setShops] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedShopId, setSelectedShopId] = useState('');
  const [selectedCashierId, setSelectedCashierId] = useState('');
  const [cashiers, setCashiers] = useState<Array<{ id: string; fullName: string }>>([]);
  const [cashiersLoading, setCashiersLoading] = useState(false);
  const [cashiersError, setCashiersError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const loadCashiers = useCallback(async () => {
    if (!selectedShopId) return;
    setCashiersLoading(true);
    setCashiersError(null);
    try {
      const { cashiers: list } = await api.auth.cashiers(selectedShopId);
      setCashiers(list);
      setSelectedCashierId((prev) => (list.some((c) => c.id === prev) ? prev : list[0]?.id ?? ''));
    } catch {
      setCashiers([]);
      setSelectedCashierId('');
      setCashiersError('Could not load cashier accounts. Check your connection and try again.');
    } finally {
      setCashiersLoading(false);
    }
  }, [selectedShopId]);

  useEffect(() => {
    if (authTab !== 'pin') return;
    let active = true;
    setCashiersLoading(true);
    setCashiersError(null);
    api.auth
      .shops()
      .then(({ shops: list }) => {
        if (!active) return;
        setShops(list);
        setSelectedShopId((previous) => (
          list.some((shop) => shop.id === previous) ? previous : list[0]?.id ?? ''
        ));
      })
      .catch(() => {
        if (!active) return;
        setShops([]);
        setSelectedShopId('');
        setCashiers([]);
        setSelectedCashierId('');
        setCashiersError('Could not load branches. Check your connection and try again.');
      })
      .finally(() => {
        if (active) setCashiersLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authTab]);

  useEffect(() => {
    if (authTab === 'pin' && selectedShopId) void loadCashiers();
  }, [authTab, selectedShopId, loadCashiers]);

  const handleTabChange = (nextTab: AuthTab) => {
    if (nextTab === authTab) return;
    setAuthTab(nextTab);
    setFormError(null);
  };

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (authTab === 'password' || authTab === 'platform') {
      const trimmedEmail = email.trim();
      if (!trimmedEmail) {
        setFormError('Please enter your email address.');
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        setFormError('Please enter a valid email address.');
        return;
      }
      if (!password) {
        setFormError('Please enter your password.');
        return;
      }
    } else {
      if (!selectedShopId || !selectedCashierId) {
        setFormError('Please select a cashier account.');
        return;
      }
      if (pin.length < 4 || pin.length > 12) {
        setFormError('Enter a security PIN between 4 and 12 digits.');
        return;
      }
    }

    try {
      setLoading(true);
      if (authTab === 'platform') {
        const res = await api.platform.login(email.trim(), password);
        localStorage.setItem('pos_platform_token', res.accessToken);
        localStorage.removeItem('pos_access_token');
        localStorage.removeItem('pos_refresh_token');
        success(`Signed in to Platform Console (${res.admin.email})`);
        onPlatformSuccess?.();
        return;
      }

      const res =
        authTab === 'password'
          ? await api.auth.login(email.trim(), password)
          : await api.auth.pinLogin(selectedCashierId, pin, selectedShopId);

      if (res && res.accessToken) {
        localStorage.setItem('pos_access_token', res.accessToken);
        localStorage.setItem('pos_refresh_token', res.refreshToken);
        success(`Signed in as ${res.user.fullName} (${(res.user.role || 'manager').toUpperCase()})`);
        onSuccess(res.user);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in. Please check your credentials.';
      setFormError(msg);
    } finally {
      setLoading(false);
    }
  };

  const pinSubmitDisabled = loading || (authTab === 'pin' && (cashiersLoading || !selectedCashierId || !selectedShopId));

  return (
    <div className="auth-page">
      {/* Brand Panel (desktop left column / mobile compact header) */}
      <section className="auth-brand" aria-label="pesaPOS overview">
        <div className="auth-brand-inner">
          <div className="auth-logo">
            <span className="auth-logo-mark" aria-hidden="true">P</span>
            <span className="auth-logo-word">
              pesa<span>POS</span>
            </span>
          </div>

          <div className="auth-brand-copy">
            <h1>Every counter, shift, and shelf in one place.</h1>
            <p>
              Manage live sales, track stock levels, reconcile cash and M-Pesa shifts, and monitor every branch from a single workspace.
            </p>
          </div>

          <ul className="auth-highlights">
            <li>
              <span className="auth-highlight-icon" aria-hidden="true">
                <Store size={17} />
              </span>
              <div>
                <strong>Multi-branch control</strong>
                <span>Switch outlets instantly with isolated shop totals.</span>
              </div>
            </li>
            <li>
              <span className="auth-highlight-icon" aria-hidden="true">
                <Receipt size={17} />
              </span>
              <div>
                <strong>Cash &amp; M-Pesa reconciliation</strong>
                <span>Close shifts accurately with expected vs. counted cash.</span>
              </div>
            </li>
            <li>
              <span className="auth-highlight-icon" aria-hidden="true">
                <Package size={17} />
              </span>
              <div>
                <strong>Proactive stock alerts</strong>
                <span>Spot low-stock items before your shelves run empty.</span>
              </div>
            </li>
          </ul>

          <div className="auth-brand-footer">
            <ShieldCheck size={15} aria-hidden="true" />
            <span>Protected role-based access for owners, managers, and cashiers</span>
          </div>
        </div>
      </section>

      {/* Sign-In Form Panel */}
      <main className="auth-main">
        <div className="auth-shell">
          <div className="auth-surface">
            <div className="auth-header">
              <h2>{authTab === 'platform' ? 'Platform Console' : 'Welcome back'}</h2>
              <p>
                {authTab === 'platform'
                  ? 'Sign in as the platform owner to manage shops and admin passwords.'
                  : authTab === 'password'
                  ? 'Sign in with your owner or manager account.'
                  : 'Select your cashier profile and enter your PIN.'}
              </p>
            </div>

            {authTab !== 'platform' && (
              <div className="auth-tabs" role="tablist" aria-label="Sign-in method">
                <button
                  type="button"
                  role="tab"
                  id="auth-tab-password"
                  aria-selected={authTab === 'password'}
                  aria-controls="auth-panel-password"
                  className={`auth-tab ${authTab === 'password' ? 'active' : ''}`}
                  onClick={() => handleTabChange('password')}
                >
                  <Mail size={15} aria-hidden="true" />
                  <span>Owner / Manager</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  id="auth-tab-pin"
                  aria-selected={authTab === 'pin'}
                  aria-controls="auth-panel-pin"
                  className={`auth-tab ${authTab === 'pin' ? 'active' : ''}`}
                  onClick={() => handleTabChange('pin')}
                >
                  <KeyRound size={15} aria-hidden="true" />
                  <span>Cashier PIN</span>
                </button>
              </div>
            )}

            {formError && (
              <div className="auth-alert" role="alert">
                <AlertCircle size={16} aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}

            <form
              onSubmit={handleSignIn}
              noValidate
              className="auth-form"
              role={authTab === 'platform' ? undefined : 'tabpanel'}
              id={authTab === 'pin' ? 'auth-panel-pin' : 'auth-panel-password'}
              aria-labelledby={
                authTab === 'platform'
                  ? undefined
                  : authTab === 'password'
                  ? 'auth-tab-password'
                  : 'auth-tab-pin'
              }
            >
              {authTab !== 'pin' ? (
                <>
                  <div className="auth-field">
                    <label htmlFor="auth-email">Email address</label>
                    <div className="auth-input-wrap">
                      <span className="auth-input-icon" aria-hidden="true">
                        <Mail size={16} />
                      </span>
                      <input
                        id="auth-email"
                        required
                        type="email"
                        inputMode="email"
                        autoComplete="username"
                        placeholder="you@business.com"
                        value={email}
                        onChange={(e) => {
                          setEmail(e.target.value);
                          if (formError) setFormError(null);
                        }}
                        aria-invalid={Boolean(formError && !email.trim())}
                      />
                    </div>
                  </div>

                  <div className="auth-field">
                    <label htmlFor="auth-password">Password</label>
                    <div className="auth-input-wrap">
                      <span className="auth-input-icon" aria-hidden="true">
                        <Lock size={16} />
                      </span>
                      <input
                        id="auth-password"
                        required
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder="Enter your password"
                        className="has-toggle"
                        value={password}
                        onChange={(e) => {
                          setPassword(e.target.value);
                          if (formError) setFormError(null);
                        }}
                        aria-invalid={Boolean(formError && !password)}
                      />
                      <button
                        type="button"
                        className="auth-visibility-btn"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        title={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="auth-field">
                    <label htmlFor="auth-shop">Branch</label>
                    <div className="auth-input-wrap">
                      <span className="auth-input-icon" aria-hidden="true">
                        <Store size={16} />
                      </span>
                      <select
                        id="auth-shop"
                        value={selectedShopId}
                        required
                        disabled={cashiersLoading || !shops.length}
                        onChange={(e) => {
                          setSelectedShopId(e.target.value);
                          setSelectedCashierId('');
                          if (formError) setFormError(null);
                        }}
                      >
                        {!shops.length && <option value="">No active branches</option>}
                        {shops.map((shop) => (
                          <option key={shop.id} value={shop.id}>{shop.name}</option>
                        ))}
                      </select>
                      <span className="auth-select-chevron" aria-hidden="true">
                        <ChevronDown size={16} />
                      </span>
                    </div>
                  </div>
                  <div className="auth-field">
                    <label htmlFor="auth-cashier">Cashier account</label>
                    <div className="auth-input-wrap">
                      <span className="auth-input-icon" aria-hidden="true">
                        <Users size={16} />
                      </span>
                      <select
                        id="auth-cashier"
                        value={selectedCashierId}
                        required
                        disabled={cashiersLoading || !selectedShopId || !cashiers.length}
                        onChange={(e) => {
                          setSelectedCashierId(e.target.value);
                          if (formError) setFormError(null);
                        }}
                      >
                        {cashiersLoading && <option value="">Loading cashiers…</option>}
                        {!cashiersLoading && !cashiers.length && (
                          <option value="">No cashiers available</option>
                        )}
                        {cashiers.map((cashier) => (
                          <option key={cashier.id} value={cashier.id}>
                            {cashier.fullName}
                          </option>
                        ))}
                      </select>
                      <span className="auth-select-chevron" aria-hidden="true">
                        <ChevronDown size={16} />
                      </span>
                    </div>

                    {cashiersError && (
                      <div className="auth-field-error">
                        <span>{cashiersError}</span>
                      <button type="button" onClick={() => { void loadCashiers(); }}>
                          Retry
                        </button>
                      </div>
                    )}
                    {!cashiersLoading && !cashiersError && !cashiers.length && (
                      <p className="auth-field-hint">
                        No active cashier accounts were found yet. Ask a manager to add one.
                      </p>
                    )}
                  </div>

                  <div className="auth-field">
                    <div className="auth-label-row">
                      <label htmlFor="auth-pin">Security PIN</label>
                      <span className="auth-label-meta">4–12 digits</span>
                    </div>
                    <div className="auth-input-wrap">
                      <span className="auth-input-icon" aria-hidden="true">
                        <Lock size={16} />
                      </span>
                      <input
                        id="auth-pin"
                        required
                        type={showPin ? 'text' : 'password'}
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={12}
                        placeholder="Enter PIN"
                        className="has-toggle auth-pin-input"
                        value={pin}
                        onChange={(e) => {
                          setPin(e.target.value);
                          if (formError) setFormError(null);
                        }}
                      />
                      <button
                        type="button"
                        className="auth-visibility-btn"
                        onClick={() => setShowPin((prev) => !prev)}
                        aria-label={showPin ? 'Hide PIN' : 'Show PIN'}
                        title={showPin ? 'Hide PIN' : 'Show PIN'}
                      >
                        {showPin ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </div>
                </>
              )}

              <button type="submit" className="auth-submit" disabled={pinSubmitDisabled}>
                {loading ? (
                  <>
                    <Loader2 size={17} className="spin" aria-hidden="true" />
                    <span>Signing in…</span>
                  </>
                ) : (
                  <>
                    <span>
                      {authTab === 'platform' ? 'Sign in to Platform Console' : 'Sign in to dashboard'}
                    </span>
                    <ArrowRight size={17} aria-hidden="true" />
                  </>
                )}
              </button>
            </form>

            {import.meta.env.DEV && (
              <div className="auth-demo">
                <div className="auth-demo-divider">
                  <span>Local demo</span>
                </div>
                <div className="auth-demo-actions">
                  <button
                    type="button"
                    className="auth-demo-btn"
                    onClick={() => {
                      setAuthTab('password');
                      setEmail('manager@demo.local');
                      setPassword('DemoPass123!');
                      setFormError(null);
                    }}
                  >
                    <strong>Manager</strong>
                    <span>manager@demo.local</span>
                  </button>
                  <button
                    type="button"
                    className="auth-demo-btn"
                    onClick={() => {
                      setAuthTab('pin');
                      setPin('1234');
                      setFormError(null);
                    }}
                  >
                    <strong>Cashier</strong>
                    <span>PIN: 1234</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <p className="auth-support">
            {authTab === 'platform' ? (
              <button
                type="button"
                onClick={() => handleTabChange('password')}
                style={{
                  border: 0,
                  background: 'transparent',
                  color: '#147c70',
                  fontWeight: 700,
                  fontSize: 12,
                  cursor: 'pointer',
                }}
              >
                ← Back to shop sign-in
              </button>
            ) : (
              <>
                Need access? Contact your shop owner or manager.{' '}
                {onPlatformSuccess && (
                  <button
                    type="button"
                    onClick={() => {
                      setEmail('');
                      setPassword('');
                      handleTabChange('platform');
                    }}
                    style={{
                      border: 0,
                      background: 'transparent',
                      color: '#147c70',
                      fontWeight: 700,
                      fontSize: 12,
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    Platform owner sign-in
                  </button>
                )}
              </>
            )}
          </p>
        </div>
      </main>
    </div>
  );
}
