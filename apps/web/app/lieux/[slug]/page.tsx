import type { Metadata } from "next";
import { notFound } from "next/navigation";

import PlaceDetailsModal from "@/components/places/PlaceDetailsModal";
import { getPlaceBySlug } from "@/lib/places";
import type { Place } from "@/types/place";

export const dynamic = "force-dynamic";

interface PageProps {
    params: Promise<{
        slug: string;
    }>;
}

async function chargerLieu(slug: string): Promise<Place | null> {
    try {
        return await getPlaceBySlug(slug);
    } catch {
        return null;
    }
}

export async function generateMetadata({
    params,
}: PageProps): Promise<Metadata> {
    const { slug } = await params;
    const place = await chargerLieu(slug);

    if (!place) {
        return { title: "Lieu introuvable" };
    }

    return {
        title: `${place.nom} | Découverte Québec`,
        description: place.resume ?? undefined,
    };
}

/**
 * Page complète d'un lieu (accès direct, actualisation ou lien partagé).
 * Lors d'un clic depuis une liste, la route interceptée @modal affiche la même fiche en fenêtre.
 */
export default async function PlacePage({ params }: PageProps) {
    const { slug } = await params;
    const place = await chargerLieu(slug);

    if (!place) {
        notFound();
    }

    return (
        <main className="min-h-screen bg-slate-200">
            <PlaceDetailsModal place={place} />
        </main>
    );
}