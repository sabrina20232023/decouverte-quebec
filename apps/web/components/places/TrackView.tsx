"use client";

import { useEffect } from "react";

import { enregistrerConsultation } from "@/lib/viewed-places";
import type { Place } from "@/types/place";

/** Enregistre la consultation d'un lieu (composant invisible). */
export default function TrackView({ place }: { place: Place }) {
    useEffect(() => {
        enregistrerConsultation({
            id: place.id,
            slug: place.slug,
            nom: place.nom,
            ville: place.ville,
            province: place.region?.province?.nom ?? null,
            categorie: place.category?.nom ?? null,
        });
    }, [place.id, place.slug, place.nom, place.ville, place.region, place.category]);

    return null;
}