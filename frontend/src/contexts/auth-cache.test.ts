import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TenantMembershipSummary } from '@academy/shared';
import { clearAuthContext, keepIfSame, readAuthContext, saveAuthContext } from './auth-cache';

const membership = { tenantId: 't1', role: 'OWNER', status: 'ACTIVE' } as TenantMembershipSummary;

describe('auth context kept on the device', () => {
  beforeEach(() => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
      removeItem: (k: string) => void storage.delete(k),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('comes back for the same user in the same academy only', () => {
    saveAuthContext('u1', { activeTenant: membership, memberships: [membership] });
    expect(readAuthContext({ id: 'u1' }, 't1')).toEqual({
      activeTenant: membership,
      memberships: [membership],
    });
    expect(readAuthContext({ id: 'u2' }, 't1')).toBeNull();
    expect(readAuthContext({ id: 'u1' }, 't2')).toBeNull();
    expect(readAuthContext({ id: 'u1' }, null)).toBeNull();
  });

  it('is gone after signing out, and damaged storage is ignored', () => {
    saveAuthContext('u1', { activeTenant: null, memberships: [] });
    expect(readAuthContext({ id: 'u1' }, null)).toEqual({ activeTenant: null, memberships: [] });
    clearAuthContext();
    expect(readAuthContext({ id: 'u1' }, null)).toBeNull();
    localStorage.setItem('sportexus_auth_context', '{broken');
    expect(readAuthContext({ id: 'u1' }, null)).toBeNull();
  });

  it('keeps the same object when the server confirms the same values', () => {
    const prev = { ...membership };
    expect(keepIfSame({ ...membership })(prev)).toBe(prev);
    const changed = { ...membership, role: 'COACH' } as TenantMembershipSummary;
    expect(keepIfSame(changed)(prev)).toBe(changed);
  });
});
