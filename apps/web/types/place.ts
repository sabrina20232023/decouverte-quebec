export interface Province {
    id: number;
    nom: string;
    code: string;
    slug: string;
    description?: string | null;
}

export interface Region {
    id: number;
    nom: string;
    slug: string;
    description?: string | null;
    imageUrl?: string | null;
    province: Province;
}

export interface Category {
    id: number;
    nom: string;
    slug: string;
    description?: string | null;
    icone: string | null;
}

export interface Activity {
    id: number;
    nom: string;
    slug: string;
    description: string | null;
    icone: string | null;
}

export interface PlaceActivity {
    id: number;
    ordre: number;
    placeId: number;
    activityId: number;
    activity: Activity;
}

export interface PlaceImage {
    id: number;
    url: string;
    titre: string | null;
    altText: string | null;
    ordre?: number;
    estImagePrincipale?: boolean;
    largeur?: number | null;
    hauteur?: number | null;
    source?: string | null;
    sourceUrl?: string | null;
    auteur?: string | null;
    licence?: string | null;
}

export interface PlaceLink {
    id: number;
    titre: string;
    url: string;
    type: string;
    ordre: number;
}

export interface Place {
    id: number;
    nom: string;
    slug: string;

    resume: string | null;
    description: string | null;

    adresse: string | null;
    ville: string;
    codePostal: string | null;

    latitude: number;
    longitude: number;

    telephone: string | null;
    email: string | null;
    siteWeb: string | null;

    thumbnailUrl: string | null;

    horaire: string | null;
    prix: string | null;
    accessibilite: string | null;
    stationnement: string | null;
    tempsVisite: string | null;

    estGratuit: boolean;
    note: number | null;
    nombreAvis: number;
    estVedette: boolean;
    estActif?: boolean;

    sourceExterneId?: string | null;
    sourceExterne?: string | null;

    region: Region;
    category: Category;

    images: PlaceImage[];
    links?: PlaceLink[];
    placeActivities?: PlaceActivity[];
}

export interface PlacesResponse {
    data: Place[];

    pagination: {
        page: number;
        limit: number;
        total: number;
        totalPages: number;
        hasPreviousPage: boolean;
        hasNextPage: boolean;
    };
}