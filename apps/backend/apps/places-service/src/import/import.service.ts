import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../../common/prisma/prisma.service';
import {
    GeoapifyFeature,
    GeoapifyService,
} from '../geoapify/geoapify.service';
import { WikipediaService } from '../wikipedia/wikipedia.service';
import {
    CandidatEvalue,
    MAX_PARCS_NATIONAUX_PAR_DEFAUT,
    MAX_PAR_VILLE_PAR_DEFAUT,
    MAX_PAR_CATEGORIE_PAR_DEFAUT,
    SCORE_MINIMUM_PAR_DEFAUT,
    creerSlugDeBase,
    construireAdresse,
    determinerActiviteSlugs,
    evaluerEtSelectionner,
} from './import-regles';
import {
    RegionImportConfig,
    listerPointsRecherche,
    listerRegionsActives,
    listerRegionsDeProvince,
    trouverConfigRegion,
} from './regions-import.config';

/** Client Prisma ou client de transaction (écritures d'un lieu). */
type ClientEcriture = Pick<
    PrismaService,
    'place' | 'placeImage' | 'placeLink' | 'activity' | 'placeActivity'
>;

/**
 * Résumé d'un import pour une région donnée.
 *
 * - total : nombre de résultats Geoapify évalués ;
 * - crees : nouveaux lieux enregistrés ;
 * - misAJour : toujours 0 (un lieu existant n'est jamais modifié) ;
 * - ignores : résultats non retenus (déjà présents, doublons probables,
 *   autre région, non pertinents, objectif atteint...) ;
 * - erreurs : échecs d'appel ou d'enregistrement.
 */
export interface BilanImportRegion {
    provinceSlug: string;
    regionSlug: string;
    total: number;
    crees: number;
    misAJour: number;
    ignores: number;
    erreurs: Array<{
        placeId?: string;
        nom?: string;
        message: string;
    }>;
}

/**
 * Une recherche par groupe de catégories (au lieu d'une seule recherche
 * large) : Geoapify classe les résultats par proximité, et un seul appel
 * serait rempli par les parcs et petits équipements du centre-ville.
 */
const GROUPES_CATEGORIES: string[][] = [
    ['national_park'],
    ['heritage'],
    ['tourism'],
    ['natural'],
    ['entertainment'],
];

const RESULTATS_PAR_GROUPE = 60;

@Injectable()
export class ImportService {
    private readonly logger =
        new Logger(ImportService.name);

    constructor(
        private readonly prisma: PrismaService,
        private readonly geoapifyService: GeoapifyService,
        private readonly wikipediaService: WikipediaService,
    ) { }

    /**
     * Importe une région précise identifiée par sa configuration.
     */
    async importerRegion(
        provinceSlug: string,
        regionSlug: string,
    ): Promise<BilanImportRegion> {
        const config =
            trouverConfigRegion(
                provinceSlug,
                regionSlug,
            );

        if (!config) {
            throw new Error(
                `Aucune configuration d'import trouvée pour ${provinceSlug}/${regionSlug}.`,
            );
        }

        return this.executerImportRegion(
            config,
        );
    }

    /**
     * Importe toutes les régions actives (aucune par défaut).
     */
    async importerRegionsActives(): Promise<
        BilanImportRegion[]
    > {
        const bilans: BilanImportRegion[] =
            [];

        for (
            const config of listerRegionsActives()
        ) {
            const bilan =
                await this.executerImportRegion(
                    config,
                );

            bilans.push(bilan);
        }

        return bilans;
    }

