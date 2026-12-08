import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../../common/prisma/prisma.service';
import { ImageService } from './image.service';

export interface BilanEnrichissementImages {
    total: number;
    dejaAvecImage: number;
    sansImage: number;
    limite: number;
    offset: number;
    /** Lieux examinés dans ce lot (génériques ignorés inclus). */
    traitees: number;
    trouvees: number;
    /** Wikimedia a répondu, mais aucune image fiable n'a été trouvée. */
    introuvables: number;
    /** Lieux écartés car leur nom est trop générique. */
    ignoresGeneriques: number;
    /** Wikimedia a refusé de répondre (429, 503, délai dépassé...). */
    erreursTemporaires: number;
    /** Autres erreurs Wikimedia (HTTP 403, 404, réponse illisible...). */
    erreursWikimedia: number;
    /** true si le lot a été arrêté après des refus consécutifs. */
    interrompu: boolean;
    erreurs: Array<{
        placeId: number;
        nom: string;
        message: string;
    }>;
}

export type StatutImageAdmin =
    | 'NON_EVALUEE'
    | 'A_VERIFIER'
    | 'AUTO'
    | 'VERIFIEE'
    | 'REJETEE';

export const STATUTS_IMAGE_ADMIN: readonly StatutImageAdmin[] = [
    'NON_EVALUEE',
    'A_VERIFIER',
    'AUTO',
    'VERIFIEE',
    'REJETEE',
];

export interface ImageAdmin {
    id: number;
    placeId: number;
    url: string;
    titre: string | null;
    altText: string | null;
    ordre: number;
    estImagePrincipale: boolean;
    source: string | null;
    sourceUrl: string | null;
    auteur: string | null;
    licence: string | null;
    statut: StatutImageAdmin;
}

export type ResultatAdminImage =
    | { ok: true; image: ImageAdmin }
    | {
        ok: false;
        code: 'INTROUVABLE' | 'LICENCE_REQUISE' | 'DOUBLON';
        message: string;
    };

export interface AjouterImageManuelle {
    placeId: number;
    /** Adresse de l'image (Wikimedia Commons). */
    url: string;
    /** Page « File: » de Wikimedia Commons : preuve de la source. */
    sourceUrl: string;
    auteur: string;
    licence: string;
    titre?: string;
    altText?: string;
}

export interface OptionsValidationImage {
    /** Fait de cette image l'image principale du lieu. */
    principale?: boolean;
    /** Licence à enregistrer lorsque la source n'en fournit aucune. */
    licence?: string;
    auteur?: string;
}

const SELECTION_IMAGE_ADMIN = {
    id: true,
    placeId: true,
    url: true,
    titre: true,
    altText: true,
    ordre: true,
    estImagePrincipale: true,
    source: true,
    sourceUrl: true,
    auteur: true,
    licence: true,
    statut: true,
} as const;

const PAUSE_ENTRE_LIEUX_MS = 1_000;
const MAX_ERREURS_CONSECUTIVES = 2;

const MOTS_VIDES = new Set([
    'de',
    'du',
    'des',
    'la',
    'le',
    'les',
    'l',
    'd',
    'au',
    'aux',
    'et',
    'en',
    'sur',
    'par',
    'un',
    'une',
    'the',
    'of',
    'at',
    'in',
    'on',
    'a',
]);

/*
 * Mots qui décrivent un TYPE d'endroit sans l'identifier. Un nom
 * est jugé trop générique seulement si TOUS ses mots sont dans
 * cette liste ou dans MOTS_VIDES. « Chute Montmorency » reste
 * accepté (« montmorency » identifie le lieu), alors que
 * « Roche » ou « Point de vue - Au bout » sont écartés.
 * Liste à ajuster selon les lieux réellement importés.
 */
const MOTS_TYPES_GENERIQUES = new Set([
    'sentier',
    'sentiers',
    'roche',
    'roches',
    'rocher',
    'point',
    'vue',
    'belvedere',
    'panorama',
    'intersection',
    'piste',
    'pistes',
    'motoneige',
    'pont',
    'stationnement',
    'halte',
    'aire',
    'repos',
    'bout',
    'route',
    'chemin',
    'rue',
    'boucle',
    'entree',
    'acces',
    'poste',
    'observation',
    'parc',
    'national',
    'chute',
    'chutes',
    'lac',
    'mont',
    'riviere',
    'ile',
    'plage',
    'cap',
    'baie',
    'montagne',
    'foret',
    'marais',
    'trail',
    'view',
    'viewpoint',
    'lookout',
    'parking',
    'park',
    'lake',
    'falls',
    'waterfall',
    'mount',
    'river',
    'beach',
    'island',
]);

