import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';

import { PrismaService } from '../../common/prisma/prisma.service';

export interface PreferencesUtilisateur {
  /** Code de la province préférée (ex. « QC »), ou null si aucune. */
  provinceCode: string | null;
}

/**
 * Préférences de l'utilisateur, enregistrées dans les tables
 * user_preferences et user_preferred_provinces.
 */
@Injectable()
export class UsersPreferencesService {
  constructor(private readonly prisma: PrismaService) {}

  async obtenir(userId: number): Promise<PreferencesUtilisateur> {
    this.validerUserId(userId);

    const preference = await this.prisma.userPreference.findUnique({
      where: { userId },
      select: {
        provincesPreferees: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            province: {
              select: { code: true },
            },
          },
        },
      },
    });

    return {
      provinceCode: preference?.provincesPreferees[0]?.province.code ?? null,
    };
  }

  async enregistrer(
    userId: number,
    provinceCode: string | null | undefined,
  ): Promise<PreferencesUtilisateur & { message: string }> {
    this.validerUserId(userId);

    const utilisateur = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, estActif: true },
    });

    if (!utilisateur) {
      throw new RpcException('Utilisateur introuvable.');
    }

    if (!utilisateur.estActif) {
      throw new RpcException('Utilisateur inactif.');
    }

    const code = provinceCode?.trim().toUpperCase() || null;
    let provinceId: number | null = null;

    if (code) {
      const province = await this.prisma.province.findUnique({
        where: { code },
        select: { id: true, estActive: true },
      });

      if (!province || !province.estActive) {
        throw new RpcException('Province introuvable.');
      }

      provinceId = province.id;
    }

    const preference = await this.prisma.userPreference.upsert({
      where: { userId },
      create: { userId },
      update: {},
      select: { id: true },
    });

    // Remplacement de la province préférée de cet utilisateur uniquement :
    // retrait de son ancien choix, puis ajout du nouveau, en une transaction.
    await this.prisma.$transaction([
      this.prisma.userPreferredProvince.deleteMany({
        where: { preferenceId: preference.id },
      }),
      ...(provinceId !== null
        ? [
            this.prisma.userPreferredProvince.create({
              data: { preferenceId: preference.id, provinceId },
            }),
          ]
        : []),
    ]);

    return {
      provinceCode: code,
      message: 'Préférences enregistrées avec succès.',
    };
  }

  private validerUserId(userId: number): void {
    if (!Number.isInteger(userId) || userId <= 0) {
      throw new RpcException('userId doit être un entier positif.');
    }
  }
}
