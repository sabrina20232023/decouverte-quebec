"use client";

import { useEffect, useRef, useState } from "react";

import PlaceImageFallback from "@/components/places/PlaceImageFallback";

interface PlaceImageProps {
    src?: string | null;
    alt: string;
    categorySlug?: string | null;
    categoryName?: string | null;
    className?: string;
    loading?: "lazy" | "eager";
    variante?: "carte" | "hero";
}

/**
 * Photographie d'un lieu avec visuel de remplacement :
 * affiché s'il n'y a pas d'image, ou si l'adresse est invalide ou inaccessible.
 * À placer dans un conteneur positionné (relative).
 */
export default function PlaceImage({
    src,
    alt,
    categorySlug,
    categoryName,
    className,
    loading,
    variante = "carte",
}: PlaceImageProps) {
    const adresse = src?.trim() || null;
    const [enErreur, setEnErreur] = useState(false);
    const reference = useRef<HTMLImageElement | null>(null);

    // Nouvelle adresse : on réessaie.
    useEffect(() => {
        setEnErreur(false);
    }, [adresse]);

    // L'erreur a pu survenir avant l'hydratation.
    useEffect(() => {
        const image = reference.current;

        if (image && image.complete && image.naturalWidth === 0) {
            setEnErreur(true);
        }
    }, [adresse]);

    if (!adresse || enErreur) {
        return (
            <PlaceImageFallback
                categorySlug={categorySlug}
                categoryName={categoryName}
                variante={variante}
            />
        );
    }

    return (
        <img
            ref={reference}
            src={adresse}
            alt={alt}
            loading={loading}
            decoding="async"
            onError={() => setEnErreur(true)}
            className={className}
        />
    );
}