@Injectable()
export class PlaceImagesService {
    private readonly logger = new Logger(PlaceImagesService.name);

    constructor(
        private readonly prisma: PrismaService,
        private readonly imageService: ImageService,
    ) { }

    /**
     * Recherche des images uniquement pour les lieux qui ne disposent
     * d'aucune image enregistrée et qui n'ont jamais été traités.
     * Les images trouvées sont mises en quarantaine (A_VERIFIER).
     * Aucune miniature publique n'est modifiée ici.
     */
    async enrichirImagesManquantes(
        limite = 5,
        offset = 0,
    ): Promise<BilanEnrichissementImages> {
        const limiteValide = Number.isInteger(limite) && limite > 0
            ? Math.min(limite, 25)
            : 5;
        const offsetValide = Number.isInteger(offset) && offset >= 0
            ? offset
            : 0;

        const total = await this.prisma.place.count({
            where: { estActif: true },
        });
        // Compteurs historiques conservés pour compatibilité de l'API.
        // Ils mesurent les miniatures enregistrées, pas les images validées.
        const dejaAvecImage = await this.prisma.place.count({
            where: { estActif: true, thumbnailUrl: { not: null } },
        });
        const sansImage = await this.prisma.place.count({
            where: { estActif: true, thumbnailUrl: null },
        });

        const lieux = await this.prisma.place.findMany({
            where: {
                estActif: true,
                thumbnailUrl: null,
                // Une image en attente, rejetée ou historique ne doit
                // pas déclencher une nouvelle recherche automatique.
                images: { none: {} },
                // Un lieu déjà traité (image en attente, aucun résultat,
                // nom générique) n'est pas repris automatiquement : la même
                // recherche donnerait le même résultat. Pour relancer après
                // l'ajout d'une nouvelle méthode, remettre
                // imageDerniereTentative à NULL.
                imageDerniereTentative: null,
            },
            select: {
                id: true,
                nom: true,
                ville: true,
                region: {
                    select: {
                        province: { select: { nom: true } },
                    },
                },
            },
            orderBy: [{ nom: 'asc' }, { id: 'asc' }],
            skip: offsetValide,
            take: limiteValide,
        });

        const bilan: BilanEnrichissementImages = {
            total,
            dejaAvecImage,
            sansImage,
            limite: limiteValide,
            offset: offsetValide,
            traitees: 0,
            trouvees: 0,
            introuvables: 0,
            ignoresGeneriques: 0,
            erreursTemporaires: 0,
            erreursWikimedia: 0,
            interrompu: false,
            erreurs: [],
        };

        this.logger.log(
            `Enrichissement Wikimedia : ${lieux.length} lieu(x) ` +
            `(limite=${limiteValide}, offset=${offsetValide}).`,
        );

        let erreursConsecutives = 0;
        let rechercheDejaEffectuee = false;

        for (const lieu of lieux) {
            bilan.traitees += 1;

            if (this.estLieuTropGenerique(lieu.nom)) {
                bilan.ignoresGeneriques += 1;
                this.logger.log(`Nom trop générique : "${lieu.nom}".`);
                // Marqué comme examiné, sans compter de tentative réseau.
                // Sans ce marquage, le lieu serait resélectionné à chaque lot
                // et finirait par bloquer toute progression.
                await this.prisma.place.update({
                    where: { id: lieu.id },
                    data: { imageDerniereTentative: new Date() },
                });
                continue;
            }

            try {
                if (rechercheDejaEffectuee) {
                    await this.pause(PAUSE_ENTRE_LIEUX_MS);
                }
                rechercheDejaEffectuee = true;

                const province = lieu.region?.province?.nom ?? 'Québec';
                const resultat =
                    await this.imageService.rechercherImagePourLieuDetaille(
                        lieu.nom,
                        lieu.ville,
                        province,
                    );

                if (
                    resultat.statut === 'erreur_temporaire' ||
                    resultat.statut === 'erreur'
                ) {
                    if (resultat.statut === 'erreur_temporaire') {
                        bilan.erreursTemporaires += 1;
                    } else {
                        bilan.erreursWikimedia += 1;
                    }
                    erreursConsecutives += 1;
                    bilan.erreurs.push({
                        placeId: lieu.id,
                        nom: lieu.nom,
                        message: resultat.message,
                    });
                    // Le lieu n'est pas marqué : il sera réessayé plus tard.
                    if (
                        erreursConsecutives >=
                        MAX_ERREURS_CONSECUTIVES
                    ) {
                        bilan.interrompu = true;
                        this.logger.warn(
                            'Lot interrompu après deux erreurs Wikimedia consécutives.',
                        );
                        break;
                    }
                    continue;
                }

                erreursConsecutives = 0;

                if (resultat.statut === 'aucune') {
                    await this.prisma.place.update({
                        where: { id: lieu.id },
                        data: {
                            imageDerniereTentative: new Date(),
                            imageNombreTentatives: { increment: 1 },
                        },
                    });
                    bilan.introuvables += 1;
                    continue;
                }

                const image = resultat.image;

                await this.prisma.$transaction(async (transaction) => {
                    const imageExistante =
                        await transaction.placeImage.findFirst({
                            where: { placeId: lieu.id, url: image.url },
                            select: { id: true },
                        });

                    if (!imageExistante) {
                        const derniereImage =
                            await transaction.placeImage.findFirst({
                                where: { placeId: lieu.id },
                                orderBy: { ordre: 'desc' },
                                select: { ordre: true },
                            });

                        await transaction.placeImage.create({
                            data: {
                                placeId: lieu.id,
                                url: image.url,
                                titre: image.titre,
                                altText: image.altText,
                                ordre: (derniereImage?.ordre ?? 0) + 1,
                                estImagePrincipale: false,
                                source: image.source,
                                sourceUrl: image.sourceUrl,
                                auteur: image.auteur,
                                licence: image.licence,
                                statut: 'A_VERIFIER',
                            },
                        });
                    }

                    await transaction.place.update({
                        where: { id: lieu.id },
                        data: {
                            imageDerniereTentative: new Date(),
                            imageNombreTentatives: { increment: 1 },
                        },
                    });
                });

                bilan.trouvees += 1;
                this.logger.log(
                    `Image enregistrée en attente de validation pour "${lieu.nom}".`,
                );
            } catch (error: unknown) {
                const message = error instanceof Error
                    ? error.message
                    : String(error);
                bilan.erreurs.push({
                    placeId: lieu.id,
                    nom: lieu.nom,
                    message,
                });
                this.logger.error(`Erreur pour "${lieu.nom}" : ${message}`);
            }
        }

        this.logger.log(
            `Enrichissement terminé : ${bilan.trouvees} en attente, ` +
            `${bilan.introuvables} sans résultat, ` +
            `${bilan.ignoresGeneriques} noms génériques, ` +
            `${bilan.erreursTemporaires} erreurs temporaires, ` +
            `${bilan.erreursWikimedia} autres erreurs Wikimedia.`,
        );
        return bilan;
    }

