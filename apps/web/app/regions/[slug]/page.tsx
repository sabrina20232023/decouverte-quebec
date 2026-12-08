import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import PlaceCard from "@/components/places/PlaceCard";
import { getPlaces } from "@/lib/places";
import { getRegionBySlug } from "@/lib/regions";

import type { Region } from "@/types/region";

interface PageProps {
    params: Promise<{
        slug: string;
    }>;

    searchParams: Promise<{
        page?: string;
    }>;
}

const LIMITE = 9;

export const dynamic = "force-dynamic";

async function chargerRegion(
    slug: string,
): Promise<Region> {
    try {
        return await getRegionBySlug(slug);
    } catch (error: unknown) {
        if (
            typeof error === "object" &&
            error !== null &&
            "status" in error &&
            error.status === 404
        ) {
            notFound();
        }

        throw error;
    }
}

export async function generateMetadata({
    params,
}: PageProps): Promise<Metadata> {
    const { slug } = await params;

    const region = await chargerRegion(slug);

    return {
        title: region.nom,
        description:
            region.description ??
            `Découvrez les lieux touristiques de ${region.nom}.`,
    };
}

export default async function RegionPage({
    params,
    searchParams,
}: PageProps) {
    const { slug } = await params;
    const { page: pageParam } = await searchParams;

    const pageBrute = Number(pageParam);

    const page =
        Number.isSafeInteger(pageBrute) &&
            pageBrute > 0
            ? pageBrute
            : 1;

    const region = await chargerRegion(slug);

    const {
        data: places,
        pagination,
    } = await getPlaces({
        region: region.slug,
        tri: "nom",
        ordre: "asc",
        page,
        limit: LIMITE,
    });

    function construireLien(
        numeroPage: number,
    ): string {
        return (
            `/regions/${encodeURIComponent(region.slug)}` +
            `?page=${numeroPage}`
        );
    }

    return (
        <main className="min-h-screen bg-slate-50">
            {/* EN-TÊTE */}
            <section className="border-b border-slate-200 bg-white">
                {region.imageUrl && (
                    <div className="relative h-64 overflow-hidden bg-slate-900 sm:h-80 lg:h-96">
                        <img
                            src={region.imageUrl}
                            alt={region.nom}
                            className="h-full w-full object-cover"
                        />

                        <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent" />
                    </div>
                )}

                <div className="mx-auto w-[90%] py-12 lg:py-14">
                    <Link
                        href={
                            region.province
                                ? `/provinces/${region.province.slug}`
                                : "/regions"
                        }
                        className="text-sm font-bold text-blue-600 transition hover:text-blue-800"
                    >
                        {region.province
                            ? `← ${region.province.nom}`
                            : "← Toutes les régions"}
                    </Link>

                    <p className="mt-8 text-xs font-bold uppercase tracking-[0.18em] text-blue-600">
                        {region.province
                            ? region.province.nom
                            : "Région"}
                    </p>

                    <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 lg:text-5xl">
                        {region.nom}
                    </h1>

                    {region.description && (
                        <p className="mt-5 max-w-3xl leading-8 text-slate-600">
                            {region.description}
                        </p>
                    )}

                    <div className="mt-7 flex flex-wrap gap-3">
                        <span className="rounded-full bg-blue-50 px-5 py-2.5 text-sm font-bold text-blue-700">
                            {pagination.total}{" "}
                            {pagination.total === 1
                                ? "lieu touristique"
                                : "lieux touristiques"}
                        </span>

                        {pagination.total === 0 && (
                            <span className="rounded-full bg-amber-50 px-5 py-2.5 text-sm font-bold text-amber-700">
                                Catalogue en préparation
                            </span>
                        )}
                    </div>
                </div>
            </section>

            {/* LIEUX DE LA RÉGION */}
            <section className="py-14 lg:py-20">
                <div className="mx-auto w-[90%]">
                    {places.length > 0 ? (
                        <>
                            <div className="mb-9 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                                <div>
                                    <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-600">
                                        À découvrir
                                    </p>

                                    <h2 className="mt-3 text-2xl font-bold text-slate-950 lg:text-3xl">
                                        Les lieux de {region.nom}
                                    </h2>

                                    <p className="mt-3 text-sm leading-6 text-slate-600">
                                        Explorez les destinations
                                        touristiques disponibles
                                        dans cette région.
                                    </p>
                                </div>

                                {pagination.totalPages > 1 && (
                                    <p className="text-sm font-medium text-slate-500">
                                        Page {pagination.page} sur{" "}
                                        {pagination.totalPages}
                                    </p>
                                )}
                            </div>

                            <div className="grid gap-7 md:grid-cols-2 xl:grid-cols-3">
                                {places.map((place) => (
                                    <PlaceCard
                                        key={place.id}
                                        place={place}
                                    />
                                ))}
                            </div>
                        </>
                    ) : (
                        <div className="mx-auto max-w-3xl rounded-3xl border border-slate-200 bg-white px-8 py-16 text-center shadow-sm">
                            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-blue-50 text-3xl">
                                ⚜
                            </div>

                            <h2 className="mt-6 text-2xl font-bold text-slate-950">
                                Cette région sera bientôt à découvrir
                            </h2>

                            <p className="mx-auto mt-4 max-w-xl leading-7 text-slate-600">
                                Les lieux touristiques de{" "}
                                <strong>{region.nom}</strong>{" "}
                                ne sont pas encore disponibles
                                dans notre catalogue.
                                Nous enrichissons progressivement
                                les destinations proposées.
                            </p>

                            <div className="mt-8 flex flex-wrap justify-center gap-3">
                                <Link
                                    href="/regions"
                                    className="rounded-full bg-blue-600 px-6 py-3 text-sm font-bold text-white transition hover:bg-blue-700"
                                >
                                    Explorer d&apos;autres régions
                                </Link>

                                <Link
                                    href="/lieux"
                                    className="rounded-full border border-slate-200 bg-white px-6 py-3 text-sm font-bold text-slate-700 transition hover:bg-slate-50"
                                >
                                    Voir tous les lieux
                                </Link>
                            </div>
                        </div>
                    )}

                    {/* PAGINATION */}
                    {pagination.totalPages > 1 && (
                        <nav
                            aria-label="Pagination des lieux"
                            className="mt-12 flex flex-wrap items-center justify-center gap-4 text-sm font-bold"
                        >
                            {pagination.hasPreviousPage ? (
                                <Link
                                    href={construireLien(
                                        pagination.page - 1,
                                    )}
                                    className="rounded-full border border-slate-200 bg-white px-5 py-3 text-slate-700 transition hover:border-blue-200 hover:text-blue-600"
                                >
                                    ← Précédent
                                </Link>
                            ) : (
                                <span className="cursor-not-allowed rounded-full border border-slate-200 bg-slate-100 px-5 py-3 text-slate-400">
                                    ← Précédent
                                </span>
                            )}

                            <span className="text-slate-500">
                                Page {pagination.page} sur{" "}
                                {pagination.totalPages}
                            </span>

                            {pagination.hasNextPage ? (
                                <Link
                                    href={construireLien(
                                        pagination.page + 1,
                                    )}
                                    className="rounded-full border border-slate-200 bg-white px-5 py-3 text-slate-700 transition hover:border-blue-200 hover:text-blue-600"
                                >
                                    Suivant →
                                </Link>
                            ) : (
                                <span className="cursor-not-allowed rounded-full border border-slate-200 bg-slate-100 px-5 py-3 text-slate-400">
                                    Suivant →
                                </span>
                            )}
                        </nav>
                    )}
                </div>
            </section>
        </main>
    );
}