import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { getRegions } from "@/lib/regions";

import type { Province, Region } from "@/types/region";

interface PageProps {
    params: Promise<{
        slug: string;
    }>;
}

export const dynamic = "force-dynamic";

interface ProvinceAvecRegions {
    province: Province;
    regions: Region[];
    nombreLieux: number;
}

async function chargerProvince(
    slug: string,
): Promise<ProvinceAvecRegions> {
    const regions = await getRegions();

    const regionsDeLaProvince = regions
        .filter((region) => region.province?.slug === slug)
        .sort(
            (a, b) =>
                (b._count?.places ?? 0) -
                (a._count?.places ?? 0) ||
                a.nom.localeCompare(b.nom, "fr"),
        );

    const province = regionsDeLaProvince[0]?.province;

    if (!province) {
        notFound();
    }

    return {
        province,
        regions: regionsDeLaProvince,
        nombreLieux: regionsDeLaProvince.reduce(
            (total, region) =>
                total + (region._count?.places ?? 0),
            0,
        ),
    };
}

export async function generateMetadata({
    params,
}: PageProps): Promise<Metadata> {
    const { slug } = await params;

    const { province } = await chargerProvince(slug);

    return {
        title: province.nom,
        description: `Découvrez les régions et les lieux touristiques de ${province.nom}.`,
    };
}

export default async function ProvincePage({
    params,
}: PageProps) {
    const { slug } = await params;

    const { province, regions, nombreLieux } =
        await chargerProvince(slug);

    return (
        <main className="min-h-screen bg-slate-50">
            {/* EN-TÊTE */}
            <section className="border-b border-slate-200 bg-white">
                <div className="mx-auto w-[90%] py-12 lg:py-14">
                    <Link
                        href="/#provinces"
                        className="text-sm font-bold text-blue-600 transition hover:text-blue-800"
                    >
                        ← Toutes les provinces
                    </Link>

                    <p className="mt-8 text-xs font-bold uppercase tracking-[0.18em] text-blue-600">
                        Province
                    </p>

                    <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 lg:text-5xl">
                        {province.nom}
                    </h1>

                    {province.description && (
                        <p className="mt-5 max-w-3xl leading-8 text-slate-600">
                            {province.description}
                        </p>
                    )}

                    <div className="mt-7 flex flex-wrap gap-3">
                        <span className="rounded-full bg-blue-50 px-5 py-2.5 text-sm font-bold text-blue-700">
                            {regions.length}{" "}
                            {regions.length === 1
                                ? "région"
                                : "régions"}
                        </span>

                        <span className="rounded-full bg-blue-50 px-5 py-2.5 text-sm font-bold text-blue-700">
                            {nombreLieux}{" "}
                            {nombreLieux === 1
                                ? "lieu touristique"
                                : "lieux touristiques"}
                        </span>
                    </div>
                </div>
            </section>

            {/* RÉGIONS DE LA PROVINCE */}
            <section className="py-14 lg:py-20">
                <div className="mx-auto w-[90%]">
                    <div className="mb-9">
                        <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-600">
                            Régions
                        </p>

                        <h2 className="mt-3 text-2xl font-bold text-slate-950 lg:text-3xl">
                            Explorez {province.nom} par région
                        </h2>
                    </div>

                    <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                        {regions.map((region) => {
                            const nombre =
                                region._count?.places ?? 0;

                            return (
                                <Link
                                    key={region.id}
                                    href={`/regions/${region.slug}`}
                                    className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-7 shadow-sm transition duration-300 hover:-translate-y-1 hover:border-blue-200 hover:shadow-lg"
                                >
                                    <div className="absolute right-0 top-0 h-24 w-24 rounded-bl-full bg-blue-50 transition group-hover:bg-blue-100" />

                                    <div className="relative">
                                        <div className="flex items-start justify-between gap-6">
                                            <div>
                                                <h3 className="text-lg font-bold text-slate-950 transition group-hover:text-blue-700">
                                                    {region.nom}
                                                </h3>

                                                <p className="mt-2 text-sm font-semibold text-blue-600">
                                                    {nombre === 0
                                                        ? "Bientôt disponible"
                                                        : `${nombre} ${nombre === 1
                                                            ? "lieu disponible"
                                                            : "lieux disponibles"
                                                        }`}
                                                </p>
                                            </div>

                                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-blue-600 shadow-sm transition group-hover:translate-x-1 group-hover:bg-blue-600 group-hover:text-white">
                                                →
                                            </span>
                                        </div>

                                        {region.description && (
                                            <p className="mt-5 line-clamp-2 text-sm leading-6 text-slate-600">
                                                {region.description}
                                            </p>
                                        )}

                                        <p className="mt-6 text-sm font-bold text-blue-600">
                                            Explorer la région
                                        </p>
                                    </div>
                                </Link>
                            );
                        })}
                    </div>
                </div>
            </section>
        </main>
    );
}