    /**
     * Déroule l'import d'une région : n'ajoute que de NOUVEAUX lieux, jusqu'à
     * l'objectif de la région, et ne modifie jamais un lieu existant.
     */
    private async executerImportRegion(
        config: RegionImportConfig,
    ): Promise<BilanImportRegion> {
        const bilan: BilanImportRegion = {
            provinceSlug:
                config.provinceSlug,
            regionSlug: config.regionSlug,
            total: 0,
            crees: 0,
            misAJour: 0,
            ignores: 0,
            erreurs: [],
        };

        const province =
            await this.prisma.province.findUnique(
                {
                    where: {
                        code: config.provinceCode,
                    },
                },
            );

        if (!province) {
            bilan.erreurs.push({
                message:
                    `Province introuvable pour le code ` +
                    `"${config.provinceCode}".`,
            });

            return bilan;
        }

        const regionsEnBase =
            await this.prisma.region.findMany(
                {
                    where: {
                        provinceId:
                            province.id,
                    },
                    select: {
                        id: true,
                        slug: true,
                    },
                },
            );

        const region =
            regionsEnBase.find(
                (r) =>
                    r.slug ===
                    config.regionSlug,
            );

        if (!region) {
            bilan.erreurs.push({
                message:
                    `Région introuvable pour ` +
                    `"${config.provinceSlug}/${config.regionSlug}".`,
            });

            return bilan;
        }

        const idParSlug =
            new Map(
                regionsEnBase.map((r) => [
                    r.slug,
                    r.id,
                ]),
            );

        // Seules les régions qui existent en base peuvent recevoir un lieu.
        const centres =
            listerRegionsDeProvince(
                config.provinceSlug,
            )
                .filter((c) =>
                    idParSlug.has(
                        c.regionSlug,
                    ),
                )
                .flatMap((c) =>
                    listerPointsRecherche(c).map((point) => ({
                        slug: c.regionSlug,
                        latitude: point.latitude,
                        longitude: point.longitude,
                    })),
                );

        const existants =
            await this.prisma.place.findMany(
                {
                    where: {
                        region: {
                            provinceId:
                                province.id,
                        },
                    },
                    select: {
                        id: true,
                        nom: true,
                        latitude: true,
                        longitude: true,
                        regionId: true,
                        sourceExterne: true,
                        sourceExterneId: true,
                    },
                },
            );

        const nbDansRegion =
            existants.filter(
                (lieu) =>
                    lieu.regionId ===
                    region.id,
            ).length;

        if (nbDansRegion >= config.cibleLieux) {
            this.logger.log(
                `Import ${config.regionNom} : ${nbDansRegion} lieux déjà présents ` +
                `(objectif ${config.cibleLieux}). Aucun appel Geoapify.`,
            );

            return bilan;
        }

        let features: GeoapifyFeature[];

        try {
            features =
                await this.collecterFeatures(
                    config,
                );
        } catch (error: unknown) {
            bilan.erreurs.push({
                message:
                    `Échec de l'appel Geoapify : ${error instanceof Error
                        ? error.message
                        : String(error)
                    }`,
            });

            return bilan;
        }

        const evalues =
            evaluerEtSelectionner(
                features,
                {
                    regionSlug:
                        config.regionSlug,
                    centres,
                    existants,
                    regionId: region.id,
                    cibleLieux:
                        config.cibleLieux,
                    scoreMinimum:
                        SCORE_MINIMUM_PAR_DEFAUT,
                    maxParCategorie:
                        MAX_PAR_CATEGORIE_PAR_DEFAUT,
                    maxParcsNationaux:
                        MAX_PARCS_NATIONAUX_PAR_DEFAUT,
                    maxParVille:
                        MAX_PAR_VILLE_PAR_DEFAUT,
                    lieuxPhares:
                        config.lieuxPhares,
                },
            );

        bilan.total = evalues.length;

        const retenus =
            evalues.filter(
                (candidat) =>
                    candidat.statut ===
                    'retenu',
            );

        bilan.ignores =
            evalues.length -
            retenus.length;

        for (const candidat of retenus) {
            try {
                const resultat =
                    await this.importerUnLieuAvecRetry(
                        candidat,
                        region.id,
                    );

                if (resultat === 'cree') {
                    bilan.crees += 1;
                } else {
                    bilan.ignores += 1;
                }
            } catch (error: unknown) {
                bilan.erreurs.push({
                    placeId:
                        candidat.placeId,
                    nom: candidat.nom,
                    message:
                        error instanceof Error
                            ? error.message
                            : String(error),
                });
            }
        }

        this.logger.log(
            `\nImport ${config.regionNom}\n` +
            `${nbDansRegion} lieux déjà présents, objectif ${config.cibleLieux}\n` +
            `${bilan.total} résultats évalués\n` +
            `${bilan.crees} créés\n` +
            `${bilan.ignores} non retenus\n` +
            `${bilan.erreurs.length} erreurs`,
        );

        return bilan;
    }

