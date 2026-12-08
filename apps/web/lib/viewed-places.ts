/**
 * Lieux recemment consultes et preferences de l'utilisateur.
 * Donnees gardees dans le navigateur (localStorage) : aucune ecriture serveur.
 */

const CLE_VUS = "dq:lieux-recents";
const CLE_PREFERENCES = "dq:preferences";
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

export function enregistrerConsultation(
    lieu: Omit<LieuConsulte, "vuLe">,
): void {
    const autres = getLieuxConsultes().filter((l) => l.id !== lieu.id);
    const liste = [{ ...lieu, vuLe: new Date().toISOString() }, ...autres];
    ecrire(CLE_VUS, liste.slice(0, MAX_VUS));
}

export function viderLieuxConsultes(): void {
    ecrire(CLE_VUS, []);
}

export function getPreferences(): Preferences {
    return { ...PREFERENCES_PAR_DEFAUT, ...lire<Partial<Preferences>>(CLE_PREFERENCES, {}) };
}

export function setPreferences(preferences: Preferences): void {
    ecrire(CLE_PREFERENCES, preferences);
}