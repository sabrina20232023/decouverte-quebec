import { Module } from '@nestjs/common';

import { PrismaModule } from '../../common/prisma/prisma.module';

import { FavoritesServiceController } from './favorites-service.controller';
import { FavoritesServiceService } from './favorites-service.service';
import { HistoryController } from './history.controller';
import { HistoryService } from './history.service';

@Module({
  imports: [PrismaModule],
  controllers: [FavoritesServiceController, HistoryController],
  providers: [FavoritesServiceService, HistoryService],
})
export class FavoritesServiceModule {}
