"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import PlaceCard from "@/components/places/PlaceCard";
import type { Place } from "@/types/place";

export default function FavorisPage() {
    const [places, setPlaces] = useState<Place[]>([]);
    const [loading, setLoading] = useState(true);
    const [unauthorized, setUnauthorized] =
        useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        let active = true;

        async function load() {
            try {
                const response = await fetch(
                    "/api/favoris/lieux",
                    { cache: "no-store" },
                );

                if (!active) return;

                if (response.status === 401) {
                    setUnauthorized(true);
                    return;
                }

                if (!response.ok) {
                    throw new Error(
                        "Impossible de charger vos favoris.",
                    );
                }

                const data: { data: Place[] } =
                    await response.json();

                setPlaces(data.data);
            } catch (error) {
                if (active) {
                    setError(
                        error instanceof Error
                            ? error.message
                            : "Erreur.",
                    );
                }
            } finally {
                if (active) {
                    setLoading(false);
                }
            }
        }

        void load();

        const listener = () => {
            void load();
        };

        window.addEventListener(
            "favorites-changed",
            listener,
        );

        return () => {
            active = false;

            window.removeEventListener(
                "favorites-changed",
                listener,
            );
        };
    }, []);

    return (
        <main className="mx-auto min-h-[65vh] max-w-7xl px-6 py-12 lg:px-8">
            <h1 className="text-3xl font-bold text-slate-950">
                Mes favoris
            </h1>

            <p className="mt-2 text-slate-600">
                Retrouvez les lieux que vous souhaitez visiter.
            </p>

            {loading ? (
                <p className="mt-8">
                    Chargement des favoris...
                </p>
            ) : unauthorized ? (
                <div className="mt-8 rounded-2xl bg-blue-50 p-6">
                    <p>
                        Connectez-vous pour consulter vos favoris.
                    </p>

                    <Link
                        href="/connexion"
                        className="mt-3 inline-block font-bold text-blue-700"
                    >
                        Se connecter
                    </Link>
                </div>
            ) : error ? (
                <p
                    role="alert"
                    className="mt-8 text-red-600"
                >
                    {error}
                </p>
            ) : places.length === 0 ? (
                <div className="mt-8 rounded-2xl bg-slate-50 p-8">
                    <p>
                        Vous n&apos;avez pas encore de favoris.
                    </p>

                    <Link
                        href="/lieux"
                        className="mt-3 inline-block font-bold text-blue-700"
                    >
                        Explorer les lieux
                    </Link>
                </div>
            ) : (
                <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {places.map((place) => (
                        <PlaceCard
                            key={place.id}
                            place={place}
                        />
                    ))}
                </div>
            )}
        </main>
    );
}
