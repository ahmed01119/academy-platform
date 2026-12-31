import { Controller, Get, Header, Inject, UseGuards } from '@nestjs/common';
import type { AnnouncementView, PublicPlatformInfo } from '@academy/shared';
import { CurrentUser } from '../auth/decorators/auth-user.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Public } from '../auth/guards/public.decorator';
import { AnnouncementsService } from './announcements.service';

/** What people read of the platform's announcements and plans; writing them is in PlatformController. */
@Controller()
export class AnnouncementsController {
  constructor(@Inject(AnnouncementsService) private readonly announcements: AnnouncementsService) {}

  /** The landing page: plans on sale, announcements, and the offer a registration sent now gets. */
  @Public()
  @Get('platform-info')
  @Header('Cache-Control', 'public, max-age=60')
  publicInfo(): Promise<PublicPlatformInfo> {
    return this.announcements.getPublicInfo();
  }

  @Get('announcements')
  @UseGuards(JwtAuthGuard)
  mine(@CurrentUser('id') userId: string): Promise<AnnouncementView[]> {
    return this.announcements.listForUser(userId);
  }
}