    /**
     * Interroge Geoapify une fois par groupe de catégories. Un groupe en
     * erreur est consigné puis ignoré ; l'import n'échoue que si tous les
     * groupes échouent.
     */
    private async collecterFeatures(
        config: RegionImportConfig,
    ): Promise<GeoapifyFeature[]> {
        const features: GeoapifyFeature[] =
            [];
        let erreurs = 0;
        let derniereErreur: unknown;

        const points = listerPointsRecherche(config);
        const totalRequetes = points.length * GROUPES_CATEGORIES.length;

        for (const point of points) {
            for (const categories of GROUPES_CATEGORIES) {
                try {
                    const page = await this.avecReprise((essai) =>
                        this.geoapifyService.rechercherLieuxProches({
                            latitude: point.latitude,
                            longitude: point.longitude,
                            rayon: point.rayonMetres,
                            categories,
                            // Dernier essai : requête allégée (groupes lents en grande ville).
                            limite: essai >= 2 ? 25 : RESULTATS_PAR_GROUPE,
                            langue: 'fr',
                            seulementCanada: true,
                            countryCode: config.countryCode,
                            provinceCode: config.provinceCode,
                        }),
                    );

                    features.push(...page);
                } catch (error: unknown) {
                    erreurs += 1;
                    derniereErreur = error;

                    this.logger.warn(
                        `Recherche "${point.nom}" / "${categories.join(',')}" ignorée : ${error instanceof Error
                            ? error.message
                            : String(error)
                        }`,
                    );
                }
            }
        }

        if (erreurs === totalRequetes) {
            throw derniereErreur instanceof
                Error
                ? derniereErreur
                : new Error(
                    'Tous les groupes de catégories ont échoué.',
                );
        }

        return features;
    }

    /** Réessaie une requête Geoapify (2 reprises, attente croissante). */
    private async avecReprise<T>(
        operation: (essai: number) => Promise<T>,
    ): Promise<T> {
        let derniere: unknown;

        for (let essai = 0; essai < 3; essai += 1) {
            try {
                return await operation(essai);
            } catch (error: unknown) {
                derniere = error;
                await new Promise<void>((resolve) =>
                    setTimeout(resolve, 800 * (essai + 1)),
                );
            }
        }

        throw derniere;
    }

    /**
     * Réessaie uniquement les erreurs de connexion temporaires à PostgreSQL.
     */
    private async importerUnLieuAvecRetry(
        candidat: CandidatEvalue,
        regionId: number,
    ): Promise<'cree' | 'ignore'> {
        const maxTentatives = 3;

        for (let tentative = 1; tentative <= maxTentatives; tentative++) {
            try {
                return await this.importerUnLieu(candidat, regionId);
            } catch (error: unknown) {
                if (
                    !this.estErreurConnexionTemporaire(error) ||
                    tentative === maxTentatives
                ) {
                    throw error;
                }

                const attenteMs = tentative * 2_000;
                this.logger.warn(
                    `Connexion PostgreSQL interrompue pour ` +
                    `"${candidat.nom || 'lieu sans nom'}". ` +
                    `Nouvelle tentative ${tentative + 1}/${maxTentatives} ` +
                    `dans ${attenteMs / 1000} s.`,
                );

                await new Promise<void>((resolve) =>
                    setTimeout(resolve, attenteMs),
                );
            }
        }

        // La boucle retourne ou lève toujours une erreur.
        throw new Error('Nombre maximal de tentatives atteint.');
    }

