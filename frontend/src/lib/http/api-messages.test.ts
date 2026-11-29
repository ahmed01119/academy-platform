import { describe, expect, it } from 'vitest';
import { localizeApiMessage } from './api-messages';

describe('API refusals a person must act on (owner decision 2026-11-29)', () => {
  it('explains a coach without a branch in the page language', () => {
    expect(
      localizeApiMessage(
        'BRANCH_REQUIRED',
        'This role must be assigned to a specific branch',
        'ar',
      ),
    ).toContain('مش متحدد له فرع');
    expect(localizeApiMessage('BRANCH_REQUIRED', 'x', 'en')).toContain('has no branch yet');
  });

  it('keeps any other message as the API sent it', () => {
    expect(localizeApiMessage('CONFLICT', 'Already exists', 'ar')).toBe('Already exists');
    expect(localizeApiMessage(undefined, 'Oops', 'ar')).toBe('Oops');
  });
});
