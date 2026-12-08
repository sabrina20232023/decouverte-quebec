import Link from "next/link";
import { unstable_cache } from "next/cache";

import PlaceCard from "@/components/places/PlaceCard";
import { getPlaces } from "@/lib/places";
import { getRegions } from "@/lib/regions";

import type { Place } from "@/types/place";

type Tri = "nom" | "ville" | "createdAt";
type Ordre = "asc" | "desc";

interface LieuxPageProps {
    searchParams: Promise<{
        recherche?: string;
        province?: string;
        region?: string;
        categorie?: string;
        activite?: string;
        ville?: string;
        tri?: string;
        ordre?: string;
        page?: string;
    }>;
}

interface OptionFiltre {
    slug: string;
    nom: string;
}

const LIMITE_PAR_PAGE = 9;
const LIMITE_CATALOGUE = 50;

function lirePage(valeur?: string): number {
    const nombre = Number(valeur);

    return Number.isSafeInteger(nombre) && nombre > 0
        ? nombre
        : 1;
}

function lireTri(valeur?: string): Tri {
    if (
        valeur === "ville" ||
        valeur === "createdAt"
    ) {
        return valeur;
    }

    return "nom";
}

function lireOrdre(
    valeur: string | undefined,
    tri: Tri,
): Ordre {
    if (valeur === "asc" || valeur === "desc") {
        return valeur;
    }

    return tri === "createdAt" ? "desc" : "asc";
}

async function chargerCatalogue(): Promise<Place[]> {
    const premierePage = await getPlaces({
        page: 1,
        limit: LIMITE_CATALOGUE,
        tri: "nom",
        ordre: "asc",
    });

    const nombrePages =
        premierePage.pagination.totalPages;

    if (nombrePages <= 1) {
        return premierePage.data;
    }

    const autresPages = await Promise.all(
        Array.from(
            { length: nombrePages - 1 },
            (_, index) =>
                getPlaces({
                    page: index + 2,
                    limit: LIMITE_CATALOGUE,
                    tri: "nom",
                    ordre: "asc",
                }),
        ),
    );

    return [
        ...premierePage.data,
        ...autresPages.flatMap(
            (reponse) => reponse.data,
        ),
    ];
}

function extraireCategories(
    places: Place[],
): OptionFiltre[] {
    const categories = new Map<
        string,
        OptionFiltre
    >();

    for (const place of places) {
        const categorie = place.category;

        if (categorie?.slug && categorie?.nom) {
            categories.set(categorie.slug, {
                slug: categorie.slug,
                nom: categorie.nom,
            });
        }
    }

    return [...categories.values()].sort((a, b) =>
        a.nom.localeCompare(b.nom, "fr-CA"),
    );
}

function extraireActivites(
    places: Place[],
): OptionFiltre[] {
    const activites = new Map<
        string,
        OptionFiltre
    >();

    for (const place of places) {
        for (const relation of place.placeActivities ?? []) {
            const activite = relation.activity;

            if (activite?.slug && activite?.nom) {
                activites.set(activite.slug, {
                    slug: activite.slug,
                    nom: activite.nom,
                });
            }
        }
    }

    return [...activites.values()].sort((a, b) =>
        a.nom.localeCompare(b.nom, "fr-CA"),
    );
}

function extraireVilles(places: Place[]): string[] {
    return [
        ...new Set(
            places
                .map((place) => place.ville?.trim())
                .filter(
                    (ville): ville is string =>
                        Boolean(ville),
                ),
        ),
    ].sort((a, b) =>
        a.localeCompare(b, "fr-CA"),
    );
}

interface OptionsFiltres {
    categories: OptionFiltre[];
    activites: OptionFiltre[];
    villes: string[];
}

/**
 * Les listes de filtres (catégories, activités, villes) sont calculées à partir
 * du catalogue complet. Seul ce petit résultat est mis en cache (1 heure) :
 * le catalogue n'est donc plus rechargé en 13 requêtes à chaque affichage.
 */
