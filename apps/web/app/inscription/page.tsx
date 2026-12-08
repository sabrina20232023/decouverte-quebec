
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export default function InscriptionPage() {
    const router = useRouter();

    const [prenom, setPrenom] = useState("");
    const [nom, setNom] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [confirmation, setConfirmation] = useState("");

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    async function handleSubmit(
        event: FormEvent<HTMLFormElement>,
    ) {
        event.preventDefault();
        setError("");

        if (password.length < 8) {
            setError(
                "Le mot de passe doit contenir au moins 8 caractères.",
            );
            return;
        }

        if (password !== confirmation) {
            setError(
                "Les mots de passe ne correspondent pas.",
            );
            return;
        }

        setLoading(true);

        try {
            const response = await fetch("/api/session/register", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    prenom: prenom.trim(),
                    nom: nom.trim(),
                    email: email.trim().toLowerCase(),
                    password,
                }),
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.message ?? "Inscription impossible.",
                );
            }

            router.push("/connexion?inscription=succes");
        } catch (error) {
            setError(
                error instanceof Error
                    ? error.message
                    : "Une erreur est survenue.",
            );
        } finally {
            setLoading(false);
        }
    }

    return (
        <div className="flex min-h-[75vh] items-center justify-center bg-slate-50 px-4 py-16">
            <div className="w-full max-w-lg rounded-3xl border border-slate-200 bg-white p-8 shadow-sm sm:p-10">
                <div className="text-center">
                    <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-600">
                        Découverte Québec
                    </p>

                    <h1 className="mt-3 text-3xl font-bold text-slate-950">
                        Créer un compte
                    </h1>

                    <p className="mt-3 text-sm text-slate-500">
                        Rejoignez Découverte Québec pour préparer
                        vos prochaines découvertes.
                    </p>
                </div>

                <form
                    onSubmit={handleSubmit}
                    className="mt-8 space-y-5"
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
                                autoComplete="given-name"
                                value={prenom}
                                onChange={(event) =>
                                    setPrenom(event.target.value)
                                }
                                className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-slate-950 outline-none focus:border-blue-600"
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
                                autoComplete="family-name"
                                value={nom}
                                onChange={(event) =>
                                    setNom(event.target.value)
                                }
                                className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-slate-950 outline-none focus:border-blue-600"
                            />
                        </div>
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
                            required
                            autoComplete="email"
                            value={email}
                            onChange={(event) =>
                                setEmail(event.target.value)
                            }
                            className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-slate-950 outline-none focus:border-blue-600"
                        />
                    </div>

                    <div>
                        <label
                            htmlFor="password"
                            className="text-sm font-semibold text-slate-700"
                        >
                            Mot de passe
                        </label>

                        <input
                            id="password"
                            type="password"
                            required
                            minLength={8}
                            autoComplete="new-password"
                            value={password}
                            onChange={(event) =>
                                setPassword(event.target.value)
                            }
                            className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-slate-950 outline-none focus:border-blue-600"
                        />

                        <p className="mt-2 text-xs text-slate-500">
                            Minimum 8 caractères.
                        </p>
                    </div>

                    <div>
                        <label
                            htmlFor="confirmation"
                            className="text-sm font-semibold text-slate-700"
                        >
                            Confirmer le mot de passe
                        </label>

                        <input
                            id="confirmation"
                            type="password"
                            required
                            autoComplete="new-password"
                            value={confirmation}
                            onChange={(event) =>
                                setConfirmation(event.target.value)
                            }
                            className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-slate-950 outline-none focus:border-blue-600"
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

                    <button
                        type="submit"
                        disabled={loading}
                        className="w-full rounded-xl bg-blue-700 px-5 py-3.5 font-bold text-white transition hover:bg-blue-800 disabled:opacity-60"
                    >
                        {loading
                            ? "Création du compte..."
                            : "Créer mon compte"}
                    </button>
                </form>

                <p className="mt-7 text-center text-sm text-slate-600">
                    Vous avez déjà un compte ?{" "}
                    <Link
                        href="/connexion"
                        className="font-bold text-blue-700 hover:underline"
                    >
                        Se connecter
                    </Link>
                </p>
            </div>
        </div>
    );
}
