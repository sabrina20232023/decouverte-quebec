import Link from "next/link";

import PlaceCard from "@/components/places/PlaceCard";
import { getPlaces } from "@/lib/places";
import { getRegions } from "@/lib/regions";

import type { Province } from "@/types/region";

interface ProvinceResume {
    province: Province;
    nombreRegions: number;
    nombreLieux: number;
}

export const dynamic = "force-dynamic";

export default async function Home() {
    const [placesResponse, regions] = await Promise.all([
        getPlaces({
            estVedette: true,
            limit: 6,
        }),
        getRegions(),
    ]);

    const places = placesResponse.data;

    // Regroupement des régions par province.
    const parProvince = new Map<string, ProvinceResume>();

    for (const region of regions) {
        if (!region.province) continue;

        const existante = parProvince.get(region.province.slug);

        if (existante) {
            existante.nombreRegions += 1;
            existante.nombreLieux += region._count?.places ?? 0;
        } else {
            parProvince.set(region.province.slug, {
                province: region.province,
                nombreRegions: 1,
                nombreLieux: region._count?.places ?? 0,
            });
        }
    }

    const provinces = [...parProvince.values()].sort(
        (a, b) =>
            b.nombreLieux - a.nombreLieux ||
            a.province.nom.localeCompare(b.province.nom, "fr"),
    );

    const nombreRegions = regions.length;

    const nombreLieux = provinces.reduce(
        (total, resume) => total + resume.nombreLieux,
        0,
    );

    return (
        <main className="flex-1 bg-white">
            {/* BANNIÈRE PRINCIPALE */}
            <section className="relative overflow-hidden bg-gradient-to-br from-blue-900 via-blue-700 to-sky-500 text-white">
                <div className="absolute -right-32 -top-32 h-96 w-96 rounded-full bg-white/10 blur-3xl" />
                <div className="absolute -bottom-40 left-1/3 h-96 w-96 rounded-full bg-sky-300/20 blur-3xl" />

                <div className="relative mx-auto w-[90%] py-24 lg:py-32">
                    <div className="max-w-4xl">
                        <span className="inline-flex rounded-full border border-white/20 bg-white/10 px-4 py-2 text-xs font-bold uppercase tracking-[0.18em] text-blue-50 backdrop-blur">
                            Explorez le Canada, province par province
                        </span>

                        <h1 className="mt-7 text-4xl font-bold tracking-tight sm:text-5xl lg:text-6xl">
                            Découvrez le Canada
                            <span className="block text-blue-100">
                                autrement.
                            </span>
                        </h1>

                        <p className="mt-6 max-w-2xl text-base leading-8 text-blue-50 sm:text-lg">
                            Des paysages spectaculaires, des villes
                            vibrantes et des expériences uniques.
                            Trouvez votre prochaine destination
                            avec Découverte Québec.
                        </p>

                        {/* RECHERCHE RAPIDE */}
                        <form
                            action="/lieux"
                            method="GET"
                            className="mt-9 flex max-w-2xl flex-col gap-3 rounded-2xl bg-white p-3 shadow-xl shadow-blue-950/20 sm:flex-row"
                        >
                            <label
                                htmlFor="recherche-accueil"
                                className="sr-only"
                            >
                                Rechercher une destination
                            </label>

                            <input
                                id="recherche-accueil"
                                type="search"
                                name="recherche"
                                placeholder="Quelle destination souhaitez-vous découvrir ?"
                                className="min-h-12 flex-1 rounded-xl px-4 text-sm text-slate-900 outline-none placeholder:text-slate-400"
                            />

                            <button
                                type="submit"
                                className="min-h-12 rounded-xl bg-blue-700 px-7 text-sm font-bold text-white transition hover:bg-blue-800"
                            >
                                Rechercher
                            </button>
                        </form>

                        <div className="mt-7 flex flex-wrap gap-4">
                            <Link
                                href="/lieux"
                                className="rounded-full bg-white px-7 py-3.5 text-sm font-bold text-blue-700 shadow-lg shadow-blue-950/10 transition hover:-translate-y-0.5 hover:bg-blue-50"
                            >
                                Explorer les lieux
                            </Link>

                            <Link
                                href="/#provinces"
                                className="rounded-full border border-white/30 bg-white/10 px-7 py-3.5 text-sm font-bold text-white backdrop-blur transition hover:bg-white/20"
                            >
                                Explorer par province
                            </Link>
                        </div>
                    </div>
                </div>
            </section>

            {/* INTRODUCTION */}
            <section className="border-b border-slate-100 bg-white py-12">
                <div className="mx-auto grid w-[90%] gap-6 text-center md:grid-cols-3">
                    <div>
                        <p className="text-3xl font-bold text-blue-700">
                            {provinces.length}
                        </p>

                        <p className="mt-2 text-sm font-medium text-slate-600">
                            Provinces à explorer
                        </p>
                    </div>

                    <div>
                        <p className="text-3xl font-bold text-blue-700">
                            {nombreRegions}
                        </p>

                        <p className="mt-2 text-sm font-medium text-slate-600">
                            Régions à découvrir
                        </p>
                    </div>

                    <div>
                        <p className="text-3xl font-bold text-blue-700">
                            {nombreLieux}
                        </p>

                        <p className="mt-2 text-sm font-medium text-slate-600">
                            Lieux touristiques
                        </p>
                    </div>
                </div>
            </section>

            {/* LIEUX VEDETTES */}
            <section className="py-20 lg:py-24">
                <div className="mx-auto w-[90%]">
                    <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
                        <div>
                            <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-600">
                                À découvrir
                            </p>

                            <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 lg:text-4xl">
                                Nos lieux vedettes
                            </h2>

                            <p className="mt-4 max-w-2xl leading-7 text-slate-600">
                                Découvrez une sélection de destinations
                                touristiques et trouvez votre prochaine
                                expérience au Canada.
                            </p>
                        </div>

                        <Link
                            href="/lieux"
                            className="text-sm font-bold text-blue-600 transition hover:text-blue-800"
                        >
                            Voir tous les lieux →
                        </Link>
                    </div>

                    {places.length > 0 ? (
                        <div className="mt-12 grid gap-7 md:grid-cols-2 xl:grid-cols-3">
                            {places.map((place) => (
                                <PlaceCard
                                    key={place.id}
                                    place={place}
                                />
                            ))}
                        </div>
                    ) : (
                        <div className="mt-12 rounded-3xl border border-slate-200 bg-slate-50 p-12 text-center">
                            <h3 className="text-lg font-bold text-slate-900">
                                Aucun lieu vedette pour le moment
                            </h3>

                            <p className="mt-2 text-sm text-slate-600">
                                Vous pouvez tout de même consulter
                                les lieux disponibles.
                            </p>

                            <Link
                                href="/lieux"
                                className="mt-5 inline-flex rounded-full bg-blue-600 px-6 py-3 text-sm font-bold text-white transition hover:bg-blue-700"
                            >
                                Explorer les lieux
                            </Link>
                        </div>
                    )}
                </div>
            </section>

            {/* PROVINCES */}
            <section
                id="provinces"
                className="scroll-mt-20 bg-slate-50 py-20 lg:py-24"
            >
                <div className="mx-auto w-[90%]">
                    <div className="text-center">
                        <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-600">
                            Provinces
                        </p>

                        <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 lg:text-4xl">
                            Explorez par province
                        </h2>

                        <p className="mx-auto mt-4 max-w-2xl leading-7 text-slate-600">
                            Choisissez une province, puis la région
                            qui vous inspire.
                        </p>
                    </div>

                    {provinces.length > 0 ? (
                        <div className="mt-12 grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                            {provinces.map(
                                ({
                                    province,
                                    nombreRegions: nbRegions,
                                    nombreLieux: nbLieux,
                                }) => (
                                    <Link
                                        key={province.id}
                                        href={`/provinces/${province.slug}`}
                                        className="group relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-7 shadow-sm transition duration-300 hover:-translate-y-1 hover:border-blue-200 hover:shadow-lg"
                                    >
                                        <div className="absolute right-0 top-0 h-24 w-24 rounded-bl-full bg-blue-50 transition group-hover:bg-blue-100" />

                                        <div className="relative">
                                            <div className="flex items-start justify-between gap-6">
                                                <div>
                                                    <h3 className="text-lg font-bold text-slate-950 transition group-hover:text-blue-700">
                                                        {province.nom}
                                                    </h3>

                                                    <p className="mt-2 text-sm font-semibold text-blue-600">
                                                        {nbLieux}{" "}
                                                        {nbLieux === 1
                                                            ? "lieu"
                                                            : "lieux"}
                                                        {" · "}
                                                        {nbRegions}{" "}
                                                        {nbRegions === 1
                                                            ? "région"
                                                            : "régions"}
                                                    </p>
                                                </div>

                                                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white text-blue-600 shadow-sm transition group-hover:translate-x-1 group-hover:bg-blue-600 group-hover:text-white">
                                                    →
                                                </span>
                                            </div>

                                            <p className="mt-6 text-sm font-bold text-blue-600">
                                                Explorer la province
                                            </p>
                                        </div>
                                    </Link>
                                ),
                            )}
                        </div>
                    ) : (
                        <div className="mt-12 rounded-3xl border border-slate-200 bg-white p-12 text-center">
                            <p className="text-slate-600">
                                Les provinces seront bientôt
                                disponibles.
                            </p>
                        </div>
                    )}

                    <div className="mt-10 text-center">
                        <Link
                            href="/regions"
                            className="inline-flex rounded-full border border-blue-200 bg-white px-7 py-3.5 text-sm font-bold text-blue-700 transition hover:bg-blue-50"
                        >
                            Voir toutes les régions →
                        </Link>
                    </div>
                </div>
            </section>

            {/* FONCTIONNALITÉS */}
            <section className="py-20 lg:py-24">
                <div className="mx-auto w-[90%]">
                    <div className="text-center">
                        <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-600">
                            Votre compagnon de voyage
                        </p>

                        <h2 className="mt-3 text-3xl font-bold tracking-tight text-slate-950 lg:text-4xl">
                            Préparez vos découvertes
                        </h2>

                        <p className="mx-auto mt-4 max-w-2xl leading-7 text-slate-600">
                            Retrouvez les informations essentielles
                            pour choisir et organiser vos visites.
                        </p>
                    </div>

                    <div className="mt-12 grid gap-6 md:grid-cols-3">
                        <div className="rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
                            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-3xl">
                                🔎
                            </div>

                            <h3 className="mt-6 text-xl font-bold text-slate-950">
                                Recherche personnalisée
                            </h3>

                            <p className="mt-3 text-sm leading-7 text-slate-600">
                                Filtrez les lieux par région, ville,
                                catégorie et activité.
                            </p>

                            <Link
                                href="/lieux"
                                className="mt-6 inline-flex text-sm font-bold text-blue-600 hover:text-blue-800"
                            >
                                Rechercher un lieu →
                            </Link>
                        </div>

                        <div className="rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
                            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-sky-50 text-3xl">
                                🌤️
                            </div>

                            <h3 className="mt-6 text-xl font-bold text-slate-950">
                                Météo des destinations
                            </h3>

                            <p className="mt-3 text-sm leading-7 text-slate-600">
                                Consultez la météo actuelle et les
                                prévisions directement sur les fiches
                                des lieux touristiques.
                            </p>

                            <Link
                                href="/lieux"
                                className="mt-6 inline-flex text-sm font-bold text-blue-600 hover:text-blue-800"
                            >
                                Consulter les destinations →
                            </Link>
                        </div>

                        <div className="rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
                            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-3xl">
                                ❤️
                            </div>

                            <h3 className="mt-6 text-xl font-bold text-slate-950">
                                Vos lieux favoris
                            </h3>

                            <p className="mt-3 text-sm leading-7 text-slate-600">
                                Enregistrez les endroits qui vous
                                intéressent et retrouvez-les facilement
                                dans votre espace personnel.
                            </p>

                            <Link
                                href="/favoris"
                                className="mt-6 inline-flex text-sm font-bold text-blue-600 hover:text-blue-800"
                            >
                                Voir mes favoris →
                            </Link>
                        </div>
                    </div>
                </div>
            </section>

            {/* APPEL À L'ACTION FINAL */}
            <section className="bg-white pb-20">
                <div className="mx-auto w-[90%]">
                    <div className="relative overflow-hidden rounded-[2rem] bg-slate-950 px-8 py-14 text-white md:px-14 lg:flex lg:items-center lg:justify-between lg:px-16">
                        <div className="absolute -right-20 -top-20 h-64 w-64 rounded-full bg-blue-600/30 blur-3xl" />

                        <div className="relative max-w-2xl">
                            <p className="text-xs font-bold uppercase tracking-[0.18em] text-blue-400">
                                Votre prochaine aventure
                            </p>

                            <h2 className="mt-3 text-3xl font-bold tracking-tight">
                                Prêt à découvrir le Canada ?
                            </h2>

                            <p className="mt-4 leading-7 text-slate-300">
                                Explorez les destinations, consultez
                                la météo et sauvegardez vos endroits
                                préférés.
                            </p>
                        </div>

                        <div className="relative mt-8 lg:mt-0">
                            <Link
                                href="/lieux"
                                className="inline-flex rounded-full bg-blue-600 px-7 py-3.5 text-sm font-bold text-white transition hover:bg-blue-500"
                            >
                                Commencer à explorer →
                            </Link>
                        </div>
                    </div>
                </div>
            </section>
        </main>
    );
}