    private estErreurConnexionTemporaire(error: unknown): boolean {
        const details = this.decrireErreur(error);
        return (
            /\bP1001\b|\bP1002\b|\bP1017\b/i.test(details) ||
            /can.t reach database server|server has closed the connection|connection terminated unexpectedly|connection terminated due to connection timeout|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH/i.test(details)
        );
    }

    private decrireErreur(error: unknown): string {
        if (!(error instanceof Error)) {
            return String(error);
        }

        const erreurAvecCode = error as Error & {
            code?: string;
            cause?: unknown;
        };

        const cause = erreurAvecCode.cause;
        const causeTexte =
            cause && cause !== error
                ? cause instanceof Error
                    ? `${cause.name} ${cause.message}`
                    : String(cause)
                : '';

        return [
            erreurAvecCode.code ?? '',
            error.message,
            causeTexte,
        ].join(' ');
    }

    /**
     * Enregistre un NOUVEAU lieu retenu. Si le lieu existe déjà (course entre
     * deux imports), il est laissé tel quel.
     */
    private async importerUnLieu(
        candidat: CandidatEvalue,
        regionId: number,
    ): Promise<'cree' | 'ignore'> {
        const properties =
            candidat.feature.properties;

        const nom = candidat.nom;
        const placeId = candidat.placeId;

        if (!nom || !placeId) {
            return 'ignore';
        }

        const lieuExistant =
            await this.prisma.place.findUnique(
                {
                    where: {
                        sourceExterne_sourceExterneId:
                        {
                            sourceExterne:
                                'geoapify',
                            sourceExterneId:
                                placeId,
                        },
                    },
                },
            );

        if (lieuExistant) {
            return 'ignore';
        }

        const category =
            await this.prisma.category.findUnique(
                {
                    where: {
                        slug:
                            candidat.categorieSlug,
                    },
                },
            );

        if (!category) {
            throw new Error(
                `Catégorie interne "${candidat.categorieSlug}" introuvable en base ` +
                `(le seed doit la créer).`,
            );
        }

        /**
         * Enrichissement Wikipédia : uniquement par la référence explicite
         * fournie par Geoapify (jamais par recherche sur le nom).
         */
        const wikipediaReference =
            properties.wiki_and_media
                ?.wikipedia;

        const wikipedia =
            wikipediaReference
                ? await this.wikipediaService.enrichirDepuisReference(
                    wikipediaReference,
                )
                : null;

        const slug =
            await this.genererSlugUnique(
                nom,
            );

        const resume =
            wikipedia?.resume ??
            null;

        const description =
            wikipedia?.description ??
            null;

        const adresse =
            construireAdresse(
                properties,
                nom,
            );

        const ville =
            candidat.ville;

        const codePostal =
            properties.postcode?.trim() ||
            null;

        const telephone =
            properties.phone?.trim() ||
            properties.contact?.phone?.trim() ||
            null;

        const email =
            properties.email?.trim() ||
            properties.contact?.email?.trim() ||
            null;

        const siteWeb =
            properties.website?.trim() ||
            null;

        // Création du lieu et de ses éléments liés (image, liens, activités)
        // dans une seule transaction : tout est enregistré, ou rien.
        await this.prisma.$transaction(async (tx) => {
            const db: ClientEcriture = tx;

            const place =
                await db.place.create(
                    {
                        data: {
                            nom,
                            slug,
                            resume,
                            description,

                            adresse,
                            ville,
                            codePostal,

                            latitude:
                                candidat.latitude,
                            longitude:
                                candidat.longitude,

                            telephone,
                            email,
                            siteWeb,

                            // Valeur technique par défaut : ne pas l'interpréter
                            // comme « lieu payant » dans le frontend.
                            estGratuit: false,

                            regionId,
                            categoryId:
                                category.id,

                            sourceExterne:
                                'geoapify',
                            sourceExterneId:
                                placeId,

                            estActif: true,
                        },
                    },
                );

            /**
             * Image : seule celle de l'article Wikipédia référencé par Geoapify
             * est enregistrée, en quarantaine (A_VERIFIER). Place.thumbnailUrl
             * n'est jamais modifié.
             */
            if (wikipedia?.thumbnailUrl) {
                await this.enregistrerImageWikipedia(
                    db,
                    place.id,
                    nom,
                    wikipedia.thumbnailUrl,
                    wikipedia.imageUrl ?? wikipedia.thumbnailUrl,
                    wikipedia.pageUrl,
                );
            }

            if (siteWeb) {
                await this.ajouterLienSiAbsent(
                    db,
                    place.id,
                    'Site officiel',
                    siteWeb,
                    'OFFICIAL',
                    1,
                );
            }

            if (wikipedia?.pageUrl) {
                await this.ajouterLienSiAbsent(
                    db,
                    place.id,
                    'Wikipédia',
                    wikipedia.pageUrl,
                    'OTHER',
                    2,
                );
            }

            await this.rattacherActivites(
                db,
                place.id,
                determinerActiviteSlugs(
                    properties.categories ??
                    [],
                ),
            );
        }, { timeout: 20_000, maxWait: 10_000 });

        return 'cree';
    }

