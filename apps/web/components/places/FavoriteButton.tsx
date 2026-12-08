
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
    placeId: number;
    compact?: boolean;
    onChanged?: () => void;
}

export default function FavoriteButton({
    placeId,
    compact = false,
    onChanged,
}: Props) {
    const router = useRouter();

    const [favorite, setFavorite] = useState(false);
    const [authenticated, setAuthenticated] =
        useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        let mounted = true;

        async function check() {
            try {
                const response = await fetch(
                    `/api/favoris?placeId=${placeId}`,
                    { cache: "no-store" },
                );

                if (!mounted) return;

                if (response.status === 401) {
                    setAuthenticated(false);
                    setFavorite(false);
                    return;
                }

                if (!response.ok) {
                    throw new Error(
                        "Impossible de vérifier les favoris.",
                    );
                }

                const data: unknown =
                    await response.json();

                setAuthenticated(true);

                if (typeof data === "boolean") {
                    setFavorite(data);
                } else if (
                    data &&
                    typeof data === "object"
                ) {
                    const value = data as Record<
                        string,
                        unknown
                    >;

                    setFavorite(
                        value.exists === true ||
                        value.estFavori === true ||
                        value.isFavorite === true,
                    );
                }
            } catch {
                if (mounted) {
                    setError("Favoris indisponibles.");
                }
            }
        }

        void check();

        const listener = () => {
            void check();
        };

        window.addEventListener(
            "auth-changed",
            listener,
        );

        return () => {
            mounted = false;

            window.removeEventListener(
                "auth-changed",
                listener,
            );
        };
    }, [placeId]);

    async function toggle() {
        if (!authenticated) {
            router.push("/connexion");
            return;
        }

        setBusy(true);
        setError("");

        try {
            const response = await fetch(
                favorite
                    ? `/api/favoris?placeId=${placeId}`
                    : "/api/favoris",
                {
                    method: favorite
                        ? "DELETE"
                        : "POST",
                    ...(favorite
                        ? {}
                        : {
                            headers: {
                                "Content-Type":
                                    "application/json",
                            },
                            body: JSON.stringify({
                                placeId,
                            }),
                        }),
                },
            );

            if (response.status === 401) {
                router.push("/connexion");
                return;
            }

            if (!response.ok) {
                throw new Error(
                    "Modification des favoris impossible.",
                );
            }

            setFavorite(!favorite);

            window.dispatchEvent(
                new Event("favorites-changed"),
            );

            onChanged?.();
        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Erreur.",
            );
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className={compact ? "" : "w-full"}>
            <button
                type="button"
                disabled={busy}
                onClick={toggle}
                aria-label={
                    favorite
                        ? "Retirer des favoris"
                        : "Ajouter aux favoris"
                }
                aria-pressed={favorite}
                className={
                    compact
                        ? "flex h-10 w-10 items-center justify-center rounded-full bg-white text-xl text-rose-600 shadow-md transition hover:scale-105 disabled:opacity-50"
                        : "min-h-14 w-full rounded-2xl border border-blue-200 bg-blue-50 px-5 text-sm font-bold text-blue-700 transition hover:bg-blue-100 disabled:opacity-50"
                }
            >
                {busy
                    ? "..."
                    : compact
                        ? favorite
                            ? "♥"
                            : "♡"
                        : favorite
                            ? "♥ Retirer des favoris"
                            : "♡ Ajouter aux favoris"}
            </button>

            {error && (
                <p
                    role="alert"
                    className="mt-1 text-xs text-red-600"
                >
                    {error}
                </p>
            )}
        </div>
    );
}
