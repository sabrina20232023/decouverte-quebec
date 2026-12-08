
import type { Place } from "@/types/place";

export interface ImagePrincipale {
    url: string;
    alt: string;
    titre: string | null;
    source: string | null;
    sourceUrl: string | null;
}

export function getImagePrincipale(
    place: Place,
): ImagePrincipale | null {
    const images = [...(place.images ?? [])]
        .filter((image) => Boolean(image.url?.trim()))
        .sort((a, b) => {
            if (
                a.estImagePrincipale !== b.estImagePrincipale
            ) {
                return a.estImagePrincipale ? -1 : 1;
            }

            return (a.ordre ?? 0) - (b.ordre ?? 0);
        });

    const principale = images[0];

    if (principale) {
        return {
            url: principale.url,
            alt:
                principale.altText?.trim() ||
                principale.titre?.trim() ||
                `Photographie de ${place.nom}`,
            titre: principale.titre ?? null,
            source: principale.source ?? null,
            sourceUrl: principale.sourceUrl ?? null,
        };
    }

    if (place.thumbnailUrl?.trim()) {
        return {
            url: place.thumbnailUrl,
            alt: `Photographie de ${place.nom}`,
            titre: null,
            source: null,
            sourceUrl: null,
        };
    }

    return null;
}
