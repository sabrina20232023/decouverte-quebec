"use client";

import { useCallback, useEffect } from "react";
import { useRouter } from "next/navigation";

export default function ModalCloseButton() {
    const router = useRouter();

    // Accès direct (nouvel onglet, lien partagé) : pas d'historique où revenir.
    const fermer = useCallback(() => {
        if (window.history.length > 1) {
            router.back();
        } else {
            router.push("/lieux");
        }
    }, [router]);

    useEffect(() => {
        function handleKeyDown(event: KeyboardEvent) {
            if (event.key === "Escape") {
                fermer();
            }
        }

        window.addEventListener("keydown", handleKeyDown);

        return () => {
            window.removeEventListener(
                "keydown",
                handleKeyDown,
            );
        };
    }, [fermer]);

    return (
        <button
            type="button"
            onClick={fermer}
            aria-label="Fermer la fiche"
            className="absolute right-5 top-5 z-20 flex h-12 w-12 items-center justify-center rounded-full bg-white text-xl font-bold text-slate-700 shadow-lg transition hover:scale-105 hover:bg-slate-100"
        >
            X
        </button>
    );
}