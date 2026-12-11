"use client";

import Link from "next/link";
import { useRef } from "react";

import PlaceImage from "@/components/places/PlaceImage";

export interface RegionCarte {
    slug: string;
    nom: string;
    nombreLieux: number;
    description: string | null;
    photo: {
        url: string;
        alt: string;
        lieu: string;
    } | null;
}

/** Carrousel horizontal des régions, avec une photo par région. */
export default function RegionsCarousel({
    regions,
}: {
    regions: RegionCarte[];
}) {
    const piste = useRef<HTMLDivElement | null>(null);

    function defiler(sens: 1 | -1) {
        const element = piste.current;

        if (!element) return;

        element.scrollBy({
            left: sens * element.clientWidth * 0.8,
            behavior: "smooth",
        });
    }

    return (
        <div className="relative mt-2">
            <button
                type="button"
                onClick={() => defiler(-1)}
                aria-label="Régions précédentes"
                className="absolute -left-3 top-1/2 z-10 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white text-xl font-bold text-blue-700 shadow-lg ring-1 ring-slate-200 transition hover:bg-blue-600 hover:text-white md:flex"
            >
                ←
            </button>

            <button
                type="button"
                onClick={() => defiler(1)}
                aria-label="Régions suivantes"
                className="absolute -right-3 top-1/2 z-10 hidden h-12 w-12 -translate-y-1/2 items-center justify-center rounded-full bg-white text-xl font-bold text-blue-700 shadow-lg ring-1 ring-slate-200 transition hover:bg-blue-600 hover:text-white md:flex"
            >
                →
            </button>

            <div
                ref={piste}
                className="flex snap-x snap-mandatory gap-5 overflow-x-auto scroll-smooth pb-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
                {regions.map((region) => (
                    <Link
                        key={region.slug}
                        href={`/regions/${region.slug}`}
                        className="group relative h-96 w-72 shrink-0 snap-start overflow-hidden rounded-3xl bg-slate-800 shadow-md transition duration-300 hover:-translate-y-1 hover:shadow-2xl sm:w-80"
                    >
                        {region.photo ? (
                            <PlaceImage
                                src={region.photo.url}
                                alt={region.photo.alt}
                                variante="carte"
                                loading="lazy"
                                className="absolute inset-0 h-full w-full object-cover transition duration-700 group-hover:scale-110"
                            />
                        ) : (
                            <div className="absolute inset-0 bg-gradient-to-br from-blue-900 via-blue-700 to-sky-500" />
                        )}

                        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/20 to-transparent" />

                        <div className="absolute inset-x-0 bottom-0 p-6 text-white">
                            <h3 className="text-2xl font-bold tracking-tight">
                                {region.nom}
                            </h3>

                            <p className="mt-1 text-sm font-semibold text-blue-100">
                                {region.nombreLieux === 0
                                    ? "Bientôt disponible"
                                    : `${region.nombreLieux} ${region.nombreLieux === 1
                                        ? "lieu disponible"
                                        : "lieux disponibles"
                                    }`}
                            </p>

                            {region.description && (
                                <p className="mt-2 line-clamp-2 text-sm leading-6 text-white/85">
                                    {region.description}
                                </p>
                            )}

                            {region.photo && (
                                <p className="mt-2 truncate text-xs text-white/70">
                                    Photo : {region.photo.lieu}
                                </p>
                            )}

                            <span className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm font-bold backdrop-blur transition group-hover:bg-white group-hover:text-blue-700">
                                Explorer la région
                                <span aria-hidden="true">→</span>
                            </span>
                        </div>
                    </Link>
                ))}
            </div>
        </div>
    );
}