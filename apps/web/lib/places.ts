import { apiFetch } from "./api";
import type {
    Place,
    PlacesResponse,
} from "@/types/place";

export interface PlacesFilters {
    recherche?: string;
    province?: string;
    region?: string;
    categorie?: string;
    activite?: string;
    ville?: string;
    estVedette?: boolean;
    page?: number;
    limit?: number;
    tri?: "nom" | "ville" | "createdAt";
    ordre?: "asc" | "desc";
}

export function getPlaces(
    filters: PlacesFilters = {},
): Promise<PlacesResponse> {
    const params = new URLSearchParams();

    Object.entries(filters).forEach(
        ([key, value]) => {
            if (
                value !== undefined &&
                value !== ""
            ) {
                params.set(
                    key,
                    String(value),
                );
            }
        },
    );

    const query = params.toString();

    return apiFetch<PlacesResponse>(
        `/places${query ? `?${query}` : ""}`,
    );
}

export function getPlaceById(
    id: number,
): Promise<Place> {
    return apiFetch<Place>(
        `/places/${id}`,
    );
}

export function getPlaceBySlug(
    slug: string,
): Promise<Place> {
    return apiFetch<Place>(
        `/places/slug/${slug}`,
    );
}