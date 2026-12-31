import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { NotificationsService } from './notifications.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CsrfGuard } from '../auth/guards/csrf.guard';
import { CurrentUser } from '../auth/decorators/auth-user.decorator';
import {
  RemovePushSubscriptionSchema,
  SavePushSubscriptionSchema,
  UuidParamSchema,
  type PushConfigResponse,
} from '@academy/shared';
import { PushService } from './push.service';

@Controller('notifications')
@UseGuards(JwtAuthGuard, CsrfGuard)
export class NotificationsController {
  constructor(
    @Inject(NotificationsService)
    private readonly notificationsService: NotificationsService,
    @Inject(PushService) private readonly push: PushService,
  ) {}

  /** The key a browser needs to allow phone notifications; null when this server has none. */
  @Get('push/key')
  pushKey(): PushConfigResponse {
    return { publicKey: this.push.publicKey };
  }

  @Post('push/subscriptions')
  @HttpCode(204)
  async savePushSubscription(@CurrentUser('id') userId: string, @Body() body: unknown) {
    await this.push.saveSubscription(userId, SavePushSubscriptionSchema.parse(body));
  }

  @Post('push/subscriptions/remove')
  @HttpCode(204)
  async removePushSubscription(@CurrentUser('id') userId: string, @Body() body: unknown) {
    await this.push.removeSubscription(userId, RemovePushSubscriptionSchema.parse(body).endpoint);
  }

  @Get()
  async listUserNotifications(
    @CurrentUser('id') userId: string,
    @Query('tenantId') tenantId?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
    @Query('unreadOnly') unreadOnly?: string,
  ) {
    return this.notificationsService.listUserNotifications(userId, tenantId, {
      limit: limit ? parseInt(limit, 10) : undefined,
      offset: offset ? parseInt(offset, 10) : undefined,
      unreadOnly: unreadOnly === 'true',
    });
  }

  @Get('unread-count')
  async getUnreadCount(@CurrentUser('id') userId: string, @Query('tenantId') tenantId?: string) {
    const count = await this.notificationsService.getUnreadCount(userId, tenantId);
    return { unreadCount: count };
  }

  @Patch(':id/read')
  async markAsRead(@CurrentUser('id') userId: string, @Param('id') rawId: string) {
    const notificationId = UuidParamSchema.parse(rawId);
    return this.notificationsService.markAsRead(userId, notificationId);
  }

  @Post('mark-all-read')
  async markAllAsRead(@CurrentUser('id') userId: string, @Query('tenantId') tenantId?: string) {
    return this.notificationsService.markAllAsRead(userId, tenantId);
  }
}
