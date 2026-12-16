import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    chargerLieuxConsultes,
    enregistrerConsultation,
    getLieuxConsultes,
    getPreferences,
    PREFERENCES_PAR_DEFAUT,
} from "./viewed-places";

function lieu(id: number) {
    return {
        id,
        slug: `lieu-${id}`,
        nom: `Lieu ${id}`,
        ville: "Quebec",
        province: "Quebec",
        categorie: "Musee",
    };
}

/** Simule le serveur : non connecte (401). */
function serveurNonConnecte() {
    const fetchSimule = vi.fn().mockResolvedValue(new Response(null, { status: 401 }));
    vi.stubGlobal("fetch", fetchSimule);
    return fetchSimule;
}

beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("historique des lieux consultes (navigateur)", () => {
    it("place le lieu le plus recent en premier", () => {
        serveurNonConnecte();

        enregistrerConsultation(lieu(1));
        enregistrerConsultation(lieu(2));

        expect(getLieuxConsultes().map((l) => l.id)).toEqual([2, 1]);
    });

    it("ne garde pas de doublon quand un lieu est consulte deux fois", () => {
        serveurNonConnecte();

        enregistrerConsultation(lieu(1));
        enregistrerConsultation(lieu(2));
        enregistrerConsultation(lieu(1));

        expect(getLieuxConsultes().map((l) => l.id)).toEqual([1, 2]);
    });

    it("conserve au plus 12 lieux", () => {
        serveurNonConnecte();

        for (let id = 1; id <= 15; id++) {
            enregistrerConsultation(lieu(id));
        }

        const liste = getLieuxConsultes();
        expect(liste).toHaveLength(12);
        expect(liste[0].id).toBe(15);
    });
});

describe("preferences", () => {
    it("renvoie les valeurs par defaut quand rien n'est enregistre", () => {
        expect(getPreferences()).toEqual(PREFERENCES_PAR_DEFAUT);
    });
});

describe("repli entre serveur et navigateur", () => {
    it("utilise l'historique du serveur quand l'utilisateur est connecte", async () => {
        const reponse = new Response(
            JSON.stringify({
                historique: [
                    {
                        id: 7,
                        slug: "canal-rideau",
                        nom: "Canal Rideau",
                        ville: null,
                        province: "Ontario",
                        categorie: "Patrimoine",
                        vuLe: "2026-12-15T12:00:00.000Z",
                    },
                ],
            }),
            { status: 200 },
        );
        vi.stubGlobal("fetch", vi.fn().mockResolvedValue(reponse));

        const liste = await chargerLieuxConsultes();

        expect(liste).toHaveLength(1);
        expect(liste[0].nom).toBe("Canal Rideau");
        expect(liste[0].ville).toBe("");
    });

    it("retombe sur le navigateur quand l'utilisateur n'est pas connecte", async () => {
        const fetchSimule = serveurNonConnecte();
        enregistrerConsultation(lieu(3));
        fetchSimule.mockClear();

        const liste = await chargerLieuxConsultes();

        expect(liste.map((l) => l.id)).toEqual([3]);
    });

    it("ne rappelle plus le serveur apres un refus 401", async () => {
        const fetchSimule = serveurNonConnecte();

        await chargerLieuxConsultes();
        await chargerLieuxConsultes();

        expect(fetchSimule).toHaveBeenCalledTimes(1);
    });

    it("retombe sur le navigateur quand le serveur est injoignable", async () => {
        vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("reseau")));
        window.localStorage.setItem(
            "dq:lieux-recents",
            JSON.stringify([{ ...lieu(9), vuLe: "2026-12-15T10:00:00.000Z" }]),
        );

        const liste = await chargerLieuxConsultes();

        expect(liste.map((l) => l.id)).toEqual([9]);
    });
});
