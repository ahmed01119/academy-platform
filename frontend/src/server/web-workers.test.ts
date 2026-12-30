// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { workerCount } from './web-workers';

const GB = 1024 ** 3;
const env = (value?: string) =>
  ({ NODE_ENV: 'production', WEB_WORKERS: value }) as NodeJS.ProcessEnv;

describe('number of web processes', () => {
  it('follows the processors and the memory of the container, two at most', () => {
    expect(workerCount(env(), 8, 8 * GB)).toBe(2);
    expect(workerCount(env(), 1, 8 * GB)).toBe(1);
    expect(workerCount(env(), 8, 0.5 * GB)).toBe(1);
    expect(workerCount(env(), 8, 0.1 * GB)).toBe(1);
  });

  it('is what WEB_WORKERS says, unless that is not a sensible number', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(workerCount(env('6'), 2, GB)).toBe(6);
    expect(workerCount(env('0'), 8, 8 * GB)).toBe(2);
    expect(workerCount(env('many'), 8, 8 * GB)).toBe(2);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
