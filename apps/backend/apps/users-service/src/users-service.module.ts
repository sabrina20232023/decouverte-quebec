import { Module } from '@nestjs/common';

import { PrismaModule } from '../../common/prisma/prisma.module';

import { UsersPreferencesController } from './users-preferences.controller';
import { UsersPreferencesService } from './users-preferences.service';
import { UsersServiceController } from './users-service.controller';
import { UsersServiceService } from './users-service.service';

@Module({
  imports: [PrismaModule],
  controllers: [UsersServiceController, UsersPreferencesController],
  providers: [UsersServiceService, UsersPreferencesService],
})
export class UsersServiceModule {}
