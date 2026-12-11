import { Injectable } from '@nestjs/common';
import { Prisma } from '../../common/generated/prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';

// Statuts autorisés dans les réponses publiques. Les images historiques
// NON_EVALUEE restent visibles provisoirement, jusqu'à leur audit.
const STATUTS_IMAGES_PUBLIQUES = [
    'NON_EVALUEE',
    'AUTO',
    'VERIFIEE',
] as const;

/**
 * Miniature publique d'un lieu : la première image publiable.
 *
 * - Lieu historique sans AUCUNE ligne PlaceImage : on conserve sa miniature
 *   existante (Place.thumbnailUrl) pour qu'il ne perde pas son image avant
 *   l'audit.
 * - Lieu qui possède des images mais aucune publiable (A_VERIFIER, REJETEE) :
 *   aucune miniature n'est exposée, même si Place.thumbnailUrl est renseigné,
 *   car cette valeur peut provenir d'une recherche non validée.
 */
function miniaturePublique(lieu: {
    thumbnailUrl: string | null;
    images: Array<{ url: string }>;
    _count: { images: number };
}): string | null {
    return (
        lieu.images[0]?.url ??
        (lieu._count.images === 0 ? lieu.thumbnailUrl : null)
    );
}

interface PlacesFilters {
    recherche?: string;
    province?: string;
    region?: string;
    categorie?: string;
    activite?: string;
    ville?: string;
    estVedette?: boolean;
    page?: number;
    limit?: number;
    tri?: 'nom' | 'ville' | 'createdAt';
    ordre?: 'asc' | 'desc';
}

@Injectable()
export class PlacesServiceService {
    constructor(private readonly prisma: PrismaService) { }

    async findAll(filters: PlacesFilters = {}) {
        const {
            recherche,
            province,
            region,
            categorie,
            activite,
            ville,
            estVedette,
            page = 1,
            limit = 10,
            tri = 'nom',
            ordre = 'asc',
        } = filters;

        const pageValide = Math.max(1, Number(page) || 1);
        const limitValide = Math.min(50, Math.max(1, Number(limit) || 10));

        const where: Prisma.PlaceWhereInput = {
            estActif: true,

            ...(recherche
                ? {
                    OR: [
                        {
                            nom: {
                                contains: recherche,
                                mode: 'insensitive',
                            },
                        },
                        {
                            ville: {
                                contains: recherche,
                                mode: 'insensitive',
                            },
                        },
                        {
                            resume: {
                                contains: recherche,
                                mode: 'insensitive',
                            },
                        },
                        {
                            description: {
                                contains: recherche,
                                mode: 'insensitive',
                            },
                        },
                    ],
                }
                : {}),

            // province et region se combinent dans UNE seule condition :
            // deux propriétés « region » se seraient écrasées.
            ...(province || region
                ? {
                    region: {
                        ...(province
                            ? { province: { slug: province } }
                            : {}),
                        ...(region ? { slug: region } : {}),
                    },
                }
                : {}),

            ...(categorie
                ? {
                    category: {
                        slug: categorie,
                    },
                }
                : {}),

            ...(activite
                ? {
                    placeActivities: {
                        some: {
                            activity: {
                                slug: activite,
                            },
                        },
                    },
                }
                : {}),

            ...(ville
                ? {
                    ville: {
                        equals: ville,
                        mode: 'insensitive',
                    },
                }
                : {}),

            ...(typeof estVedette === 'boolean'
                ? {
                    estVedette,
                }
                : {}),
        };

        const skip = (pageValide - 1) * limitValide;

        // Tri par défaut (nom croissant) : les lieux qui ont des photos passent
        // en premier, puis l'ordre alphabétique. Un tri demandé explicitement
        // (ville, date, ordre décroissant) reste strictement celui demandé.
        const photosEnPremier = tri === 'nom' && ordre === 'asc';

        const orderBy: Prisma.PlaceOrderByWithRelationInput[] = [
            ...(photosEnPremier
                ? [{ images: { _count: 'desc' as const } }]
                : []),
            { [tri]: ordre },
        ];

        const [data, total] = await this.prisma.$transaction([
            this.prisma.place.findMany({
                where,
                select: {
                    id: true,
                    nom: true,
                    slug: true,
                    resume: true,
                    ville: true,
                    latitude: true,
                    longitude: true,
                    // Lue uniquement pour les lieux historiques sans image
                    // enregistrée (voir miniaturePublique).
                    thumbnailUrl: true,
                    estGratuit: true,
                    note: true,
                    nombreAvis: true,
                    estVedette: true,

                    _count: { select: { images: true } },

                    region: {
                        select: {
                            id: true,
                            nom: true,
                            slug: true,
                            province: {
                                select: {
                                    id: true,
                                    nom: true,
                                    code: true,
                                    slug: true,
                                },
                            },
                        },
                    },

                    category: {
                        select: {
                            id: true,
                            nom: true,
                            slug: true,
                            icone: true,
                        },
                    },

                    images: {
                        where: {
                            statut: { in: [...STATUTS_IMAGES_PUBLIQUES] },
                        },
                        orderBy: [
                            { estImagePrincipale: 'desc' },
                            { ordre: 'asc' },
                        ],
                        take: 1,
                        select: {
                            id: true,
                            url: true,
                            titre: true,
                            altText: true,
                        },
                    },

                    placeActivities: {
                        orderBy: {
                            ordre: 'asc',
                        },
                        select: {
                            ordre: true,
                            activity: {
                                select: {
                                    id: true,
                                    nom: true,
                                    slug: true,
                                    icone: true,
                                },
                            },
                        },
                    },
                },
                orderBy,
                skip,
                take: limitValide,
            }),

            this.prisma.place.count({
                where,
            }),
        ]);

        // Ne jamais publier thumbnailUrl directement depuis Place : une
        // recherche Commons non validée pourrait l'avoir renseigné.
        // On utilise une image enregistrée avec un statut publiable.
        const dataPubliques = data.map(({ _count, ...lieu }) => ({
            ...lieu,
            thumbnailUrl: miniaturePublique({ ...lieu, _count }),
            images: lieu.images.slice(0, 1),
        }));

        return {
            data: dataPubliques,
            pagination: {
                page: pageValide,
                limit: limitValide,
                total,
                totalPages: Math.ceil(total / limitValide),
                hasPreviousPage: pageValide > 1,
                hasNextPage: pageValide * limitValide < total,
            },
        };
    }

