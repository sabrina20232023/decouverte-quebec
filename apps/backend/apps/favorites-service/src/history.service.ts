import { Injectable } from '@nestjs/common';
import { RpcException } from '@nestjs/microservices';

import { PrismaService } from '../../common/prisma/prisma.service';

const LIMITE_HISTORIQUE = 12;

export interface LieuConsulteReponse {
    id: number;
    slug: string;
    nom: string;
    ville: string | null;
    province: string | null;
    categorie: string | null;
    vuLe: string;
}

/**
 * Historique des lieux consultés, enregistré dans la table recently_viewed
 * (une ligne par utilisateur et par lieu, dont la date est mise à jour).
 */
@Injectable()
export class HistoryService {
    constructor(private readonly prisma: PrismaService) { }

    async enregistrer(userId: number, placeId: number) {
        this.validerUserId(userId);
        this.validerPlaceId(placeId);

        const lieu = await this.prisma.place.findUnique({
            where: { id: placeId },
            select: { id: true, estActif: true },
        });

        if (!lieu || !lieu.estActif) {
            throw new RpcException('Lieu introuvable.');
        }

        await this.prisma.recentlyViewed.upsert({
            where: { userId_placeId: { userId, placeId } },
            create: { userId, placeId },
            update: { viewedAt: new Date() },
        });

        return { enregistre: true };
    }

    async lister(userId: number): Promise<{
        total: number;
        historique: LieuConsulteReponse[];
    }> {
        this.validerUserId(userId);

        const lignes = await this.prisma.recentlyViewed.findMany({
            where: { userId, place: { estActif: true } },
            orderBy: { viewedAt: 'desc' },
            take: LIMITE_HISTORIQUE,
            select: {
                viewedAt: true,
                place: {
                    select: {
                        id: true,
                        slug: true,
                        nom: true,
                        ville: true,
                        region: {
                            select: {
                                province: { select: { nom: true } },
                            },
                        },
                        category: { select: { nom: true } },
                    },
                },
            },
        });

        const historique = lignes.map((ligne) => ({
            id: ligne.place.id,
            slug: ligne.place.slug,
            nom: ligne.place.nom,
            ville: ligne.place.ville,
            province: ligne.place.region?.province?.nom ?? null,
            categorie: ligne.place.category?.nom ?? null,
            vuLe: ligne.viewedAt.toISOString(),
        }));

        return { total: historique.length, historique };
    }

    /** Efface uniquement l'historique de l'utilisateur concerné. */
    async vider(userId: number) {
        this.validerUserId(userId);

        const resultat = await this.prisma.recentlyViewed.deleteMany({
            where: { userId },
        });

        return { supprimes: resultat.count };
    }

    private validerUserId(userId: number): void {
        if (!Number.isInteger(userId) || userId <= 0) {
            throw new RpcException('userId doit être un entier positif.');
        }
    }

    private validerPlaceId(placeId: number): void {
        if (!Number.isInteger(placeId) || placeId <= 0) {
            throw new RpcException('placeId doit être un entier positif.');
        }
    }
}