import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { PlayersController } from './players.controller';
import { PlayerImportService } from './player-import.service';
import { PlayerAccountsService } from './player-accounts.service';
import { PlayersService } from './players.service';

@Module({
  imports: [DatabaseModule, AuditModule, AuthModule, NotificationsModule],
  controllers: [PlayersController],
  providers: [PlayersService, PlayerImportService, PlayerAccountsService],
  exports: [PlayersService],
})
export class PlayersModule {}
