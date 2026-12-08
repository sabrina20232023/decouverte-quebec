import type { ReactNode } from "react";

interface PlaceImageFallbackProps {
    categorySlug?: string | null;
    categoryName?: string | null;
    /** "carte" pour les vignettes, "hero" pour les grandes images. */
    variante?: "carte" | "hero";
}

interface Theme {
    degrade: string;
    icone: ReactNode;
}

const TRAIT = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
};

const ICONES = {
    arbre: (
        <>
            <path d="M12 22v-6" />
            <path d="M12 16c-4 0-6-2.5-6-5 0-1.5.8-2.8 2-3.5C8 5 9.8 3 12 3s4 2 4 4.5c1.2.7 2 2 2 3.5 0 2.5-2 5-6 5z" />
        </>
    ),
    musee: (
        <>
            <path d="M3 21h18M5 21V10M9 21V10M15 21V10M19 21V10" />
            <path d="M2 10l10-6 10 6z" />
        </>
    ),
    fort: (
        <>
            <path d="M4 21V9l2-1V5h2v3h2V5h2v3h2V5h2v3l2 1v12z" />
            <path d="M10 21v-4a2 2 0 0 1 4 0v4" />
        </>
    ),
    vue: (
        <>
            <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
            <circle cx="12" cy="12" r="3" />
        </>
    ),
    goutte: (
        <>
            <path d="M12 3c3 4 5 6.5 5 9a5 5 0 0 1-10 0c0-2.5 2-5 5-9z" />
            <path d="M12 17v4" />
        </>
    ),
    quartier: (
        <>
            <path d="M4 21V7l6-3v17M10 21V11l10-3v13M3 21h18" />
            <path d="M7 10v.01M7 14v.01M14 14v.01M17 14v.01" />
        </>
    ),
    patte: (
        <>
            <circle cx="7" cy="9" r="2" />
            <circle cx="12" cy="6" r="2" />
            <circle cx="17" cy="9" r="2" />
            <path d="M12 11c-3 0-5 3-5 5.5 0 2 1.5 3 3 3 1 0 1.5-.5 2-.5s1 .5 2 .5c1.5 0 3-1 3-3 0-2.5-2-5.5-5-5.5z" />
        </>
    ),
    vagues: (
        <path d="M2 7c2-2 4-2 6 0s4 2 6 0 4-2 6 0M2 12c2-2 4-2 6 0s4 2 6 0 4-2 6 0M2 17c2-2 4-2 6 0s4 2 6 0 4-2 6 0" />
    ),
    montagne: <path d="M3 20l6-11 4 6 2-3 6 8z" />,
    boussole: (
        <>
            <circle cx="12" cy="12" r="9" />
            <path d="M15.5 8.5l-2 5-5 2 2-5z" />
        </>
    ),
};

// Dix visuels + un visuel generique (categorie inconnue).
const THEMES: Record<string, Theme> = {
    "parc-national": {
        degrade: "from-emerald-500 via-emerald-700 to-teal-900",
        icone: ICONES.arbre,
    },
    parc: {
        degrade: "from-lime-500 via-green-700 to-emerald-900",
        icone: ICONES.arbre,
    },
    musee: {
        degrade: "from-violet-500 via-purple-700 to-indigo-900",
        icone: ICONES.musee,
    },
    "site-historique": {
        degrade: "from-amber-500 via-orange-700 to-stone-800",
        icone: ICONES.fort,
    },
    "point-de-vue": {
        degrade: "from-sky-400 via-blue-600 to-indigo-900",
        icone: ICONES.vue,
    },
    "chute-cascade": {
        degrade: "from-cyan-400 via-blue-600 to-blue-900",
        icone: ICONES.goutte,
    },
    "quartier-touristique": {
        degrade: "from-rose-500 via-fuchsia-700 to-purple-900",
        icone: ICONES.quartier,
    },
    zoo: {
        degrade: "from-yellow-500 via-lime-700 to-green-900",
        icone: ICONES.patte,
    },
    eau: {
        degrade: "from-teal-400 via-cyan-600 to-sky-900",
        icone: ICONES.vagues,
    },
    montagne: {
        degrade: "from-slate-400 via-slate-600 to-slate-900",
        icone: ICONES.montagne,
    },
};

const THEME_GENERIQUE: Theme = {
    degrade: "from-blue-600 via-slate-700 to-slate-950",
    icone: ICONES.boussole,
};

function normaliser(valeur: string): string {
    return valeur
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
}

/** Retrouve le visuel par slug exact, puis par mots-cles du slug ou du nom. */
function trouverTheme(slug?: string | null, nom?: string | null): Theme {
    const slugNormalise = normaliser(slug ?? "").trim();

    if (slugNormalise && THEMES[slugNormalise]) {
        return THEMES[slugNormalise];
    }

    const texte = `${slugNormalise} ${normaliser(nom ?? "")}`;

    const regles: Array<[RegExp, string]> = [
        [/parc-?national|national.?park/, "parc-national"],
        [/chute|cascade|falls|waterfall/, "chute-cascade"],
        [/musee|museum|galerie|gallery/, "musee"],
        [/histor|fort\b|heritage|patrimoine|phare|chateau/, "site-historique"],
        [/point.?de.?vue|belvedere|viewpoint|tour\b|observ/, "point-de-vue"],
        [/zoo|aquarium|faune|animal/, "zoo"],
        [/quartier|rue\b|marche|vieux|village|centre.?ville/, "quartier-touristique"],
        [/lac\b|plage|riviere|fleuve|baie|mer\b|eau|beach|lake/, "eau"],
        [/montagne|mont\b|sentier|randonnee|sommet|mountain|trail/, "montagne"],
        [/parc|jardin|reserve|foret|park|garden/, "parc"],
    ];

    for (const [regle, cle] of regles) {
        if (regle.test(texte)) {
            return THEMES[cle];
        }
    }

    return THEME_GENERIQUE;
}

/**
 * Visuel de remplacement quand un lieu n'a pas de photographie
 * (ou quand l'image est introuvable). Remplit son conteneur positionne.
 */
export default function PlaceImageFallback({
    categorySlug,
    categoryName,
    variante = "carte",
}: PlaceImageFallbackProps) {
    const theme = trouverTheme(categorySlug, categoryName);
    const grand = variante === "hero";

    return (
        <div
            role="img"
            aria-label={
                categoryName
                    ? `Visuel de remplacement : ${categoryName}`
                    : "Visuel de remplacement"
            }
            className={`absolute inset-0 flex flex-col items-center justify-center bg-gradient-to-br text-white ${theme.degrade}`}
        >
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,0.22),transparent_55%)]" />

            <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                {...TRAIT}
                className={`relative text-white/80 drop-shadow ${grand ? "h-24 w-24" : "h-14 w-14"
                    }`}
            >
                {theme.icone}
            </svg>

            {categoryName && (
                <p
                    className={`relative mt-3 font-semibold uppercase tracking-[0.18em] text-white/80 ${grand ? "text-sm" : "text-[11px]"
                        }`}
                >
                    {categoryName}
                </p>
            )}
        </div>
    );
}