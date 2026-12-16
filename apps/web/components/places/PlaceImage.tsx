"use client";

import { useCallback, useState } from "react";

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

    // On mémorise l'adresse qui a échoué : une nouvelle adresse est donc
    // réessayée automatiquement, sans état à réinitialiser dans un effet.
    const [adresseEnErreur, setAdresseEnErreur] = useState<string | null>(
        null,
    );
    const enErreur = adresse !== null && adresseEnErreur === adresse;

    // L'erreur a pu survenir avant l'hydratation : on la détecte dès que
    // l'élément image est attaché au document.
    const reference = useCallback(
        (image: HTMLImageElement | null) => {
            if (
                image &&
                adresse &&
                image.complete &&
                image.naturalWidth === 0
            ) {
                setAdresseEnErreur(adresse);
            }
        },
        [adresse],
    );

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
        // Les adresses d'images viennent de sources externes variées :
        // on garde la balise img native (visuel de remplacement en cas d'erreur).
        // eslint-disable-next-line @next/next/no-img-element
        <img
            ref={reference}
            src={adresse}
            alt={alt}
            loading={loading}
            decoding="async"
            onError={() => setAdresseEnErreur(adresse)}
            className={className}
        />
    );
}