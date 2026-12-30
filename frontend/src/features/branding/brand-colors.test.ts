import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { academyBrandInitScript, ACADEMY_BRAND_VARIABLES } from '@/lib/preferences/init-scripts';
import { applyBrandColor, brandVariableValues } from './brand-colors';

function fakePage() {
  const style = new Map<string, string>();
  const attributes = new Set<string>();
  const storage = new Map<string, string>();
  const root = {
    style: {
      setProperty: (k: string, v: string) => style.set(k, v),
      removeProperty: (k: string) => style.delete(k),
    },
    toggleAttribute: (name: string, on: boolean) =>
      on ? attributes.add(name) : attributes.delete(name),
    setAttribute: (name: string) => attributes.add(name),
  };
  vi.stubGlobal('document', { documentElement: root });
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
    removeItem: (k: string) => storage.delete(k),
  });
  return { style, attributes, storage };
}

describe('academy colours on the page', () => {
  let page: ReturnType<typeof fakePage>;
  beforeEach(() => {
    page = fakePage();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sets one value per variable and removes them all for an academy without a colour', () => {
    applyBrandColor('#c8102e');
    expect([...page.style.keys()]).toEqual([...ACADEMY_BRAND_VARIABLES]);
    expect(page.attributes.size).toBe(1);
    applyBrandColor(null);
    expect([page.style.size, page.attributes.size, page.storage.size]).toEqual([0, 0, 0]);
  });

  it('ignores anything that is not a colour', () => {
    expect(brandVariableValues('red;}body{display:none')).toBeNull();
    expect(brandVariableValues(undefined)).toBeNull();
  });

  it('shows the kept colours before the first paint of the next visit', () => {
    applyBrandColor('#c8102e');
    const expected = [...page.style];
    page.style.clear();
    page.attributes.clear();
    new Function(academyBrandInitScript)();
    expect([...page.style]).toEqual(expected);
    expect(page.attributes.size).toBe(1);
  });

  it('refuses kept values that are not colours', () => {
    page.storage.set('sportexus_brand_colors', JSON.stringify(Array(6).fill('url(https://x)')));
    new Function(academyBrandInitScript)();
    expect(page.style.size).toBe(0);
    expect(page.attributes.size).toBe(0);
  });
});
