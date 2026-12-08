/**
 * RÉSUMÉ DES SIMULATIONS → CSV DE VALIDATION (lecture seule)
 *
 * Lit les rapports JSON de `rapports-simulation/` (le plus récent de chaque
 * région) et produit `rapports-simulation/validation.csv`, un tableau à ouvrir
 * dans Excel. Aucun accès à la base, aucun appel externe.
 *
 * Colonne « decision » :
 *   - TOUJOURS vide au départ : seuls les lieux que vous marquez OUI seront importés ;
 *   - les lignes « retenu » sont les lieux recommandés par la simulation (à examiner d'abord) ;
 *   - les autres lignes sont des remplaçants possibles ;
 *   - une décision est conservée si les données du lieu n'ont pas changé (colonne empreinte).
 * Seules les lignes « OUI » seront importées par importer-valides.ts.
 *
 * Si vous relancez ce script, une décision est conservée seulement si le lieu
 * (même région, même place_id, mêmes données) est identique ; sinon elle est vidée.
 *
 * Utilisation (depuis apps/backend) :
 *   npx tsx scripts/resume-simulations.ts
 *   npx tsx scripts/resume-simulations.ts --dossier=rapports-simulation
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// Types du rapport JSON (voir simulation-import.ts)
// ---------------------------------------------------------------------------

export interface CandidatRapport {
    statut: string;
    placeId: string;
    nom: string;
    ville: string | null;
    categorie: string;
    categoriesGeoapify?: string[];
    score: number;
    raisons?: string[];
    distanceCentreM: number | null;
    latitude: number;
    longitude: number;
    wikipedia: string | null;
    proprietes?: Record<string, unknown>;
}

export interface Rapport {
    region: string;
    parametres: { cible: number; dejaPresents: number };
    candidats: CandidatRapport[];
}

export const COLONNES = [
    'region',
    'decision',
    'statut',
    'place_id',
    'nom',
    'ville',
    'categorie',
    'score',
    'distance_km',
    'wikipedia',
    'latitude',
    'longitude',
    'raisons',
    'categories_geoapify',
    'rapport',
    'empreinte',
] as const;

export type Colonne = (typeof COLONNES)[number];
export type Ligne = Record<Colonne, string>;

/** Statuts de lieux écartés qui méritent d'être proposés comme remplaçants. */
const STATUTS_REMPLACANTS = new Set(['diversite', 'objectif-atteint', 'score-insuffisant']);
const NB_REMPLACANTS = 8;
const SCORE_MINIMUM_REMPLACANT = 2;

// ---------------------------------------------------------------------------
// CSV (séparateur « ; » et BOM UTF-8 pour Excel en français)
// ---------------------------------------------------------------------------

