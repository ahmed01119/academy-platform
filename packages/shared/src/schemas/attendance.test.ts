import { describe, expect, it } from 'vitest';
import {
  AttendanceCorrectionSchema,
  AttendanceMutationSchema,
  CreateAttendanceChangeRequestSchema,
  QuickPaymentRequestSchema,
} from './attendance';

const validMutation = {
  sessionId: '00000000-0000-4000-8000-000000000101',
  playerId: '00000000-0000-4000-8000-000000000102',
  status: 'PRESENT',
  idempotencyKey: '00000000-0000-4000-8000-000000000103',
};

describe('attendance mutation validation', () => {
  it('accepts a valid check-in request', () => {
    expect(AttendanceMutationSchema.safeParse(validMutation).success).toBe(true);
  });

  it('rejects unmarked as a submitted attendance state', () => {
    expect(
      AttendanceMutationSchema.safeParse({ ...validMutation, status: 'UNMARKED' }).success,
    ).toBe(false);
  });

  it('requires a valid idempotency key', () => {
    expect(
      AttendanceMutationSchema.safeParse({ ...validMutation, idempotencyKey: 'duplicate' }).success,
    ).toBe(false);
  });

  it('rejects negative record versions', () => {
    expect(
      AttendanceMutationSchema.safeParse({ ...validMutation, expectedVersion: -1 }).success,
    ).toBe(false);
  });
});

describe('owner decisions 2026-12-29', () => {
  const id = validMutation.sessionId;

  it('the reason for changing attendance is optional; blank means none', () => {
    const change = { sessionId: id, playerId: id, requestedStatus: 'PRESENT' };
    expect(CreateAttendanceChangeRequestSchema.parse(change).reason).toBeUndefined();
    expect(
      CreateAttendanceChangeRequestSchema.parse({ ...change, reason: '  ' }).reason,
    ).toBeUndefined();
    expect(CreateAttendanceChangeRequestSchema.parse({ ...change, reason: ' x ' }).reason).toBe(
      'x',
    );
    expect(
      AttendanceCorrectionSchema.safeParse({ recordId: id, newStatus: 'LATE', expectedVersion: 1 })
        .success,
    ).toBe(true);
  });

  it('a quick payment is a positive amount with at most 2 decimals', () => {
    const ok = (amount: number) =>
      QuickPaymentRequestSchema.safeParse({ playerId: id, amount, idempotencyKey: id }).success;
    expect([ok(150), ok(19.99), ok(0.01)]).toEqual([true, true, true]);
    expect([ok(0), ok(-5), ok(1.005), ok(1_000_001)]).toEqual([false, false, false, false]);
  });
});
