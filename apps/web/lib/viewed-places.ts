/**
 * Lieux récemment consultés et préférences de l'utilisateur.
 *
 * Utilisateur connecté : les données sont enregistrées sur le serveur
 * (tables recently_viewed et user_preferences).
 * Visiteur non connecté, ou serveur indisponible : repli sur le
 * navigateur (localStorage), comme avant.
 * La date de visite prévue reste toujours dans le navigateur : la base
 * n'a pas de colonne pour elle.
 */

const CLE_VUS = "dq:lieux-recents";
const CLE_PREFERENCES = "dq:preferences";
const CLE_HORS_CONNEXION = "dq:hors-connexion";
const MAX_VUS = 12;

export interface LieuConsulte {
    id: number;
    slug: string;
    nom: string;
    ville: string;
    province: string | null;
    categorie: string | null;
    vuLe: string;
}

export interface Preferences {
    /** Code de province prefere (ex. "QC"), ou "" si aucune. */
    province: string;
    /** Date de visite prevue (AAAA-MM-JJ), ou "". */
    dateVisite: string;
}

export const PREFERENCES_PAR_DEFAUT: Preferences = {
    province: "",
    dateVisite: "",
};

// ------------------------------------------------------------
// Navigateur (localStorage)
// ------------------------------------------------------------

function lire<T>(cle: string, defaut: T): T {
    try {
        const brut = window.localStorage.getItem(cle);
        return brut ? (JSON.parse(brut) as T) : defaut;
    } catch {
        return defaut;
    }
}

function ecrire(cle: string, valeur: unknown): void {
    try {
        window.localStorage.setItem(cle, JSON.stringify(valeur));
    } catch {
        // stockage indisponible : on ignore
    }
}

export function getLieuxConsultes(): LieuConsulte[] {
    const liste = lire<LieuConsulte[]>(CLE_VUS, []);
    return Array.isArray(liste) ? liste : [];
}

export function getPreferences(): Preferences {
    return {
        ...PREFERENCES_PAR_DEFAUT,
        ...lire<Partial<Preferences>>(CLE_PREFERENCES, {}),
    };
}

// ------------------------------------------------------------
// Serveur (si l'utilisateur est connecté)
// ------------------------------------------------------------

function horsConnexion(): boolean {
    try {
        return window.sessionStorage.getItem(CLE_HORS_CONNEXION) === "1";
    } catch {
        return false;
    }
}

function marquerHorsConnexion(valeur: boolean): void {
    try {
        if (valeur) {
            window.sessionStorage.setItem(CLE_HORS_CONNEXION, "1");
        } else {
            window.sessionStorage.removeItem(CLE_HORS_CONNEXION);
        }
    } catch {
        // stockage indisponible : on ignore
    }
}

if (typeof window !== "undefined") {
    // Connexion ou déconnexion : on réessaie le serveur.
    window.addEventListener("auth-changed", () =>
        marquerHorsConnexion(false),
    );
}

/** Appelle le site ; renvoie null si non connecté ou serveur injoignable. */
async function appelServeur(
    url: string,
    init: RequestInit = {},
): Promise<Response | null> {
    if (horsConnexion()) return null;

    try {
        const reponse = await fetch(url, { cache: "no-store", ...init });

        if (reponse.status === 401) {
            marquerHorsConnexion(true);
            return null;
        }

        return reponse;
    } catch {
        return null;
    }
}

const ENTETES_JSON = { "Content-Type": "application/json" };

interface LieuConsulteServeur {
    id: number;
    slug: string;
    nom: string;
    ville: string | null;
    province: string | null;
    categorie: string | null;
    vuLe: string;
}

// ------------------------------------------------------------
// Historique des lieux consultés
// ------------------------------------------------------------

/** Historique : serveur si connecté, sinon navigateur. */
export async function chargerLieuxConsultes(): Promise<LieuConsulte[]> {
    const reponse = await appelServeur("/api/historique");

    if (reponse && reponse.ok) {
        const donnees: unknown = await reponse.json().catch(() => null);
        const liste =
            donnees && typeof donnees === "object"
                ? (donnees as { historique?: unknown }).historique
                : null;

        if (Array.isArray(liste)) {
            return (liste as LieuConsulteServeur[]).map((lieu) => ({
                ...lieu,
                ville: lieu.ville ?? "",
            }));
        }
    }

    return getLieuxConsultes();
}

/** Enregistre la consultation (navigateur, et serveur si connecté). */
export function enregistrerConsultation(
    lieu: Omit<LieuConsulte, "vuLe">,
): void {
    const autres = getLieuxConsultes().filter((l) => l.id !== lieu.id);
    const liste = [{ ...lieu, vuLe: new Date().toISOString() }, ...autres];
    ecrire(CLE_VUS, liste.slice(0, MAX_VUS));

    void appelServeur("/api/historique", {
        method: "POST",
        headers: ENTETES_JSON,
        body: JSON.stringify({ placeId: lieu.id }),
    });
}

/** Efface l'historique (navigateur, et serveur si connecté). */
export async function viderLieuxConsultes(): Promise<void> {
    ecrire(CLE_VUS, []);

    await appelServeur("/api/historique", { method: "DELETE" });
}

// ------------------------------------------------------------
// Préférences
// ------------------------------------------------------------

/** Préférences : province du serveur si connecté, date de visite locale. */
export async function chargerPreferences(): Promise<Preferences> {
    const locales = getPreferences();
    const reponse = await appelServeur("/api/preferences");

    if (reponse && reponse.ok) {
        const donnees: unknown = await reponse.json().catch(() => null);
        const code =
            donnees && typeof donnees === "object"
                ? (donnees as { provinceCode?: unknown }).provinceCode
                : undefined;

        return {
            ...locales,
            province: typeof code === "string" ? code : locales.province,
        };
    }

    return locales;
}

export interface ResultatEnregistrement {
    /** true si les préférences ont aussi été enregistrées sur le compte. */
    serveur: boolean;
    erreur?: string;
}

/** Enregistre dans le navigateur, puis sur le compte si connecté. */
export async function enregistrerPreferences(
    preferences: Preferences,
): Promise<ResultatEnregistrement> {
    ecrire(CLE_PREFERENCES, preferences);

    const reponse = await appelServeur("/api/preferences", {
        method: "PUT",
        headers: ENTETES_JSON,
        body: JSON.stringify({ provinceCode: preferences.province || null }),
    });

    if (!reponse) return { serveur: false };
    if (reponse.ok) return { serveur: true };

    const donnees: unknown = await reponse.json().catch(() => null);
    const message =
        donnees && typeof donnees === "object"
            ? (donnees as { message?: unknown }).message
            : undefined;

    return {
        serveur: false,
        erreur:
            typeof message === "string"
                ? message
                : "Enregistrement sur le compte impossible.",
    };
}
