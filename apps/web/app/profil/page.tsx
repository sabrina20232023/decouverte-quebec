
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

interface User {
    id: number;
    email: string;
    prenom: string;
    nom: string;
    displayName?: string | null;
    avatarUrl?: string | null;
    role?: string;
}

export default function ProfilPage() {
    const router = useRouter();

    const [user, setUser] = useState<User | null>(null);
    const [prenom, setPrenom] = useState("");
    const [nom, setNom] = useState("");
    const [displayName, setDisplayName] = useState("");

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [loggingOut, setLoggingOut] = useState(false);
    const [error, setError] = useState("");
    const [success, setSuccess] = useState("");

    useEffect(() => {
        let active = true;

        async function loadProfile() {
            try {
                const response = await fetch("/api/session/me", {
                    cache: "no-store",
                });

                if (response.status === 401) {
                    router.replace("/connexion");
                    return;
                }

                if (!response.ok) {
                    throw new Error("Impossible de charger le profil.");
                }

                const result = await response.json();
                const utilisateur: User = result.utilisateur;

                if (active) {
                    setUser(utilisateur);
                    setPrenom(utilisateur.prenom ?? "");
                    setNom(utilisateur.nom ?? "");
                    setDisplayName(utilisateur.displayName ?? "");
                }
            } catch (error) {
                if (active) {
                    setError(
                        error instanceof Error
                            ? error.message
                            : "Une erreur est survenue.",
                    );
                }
            } finally {
                if (active) {
                    setLoading(false);
                }
            }
        }

        void loadProfile();

        return () => {
            active = false;
        };
    }, [router]);

    async function saveProfile(
        event: FormEvent<HTMLFormElement>,
    ) {
        event.preventDefault();
        setSaving(true);
        setError("");
        setSuccess("");

        try {
            const response = await fetch("/api/session/me", {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    prenom: prenom.trim(),
                    nom: nom.trim(),
                    displayName: displayName.trim() || null,
                }),
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.message ?? "Modification impossible.",
                );
            }

            setUser(result.utilisateur);
            setSuccess("Votre profil a été mis à jour.");
            window.dispatchEvent(new Event("auth-changed"));
            router.refresh();
        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Une erreur est survenue.",
            );
        } finally {
            setSaving(false);
        }
    }

    async function logout() {
        setLoggingOut(true);

        try {
            await fetch("/api/session/logout", {
                method: "POST",
            });

            window.dispatchEvent(new Event("auth-changed"));
            router.replace("/");
            router.refresh();
        } catch {
            setError("Impossible de terminer la déconnexion.");
            setLoggingOut(false);
        }
    }

    if (loading) {
        return (
            <div
                role="status"
                className="mx-auto max-w-3xl px-6 py-20 text-slate-500"
            >
                Chargement de votre profil...
            </div>
        );
    }

    if (!user) {
        return (
            <div className="mx-auto max-w-3xl px-6 py-20">
                <p className="text-slate-600">
                    {error || "Vous devez vous connecter."}
                </p>

                <Link
                    href="/connexion"
                    className="mt-4 inline-block font-bold text-blue-700"
                >
                    Se connecter
                </Link>
            </div>
        );
    }

    return (
        <div className="min-h-[75vh] bg-slate-50 px-4 py-12 sm:py-16">
            <div className="mx-auto max-w-3xl">
                <div className="mb-8">
                    <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-600">
                        Espace personnel
                    </p>

                    <h1 className="mt-3 text-3xl font-bold text-slate-950">
                        Mon profil
                    </h1>

                    <p className="mt-2 text-slate-600">
                        Bienvenue, {user.prenom} !
                    </p>
                </div>

                <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
                    <h2 className="text-xl font-bold text-slate-950">
                        Informations personnelles
                    </h2>

                    <form
                        onSubmit={saveProfile}
                        className="mt-7 space-y-5"
                    >
                        <div className="grid gap-4 sm:grid-cols-2">
                            <div>
                                <label
                                    htmlFor="prenom"
                                    className="text-sm font-semibold text-slate-700"
                                >
                                    Prénom
                                </label>

                                <input
                                    id="prenom"
                                    required
                                    value={prenom}
                                    onChange={(event) =>
                                        setPrenom(event.target.value)
                                    }
                                    className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-slate-950"
                                />
                            </div>

                            <div>
                                <label
                                    htmlFor="nom"
                                    className="text-sm font-semibold text-slate-700"
                                >
                                    Nom
                                </label>

                                <input
                                    id="nom"
                                    required
                                    value={nom}
                                    onChange={(event) =>
                                        setNom(event.target.value)
                                    }
                                    className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-slate-950"
                                />
                            </div>
                        </div>

                        <div>
                            <label
                                htmlFor="displayName"
                                className="text-sm font-semibold text-slate-700"
                            >
                                Nom d&apos;affichage
                            </label>

                            <input
                                id="displayName"
                                value={displayName}
                                onChange={(event) =>
                                    setDisplayName(event.target.value)
                                }
                                className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-slate-950"
                                placeholder="Nom affiché sur votre compte"
                            />
                        </div>

                        <div>
                            <label
                                htmlFor="email"
                                className="text-sm font-semibold text-slate-700"
                            >
                                Adresse courriel
                            </label>

                            <input
                                id="email"
                                type="email"
                                value={user.email}
                                disabled
                                className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-100 px-4 py-3 text-slate-500"
                            />
                        </div>

                        {error && (
                            <p
                                role="alert"
                                className="rounded-xl bg-red-50 p-3 text-sm text-red-700"
                            >
                                {error}
                            </p>
                        )}

                        {success && (
                            <p
                                role="status"
                                className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700"
                            >
                                {success}
                            </p>
                        )}

                        <button
                            type="submit"
                            disabled={saving}
                            className="rounded-xl bg-blue-700 px-6 py-3 font-bold text-white transition hover:bg-blue-800 disabled:opacity-60"
                        >
                            {saving
                                ? "Enregistrement..."
                                : "Enregistrer les modifications"}
                        </button>
                    </form>
                </div>

                <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-6">
                    <div>
                        <h2 className="font-bold text-slate-950">
                            Votre session
                        </h2>

                        <p className="mt-1 text-sm text-slate-500">
                            Vous pouvez vous déconnecter à tout moment.
                        </p>
                    </div>

                    <button
                        type="button"
                        disabled={loggingOut}
                        onClick={logout}
                        className="rounded-xl border border-red-200 px-5 py-3 text-sm font-bold text-red-700 transition hover:bg-red-50 disabled:opacity-60"
                    >
                        {loggingOut
                            ? "Déconnexion..."
                            : "Se déconnecter"}
                    </button>
                </div>
            </div>
        </div>
    );
}
