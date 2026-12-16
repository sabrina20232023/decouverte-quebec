import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';

import { UsersPreferencesService } from './users-preferences.service';

interface ObtenirPreferencesPayload {
  userId: number;
}

interface EnregistrerPreferencesPayload {
  userId: number;
  provinceCode?: string | null;
}

@Controller()
export class UsersPreferencesController {
  constructor(private readonly preferences: UsersPreferencesService) {}

  @MessagePattern({
    cmd: 'users.preferences.get',
  })
  obtenir(
    @Payload()
    payload: ObtenirPreferencesPayload,
  ) {
    return this.preferences.obtenir(Number(payload.userId));
  }

  @MessagePattern({
    cmd: 'users.preferences.set',
  })
  enregistrer(
    @Payload()
    payload: EnregistrerPreferencesPayload,
  ) {
    return this.preferences.enregistrer(
      Number(payload.userId),
      payload.provinceCode,
    );
  }
}
