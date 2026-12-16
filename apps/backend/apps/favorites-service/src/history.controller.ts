import { Controller } from '@nestjs/common';
import { MessagePattern, Payload } from '@nestjs/microservices';

import { HistoryService } from './history.service';

interface HistoriqueUtilisateurPayload {
  userId: number;
}

interface EnregistrerConsultationPayload {
  userId: number;
  placeId: number;
}

@Controller()
export class HistoryController {
  constructor(private readonly history: HistoryService) {}

  @MessagePattern({
    cmd: 'history.record',
  })
  enregistrer(
    @Payload()
    payload: EnregistrerConsultationPayload,
  ) {
    return this.history.enregistrer(
      Number(payload.userId),
      Number(payload.placeId),
    );
  }

  @MessagePattern({
    cmd: 'history.list',
  })
  lister(
    @Payload()
    payload: HistoriqueUtilisateurPayload,
  ) {
    return this.history.lister(Number(payload.userId));
  }

  @MessagePattern({
    cmd: 'history.clear',
  })
  vider(
    @Payload()
    payload: HistoriqueUtilisateurPayload,
  ) {
    return this.history.vider(Number(payload.userId));
  }
}
