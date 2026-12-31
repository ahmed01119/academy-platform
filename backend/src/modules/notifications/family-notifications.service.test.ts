import { createECDH } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../database/prisma.service';
import type { RealtimeService } from '../realtime/realtime.service';
import { FamilyNotificationsJob, hourIn } from './family-notifications.job';
import { FamilyNotificationsService } from './family-notifications.service';
import { PushService } from './push.service';

const actor = { tenantId: 't1', actorUserId: 'coach' };
const record = (over: object = {}) => ({
  sessionId: 's1',
  playerId: 'p1',
  status: 'PRESENT',
  version: 4,
  session: { groupName: 'U12', sessionDate: new Date('2026-12-31T00:00:00Z'), startTime: '17:00' },
  ...over,
});

function setup(records: Array<{ playerId: string }>, rows: unknown[] = []) {
  const queryRaw = vi.fn(() => Promise.resolve(rows));
  const tx = {
    attendanceRecord: { findMany: vi.fn().mockResolvedValue(records) },
    player: {
      findMany: vi
        .fn()
        .mockResolvedValue(
          records
            .filter((r) => r.playerId !== 'no-guardian')
            .map((r) => ({ id: r.playerId, firstName: 'Omar', lastName: 'Ali' })),
        ),
    },
    $queryRaw: queryRaw,
  };
  const prisma = { withTenantTransaction: vi.fn((_c, fn) => fn(tx)) };
  const push = { send: vi.fn().mockResolvedValue(0) };
  const realtime = { publish: vi.fn() };
  const service = new FamilyNotificationsService(
    prisma as unknown as PrismaService,
    push as unknown as PushService,
    realtime as unknown as RealtimeService,
  );
  /** The items handed to the database function. */
  const sent = () => {
    const call = queryRaw.mock.calls[0] as unknown[] | undefined;
    return call ? (JSON.parse(call[2] as string) as Array<Record<string, string>>) : [];
  };
  return { service, tx, prisma, push, realtime, sent };
}

describe('FamilyNotificationsService', () => {
  it('tells present, late and absent once per session and player, and not an excused absence', async () => {
    const { service, tx, sent } = setup([
      record(),
      record({ playerId: 'p2', status: 'LATE' }),
      record({ playerId: 'p3', status: 'ABSENT' }),
      record({ playerId: 'p4', status: 'EXCUSED' }),
      record({ playerId: 'no-guardian' }),
    ]);
    await service.attendanceClosed(actor, ['s1']);
    expect(sent().map((i) => [i.player_id, i.title, i.key])).toEqual([
      ['p1', 'Attended training', 'attendance:s1:p1'],
      ['p2', 'Late for training', 'attendance:s1:p2'],
      ['p3', 'Absent from training', 'attendance:s1:p3'],
    ]);
    // Only closed, recent sessions, and only players who have a guardian account.
    expect(tx.attendanceRecord.findMany.mock.calls[0]![0].where).toMatchObject({
      tenantId: 't1',
      session: { status: 'CLOSED', sessionDate: { gte: expect.any(Date) } },
    });
    expect(tx.player.findMany.mock.calls[0]![0].where.guardians).toEqual({
      some: { userId: { not: null } },
    });
  });

  it('a correction is news of its own; the first status of an unmarked player is not a correction', async () => {
    const change = { sessionId: 's1', playerId: 'p1' };
    const a = setup([record()]);
    await a.service.attendanceCorrected(actor, { ...change, previousStatus: 'ABSENT' });
    expect(a.sent()[0]).toMatchObject({
      title: 'Attendance corrected',
      body: 'The attendance of Omar Ali at U12 on 2026-12-31, 17:00 was corrected to present.',
      key: 'attendance:s1:p1:v4',
    });
    const b = setup([record()]);
    await b.service.attendanceCorrected(actor, { ...change, previousStatus: 'UNMARKED' });
    expect(b.sent()[0]).toMatchObject({ title: 'Attended training', key: 'attendance:s1:p1' });
  });

  it('refreshes each guardian once and sends to every device in its own language', async () => {
    const row = {
      user_id: 'g1',
      title: 'Absent from training',
      body: 'Omar Ali was marked absent at U12 on 2026-12-31, 17:00.',
      href: '/guardian',
      p256dh: 'k',
      auth: 'a',
    };
    const { service, push, realtime } = setup(
      [record({ status: 'ABSENT' })],
      [
        { ...row, endpoint: 'https://fcm.googleapis.com/1', locale: 'ar' },
        { ...row, endpoint: 'https://fcm.googleapis.com/2', locale: 'en' },
        { ...row, user_id: 'g2', endpoint: null, p256dh: null, auth: null, locale: null },
      ],
    );
    await service.attendanceClosed(actor, ['s1']);
    expect(realtime.publish).toHaveBeenCalledWith(['g1', 'g2'], 'notification');
    expect(push.send.mock.calls[0]![0]).toMatchObject([
      { title: 'اتسجل غياب', body: 'Omar Ali: غياب في حصة U12، يوم 2026-12-31 الساعة 17:00.' },
      { title: row.title, body: row.body },
    ]);
  });

  it('never fails the work it reports on', async () => {
    const { service, prisma } = setup([]);
    prisma.withTenantTransaction.mockRejectedValue(new Error('database away'));
    await expect(service.attendanceClosed(actor, ['s1'])).resolves.toBeUndefined();
  });
});