    /**
     * Enregistre une image provenant directement de l'article
     * Wikipédia identifié par Geoapify.
     */
    private async enregistrerImageWikipedia(
        db: ClientEcriture,
        placeId: number,
        nom: string,
        _thumbnailUrl: string,
        imageUrl: string,
        pageUrl: string,
    ): Promise<void> {
        const imageExistante = await db.placeImage.findFirst({
            where: { placeId, url: imageUrl },
            select: { id: true },
        });
        if (imageExistante) return;

        const derniereImage = await db.placeImage.findFirst({
            where: { placeId },
            orderBy: { ordre: 'desc' },
            select: { ordre: true },
        });
        await db.placeImage.create({
            data: {
                placeId,
                url: imageUrl,
                titre: nom,
                altText: `Image de ${nom}`,
                ordre: (derniereImage?.ordre ?? 0) + 1,
                estImagePrincipale: false,
                source: 'Wikipedia',
                sourceUrl: pageUrl,
                statut: 'A_VERIFIER',
            },
        });
    }

    /**
     * Ajoute un lien uniquement s'il n'existe pas déjà pour ce lieu.
     */
    private async ajouterLienSiAbsent(
        db: ClientEcriture,
        placeId: number,
        titre: string,
        urlBrute: string,
        type: 'OFFICIAL' | 'OTHER',
        ordre: number,
    ): Promise<void> {
        const url =
            urlBrute.trim();

        if (!url) {
            return;
        }

        const lienExistant =
            await db.placeLink.findFirst(
                {
                    where: {
                        placeId,
                        url,
                    },
                },
            );

        if (lienExistant) {
            return;
        }

        await db.placeLink.create({
            data: {
                placeId,
                titre,
                url,
                type,
                ordre,
            },
        });
    }

    private async rattacherActivites(
        db: ClientEcriture,
        placeId: number,
        activitySlugs: string[],
    ): Promise<void> {
        const activites =
            await db.activity.findMany(
                {
                    where: {
                        slug: {
                            in:
                                activitySlugs,
                        },
                    },
                },
            );

        for (
            const [
                index,
                activite,
            ] of activites.entries()
        ) {
            await db.placeActivity.upsert(
                {
                    where: {
                        placeId_activityId:
                        {
                            placeId,
                            activityId:
                                activite.id,
                        },
                    },
                    update: {},
                    create: {
                        placeId,
                        activityId:
                            activite.id,
                        ordre:
                            index + 1,
                    },
                },
            );
        }
    }

    /**
     * Génère un slug unique à partir du nom du lieu.
     */
    private async genererSlugUnique(
        nom: string,
    ): Promise<string> {
        const base =
            creerSlugDeBase(
                nom,
            );

        let slug = base;

        let compteur = 1;

        while (
            await this.prisma.place.findUnique(
                {
                    where: {
                        slug,
                    },
                },
            )
        ) {
            compteur += 1;

            slug =
                `${base}-${compteur}`;
        }

        return slug;
    }
}