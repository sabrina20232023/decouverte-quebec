import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { JwtAuthGuard } from './auth/jwt-auth.guard';

interface RequeteAuthentifiee {
  user: {
    userId: number;
    email: string;
    role: string;
  };
}

interface EnregistrerPreferencesBody {
  provinceCode?: string | null;
}

interface EnregistrerConsultationBody {
  placeId: number;
}

/**
 * Préférences et historique de l'utilisateur connecté.
 * L'identifiant utilisateur vient toujours du JWT, jamais de la requête.
 */
@ApiTags('Préférences', 'Historique')
@Controller('api')
export class UserDataController {
  constructor(
    @Inject('USERS_SERVICE')
    private readonly usersClient: ClientProxy,

    @Inject('FAVORITES_SERVICE')
    private readonly favoritesClient: ClientProxy,
  ) {}

  // ==================================================
  // PRÉFÉRENCES
  // ==================================================

  @ApiTags('Préférences')
  @ApiOperation({
    summary: "Lire les préférences de l'utilisateur connecté",
  })
  @ApiBearerAuth('access-token')
  @ApiOkResponse({ description: 'Préférences récupérées avec succès' })
  @UseGuards(JwtAuthGuard)
  @Get('users/me/preferences')
  obtenirPreferences(@Req() request: RequeteAuthentifiee) {
    return this.usersClient.send(
      { cmd: 'users.preferences.get' },
      { userId: this.userId(request) },
    );
  }

  @ApiTags('Préférences')
  @ApiOperation({
    summary: "Enregistrer les préférences de l'utilisateur connecté",
    description:
      'Enregistre la province préférée (code, ex. QC). Une valeur vide retire la préférence.',
  })
  @ApiBearerAuth('access-token')
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        provinceCode: { type: 'string', example: 'QC', nullable: true },
      },
    },
  })
  @ApiOkResponse({ description: 'Préférences enregistrées avec succès' })
  @UseGuards(JwtAuthGuard)
  @Put('users/me/preferences')
  enregistrerPreferences(
    @Req() request: RequeteAuthentifiee,
    @Body() body: EnregistrerPreferencesBody,
  ) {
    const provinceCode = body?.provinceCode;

    if (
      provinceCode !== undefined &&
      provinceCode !== null &&
      typeof provinceCode !== 'string'
    ) {
      throw new BadRequestException(
        'provinceCode doit être une chaîne ou null.',
      );
    }

    return this.usersClient.send(
      { cmd: 'users.preferences.set' },
      { userId: this.userId(request), provinceCode },
    );
  }

  // ==================================================
  // HISTORIQUE DES LIEUX CONSULTÉS
  // ==================================================

  @ApiTags('Historique')
  @ApiOperation({
    summary: 'Enregistrer la consultation d’un lieu',
  })
  @ApiBearerAuth('access-token')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['placeId'],
      properties: { placeId: { type: 'number', example: 1 } },
    },
  })
  @ApiOkResponse({ description: 'Consultation enregistrée' })
  @UseGuards(JwtAuthGuard)
  @Post('history')
  enregistrerConsultation(
    @Req() request: RequeteAuthentifiee,
    @Body() body: EnregistrerConsultationBody,
  ) {
    const placeId = Number(body?.placeId);

    if (!Number.isInteger(placeId) || placeId <= 0) {
      throw new BadRequestException(
        'placeId doit être un entier positif.',
      );
    }

    return this.favoritesClient.send(
      { cmd: 'history.record' },
      { userId: this.userId(request), placeId },
    );
  }

  @ApiTags('Historique')
  @ApiOperation({
    summary: "Lister les derniers lieux consultés de l'utilisateur connecté",
  })
  @ApiBearerAuth('access-token')
  @ApiOkResponse({ description: 'Historique récupéré avec succès' })
  @UseGuards(JwtAuthGuard)
  @Get('history')
  listerHistorique(@Req() request: RequeteAuthentifiee) {
    return this.favoritesClient.send(
      { cmd: 'history.list' },
      { userId: this.userId(request) },
    );
  }

  @ApiTags('Historique')
  @ApiOperation({
    summary: "Effacer l'historique de l'utilisateur connecté",
  })
  @ApiBearerAuth('access-token')
  @ApiOkResponse({ description: 'Historique effacé' })
  @UseGuards(JwtAuthGuard)
  @Delete('history')
  viderHistorique(@Req() request: RequeteAuthentifiee) {
    return this.favoritesClient.send(
      { cmd: 'history.clear' },
      { userId: this.userId(request) },
    );
  }

  private userId(request: RequeteAuthentifiee): number {
    const userId = Number(request.user?.userId);

    if (!Number.isInteger(userId) || userId <= 0) {
      throw new BadRequestException('Utilisateur non identifié.');
    }

    return userId;
  }
}