describe('PushService', () => {
  const browser = createECDH('prime256v1');
  browser.generateKeys();
  const message = (endpoint: string) => ({
    userId: 'g1',
    endpoint,
    p256dh: browser.getPublicKey().toString('base64url'),
    auth: Buffer.alloc(16, 7).toString('base64url'),
    title: 'T',
    body: 'secret text',
    href: '/guardian',
  });
  const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
  const prisma = {
    withAuthLookupTransaction: vi.fn((_c, fn) => fn({ pushSubscription: { deleteMany } })),
  } as unknown as PrismaService;

  beforeEach(() => {
    const server = createECDH('prime256v1');
    server.generateKeys();
    vi.stubEnv('VAPID_PUBLIC_KEY', server.getPublicKey().toString('base64url'));
    vi.stubEnv(
      'VAPID_PRIVATE_KEY',
      Buffer.concat([Buffer.alloc(32), server.getPrivateKey()])
        .subarray(-32)
        .toString('base64url'),
    );
    vi.stubEnv('VAPID_SUBJECT', 'mailto:a@example.com');
    deleteMany.mockClear();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('sends encrypted, only to real push services, and forgets devices that are gone', async () => {
    const fetchMock = vi.fn((url: string, _init: RequestInit) =>
      Promise.resolve(new Response(null, { status: url.endsWith('gone') ? 410 : 201 })),
    );
    vi.stubGlobal('fetch', fetchMock);
    const accepted = await new PushService(prisma).send([
      message('https://fcm.googleapis.com/fcm/send/ok'),
      message('https://web.push.apple.com/gone'),
      message('http://127.0.0.1:3001/internal'),
      message('https://fcm.googleapis.com.evil.example/x'),
    ]);
    expect(accepted).toBe(1);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      'https://fcm.googleapis.com/fcm/send/ok',
      'https://web.push.apple.com/gone',
    ]);
    const init = fetchMock.mock.calls[0]![1];
    expect(Buffer.from(init.body as Uint8Array).toString('latin1')).not.toContain('secret text');
    expect(deleteMany).toHaveBeenCalledExactlyOnceWith({
      where: { userId: 'g1', endpoint: 'https://web.push.apple.com/gone' },
    });
  });

  it('sends a new notification in the language of each device, and never fails its maker', async () => {
    const device = {
      ...message('https://fcm.googleapis.com/fcm/send/ok'),
      user_id: 'coach',
      title: 'Attendance change approved',
      body: 'Omar Ali in U12 (2026-12-28): LATE.',
      href: null,
    };
    const queryRaw = vi.fn().mockResolvedValue([
      { ...device, locale: 'ar' },
      { ...device, locale: 'en' },
    ]);
    const service = new PushService({
      withAuthLookupTransaction: vi.fn((_o, fn) => fn({ $queryRaw: queryRaw })),
    } as unknown as PrismaService);
    const send = vi.spyOn(service, 'send').mockResolvedValue(2);
    expect(await service.deliver('owner', ['n-1'])).toBe(2);
    expect(send.mock.calls[0]![0]).toMatchObject([
      { userId: 'coach', title: 'اتوافق على تعديل الحضور', href: '/' },
      { userId: 'coach', title: 'Attendance change approved', href: '/' },
    ]);
    queryRaw.mockRejectedValue(new Error('down'));
    expect(await service.deliver('owner', ['n-1'])).toBe(0);
  });

  it('sends nothing without keys', async () => {
    vi.stubEnv('VAPID_PRIVATE_KEY', '');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const service = new PushService(prisma);
    expect(service.publicKey).toBeNull();
    expect(await service.send([message('https://fcm.googleapis.com/x')])).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('FamilyNotificationsJob', () => {
  function job(timezone: string) {
    const tx = {
      $executeRaw: vi.fn().mockResolvedValue(1),
      attendanceSession: { findMany: vi.fn().mockResolvedValue([{ id: 's1' }]) },
    };
    const prisma = {
      $queryRaw: vi.fn().mockResolvedValue([
        { tenant_id: 't1', timezone, user_id: 'o1' },
        { tenant_id: 't1', timezone, user_id: 'o2' },
      ]),
      withTenantTransaction: vi.fn((_c, fn) => fn(tx)),
    };
    const families = { attendanceClosed: vi.fn(), tell: vi.fn() };
    return {
      job: new FamilyNotificationsJob(
        prisma as unknown as PrismaService,
        families as unknown as FamilyNotificationsService,
      ),
      families,
    };
  }

  it('handles each academy once, and reminds only during the day of the academy', async () => {
    const now = new Date('2026-12-31T19:30:00Z');
    const cairo = job('Africa/Cairo'); // 21:30
    await cairo.job.tick(now);
    expect(cairo.families.attendanceClosed).toHaveBeenCalledExactlyOnceWith(
      { tenantId: 't1', actorUserId: 'o2' },
      ['s1'],
    );
    expect(cairo.families.tell).not.toHaveBeenCalled();
    const london = job('Europe/London'); // 19:30
    await london.job.tick(now);
    expect(london.families.tell).toHaveBeenCalledTimes(1);
  });

  it('reads the hour of the academy, Cairo when its zone is unknown', () => {
    const now = new Date('2026-12-31T22:30:00Z');
    expect(hourIn('Africa/Cairo', now)).toBe(0);
    expect(hourIn('Mars/Base', now)).toBe(0);
    expect(hourIn('UTC', now)).toBe(22);
  });
});
