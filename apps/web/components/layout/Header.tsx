"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

interface HeaderUser {
    id: number;
    prenom: string;
    nom: string;
    email: string;
    displayName?: string | null;
}

export default function Header() {
    const [user, setUser] = useState<HeaderUser | null>(
        null,
    );
    const [loading, setLoading] = useState(true);
    const [menuOpen, setMenuOpen] = useState(false);

    useEffect(() => {
        let active = true;

        async function loadSession() {
            try {
                const response = await fetch("/api/session/me", {
                    cache: "no-store",
                });

                if (!response.ok) {
                    if (active) setUser(null);
                    return;
                }

                const result = await response.json();

                if (active) {
                    setUser(result.utilisateur ?? null);
                }
            } catch {
                if (active) setUser(null);
            } finally {
                if (active) setLoading(false);
            }
        }

        void loadSession();

        function onAuthChanged() {
            void loadSession();
        }

        window.addEventListener(
            "auth-changed",
            onAuthChanged,
        );

        return () => {
            active = false;
            window.removeEventListener(
                "auth-changed",
                onAuthChanged,
            );
        };
    }, []);

    const nomAffiche =
        user?.displayName ||
        user?.prenom ||
        "Mon compte";

    return (
        <header className="sticky top-0 z-50 border-b border-slate-200 bg-white/95 backdrop-blur">
            <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-6 lg:px-8">
                <Link
                    href="/"
                    className="shrink-0 text-xl font-bold tracking-tight text-blue-700"
                >
                    Découverte Québec
                </Link>

                <nav className="hidden items-center gap-8 md:flex">
                    <Link
                        href="/"
                        className="text-sm font-medium text-slate-700 transition hover:text-blue-700"
                    >
                        Accueil
                    </Link>

                    <Link
                        href="/lieux"
                        className="text-sm font-medium text-slate-700 transition hover:text-blue-700"
                    >
                        Explorer
                    </Link>

                    <Link
                        href="/favoris"
                        className="text-sm font-medium text-slate-700 transition hover:text-blue-700"
                    >
                        Favoris
                    </Link>

                    {user && (
                        <Link
                            href="/tableau-de-bord"
                            className="text-sm font-medium text-slate-700 transition hover:text-blue-700"
                        >
                            Tableau de bord
                        </Link>
                    )}
                </nav>

                <div className="hidden items-center gap-3 md:flex">
                    {loading ? (
                        <div className="h-10 w-28 animate-pulse rounded-full bg-slate-100" />
                    ) : user ? (
                        <Link
                            href="/profil"
                            className="rounded-full bg-blue-50 px-5 py-2.5 text-sm font-semibold text-blue-700 transition hover:bg-blue-100"
                        >
                            Bonjour, {nomAffiche}
                        </Link>
                    ) : (
                        <>
                            <Link
                                href="/inscription"
                                className="text-sm font-semibold text-blue-700 hover:underline"
                            >
                                S&apos;inscrire
                            </Link>

                            <Link
                                href="/connexion"
                                className="rounded-full bg-blue-700 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-800"
                            >
                                Se connecter
                            </Link>
                        </>
                    )}
                </div>

                <button
                    type="button"
                    aria-label="Ouvrir le menu"
                    aria-expanded={menuOpen}
                    onClick={() => setMenuOpen(!menuOpen)}
                    className="rounded-xl border border-slate-200 px-3 py-2 text-xl text-slate-700 md:hidden"
                >
                    ☰
                </button>
            </div>

            {menuOpen && (
                <nav className="border-t border-slate-200 bg-white px-6 py-5 md:hidden">
                    <div className="flex flex-col gap-4">
                        <Link
                            href="/"
                            onClick={() => setMenuOpen(false)}
                            className="text-sm font-semibold text-slate-700"
                        >
                            Accueil
                        </Link>

                        <Link
                            href="/lieux"
                            onClick={() => setMenuOpen(false)}
                            className="text-sm font-semibold text-slate-700"
                        >
                            Explorer
                        </Link>

                        <Link
                            href="/favoris"
                            onClick={() => setMenuOpen(false)}
                            className="text-sm font-semibold text-slate-700"
                        >
                            Favoris
                        </Link>

                        {user && (
                            <Link
                                href="/tableau-de-bord"
                                onClick={() => setMenuOpen(false)}
                                className="text-sm font-semibold text-slate-700"
                            >
                                Tableau de bord
                            </Link>
                        )}

                        <div className="border-t border-slate-100 pt-4">
                            {loading ? (
                                <p className="text-sm text-slate-400">
                                    Chargement...
                                </p>
                            ) : user ? (
                                <Link
                                    href="/profil"
                                    onClick={() => setMenuOpen(false)}
                                    className="font-bold text-blue-700"
                                >
                                    Mon profil — {nomAffiche}
                                </Link>
                            ) : (
                                <div className="flex flex-col gap-4">
                                    <Link
                                        href="/connexion"
                                        onClick={() => setMenuOpen(false)}
                                        className="font-bold text-blue-700"
                                    >
                                        Se connecter
                                    </Link>

                                    <Link
                                        href="/inscription"
                                        onClick={() => setMenuOpen(false)}
                                        className="font-bold text-blue-700"
                                    >
                                        Créer un compte
                                    </Link>
                                </div>
                            )}
                        </div>
                    </div>
                </nav>
            )}
        </header>
    );
}