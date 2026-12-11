"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export interface DiapositiveAccueil {
    url: string;
    alt: string;
    lieu: string;
    slug: string;
}

const DUREE_MS = 6500;

/**
 * Diaporama de photos en fond de la bannière d'accueil.
 * À placer en premier dans une section positionnée (relative).
 */
export default function HeroSlideshow({
    diapositives,
}: {
    diapositives: DiapositiveAccueil[];
}) {
    const [courante, setCourante] = useState(0);
    const [enErreur, setEnErreur] = useState<string[]>([]);
    const [pause, setPause] = useState(false);

    const valides = diapositives.filter(
        (d) => !enErreur.includes(d.url),
    );

    useEffect(() => {
        if (valides.length < 2 || pause) return;

        // Respecte la préférence « réduire les animations ».
        if (
            window.matchMedia(
                "(prefers-reduced-motion: reduce)",
            ).matches
        ) {
            return;
        }

        const minuterie = window.setInterval(() => {
            setCourante((i) => (i + 1) % valides.length);
        }, DUREE_MS);

        return () => window.clearInterval(minuterie);
    }, [valides.length, pause]);

    if (valides.length === 0) return null;

    const active = courante % valides.length;

    return (
        <>
            <div
                className="absolute inset-0"
                aria-hidden="true"
            >
                {valides.map((d, index) => (
                    <img
                        key={d.url}
                        src={d.url}
                        alt=""
                        loading={index === 0 ? "eager" : "lazy"}
                        decoding="async"
                        onError={() =>
                            setEnErreur((liste) => [...liste, d.url])
                        }
                        className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-1000 ${index === active
                                ? "opacity-100"
                                : "opacity-0"
                            }`}
                    />
                ))}

                {/* Voile pour garder le texte lisible */}
                <div className="absolute inset-0 bg-gradient-to-r from-slate-950/80 via-slate-950/55 to-slate-950/25" />
                <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-slate-950/60 to-transparent" />
            </div>

            <div
                className="absolute inset-x-0 bottom-5 z-10 mx-auto flex w-[90%] items-center justify-between gap-4"
                onMouseEnter={() => setPause(true)}
                onMouseLeave={() => setPause(false)}
            >
                <Link
                    href={`/lieux/${valides[active].slug}`}
                    className="max-w-[60%] truncate rounded-full bg-white/15 px-4 py-2 text-xs font-semibold text-white backdrop-blur transition hover:bg-white/25"
                >
                    Photo : {valides[active].lieu} →
                </Link>

                {valides.length > 1 && (
                    <div className="flex items-center gap-2">
                        {valides.map((d, index) => (
                            <button
                                key={d.url}
                                type="button"
                                onClick={() => setCourante(index)}
                                aria-label={`Afficher la photo ${index + 1}`}
                                aria-current={index === active}
                                className={`h-2.5 rounded-full transition-all ${index === active
                                        ? "w-7 bg-white"
                                        : "w-2.5 bg-white/50 hover:bg-white/80"
                                    }`}
                            />
                        ))}
                    </div>
                )}
            </div>
        </>
    );
}