export function echapperCsv(valeur: string): string {
    // Neutralise l'injection de formules Excel (=, +, -, @ en début de cellule).
    const sure = /^[=+\-@]/.test(valeur) && !/^-?\d+([.,]\d+)?$/.test(valeur)
        ? `'${valeur}`
        : valeur;

    return /[";\n\r]/.test(sure) ? `"${sure.replace(/"/g, '""')}"` : sure;
}

export function ecrireCsv(lignes: Ligne[]): string {
    const entete = COLONNES.join(';');
    const corps = lignes.map((ligne) =>
        COLONNES.map((colonne) => echapperCsv(ligne[colonne] ?? '')).join(';'),
    );

    return `﻿${[entete, ...corps].join('\r\n')}\r\n`;
}

/** Lit un CSV produit par ecrireCsv (guillemets, « ; », sauts de ligne dans les cellules). */
export function lireCsv(texte: string): Array<Record<string, string>> {
    const contenu = texte.replace(/^﻿/, '');
    const lignes: string[][] = [];
    let ligne: string[] = [];
    let cellule = '';
    let entreGuillemets = false;

    for (let i = 0; i < contenu.length; i += 1) {
        const c = contenu[i];

        if (entreGuillemets) {
            if (c === '"' && contenu[i + 1] === '"') {
                cellule += '"';
                i += 1;
            } else if (c === '"') {
                entreGuillemets = false;
            } else {
                cellule += c;
            }
        } else if (c === '"') {
            entreGuillemets = true;
        } else if (c === ';') {
            ligne.push(cellule);
            cellule = '';
        } else if (c === '\n' || c === '\r') {
            if (c === '\r' && contenu[i + 1] === '\n') {
                i += 1;
            }

            ligne.push(cellule);
            cellule = '';

            if (ligne.some((valeur) => valeur !== '')) {
                lignes.push(ligne);
            }

            ligne = [];
        } else {
            cellule += c;
        }
    }

    if (cellule !== '' || ligne.length > 0) {
        ligne.push(cellule);

        if (ligne.some((valeur) => valeur !== '')) {
            lignes.push(ligne);
        }
    }

    const [entete, ...donnees] = lignes;

    if (!entete) {
        return [];
    }

    return donnees.map((valeurs) =>
        Object.fromEntries(entete.map((nom, index) => [nom.trim(), valeurs[index] ?? ''])),
    );
}

// ---------------------------------------------------------------------------
// Construction des lignes
// ---------------------------------------------------------------------------

/** Extrait l'horodatage « 20261203-114404 » d'un nom de fichier de rapport. */
function horodatage(nomFichier: string): string {
    return /-(\d{8}-\d{6})\.json$/.exec(nomFichier)?.[1] ?? '';
}

export function plusRecentParRegion(
    fichiers: Array<{ nom: string; rapport: Rapport }>,
): Map<string, { nom: string; rapport: Rapport }> {
    const parRegion = new Map<string, { nom: string; rapport: Rapport }>();

    for (const fichier of fichiers) {
        const existant = parRegion.get(fichier.rapport.region);

        if (!existant || horodatage(fichier.nom) > horodatage(existant.nom)) {
            parRegion.set(fichier.rapport.region, fichier);
        }
    }

    return parRegion;
}

/** Empreinte des données du candidat : si elles changent, l'ancienne décision n'est plus valable. */
export function empreinte(c: CandidatRapport): string {
    return createHash('sha256')
        .update(JSON.stringify(c))
        .digest('hex');
}

function versLigne(
    region: string,
    fichier: string,
    candidat: CandidatRapport,
    decision: string,
): Ligne {
    return {
        region,
        decision,
        statut: candidat.statut,
        place_id: candidat.placeId,
        nom: candidat.nom,
        ville: candidat.ville ?? '',
        categorie: candidat.categorie,
        score: String(candidat.score),
        distance_km:
            candidat.distanceCentreM === null ? '' : (candidat.distanceCentreM / 1000).toFixed(1),
        wikipedia: candidat.wikipedia ?? '',
        latitude: String(candidat.latitude),
        longitude: String(candidat.longitude),
        raisons: (candidat.raisons ?? []).join(' | '),
        categories_geoapify: (candidat.categoriesGeoapify ?? []).slice(0, 5).join(' '),
        rapport: fichier,
        empreinte: empreinte(candidat),
    };
}

export function construireLignes(
    rapports: Map<string, { nom: string; rapport: Rapport }>,
    decisionsExistantes: Map<string, { decision: string; empreinte: string }>,
): Ligne[] {
    const lignes: Ligne[] = [];

    for (const region of [...rapports.keys()].sort()) {
        const { nom, rapport } = rapports.get(region)!;
        const retenus = rapport.candidats.filter((c) => c.statut === 'retenu');
        const remplacants = rapport.candidats
            .filter(
                (c) => STATUTS_REMPLACANTS.has(c.statut) && c.score >= SCORE_MINIMUM_REMPLACANT,
            )
            .sort((a, b) => b.score - a.score)
            .slice(0, NB_REMPLACANTS);

        for (const [candidat, parDefaut] of [
            ...retenus.map((c) => [c, ''] as const),
            ...remplacants.map((c) => [c, ''] as const),
        ]) {
            const cle = `${region}|${candidat.placeId}`;

            const ancienne = decisionsExistantes.get(cle);
            // Décision conservée seulement si les données du candidat n'ont pas changé.
            const decision =
                ancienne && ancienne.empreinte === empreinte(candidat) ? ancienne.decision : parDefaut;

            lignes.push(versLigne(region, nom, candidat, decision));
        }
    }

    return lignes;
}

// ---------------------------------------------------------------------------
// Programme principal
// ---------------------------------------------------------------------------

function principal(): void {
    const argument = process.argv.find((a) => a.startsWith('--dossier='));
    const dossier = argument ? argument.slice('--dossier='.length) : 'rapports-simulation';

    if (!existsSync(dossier)) {
        throw new Error(`Dossier introuvable : ${dossier}. Lancez d'abord des simulations.`);
    }

    const fichiers = readdirSync(dossier)
        .filter((nom) => /^.+-\d{8}-\d{6}\.json$/.test(nom))
        .map((nom) => ({
            nom,
            rapport: JSON.parse(readFileSync(join(dossier, nom), 'utf-8')) as Rapport,
        }))
        .filter((f) => f.rapport?.region && Array.isArray(f.rapport.candidats));

    if (fichiers.length === 0) {
        throw new Error(`Aucun rapport de simulation dans ${dossier}.`);
    }

    const cheminCsv = join(dossier, 'validation.csv');
    const decisions = new Map<string, { decision: string; empreinte: string }>();

    if (existsSync(cheminCsv)) {
        for (const ligne of lireCsv(readFileSync(cheminCsv, 'utf-8'))) {
            decisions.set(`${ligne.region}|${ligne.place_id}`, {
                decision: ligne.decision ?? '',
                empreinte: ligne.empreinte ?? '',
            });
        }
    }

    const rapports = plusRecentParRegion(fichiers);
    const lignes = construireLignes(rapports, decisions);

    writeFileSync(cheminCsv, ecrireCsv(lignes), 'utf-8');

    console.log(`Fichier écrit : ${cheminCsv}\n`);

    const resume = [...rapports.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([region, { nom, rapport }]) => {
            const aAjouter = Math.max(0, rapport.parametres.cible - rapport.parametres.dejaPresents);
            const oui = lignes.filter((l) => l.region === region && l.decision.toUpperCase() === 'OUI').length;
            const sansDonnees = rapport.candidats.some(
                (c) => c.statut === 'retenu' && !c.proprietes,
            );

            return {
                region,
                'déjà en base': rapport.parametres.dejaPresents,
                'à ajouter': aAjouter,
                'OUI (CSV)': oui,
                rapport: nom,
                alerte: sansDonnees
                    ? 'rapport ancien : relancer la simulation avant import'
                    : oui < aAjouter
                        ? 'moins de lieux que la cible'
                        : '',
            };
        });

    console.table(resume);
    console.log(
        '\nOuvrez validation.csv dans Excel, écrivez OUI dans la colonne « decision » des lieux approuvés, ' +
        'enregistrez en CSV, puis lancez importer-valides.ts en mode à blanc.',
    );
}

if (require.main === module) {
    try {
        principal();
    } catch (error: unknown) {
        console.error(`\nErreur : ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
    }
}