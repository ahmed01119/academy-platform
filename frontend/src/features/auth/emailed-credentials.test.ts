import { afterEach, describe, expect, it } from 'vitest';
import {
  readEmailedCredentials,
  rememberTemporaryPassword,
  takeTemporaryPassword,
} from './emailed-credentials';
import {
  generateInitialPassword,
  isInitialPasswordValid,
} from '@/components/ui/InitialPasswordField';

describe('emailed sign-in details (owner decision 2026-11-28)', () => {
  afterEach(() => {
    takeTemporaryPassword();
  });

  it('reads the e-mail and password from the link fragment, special characters included', () => {
    const fragment = new URLSearchParams({
      email: 'a+b@example.com',
      password: 'P@ss&#=1 x',
    }).toString();
    expect(readEmailedCredentials(`#${fragment}`)).toEqual({
      email: 'a+b@example.com',
      password: 'P@ss&#=1 x',
    });
  });

  it('ignores a fragment without both values', () => {
    expect(readEmailedCredentials('#email=a%40b.c')).toBeNull();
    expect(readEmailedCredentials('#token=abc')).toBeNull();
    expect(readEmailedCredentials('')).toBeNull();
  });

  it('hands the temporary password to the account page once', () => {
    rememberTemporaryPassword('Temp#Pass123');
    expect(takeTemporaryPassword()).toBe('Temp#Pass123');
    expect(takeTemporaryPassword()).toBeNull();
  });
});

describe('generated first password', () => {
  it('always meets the platform policy and avoids look-alike characters', () => {
    for (let i = 0; i < 200; i++) {
      const password = generateInitialPassword();
      expect(password).toHaveLength(12);
      expect(isInitialPasswordValid(password)).toBe(true);
      expect(password).not.toMatch(/[0O1lI]/);
    }
  });

  it('rejects passwords the API would refuse', () => {
    expect(isInitialPasswordValid('short#A1')).toBe(true);
    expect(isInitialPasswordValid('alllower#1')).toBe(false);
    expect(isInitialPasswordValid('NoSymbol12')).toBe(false);
    expect(isInitialPasswordValid('Sh#1')).toBe(false);
  });
});