const chargerOptionsFiltres = unstable_cache(
    async (): Promise<OptionsFiltres> => {
        const catalogue = await chargerCatalogue();

        return {
            categories: extraireCategories(catalogue),
            activites: extraireActivites(catalogue),
            villes: extraireVilles(catalogue),
        };
    },
    ["lieux-options-filtres"],
    { revalidate: 3600 },
);

export default async function LieuxPage({
    searchParams,
}: LieuxPageProps) {
    const params = await searchParams;

    const recherche = params.recherche?.trim() ?? "";
    const province = params.province?.trim() ?? "";
    const region = params.region?.trim() ?? "";
    const categorie = params.categorie?.trim() ?? "";
    const activite = params.activite?.trim() ?? "";
    const ville = params.ville?.trim() ?? "";

    const tri = lireTri(params.tri);
    const ordre = lireOrdre(params.ordre, tri);
    const page = lirePage(params.page);

    const [
        placesResponse,
        regions,
        optionsFiltres,
    ] = await Promise.all([
        getPlaces({
            recherche: recherche || undefined,
            province: province || undefined,
            region: region || undefined,
            categorie: categorie || undefined,
            activite: activite || undefined,
            ville: ville || undefined,
            tri,
            ordre,
            page,
            limit: LIMITE_PAR_PAGE,
        }),
        getRegions(),
        chargerOptionsFiltres(),
    ]);

    const places = placesResponse.data;
    const pagination = placesResponse.pagination;

    const { categories, activites, villes } = optionsFiltres;

    const provinces = [
        ...new Map(
            regions.flatMap((item) => {
                const provinceRegion = item.province;

                if (!provinceRegion) {
                    return [];
                }

                return [
                    [
                        provinceRegion.slug,
                        {
                            slug: provinceRegion.slug,
                            nom: provinceRegion.nom,
                        },
                    ] as const,
                ];
            }),
        ).values(),
    ].sort((a, b) =>
        a.nom.localeCompare(b.nom, "fr-CA"),
    );

    const filtresActifs = Boolean(
        recherche ||
        province ||
        region ||
        categorie ||
        activite ||
        ville ||
        tri !== "nom" ||
        ordre !== "asc",
    );

    function construireUrlPage(
        numeroPage: number,
    ): string {
        const query = new URLSearchParams();

        if (recherche) {
            query.set("recherche", recherche);
        }

        if (province) {
            query.set("province", province);
        }

        if (region) {
            query.set("region", region);
        }

        if (categorie) {
            query.set("categorie", categorie);
        }

        if (activite) {
            query.set("activite", activite);
        }

        if (ville) {
            query.set("ville", ville);
        }

        query.set("tri", tri);
        query.set("ordre", ordre);
        query.set("page", String(numeroPage));

        return `/lieux?${query.toString()}`;
    }

    return (
        <main className="min-h-screen flex-1 bg-slate-50">
            {/* EN-TÊTE */}
            <section className="border-b border-slate-200 bg-white">
                <div className="mx-auto w-[90%] py-14 lg:py-16">
                    <div className="max-w-3xl">
                        <Link
                            href="/"
                            className="text-sm font-semibold text-blue-600 transition hover:text-blue-800"
                        >
                            ← Accueil
                        </Link>

                        <p className="mt-8 text-xs font-bold uppercase tracking-[0.18em] text-blue-600">
                            Explorer
                        </p>

                        <h1 className="mt-3 text-4xl font-bold tracking-tight text-slate-950 lg:text-5xl">
                            Découvrez les lieux du Canada
                        </h1>

                        <p className="mt-5 max-w-2xl text-base leading-7 text-slate-600">
                            Explorez les destinations touristiques,
                            choisissez une région et trouvez des
                            activités adaptées à vos envies.
                        </p>
                    </div>
                </div>
            </section>

            {/* FILTRES ET RÉSULTATS */}
            <section className="py-10 lg:py-14">
                <div className="mx-auto w-[90%]">
                    <form
                        action="/lieux"
                        method="GET"
                        className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm lg:p-7"
                    >
                        <div className="mb-6">
                            <h2 className="text-xl font-bold text-slate-950">
                                Trouver un lieu
                            </h2>

                            <p className="mt-1 text-sm text-slate-500">
                                Combinez plusieurs filtres pour
                                affiner votre recherche.
                            </p>
                        </div>

                        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                            {/* RECHERCHE */}
                            <div className="md:col-span-2 xl:col-span-3">
                                <label
                                    htmlFor="recherche"
                                    className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500"
                                >
                                    Recherche
                                </label>

                                <input
                                    id="recherche"
                                    name="recherche"
                                    type="search"
                                    defaultValue={recherche}
                                    placeholder="Rechercher un lieu touristique..."
                                    className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-100"
                                />
                            </div>

                            {/* PROVINCE */}
                            <div>
                                <label
                                    htmlFor="province"
                                    className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500"
                                >
                                    Province
                                </label>

                                <select
                                    id="province"
                                    name="province"
                                    defaultValue={province}
                                    className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-700 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
                                >
                                    <option value="">
                                        Toutes les provinces
                                    </option>

                                    {provinces.map((item) => (
                                        <option
                                            key={item.slug}
                                            value={item.slug}
                                        >
                                            {item.nom}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {/* RÉGION */}
                            <div>
                                <label
                                    htmlFor="region"
                                    className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500"
                                >
                                    Région
                                </label>

                                <select
                                    id="region"
                                    name="region"
                                    defaultValue={region}
                                    className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-700 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
                                >
                                    <option value="">
                                        Toutes les régions
                                    </option>

                                    {regions.map((item) => (
                                        <option
                                            key={item.id}
                                            value={item.slug}
                                        >
                                            {item.nom}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {/* VILLE */}
                            <div>
                                <label
                                    htmlFor="ville"
                                    className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500"
                                >
                                    Ville
                                </label>

                                <select
                                    id="ville"
                                    name="ville"
                                    defaultValue={ville}
                                    className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-700 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
                                >
                                    <option value="">
                                        Toutes les villes
                                    </option>

                                    {villes.map((nomVille) => (
                                        <option
                                            key={nomVille}
                                            value={nomVille}
                                        >
                                            {nomVille}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {/* CATÉGORIE */}
                            <div>
                                <label
                                    htmlFor="categorie"
                                    className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500"
                                >
                                    Catégorie
                                </label>

                                <select
                                    id="categorie"
                                    name="categorie"
                                    defaultValue={categorie}
                                    className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-700 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
                                >
                                    <option value="">
                                        Toutes les catégories
                                    </option>

                                    {categories.map((item) => (
                                        <option
                                            key={item.slug}
                                            value={item.slug}
                                        >
                                            {item.nom}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {/* ACTIVITÉ */}
                            <div>
                                <label
                                    htmlFor="activite"
                                    className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500"
                                >
                                    Activité
                                </label>

                                <select
                                    id="activite"
                                    name="activite"
                                    defaultValue={activite}
                                    className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-700 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
                                >
                                    <option value="">
                                        Toutes les activités
                                    </option>

                                    {activites.map((item) => (
                                        <option
                                            key={item.slug}
                                            value={item.slug}
                                        >
                                            {item.nom}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {/* TRI */}
                            <div>
                                <label
                                    htmlFor="tri"
                                    className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500"
                                >
                                    Trier par
                                </label>

                                <select
                                    id="tri"
                                    name="tri"
                                    defaultValue={tri}
                                    className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-700 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
                                >
                                    <option value="nom">
                                        Nom
                                    </option>

                                    <option value="ville">
                                        Ville
                                    </option>

                                    <option value="createdAt">
                                        Date d&apos;ajout
                                    </option>
                                </select>
                            </div>

                            {/* ORDRE */}
                            <div>
                                <label
                                    htmlFor="ordre"
                                    className="mb-2 block text-xs font-bold uppercase tracking-wider text-slate-500"
                                >
                                    Ordre
                                </label>

                                <select
                                    id="ordre"
                                    name="ordre"
                                    defaultValue={ordre}
                                    className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-4 text-sm text-slate-700 outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
                                >
                                    <option value="asc">
                                        Croissant
                                    </option>

                                    <option value="desc">
                                        Décroissant
                                    </option>
                                </select>
                            </div>
                        </div>

                        {/* ACTIONS */}
                        <div className="mt-7 flex flex-wrap items-center gap-4 border-t border-slate-100 pt-6">
                            <button
                                type="submit"
                                className="min-h-12 rounded-xl bg-blue-600 px-8 text-sm font-bold text-white shadow-sm transition hover:bg-blue-700"
                            >
                                Rechercher
                            </button>

                            {filtresActifs && (
                                <Link
                                    href="/lieux"
                                    className="text-sm font-semibold text-slate-500 transition hover:text-blue-600"
                                >
                                    Réinitialiser les filtres
                                </Link>
                            )}
                        </div>
                    </form>

                    {/* NOMBRE DE RÉSULTATS */}
                    <div className="mt-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <h2 className="text-2xl font-bold text-slate-950">
                                Lieux à découvrir
                            </h2>

                            <p className="mt-1 text-sm text-slate-500">
                                {pagination.total}{" "}
                                {pagination.total === 1
                                    ? "lieu trouvé"
                                    : "lieux trouvés"}
                            </p>
                        </div>

                        {pagination.totalPages > 1 && (
                            <p className="text-sm font-medium text-slate-500">
                                Page {pagination.page} sur{" "}
                                {pagination.totalPages}
                            </p>
                        )}
                    </div>

                    {/* CARTES */}
                    {places.length > 0 ? (
                        <div className="mt-8 grid gap-7 md:grid-cols-2 xl:grid-cols-3">
                            {places.map((place) => (
                                <PlaceCard
                                    key={place.id}
                                    place={place}
                                />
                            ))}
                        </div>
                    ) : (
                        <div className="mt-8 rounded-3xl border border-slate-200 bg-white px-6 py-20 text-center">
                            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-blue-50 text-2xl text-blue-600">
                                ⌕
                            </div>

                            <h3 className="mt-5 text-xl font-bold text-slate-950">
                                Aucun lieu trouvé
                            </h3>

                            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">
                                Aucun lieu ne correspond à ces
                                critères. Essayez une autre catégorie,
                                activité ou région.
                            </p>

                            <Link
                                href="/lieux"
                                className="mt-6 inline-flex rounded-full bg-blue-600 px-6 py-3 text-sm font-bold text-white transition hover:bg-blue-700"
                            >
                                Voir tous les lieux
                            </Link>
                        </div>
                    )}

                    {/* PAGINATION */}
                    {pagination.totalPages > 1 && (
                        <nav
                            aria-label="Pagination des lieux"
                            className="mt-12 flex flex-wrap items-center justify-center gap-3"
                        >
                            {pagination.hasPreviousPage ? (
                                <Link
                                    href={construireUrlPage(
                                        pagination.page - 1,
                                    )}
                                    className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 shadow-sm transition hover:border-blue-200 hover:text-blue-600"
                                >
                                    ← Précédent
                                </Link>
                            ) : (
                                <span className="cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100 px-5 py-3 text-sm font-bold text-slate-400">
                                    ← Précédent
                                </span>
                            )}

                            <span
                                aria-current="page"
                                className="rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white"
                            >
                                {pagination.page}
                            </span>

                            {pagination.hasNextPage ? (
                                <Link
                                    href={construireUrlPage(
                                        pagination.page + 1,
                                    )}
                                    className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 shadow-sm transition hover:border-blue-200 hover:text-blue-600"
                                >
                                    Suivant →
                                </Link>
                            ) : (
                                <span className="cursor-not-allowed rounded-xl border border-slate-200 bg-slate-100 px-5 py-3 text-sm font-bold text-slate-400">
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