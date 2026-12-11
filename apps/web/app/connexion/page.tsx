"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

export default function ConnexionPage() {
    const router = useRouter();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");

    async function handleSubmit(
        event: FormEvent<HTMLFormElement>,
    ) {
        event.preventDefault();
        setError("");
        setLoading(true);

        try {
            const response = await fetch("/api/session/login", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    email: email.trim().toLowerCase(),
                    password,
                }),
            });

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.message ?? "Connexion impossible.",
                );
            }

            window.dispatchEvent(new Event("auth-changed"));
            router.push("/profil");
            router.refresh();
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
            <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-8 shadow-sm sm:p-10">
                <div className="text-center">
                    <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-600">
                        Découverte Canada
                    </p>

                    <h1 className="mt-3 text-3xl font-bold text-slate-950">
                        Se connecter
                    </h1>

                    <p className="mt-3 text-sm text-slate-500">
                        Retrouvez votre compte et vos découvertes.
                    </p>
                </div>

                <form
                    onSubmit={handleSubmit}
                    className="mt-8 space-y-5"
                >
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
                            placeholder="exemple@courriel.com"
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
                            autoComplete="current-password"
                            value={password}
                            onChange={(event) =>
                                setPassword(event.target.value)
                            }
                            className="mt-2 w-full rounded-xl border border-slate-300 px-4 py-3 text-slate-950 outline-none focus:border-blue-600"
                            placeholder="Votre mot de passe"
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
                            ? "Connexion en cours..."
                            : "Se connecter"}
                    </button>
                </form>

                <p className="mt-7 text-center text-sm text-slate-600">
                    Vous n&apos;avez pas de compte ?{" "}
                    <Link
                        href="/inscription"
                        className="font-bold text-blue-700 hover:underline"
                    >
                        S&apos;inscrire
                    </Link>
                </p>
            </div>
        </div>
    );
}
