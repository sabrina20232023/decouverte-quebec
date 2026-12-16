"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";

import { getWeatherForecast } from "@/lib/weather";
import {
    chargerLieuxConsultes,
    chargerPreferences,
    enregistrerPreferences,
    viderLieuxConsultes,
    type LieuConsulte,
    type Preferences,
} from "@/lib/viewed-places";
import type { Place } from "@/types/place";
import type { DailyWeatherForecast } from "@/types/weather";

const PROVINCES = [
    ["QC", "Québec"],
    ["ON", "Ontario"],
    ["BC", "Colombie-Britannique"],
    ["AB", "Alberta"],
    ["MB", "Manitoba"],
    ["SK", "Saskatchewan"],
    ["NS", "Nouvelle-Écosse"],
    ["NB", "Nouveau-Brunswick"],
    ["NL", "Terre-Neuve-et-Labrador"],
    ["PE", "Île-du-Prince-Édouard"],
    ["YT", "Yukon"],
    ["NT", "Territoires du Nord-Ouest"],
    ["NU", "Nunavut"],
] as const;

const MAX_METEO = 6;

function formaterDate(date: string): string {
    const [a, m, j] = date.split("-").map(Number);
    return new Intl.DateTimeFormat("fr-CA", {
        weekday: "long",
        day: "numeric",
        month: "long",
    }).format(new Date(a, m - 1, j));
}

function aujourdhui(): string {
    const d = new Date();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const j = String(d.getDate()).padStart(2, "0");
    return `${d.getFullYear()}-${m}-${j}`;
}

type Meteo = DailyWeatherForecast | "indisponible" | "hors-plage";

