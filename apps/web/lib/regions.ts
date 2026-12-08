import { apiFetch } from "./api";

import type { Region } from "@/types/region";

export function getRegions(): Promise<Region[]> {
    return apiFetch<Region[]>("/regions");
}

export function getRegionById(
    id: number,
): Promise<Region> {
    return apiFetch<Region>(
        `/regions/${id}`,
    );
}

export function getRegionBySlug(
    slug: string,
): Promise<Region> {
    return apiFetch<Region>(
        `/regions/slug/${slug}`,
    );
}