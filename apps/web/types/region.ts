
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
    description: string | null;

    imageUrl?: string | null;

    province?: Province | null;

    _count: {
        places: number;
    };
}
