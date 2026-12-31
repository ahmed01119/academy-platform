import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NotificationsService } from './notifications.service';
import type { PrismaService } from '../database/prisma.service';
import type { PushService } from './push.service';

const USER = '00000000-0000-0000-0000-000000000002';
const SENDER = '00000000-0000-0000-0000-000000000003';
const TENANT = '00000000-0000-0000-0000-0000000000a1';

describe('NotificationsService', () => {
  let service: NotificationsService;
  let tx: any;
  let prisma: any;

  beforeEach(() => {
    tx = {
      appNotification: {
        findMany: vi.fn(),
        count: vi.fn(),
        findFirst: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn(),
      },
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'n-1' }]),
    };
    prisma = {
      withAuthLookupTransaction: vi.fn(
        (_options: unknown, callback: (client: unknown) => unknown) => callback(tx),
      ),
      withTenantTransaction: vi.fn((_options: unknown, callback: (client: unknown) => unknown) =>
        callback(tx),
      ),
    };
    service = new NotificationsService(prisma as PrismaService);
  });

  it('lists notifications in the actor context of the reader (RLS: own rows only)', async () => {
    tx.appNotification.findMany.mockResolvedValue([{ id: 'n-1', userId: USER, readAt: null }]);
    tx.appNotification.count.mockResolvedValueOnce(1).mockResolvedValueOnce(1);

    const result = await service.listUserNotifications(USER);

    expect(prisma.withAuthLookupTransaction).toHaveBeenCalledWith(
      { actorUserId: USER },
      expect.any(Function),
    );
    expect(result).toMatchObject({ unreadCount: 1, totalCount: 1 });
    expect(result.items).toHaveLength(1);
  });

  it('marks a single notification as read in the actor context', async () => {
    tx.appNotification.findFirst.mockResolvedValue({ id: 'n-1', userId: USER });
    tx.appNotification.update.mockResolvedValue({ id: 'n-1', readAt: new Date() });

    const result = await service.markAsRead(USER, 'n-1');

    expect(result.readAt).toBeDefined();
    expect(tx.appNotification.update).toHaveBeenCalledWith({
      where: { id: 'n-1' },
      data: { readAt: expect.any(Date) },
      omit: { dedupeKey: true },
    });
    expect(prisma.withAuthLookupTransaction).toHaveBeenCalledWith(
      { actorUserId: USER },
      expect.any(Function),
    );
  });

  it('throws NotFoundException when the notification is not the reader’s', async () => {
    tx.appNotification.findFirst.mockResolvedValue(null);
    await expect(service.markAsRead(USER, 'n-99')).rejects.toThrow(
      'Notification not found or access denied',
    );
    expect(tx.appNotification.update).not.toHaveBeenCalled();
  });

  it('marks all notifications as read', async () => {
    tx.appNotification.updateMany.mockResolvedValue({ count: 5 });
    const result = await service.markAllAsRead(USER);
    expect(result.success).toBe(true);
    expect(tx.appNotification.updateMany).toHaveBeenCalledWith({
      where: { userId: USER, readAt: null },
      data: { readAt: expect.any(Date) },
    });
  });

  it('creates a platform notification through create_app_notification with the sender as actor', async () => {
    const result = await service.createNotification({
      userId: USER,
      senderUserId: SENDER,
      type: 'SECURITY',
      title: 'Suspicious Login',
      body: 'Login from new device',
    });

    expect(result).toEqual({ id: 'n-1' });
    expect(prisma.withAuthLookupTransaction).toHaveBeenCalledWith(
      { actorUserId: SENDER },
      expect.any(Function),
    );
    expect(prisma.withTenantTransaction).not.toHaveBeenCalled();
    const sql = (tx.$queryRaw.mock.calls[0][0] as string[]).join('?');
    expect(sql).toContain('public.create_app_notification');
    expect(tx.$queryRaw.mock.calls[0].slice(1)).toEqual([
      USER,
      null,
      'SECURITY',
      'Suspicious Login',
      'Login from new device',
      null,
    ]);
  });

  it('creates a tenant notification under the tenant context of the sender', async () => {
    await service.createNotification({
      userId: USER,
      senderUserId: SENDER,
      tenantId: TENANT,
      type: 'EXPENSE_APPROVAL',
      title: 'Expense',
      body: 'Pending',
      href: '/finance',
    });

    expect(prisma.withTenantTransaction).toHaveBeenCalledWith(
      { tenantId: TENANT, actorUserId: SENDER },
      expect.any(Function),
    );
    expect(tx.$queryRaw.mock.calls[0].slice(1)).toEqual([
      USER,
      TENANT,
      'EXPENSE_APPROVAL',
      'Expense',
      'Pending',
      '/finance',
    ]);
  });
});

describe('NotificationsService.notifyPlatformStaff (owner decision 2026-11-29)', () => {
  it('notifies every platform admin on their own, skips the reviewer and refreshes everyone live', async () => {
    const tx = { $queryRaw: vi.fn() };
    tx.$queryRaw
      .mockRejectedValueOnce(new Error('NOTIFICATION_RECIPIENT_UNKNOWN'))
      .mockResolvedValue([{ id: 'n' }]);
    const prisma = {
      user: { findMany: vi.fn().mockResolvedValue([{ id: 'a1' }, { id: 'a2' }, { id: 'me' }]) },
      withAuthLookupTransaction: vi.fn((_o: unknown, cb: (c: unknown) => unknown) => cb(tx)),
    };
    const realtime = { publish: vi.fn() };
    const service = new NotificationsService(prisma as unknown as PrismaService, realtime as any);

    const created = await service.notifyPlatformStaff({
      senderUserId: 'me',
      exceptUserId: 'me',
      type: 'ACADEMY_APPLICATION',
      title: 'Academy application reviewed',
      body: '"X" was approved by Me.',
    });

    // a1 failed, a2 still got it; the reviewer got none.
    expect(created).toBe(1);
    expect(tx.$queryRaw).toHaveBeenCalledTimes(2);
    expect(realtime.publish).toHaveBeenCalledWith(['a2'], 'notification');
    expect(realtime.publish).toHaveBeenLastCalledWith(['a1', 'a2', 'me', 'me'], 'applications');
  });
});

describe('phones (owner request 2026-12-31)', () => {
  const setUp = () => {
    const tx = { $queryRaw: vi.fn().mockResolvedValue([{ id: 'n-1' }]) };
    const prisma = {
      withAuthLookupTransaction: vi.fn((_o: unknown, cb: (c: unknown) => unknown) => cb(tx)),
    };
    const push = { deliver: vi.fn().mockResolvedValue(1) };
    const service = new NotificationsService(
      prisma as unknown as PrismaService,
      undefined,
      push as unknown as PushService,
    );
    return { service, push };
  };
  const dto = {
    userId: USER,
    senderUserId: SENDER,
    type: 'SYSTEM',
    title: 'T',
    body: 'B',
  } as const;

  it('sends every new notification to its recipient’s phones', async () => {
    const { service, push } = setUp();
    await service.createNotification(dto);
    expect(push.deliver).toHaveBeenCalledExactlyOnceWith(SENDER, ['n-1']);
  });

  it('keeps news that asks nothing of the reader under the bell', async () => {
    const { service, push } = setUp();
    await service.createNotification({ ...dto, phone: false });
    expect(push.deliver).not.toHaveBeenCalled();
  });
});