export default function TableauDeBordPage() {
    const [favoris, setFavoris] = useState<Place[]>([]);
    const [chargement, setChargement] = useState(true);
    const [nonConnecte, setNonConnecte] = useState(false);
    const [erreur, setErreur] = useState("");

    const [consultes, setConsultes] = useState<LieuConsulte[]>([]);
    const [consultesChargees, setConsultesChargees] = useState(false);
    const [preferences, setPrefs] = useState<Preferences>({
        province: "",
        dateVisite: "",
    });
    const [message, setMessage] = useState("");
    const [meteo, setMeteo] = useState<Record<number, Meteo>>({});

    // Consultations et preferences : compte (serveur) si connecte,
    // sinon navigateur.
    useEffect(() => {
        let actif = true;

        void chargerLieuxConsultes().then((liste) => {
            if (!actif) return;
            setConsultes(liste);
            setConsultesChargees(true);
        });

        void chargerPreferences().then((prefs) => {
            if (actif) setPrefs(prefs);
        });

        return () => {
            actif = false;
        };
    }, []);

    // Favoris (serveur)
    useEffect(() => {
        let actif = true;

        async function charger() {
            try {
                const reponse = await fetch("/api/favoris/lieux", {
                    cache: "no-store",
                });

                if (!actif) return;

                if (reponse.status === 401) {
                    setNonConnecte(true);
                    return;
                }

                if (!reponse.ok) {
                    throw new Error("Impossible de charger vos favoris.");
                }

                const donnees: { data: Place[] } = await reponse.json();
                setFavoris(donnees.data);
            } catch (e) {
                if (actif) {
                    setErreur(e instanceof Error ? e.message : "Erreur.");
                }
            } finally {
                if (actif) setChargement(false);
            }
        }

        void charger();
        const ecouteur = () => void charger();
        window.addEventListener("favorites-changed", ecouteur);

        return () => {
            actif = false;
            window.removeEventListener("favorites-changed", ecouteur);
        };
    }, []);

    // Previsions pour la date de visite choisie (ou le premier jour disponible)
    useEffect(() => {
        let actif = true;
        const lieux = favoris.slice(0, MAX_METEO);

        async function chargerMeteo() {
            const resultats = await Promise.all(
                lieux.map(async (lieu): Promise<[number, Meteo]> => {
                    try {
                        const previsions = await getWeatherForecast({
                            latitude: lieu.latitude,
                            longitude: lieu.longitude,
                        });

                        if (preferences.dateVisite) {
                            const jour = previsions.find(
                                (p) => p.date === preferences.dateVisite,
                            );
                            return [lieu.id, jour ?? "hors-plage"];
                        }

                        return [lieu.id, previsions[0] ?? "indisponible"];
                    } catch {
                        return [lieu.id, "indisponible"];
                    }
                }),
            );

            if (actif) {
                setMeteo(Object.fromEntries(resultats));
            }
        }

        if (lieux.length > 0) {
            void chargerMeteo();
        }

        return () => {
            actif = false;
        };
    }, [favoris, preferences.dateVisite]);

    async function enregistrer(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();

        const resultat = await enregistrerPreferences(preferences);

        if (resultat.serveur) {
            setMessage(
                "Vos préférences ont été enregistrées sur votre compte.",
            );
        } else if (resultat.erreur) {
            setMessage(
                `Préférences enregistrées sur cet appareil seulement : ${resultat.erreur}`,
            );
        } else {
            setMessage(
                "Préférences enregistrées sur cet appareil. Connectez-vous pour les conserver sur votre compte.",
            );
        }
    }

    async function vider() {
        await viderLieuxConsultes();
        setConsultes([]);
    }

    const favorisAffiches = preferences.province
        ? [...favoris].sort(
            (a, b) =>
                Number(
                    b.region?.province?.code === preferences.province,
                ) -
                Number(
                    a.region?.province?.code === preferences.province,
                ),
        )
        : favoris;

    return (
        <main className="mx-auto min-h-[65vh] max-w-7xl px-6 py-12 lg:px-8">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-600">
                Espace personnel
            </p>
            <h1 className="mt-3 text-3xl font-bold text-slate-950">
                Tableau de bord
            </h1>
            <p className="mt-2 text-slate-600">
                Vos favoris, vos dernières consultations et les prévisions
                pour planifier votre visite.
            </p>

            {/* PREFERENCES */}
            <section className="mt-8 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
                <h2 className="text-xl font-bold text-slate-950">
                    Mes préférences
                </h2>

                <form
                    onSubmit={(event) => void enregistrer(event)}
                    className="mt-4 flex flex-wrap items-end gap-4"
                >
                    <div>
                        <label
                            htmlFor="pref-province"
                            className="text-sm font-semibold text-slate-700"
                        >
                            Province préférée
                        </label>
                        <select
                            id="pref-province"
                            value={preferences.province}
                            onChange={(e) =>
                                setPrefs({
                                    ...preferences,
                                    province: e.target.value,
                                })
                            }
                            className="mt-2 block rounded-xl border border-slate-300 px-4 py-3 text-slate-950"
                        >
                            <option value="">Aucune</option>
                            {PROVINCES.map(([code, nom]) => (
                                <option key={code} value={code}>
                                    {nom}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label
                            htmlFor="pref-date"
                            className="text-sm font-semibold text-slate-700"
                        >
                            Date de visite prévue
                        </label>
                        <input
                            id="pref-date"
                            type="date"
                            min={aujourdhui()}
                            value={preferences.dateVisite}
                            onChange={(e) =>
                                setPrefs({
                                    ...preferences,
                                    dateVisite: e.target.value,
                                })
                            }
                            className="mt-2 block rounded-xl border border-slate-300 px-4 py-3 text-slate-950"
                        />
                    </div>

                    <button
                        type="submit"
                        className="rounded-xl bg-blue-700 px-6 py-3 font-bold text-white transition hover:bg-blue-800"
                    >
                        Enregistrer
                    </button>
                </form>

                {message && (
                    <p
                        role="status"
                        className="mt-3 text-sm text-emerald-700"
                    >
                        {message}
                    </p>
                )}
            </section>

            {/* FAVORIS + METEO + PLANIFICATION */}
            <section className="mt-10">
                <div className="flex items-center justify-between gap-4">
                    <h2 className="text-xl font-bold text-slate-950">
                        Mes destinations favorites
                    </h2>
                    <Link
                        href="/favoris"
                        className="text-sm font-bold text-blue-700"
                    >
                        Voir tous les favoris
                    </Link>
                </div>

                {chargement ? (
                    <p className="mt-4">Chargement des favoris...</p>
                ) : nonConnecte ? (
                    <div className="mt-4 rounded-2xl bg-blue-50 p-6">
                        <p>Connectez-vous pour voir vos favoris.</p>
                        <Link
                            href="/connexion"
                            className="mt-3 inline-block font-bold text-blue-700"
                        >
                            Se connecter
                        </Link>
                    </div>
                ) : erreur ? (
                    <p role="alert" className="mt-4 text-red-600">
                        {erreur}
                    </p>
                ) : favorisAffiches.length === 0 ? (
                    <div className="mt-4 rounded-2xl bg-slate-50 p-6">
                        <p>Vous n&apos;avez pas encore de favoris.</p>
                        <Link
                            href="/lieux"
                            className="mt-3 inline-block font-bold text-blue-700"
                        >
                            Explorer les lieux
                        </Link>
                    </div>
                ) : (
                    <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                        {favorisAffiches.map((lieu) => {
                            const m = meteo[lieu.id];
                            const prevision =
                                m && typeof m === "object" ? m : null;

                            return (
                                <article
                                    key={lieu.id}
                                    className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                                >
                                    <h3 className="font-bold text-slate-950">
                                        <Link
                                            href={`/lieux/${lieu.slug}`}
                                            className="hover:text-blue-700"
                                        >
                                            {lieu.nom}
                                        </Link>
                                    </h3>
                                    <p className="text-sm text-slate-500">
                                        {lieu.ville}
                                        {lieu.region?.province?.nom
                                            ? `, ${lieu.region.province.nom}`
                                            : ""}
                                    </p>

                                    <div className="mt-3 rounded-xl bg-blue-50 p-3 text-sm">
                                        {prevision ? (
                                            <>
                                                <p className="font-semibold text-slate-800">
                                                    {formaterDate(prevision.date)}
                                                </p>
                                                <p className="text-slate-700">
                                                    {Math.round(
                                                        prevision.temperature.maximum,
                                                    )}
                                                    ° /{" "}
                                                    {Math.round(
                                                        prevision.temperature.minimum,
                                                    )}
                                                    ° · {prevision.description}
                                                </p>
                                                <p className="text-slate-500">
                                                    Précipitations :{" "}
                                                    {Math.round(
                                                        prevision.probabilitePrecipitation,
                                                    )}{" "}
                                                    %
                                                </p>
                                            </>
                                        ) : m === "hors-plage" ? (
                                            <p className="text-slate-600">
                                                Pas de prévision pour cette
                                                date (les prévisions couvrent
                                                les 5 prochains jours).
                                            </p>
                                        ) : m === "indisponible" ? (
                                            <p className="text-slate-600">
                                                Météo indisponible.
                                            </p>
                                        ) : (
                                            <p className="text-slate-600">
                                                Chargement de la météo...
                                            </p>
                                        )}
                                    </div>

                                    <ul className="mt-3 space-y-1 text-sm text-slate-600">
                                        <li>
                                            Prix :{" "}
                                            {lieu.estGratuit
                                                ? "Gratuit"
                                                : (lieu.prix ?? "Non précisé")}
                                        </li>
                                        <li>
                                            Horaire :{" "}
                                            {lieu.horaire ?? "Non précisé"}
                                        </li>
                                        <li>
                                            Durée de visite :{" "}
                                            {lieu.tempsVisite ?? "Non précisée"}
                                        </li>
                                        {lieu.stationnement && (
                                            <li>
                                                Stationnement :{" "}
                                                {lieu.stationnement}
                                            </li>
                                        )}
                                    </ul>
                                </article>
                            );
                        })}
                    </div>
                )}

                {favoris.length > MAX_METEO && (
                    <p className="mt-3 text-sm text-slate-500">
                        La météo est affichée pour les {MAX_METEO} premiers
                        favoris.
                    </p>
                )}
            </section>

            {/* RECEMMENT CONSULTES */}
            <section className="mt-10">
                <div className="flex items-center justify-between gap-4">
                    <h2 className="text-xl font-bold text-slate-950">
                        Récemment consultés
                    </h2>
                    {consultes.length > 0 && (
                        <button
                            type="button"
                            onClick={() => void vider()}
                            className="text-sm font-bold text-slate-500 hover:text-red-700"
                        >
                            Effacer l&apos;historique
                        </button>
                    )}
                </div>

                {!consultesChargees ? (
                    <p className="mt-4 text-slate-600">
                        Chargement de l&apos;historique...
                    </p>
                ) : consultes.length === 0 ? (
                    <p className="mt-4 text-slate-600">
                        Aucun lieu consulté pour le moment.
                    </p>
                ) : (
                    <ul className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                        {consultes.map((lieu) => (
                            <li
                                key={lieu.id}
                                className="rounded-2xl border border-slate-200 bg-white p-4"
                            >
                                <Link
                                    href={`/lieux/${lieu.slug}`}
                                    className="font-bold text-slate-950 hover:text-blue-700"
                                >
                                    {lieu.nom}
                                </Link>
                                <p className="text-sm text-slate-500">
                                    {lieu.ville}
                                    {lieu.province ? `, ${lieu.province}` : ""}
                                    {lieu.categorie
                                        ? ` · ${lieu.categorie}`
                                        : ""}
                                </p>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </main>
    );
}