    /**
     * Ajoute à la main une image Wikimedia Commons à un lieu.
     * L'image est créée en A_VERIFIER : elle n'est pas publique tant
     * qu'un administrateur ne l'a pas validée. Aucune image existante
     * n'est modifiée et Place.thumbnailUrl n'est jamais touché.
     */
    async ajouterImageManuelle(
        donnees: AjouterImageManuelle,
    ): Promise<ResultatAdminImage> {
        return this.prisma.$transaction(async (transaction) => {
            const lieu = await transaction.place.findUnique({
                where: { id: donnees.placeId },
                select: { id: true, nom: true },
            });

            if (!lieu) {
                return {
                    ok: false as const,
                    code: 'INTROUVABLE' as const,
                    message: `Lieu ${donnees.placeId} introuvable.`,
                };
            }

            const existante = await transaction.placeImage.findFirst({
                where: { placeId: lieu.id, url: donnees.url },
                select: { id: true },
            });

            if (existante) {
                return {
                    ok: false as const,
                    code: 'DOUBLON' as const,
                    message:
                        `Cette image est déjà enregistrée pour ce lieu ` +
                        `(image ${existante.id}).`,
                };
            }

            const derniere = await transaction.placeImage.findFirst({
                where: { placeId: lieu.id },
                orderBy: { ordre: 'desc' },
                select: { ordre: true },
            });

            const image = await transaction.placeImage.create({
                data: {
                    placeId: lieu.id,
                    url: donnees.url,
                    titre: donnees.titre ?? lieu.nom,
                    altText: donnees.altText ?? `Image de ${lieu.nom}`,
                    ordre: (derniere?.ordre ?? 0) + 1,
                    estImagePrincipale: false,
                    source: 'Wikimedia Commons',
                    sourceUrl: donnees.sourceUrl,
                    auteur: donnees.auteur,
                    licence: donnees.licence,
                    statut: 'A_VERIFIER',
                },
                select: SELECTION_IMAGE_ADMIN,
            });

            this.logger.log(
                `Image ${image.id} ajoutée manuellement (lieu ${lieu.id}), en attente de validation.`,
            );

            return { ok: true as const, image };
        });
    }