    async findOne(id: number) {
        const lieu = await this.prisma.place.findFirst({
            where: {
                id,
                estActif: true,
            },
            include: {
                region: {
                    include: {
                        province: true,
                    },
                },
                category: true,
                _count: { select: { images: true } },
                images: {
                    where: {
                        statut: { in: [...STATUTS_IMAGES_PUBLIQUES] },
                    },
                    orderBy: [
                        { estImagePrincipale: 'desc' },
                        { ordre: 'asc' },
                    ],
                },
                links: {
                    orderBy: {
                        ordre: 'asc',
                    },
                },
                placeActivities: {
                    orderBy: {
                        ordre: 'asc',
                    },
                    include: {
                        activity: true,
                    },
                },
            },
        });

        if (!lieu) {
            return null;
        }

        const { _count, ...reste } = lieu;

        return {
            ...reste,
            thumbnailUrl: miniaturePublique(lieu),
        };
    }

    async findBySlug(slug: string) {
        const lieu = await this.prisma.place.findFirst({
            where: {
                slug,
                estActif: true,
            },
            include: {
                region: {
                    include: {
                        province: true,
                    },
                },
                category: true,
                _count: { select: { images: true } },
                images: {
                    where: {
                        statut: { in: [...STATUTS_IMAGES_PUBLIQUES] },
                    },
                    orderBy: [
                        { estImagePrincipale: 'desc' },
                        { ordre: 'asc' },
                    ],
                },
                links: {
                    orderBy: {
                        ordre: 'asc',
                    },
                },
                placeActivities: {
                    orderBy: {
                        ordre: 'asc',
                    },
                    include: {
                        activity: true,
                    },
                },
            },
        });

        if (!lieu) {
            return null;
        }

        const { _count, ...reste } = lieu;

        return {
            ...reste,
            thumbnailUrl: miniaturePublique(lieu),
        };
    }
}