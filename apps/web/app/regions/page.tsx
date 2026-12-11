import type { Metadata } from "next";
import Link from "next/link";

import { getRegions } from "@/lib/regions";

import type { Province, Region } from "@/types/region";

export const metadata: Metadata = {
    title: "Régions",
    description:
        "Explorez les régions touristiques du Canada, province par province.",
};

export const dynamic = "force-dynamic";

interface GroupeProvince {
    province: Province;
    regions: Region[];
    nombreLieux: number;
}

export default async function RegionsPage() {
    const regions = await getRegions();

    // Regroupement des régions par province.
    const parProvince = new Map<string, GroupeProvince>();

    for (const region of regions) {
        if (!region.province) continue;

        const lieux = region._count?.places ?? 0;
        const groupe = parProvince.get(region.province.slug);

        if (groupe) {
            groupe.regions.push(region);
            groupe.nombreLieux += lieux;
        } else {
            parProvince.set(region.province.slug, {
                province: region.province,
                regions: [region],
                nombreLieux: lieux,
            });
        }
    }

    const groupes = [...parProvince.values()].sort(
        (a, b) =>
            b.nombreLieux - a.nombreLieux ||
            a.province.nom.localeCompare(b.province.nom, "fr-CA"),
    );

    for (const groupe of groupes) {
        groupe.regions.sort(
            (a, b) =>
                (b._count?.places ?? 0) -
                (a._count?.places ?? 0) ||
                a.nom.localeCompare(b.nom, "fr-CA"),
        );
    }

    // Régions sans province (ne devrait pas arriver).
    const regionsSansProvince = regions.filter(
        (region) => !region.province,
    );

    return (
        <main className="min-h-screen bg-slate-50">
            {/* EN-TÊTE */}
            <section className="border-b border-slate-200 bg-white">
                <div className="mx-auto w-[90%] py-14 lg:py-16">
                    <Link
                        href="/"
                        className="text-sm font-semibold text-blue-600 hover:text-blue-800"
                    >
                        ← Accueil
                    </Link>

                    <p className="mt-8 text-xs font-bold uppercase tracking-[0.18em] text-blue-600">
                        Découverte Canada
                    </p>

                    <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 lg:text-5xl">
                        Explorez le Canada région par région
                    </h1>

                    <p className="mt-5 max-w-2xl leading-7 text-slate-600">
                        Découvrez les paysages, les destinations
                        et les expériences touristiques de chaque
                        région, province par province.
                    </p>

                    <div className="mt-8 flex flex-wrap gap-3">
                        <span className="rounded-full bg-blue-50 px-5 py-2.5 text-sm font-bold text-blue-700">
                            {groupes.length} provinces
                        </span>

                        <span className="rounded-full bg-blue-50 px-5 py-2.5 text-sm font-bold text-blue-700">
                            {regions.length} régions
                        </span>
                    </div>

                    {groupes.length > 0 && (
                        <nav
                            aria-label="Aller à une province"
                            className="mt-8 flex flex-wrap gap-2"
                        >
                            {groupes.map(({ province }) => (
                                <a
                                    key={province.id}
                                    href={`#${province.slug}`}
                                    className="rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700"
                                >
                                    {province.nom}
                                </a>
                            ))}
                        </nav>
                    )}
                </div>
            </section>

            {/* RÉGIONS PAR PROVINCE */}
            {groupes.length > 0 ? (
                groupes.map(
                    ({ province, regions: regionsDuGroupe, nombreLieux }) => (
                        <section
                            key={province.id}
                            id={province.slug}
                            className="scroll-mt-20 py-14 lg:py-16"
                        >
                            <div className="mx-auto w-[90%]">
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                                    <div>
                                        <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-600">
                                            {nombreLieux}{" "}
                                            {nombreLieux === 1
                                                ? "lieu"
                                                : "lieux"}
                                            {" · "}
                                            {regionsDuGroupe.length}{" "}
                                            {regionsDuGroupe.length === 1
                                                ? "région"
                                                : "régions"}
                                        </p>

                                        <h2 className="mt-3 text-2xl font-bold text-slate-950 lg:text-3xl">
                                            {province.nom}
                                        </h2>
                                    </div>

                                    <Link
                                        href={`/provinces/${province.slug}`}
                                        className="text-sm font-bold text-blue-600 transition hover:text-blue-800"
                                    >
                                        Voir la province →
                                    </Link>
                                </div>

                                <div className="mt-9 grid gap-6 md:grid-cols-2 xl:grid-cols-3">
                                    {regionsDuGroupe.map((region) => (
                                        <CarteRegion
                                            key={region.id}
                                            region={region}
                                        />
                                    ))}
                                </div>
                            </div>
                        </section>
                    ),
                )
            ) : (
                <section className="py-14 lg:py-20">
                    <div className="mx-auto w-[90%]">
                        <div className="rounded-3xl border border-slate-200 bg-white p-12 text-center">
                            <p className="text-slate-600">
                                Aucune région disponible pour le moment.
                            </p>
                        </div>
                    </div>
                </section>
            )}

            {regionsSansProvince.length > 0 && (
                <section className="border-t border-slate-200 bg-white py-14 lg:py-16">
                    <div className="mx-auto w-[90%]">
                        <h2 className="text-2xl font-bold text-slate-950 lg:text-3xl">
                            Autres régions
                        </h2>

                        <div className="mt-9 grid gap-6 md:grid-cols-2 xl:grid-cols-3">
                            {regionsSansProvince.map((region) => (
                                <CarteRegion
                                    key={region.id}
                                    region={region}
                                />
                            ))}
                        </div>
                    </div>
                </section>
            )}
        </main>
    );
}

function CarteRegion({ region }: { region: Region }) {
    const nombre = region._count?.places ?? 0;

    return (
        <Link
            href={`/regions/${region.slug}`}
            className="group overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-xl"
        >
            <div className="relative h-52 overflow-hidden bg-gradient-to-br from-blue-100 to-slate-200">
                {region.imageUrl ? (
                    <img
                        src={region.imageUrl}
                        alt={region.nom}
                        loading="lazy"
                        className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                    />
                ) : (
                    <div className="flex h-full items-center justify-center">
                        <span className="text-6xl text-blue-400">
                            ⚜
                        </span>
                    </div>
                )}

                <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/40 to-transparent" />

                <span className="absolute bottom-4 left-4 rounded-full bg-white/95 px-4 py-2 text-xs font-bold text-blue-700 shadow-sm">
                    {nombre === 0
                        ? "Lieux à venir"
                        : `${nombre} ${nombre === 1
                            ? "lieu disponible"
                            : "lieux disponibles"
                        }`}
                </span>
            </div>

            <div className="p-7">
                <h3 className="text-xl font-bold text-slate-950 transition group-hover:text-blue-700">
                    {region.nom}
                </h3>

                {region.description && (
                    <p className="mt-4 line-clamp-3 text-sm leading-7 text-slate-600">
                        {region.description}
                    </p>
                )}

                <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-5">
                    <span className="text-sm font-bold text-blue-600">
                        Explorer la région
                    </span>

                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-50 text-blue-600 transition group-hover:translate-x-1 group-hover:bg-blue-600 group-hover:text-white">
                        →
                    </span>
                </div>
            </div>
        </Link>
    );
}