    /**
     * Liste les images d'un statut donné (par défaut A_VERIFIER) avec le
     * lieu concerné, pour la revue par un administrateur.
     */
    async listerImagesAdmin(
        statut: StatutImageAdmin = 'A_VERIFIER',
        page = 1,
        limite = 20,
    ) {
        const pageValide =
            Number.isInteger(page) && page > 0 ? page : 1;
        const limiteValide =
            Number.isInteger(limite) && limite > 0
                ? Math.min(limite, 50)
                : 20;

        const [total, data, parStatut] = await Promise.all([
            this.prisma.placeImage.count({ where: { statut } }),
            this.prisma.placeImage.findMany({
                where: { statut },
                select: {
                    ...SELECTION_IMAGE_ADMIN,
                    place: {
                        select: {
                            id: true,
                            nom: true,
                            slug: true,
                            ville: true,
                        },
                    },
                },
                orderBy: [{ placeId: 'asc' }, { ordre: 'asc' }],
                skip: (pageValide - 1) * limiteValide,
                take: limiteValide,
            }),
            this.prisma.placeImage.groupBy({
                by: ['statut'],
                _count: { _all: true },
            }),
        ]);

        return {
            statut,
            page: pageValide,
            limite: limiteValide,
            total,
            totalPages: Math.max(1, Math.ceil(total / limiteValide)),
            comptesParStatut: Object.fromEntries(
                parStatut.map((ligne) => [ligne.statut, ligne._count._all]),
            ),
            data,
        };
    }

    /**
     * Approuve une image : elle devient publique (VERIFIEE).
     * Une licence est obligatoire : celle de la source, ou celle fournie
     * par l'administrateur. Place.thumbnailUrl n'est jamais modifié.
     */
    async validerImage(
        imageId: number,
        options: OptionsValidationImage = {},
    ): Promise<ResultatAdminImage> {
        const image = await this.prisma.placeImage.findUnique({
            where: { id: imageId },
            select: SELECTION_IMAGE_ADMIN,
        });

        if (!image) {
            return {
                ok: false,
                code: 'INTROUVABLE',
                message: `Image ${imageId} introuvable.`,
            };
        }

        const licence =
            options.licence?.trim() || image.licence?.trim() || null;

        if (!licence) {
            return {
                ok: false,
                code: 'LICENCE_REQUISE',
                message:
                    'Cette image n\'a pas de licence enregistrée. ' +
                    'Vérifiez la page source puis fournissez la licence.',
            };
        }

        const auteur =
            options.auteur?.trim() || image.auteur?.trim() || null;

        const misAJour = await this.prisma.$transaction(
            async (transaction) => {
                if (options.principale === true) {
                    await transaction.placeImage.updateMany({
                        where: {
                            placeId: image.placeId,
                            id: { not: image.id },
                            estImagePrincipale: true,
                        },
                        data: { estImagePrincipale: false },
                    });
                }

                return transaction.placeImage.update({
                    where: { id: image.id },
                    data: {
                        statut: 'VERIFIEE',
                        licence,
                        auteur,
                        ...(options.principale === true
                            ? { estImagePrincipale: true }
                            : {}),
                    },
                    select: SELECTION_IMAGE_ADMIN,
                });
            },
        );

        this.logger.log(
            `Image ${image.id} validée (lieu ${image.placeId}).`,
        );

        return { ok: true, image: misAJour };
    }

    /**
     * Rejette une image : elle n'est plus publique. La ligne est conservée
     * (traçabilité) et ne sera plus proposée par l'enrichissement.
     */
    async rejeterImage(imageId: number): Promise<ResultatAdminImage> {
        const image = await this.prisma.placeImage.findUnique({
            where: { id: imageId },
            select: { id: true, placeId: true },
        });

        if (!image) {
            return {
                ok: false,
                code: 'INTROUVABLE',
                message: `Image ${imageId} introuvable.`,
            };
        }

        const misAJour = await this.prisma.placeImage.update({
            where: { id: imageId },
            data: { statut: 'REJETEE', estImagePrincipale: false },
            select: SELECTION_IMAGE_ADMIN,
        });

        this.logger.log(
            `Image ${imageId} rejetée (lieu ${image.placeId}).`,
        );

        return { ok: true, image: misAJour };
    }

    private estLieuTropGenerique(
        nom: string,
    ): boolean {
        const mots = nom
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, ' ')
            .trim()
            .split(' ')
            .filter((mot) => mot.length > 0);

        if (mots.length === 0) {
            return true;
        }

        return mots.every(
            (mot) =>
                MOTS_VIDES.has(mot) ||
                MOTS_TYPES_GENERIQUES.has(mot),
        );
    }

    private pause(ms: number): Promise<void> {
        return new Promise<void>((resolve) => {
            setTimeout(resolve, ms);
        });
    }
}