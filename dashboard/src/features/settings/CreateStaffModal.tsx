import React, { useEffect, useState } from 'react';
import { Modal } from '../../components/ui/Modal';
import {
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Store,
} from '../../components/ui/Icon';
import { Shop, StaffMember } from '../../types';
import { api } from '../../services/api';
import { useToast } from '../../components/ui/Toast';

interface CreateStaffModalProps {
  isOpen: boolean;
  shops: Shop[];
  currentShop: Shop | null;
  onClose: () => void;
  onCreated: (member: StaffMember) => void;
}

type CreatableRole = 'manager' | 'cashier';

export function CreateStaffModal({
  isOpen,
  shops,
  currentShop,
  onClose,
  onCreated,
}: CreateStaffModalProps) {
  const { success } = useToast();
  const [role, setRole] = useState<CreatableRole>('cashier');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [selectedShopIds, setSelectedShopIds] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setRole('cashier');
    setFullName('');
    setEmail('');
    setPhone('');
    setPassword('');
    setPin('');
    setShowSecret(false);
    setFormError(null);
    setSelectedShopIds(currentShop ? [currentShop.id] : shops[0] ? [shops[0].id] : []);
  }, [isOpen, currentShop, shops]);

  const toggleShop = (shopId: string) => {
    setSelectedShopIds((prev) =>
      prev.includes(shopId) ? prev.filter((id) => id !== shopId) : [...prev, shopId],
    );
    if (formError) setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = fullName.trim();
    if (!trimmedName) {
      setFormError('Enter the staff member’s full name.');
      return;
    }

    if (role === 'manager') {
      const trimmedEmail = email.trim();
      if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
        setFormError('Enter a valid email address for the admin account.');
        return;
      }
      if (password.length < 8) {
        setFormError('Admin password must be at least 8 characters long.');
        return;
      }
    } else {
      if (!/^\d{4,12}$/.test(pin)) {
        setFormError('Cashier security PIN must be 4 to 12 digits.');
        return;
      }
      if (shops.length > 0 && selectedShopIds.length === 0) {
        setFormError('Assign this cashier to at least one branch.');
        return;
      }
    }

    try {
      setSubmitting(true);
      const res = await api.settings.createStaff(
        role === 'manager'
          ? {
              fullName: trimmedName,
              role: 'manager',
              email: email.trim().toLowerCase(),
              phone: phone.trim() || undefined,
              password,
            }
          : {
              fullName: trimmedName,
              role: 'cashier',
              phone: phone.trim() || undefined,
              pin,
              shopIds: selectedShopIds.length ? selectedShopIds : undefined,
            },
      );
      if (res?.member) {
        const label = role === 'manager' ? 'Admin' : 'Cashier';
        success(`${label} account created for ${res.member.fullName}.`);
        onCreated(res.member);
        onClose();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Could not create staff account.';
      setFormError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Create Staff Account"
      subtitle="Add an admin (manager) or cashier account for your business."
      maxWidth={500}
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        style={{
          width: '100%',
          padding: 0,
          background: 'transparent',
          borderRadius: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 16,
        }}
      >
        {/* Role Picker */}
        <div>
          <span
            style={{
              display: 'block',
              fontSize: 12.5,
              fontWeight: 700,
              color: '#243647',
              marginBottom: 8,
            }}
          >
            Account role
          </span>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <button
              type="button"
              onClick={() => {
                setRole('cashier');
                setShowSecret(false);
                setFormError(null);
              }}
              aria-pressed={role === 'cashier'}
              style={{
                textAlign: 'left',
                padding: '12px 13px',
                borderRadius: 10,
                border: role === 'cashier' ? '2px solid #147c70' : '1px solid #d5dfe6',
                background: role === 'cashier' ? '#f0f9f7' : '#ffffff',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 10,
              }}
            >
              <span
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 8,
                  display: 'grid',
                  placeItems: 'center',
                  background: role === 'cashier' ? '#dff3ee' : '#f1f5f8',
                  color: role === 'cashier' ? '#147c70' : '#64748b',
                  flexShrink: 0,
                }}
              >
                <KeyRound size={15} />
              </span>
              <span>
                <strong style={{ display: 'block', fontSize: 13, color: '#102c45' }}>Cashier</strong>
                <span style={{ display: 'block', fontSize: 11, color: '#64748b', marginTop: 2 }}>
                  PIN sign-in for POS checkout
                </span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setRole('manager');
                setShowSecret(false);
                setFormError(null);
              }}
              aria-pressed={role === 'manager'}
              style={{
                textAlign: 'left',
                padding: '12px 13px',
                borderRadius: 10,
                border: role === 'manager' ? '2px solid #147c70' : '1px solid #d5dfe6',
                background: role === 'manager' ? '#f0f9f7' : '#ffffff',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 10,
              }}
            >
              <span
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 8,
                  display: 'grid',
                  placeItems: 'center',
                  background: role === 'manager' ? '#dff3ee' : '#f1f5f8',
                  color: role === 'manager' ? '#147c70' : '#64748b',
                  flexShrink: 0,
                }}
              >
                <ShieldCheck size={15} />
              </span>
              <span>
                <strong style={{ display: 'block', fontSize: 13, color: '#102c45' }}>Admin</strong>
                <span style={{ display: 'block', fontSize: 11, color: '#64748b', marginTop: 2 }}>
                  Manager access across all shops
                </span>
              </span>
            </button>
          </div>
        </div>

        {formError && (
          <div className="auth-alert" role="alert" style={{ marginTop: 0 }}>
            <AlertCircle size={16} aria-hidden="true" />
            <span>{formError}</span>
          </div>
        )}

        <div className="auth-field">
          <label htmlFor="staff-full-name" style={{ margin: 0 }}>
            Full name
          </label>
          <input
            id="staff-full-name"
            type="text"
            required
            placeholder={role === 'manager' ? 'e.g. Jane Wanjiku' : 'e.g. Samuel Otieno'}
            value={fullName}
            onChange={(e) => {
              setFullName(e.target.value);
              if (formError) setFormError(null);
            }}
            style={{
              width: '100%',
              marginTop: 0,
              minHeight: 42,
              padding: '9px 12px',
              border: '1px solid #d5dfe6',
              borderRadius: 9,
              fontSize: 13.5,
            }}
          />
        </div>

        {role === 'manager' ? (
          <>
            <div className="auth-field">
              <label htmlFor="staff-email" style={{ margin: 0 }}>
                Email address
              </label>
              <div className="auth-input-wrap">
                <span className="auth-input-icon" aria-hidden="true">
                  <Mail size={15} />
                </span>
                <input
                  id="staff-email"
                  type="email"
                  required
                  autoComplete="off"
                  placeholder="admin@yourbusiness.com"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  style={{ marginTop: 0, minHeight: 42 }}
                />
              </div>
            </div>

            <div className="auth-field">
              <div className="auth-label-row">
                <label htmlFor="staff-password" style={{ margin: 0 }}>
                  Password
                </label>
                <span className="auth-label-meta">At least 8 characters</span>
              </div>
              <div className="auth-input-wrap">
                <span className="auth-input-icon" aria-hidden="true">
                  <Lock size={15} />
                </span>
                <input
                  id="staff-password"
                  type={showSecret ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  placeholder="Create a strong password"
                  className="has-toggle"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  style={{ marginTop: 0, minHeight: 42 }}
                />
                <button
                  type="button"
                  className="auth-visibility-btn"
                  onClick={() => setShowSecret((prev) => !prev)}
                  aria-label={showSecret ? 'Hide password' : 'Show password'}
                >
                  {showSecret ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="auth-field">
            <div className="auth-label-row">
              <label htmlFor="staff-pin" style={{ margin: 0 }}>
                Security PIN
              </label>
              <span className="auth-label-meta">4–12 digits</span>
            </div>
            <div className="auth-input-wrap">
              <span className="auth-input-icon" aria-hidden="true">
                <Lock size={15} />
              </span>
              <input
                id="staff-pin"
                type={showSecret ? 'text' : 'password'}
                inputMode="numeric"
                required
                maxLength={12}
                autoComplete="new-password"
                placeholder="Enter numeric PIN"
                className="has-toggle auth-pin-input"
                value={pin}
                onChange={(e) => {
                  const digitsOnly = e.target.value.replace(/\D/g, '').slice(0, 12);
                  setPin(digitsOnly);
                  if (formError) setFormError(null);
                }}
                style={{ marginTop: 0, minHeight: 42 }}
              />
              <button
                type="button"
                className="auth-visibility-btn"
                onClick={() => setShowSecret((prev) => !prev)}
                aria-label={showSecret ? 'Hide PIN' : 'Show PIN'}
              >
                {showSecret ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>
        )}

        <div className="auth-field">
          <div className="auth-label-row">
            <label htmlFor="staff-phone" style={{ margin: 0 }}>
              Phone number
            </label>
            <span className="auth-label-meta">Optional</span>
          </div>
          <input
            id="staff-phone"
            type="tel"
            placeholder="+254 700 000 000"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            style={{
              width: '100%',
              marginTop: 0,
              minHeight: 42,
              padding: '9px 12px',
              border: '1px solid #d5dfe6',
              borderRadius: 9,
              fontSize: 13.5,
            }}
          />
        </div>

        {role === 'cashier' && shops.length > 0 && (
          <div className="auth-field">
            <span style={{ fontSize: 12.5, fontWeight: 700, color: '#243647' }}>
              Assigned branches
            </span>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {shops.map((shop) => {
                const checked = selectedShopIds.includes(shop.id);
                return (
                  <label
                    key={shop.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      margin: 0,
                      padding: '9px 12px',
                      borderRadius: 9,
                      border: checked ? '1px solid #147c70' : '1px solid #e2e8ed',
                      background: checked ? '#f0f9f7' : '#fbfcfd',
                      cursor: 'pointer',
                      fontSize: 13,
                      fontWeight: 600,
                      color: '#1e3244',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleShop(shop.id)}
                      style={{
                        width: 16,
                        height: 16,
                        margin: 0,
                        accentColor: '#147c70',
                        display: 'inline-block',
                        flexShrink: 0,
                      }}
                    />
                    <Store size={14} color={checked ? '#147c70' : '#7a8c9b'} />
                    <span style={{ flex: 1 }}>{shop.name}</span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {role === 'manager' && (
          <p style={{ margin: 0, fontSize: 12, color: '#5f7282', lineHeight: 1.45 }}>
            Admin accounts use the <strong>manager</strong> role and automatically get access to all active branches.
          </p>
        )}

        <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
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
            disabled={submitting}
            style={{ flex: 1.6, marginTop: 0, minHeight: 42, fontSize: 13.5 }}
          >
            {submitting ? (
              <>
                <Loader2 size={15} className="spin" aria-hidden="true" />
                <span>Creating…</span>
              </>
            ) : (
              <span>Create {role === 'manager' ? 'Admin' : 'Cashier'}</span>
            )}
          </button>
        </div>
      </form>
    </Modal>
  );
}
