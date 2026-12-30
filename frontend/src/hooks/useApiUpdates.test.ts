import { describe, expect, it } from 'vitest';
import { isEndpointOf } from './useApiUpdates';

describe('isEndpointOf', () => {
  it('matches a list with any query, not its items', () => {
    expect(isEndpointOf('/groups?page=2', ['/groups'])).toBe(true);
    expect(isEndpointOf('/groups', ['/players', '/groups'])).toBe(true);
    expect(isEndpointOf('/groups/1', ['/groups'])).toBe(false);
  });
});
