/**
 * INFOS PRATIQUES VENANT D'OPENSTREETMAP (horaires, tarif, accessibilité)
 * Données © contributeurs OpenStreetMap (licence ODbL).
 *
 * Deux étapes, séparées :
 *
 * 1) PRÉPARER (lecture seule) — à partir du fichier essai-osm-<date>.json, produit un CSV de relecture :
 *      npx tsx scripts/infos-pratiques-osm.ts --preparer=rapports-enrichissement/essai-osm-<date>.json
 *    Le CSV (séparateur « ; ») contient, pour chaque lieu, la valeur OpenStreetMap brute, la valeur
 *    proposée en français et la valeur actuelle de la base. Colonne « decision » : OUI ou NON.
 *    Vous pouvez corriger les colonnes « …_propose » à la main.
 *
 * 2) APPLIQUER — à blanc par défaut, puis avec --executer (confirmation « ENRICHIR ») :
 *      npx tsx scripts/infos-pratiques-osm.ts --appliquer=rapports-enrichissement/infos-osm-<date>.csv
 *      npx tsx scripts/infos-pratiques-osm.ts --appliquer=…csv --executer
 *
 * Règles de sécurité : jamais de suppression ; un champ n'est écrit que s'il est VIDE dans la base
 * (aucune valeur existante n'est écrasée) ; sauvegarde dans le schéma « sauvegardes » avant écriture ;
 * transaction ; journal JSON.
 *
 * Horaires : seuls les formats simples (jours + heures) sont convertis ; tout horaire saisonnier,
 * avec jours fériés, dates, commentaires ou lever/coucher du soleil est IGNORÉ (jamais deviné).
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MOT_CONFIRMATION = 'ENRICHIR';

const JOURS_OSM = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const;
const JOURS_FR = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

// ───────────────────────── Conversions ─────────────────────────

export function convertirAccessibilite(valeur: string): string {
    switch (valeur.trim().toLowerCase()) {
        case 'yes':
            return 'Accessible en fauteuil roulant';
        case 'limited':
            return 'Accessibilité partielle en fauteuil roulant';
        case 'no':
            return 'Non accessible en fauteuil roulant';
        default:
            return '';
    }
}

/** fee=yes → payant ; fee=no → gratuit (sans montant : OpenStreetMap n'en donne pas ici). */
export function convertirTarif(fee: string): string {
    switch (fee.trim().toLowerCase()) {
        case 'yes':
            return 'Payant';
        case 'no':
            return 'Gratuit';
        default:
            return '';
    }
}

function heureFr(h: string): string {
    const [hh, mm] = h.split(':');
    const heures = String(Number(hh));

    return mm === '00' ? `${heures} h` : `${heures} h ${mm}`;
}

function jourIndex(code: string): number {
    return JOURS_OSM.indexOf(code as (typeof JOURS_OSM)[number]);
}

function decrireJours(liste: string): string | null {
    const morceaux = liste.split(',').map((m) => m.trim());
    const textes: string[] = [];

    for (const m of morceaux) {
        const plage = /^([A-Z][a-z])(?:-([A-Z][a-z]))?$/.exec(m);

        if (!plage) return null;

        const a = jourIndex(plage[1]);
        const b = plage[2] ? jourIndex(plage[2]) : a;

        if (a < 0 || b < 0) return null;

        if (!plage[2] || a === b) {
            textes.push(JOURS_FR[a]);
        } else {
            const longueur = ((b - a + 7) % 7) + 1;

            textes.push(
                longueur === 2 ? `${JOURS_FR[a]} et ${JOURS_FR[b]}` : `${JOURS_FR[a]} au ${JOURS_FR[b]}`,
            );
        }
    }

    return textes.join(', ');
}

const PLAGE_HEURES = '(?:[01]?\\d|2[0-4]):[0-5]\\d-(?:[01]?\\d|2[0-4]):[0-5]\\d';
const RE_HEURES = new RegExp(`^${PLAGE_HEURES}(?:\\s*,\\s*${PLAGE_HEURES})*$`);
const RE_JOURS = /^((?:[A-Z][a-z](?:-[A-Z][a-z])?)(?:\s*,\s*[A-Z][a-z](?:-[A-Z][a-z])?)*)\s+(.+)$/;

function decrireHeures(reste: string): string {
    return reste
        .split(',')
        .map((p) => p.trim())
        .map((p) => {
            const [debut, fin] = p.split('-');

            return `${heureFr(debut)} à ${heureFr(fin)}`;
        })
        .join(' et ');
}

/** Retourne l'horaire en français, ou '' si le format n'est pas simple (jamais de devinette). */
export function convertirHoraires(osm: string): string {
    const brut = osm.trim();

    if (!brut || /["'\[\]]/.test(brut)) return '';

    const regles = brut.split(';').map((r) => r.trim()).filter((r) => r !== '');

    if (regles.length === 0) return '';

    const sortie: string[] = [];

    for (const regle of regles) {
        if (RE_HEURES.test(regle)) {
            sortie.push(`Tous les jours : ${decrireHeures(regle)}`);
            continue;
        }

        const m = RE_JOURS.exec(regle);

        if (!m) return '';

        const jours = decrireJours(m[1]);

        if (!jours) return '';

        const reste = m[2].trim();

        if (reste === 'off') {
            sortie.push(`${jours.charAt(0).toUpperCase()}${jours.slice(1)} : fermé`);
        } else if (RE_HEURES.test(reste)) {
            sortie.push(`${jours.charAt(0).toUpperCase()}${jours.slice(1)} : ${decrireHeures(reste)}`);
        } else {
            return '';
        }
    }

    return sortie.join(' ; ');
}

// ───────────────────────── CSV ─────────────────────────

export function celluleCsv(v: unknown): string {
    const s = String(v ?? '');

    return /[";\n\r,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function analyserCsv(contenu: string): Array<Record<string, string>> {
    const texte = contenu.replace(/^﻿/, '');
    const premiereLigne = texte.split(/\r?\n/, 1)[0] ?? '';
    const sep = (premiereLigne.match(/;/g)?.length ?? 0) >= (premiereLigne.match(/,/g)?.length ?? 0) ? ';' : ',';
    const lignes: string[][] = [];
    let ligne: string[] = [];
    let cellule = '';
    let guillemets = false;

    for (let i = 0; i < texte.length; i += 1) {
        const c = texte[i];

        if (guillemets) {
            if (c === '"' && texte[i + 1] === '"') {
                cellule += '"';
                i += 1;
            } else if (c === '"') {
                guillemets = false;
            } else {
                cellule += c;
            }
        } else if (c === '"') {
            guillemets = true;
        } else if (c === sep) {
            ligne.push(cellule);
            cellule = '';
        } else if (c === '\n' || c === '\r') {
            if (c === '\r' && texte[i + 1] === '\n') i += 1;
            ligne.push(cellule);
            cellule = '';
            lignes.push(ligne);
            ligne = [];
        } else {
            cellule += c;
        }
    }

    if (cellule !== '' || ligne.length > 0) {
        ligne.push(cellule);
        lignes.push(ligne);
    }

    const entetes = (lignes.shift() ?? []).map((e) => e.trim());

    return lignes
        .filter((l) => l.some((c) => c.trim() !== ''))
        .map((l) => Object.fromEntries(entetes.map((e, i) => [e, (l[i] ?? '').trim()])));
}

// ───────────────────────── Dépendances ─────────────────────────

export interface ClientSql {
    query: (sql: string, parametres?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;
}

export interface Dependances {
    client: ClientSql;
    lireFichier: (chemin: string) => string;
    dossierRapports: string;
    ecrire: (ligne: string) => void;
    ecrireFichier: (chemin: string, contenu: string) => void;
    demander: (question: string) => Promise<string>;
    maintenant: () => Date;
}

function horodatage(date: Date): string {
    const d = (n: number) => String(n).padStart(2, '0');

    return (
        `${date.getFullYear()}${d(date.getMonth() + 1)}${d(date.getDate())}-` +
        `${d(date.getHours())}${d(date.getMinutes())}${d(date.getSeconds())}`
    );
}

function vide(v: unknown): boolean {
    return String(v ?? '').trim() === '';
}

// ───────────────────────── Étape 1 : préparer ─────────────────────────

export const COLONNES_CSV = [
    'id', 'nom', 'ville', 'decision',
    'horaire_osm', 'horaire_propose', 'horaire_actuel',
    'tarif_osm', 'prix_propose', 'prix_actuel',
    'fauteuil_osm', 'accessibilite_proposee', 'accessibilite_actuelle',
] as const;

interface EntreeOsm {
    id: number;
    nom: string;
    ville: string;
    horaires: string;
    gratuit: string; // = étiquette OSM « fee » (yes = PAYANT)
    fauteuil: string;
}

export async function preparer(chemin: string, deps: Dependances): Promise<void> {
    const entrees = JSON.parse(deps.lireFichier(chemin)) as EntreeOsm[];
    const ids = entrees.map((e) => Number(e.id));
    const actuels = new Map(
        (
            await deps.client.query(
                'SELECT id, horaire, prix, accessibilite FROM places WHERE id = ANY($1::int[]) AND "estActif" = true',
                [ids],
            )
        ).rows.map((r) => [Number(r.id), r]),
    );

    const lignes: string[] = [COLONNES_CSV.join(';')];
    let nbLieux = 0;
    const compte = { horaire: 0, prix: 0, accessibilite: 0, horaireIgnore: 0 };

    for (const e of entrees) {
        const base = actuels.get(Number(e.id));

        if (!base) continue;

        const horaire = convertirHoraires(e.horaires ?? '');
        const tarif = convertirTarif(e.gratuit ?? '');
        const acces = convertirAccessibilite(e.fauteuil ?? '');

        if ((e.horaires ?? '') !== '' && horaire === '') compte.horaireIgnore += 1;

        const propose = {
            horaire: vide(base.horaire) ? horaire : '',
            prix: vide(base.prix) ? tarif : '',
            acces: vide(base.accessibilite) ? acces : '',
        };

        if (!propose.horaire && !propose.prix && !propose.acces) continue;

        nbLieux += 1;
        if (propose.horaire) compte.horaire += 1;
        if (propose.prix) compte.prix += 1;
        if (propose.acces) compte.accessibilite += 1;

        lignes.push(
            [
                e.id, e.nom, e.ville, 'OUI',
                e.horaires, propose.horaire, base.horaire ?? '',
                e.gratuit, propose.prix, base.prix ?? '',
                e.fauteuil, propose.acces, base.accessibilite ?? '',
            ]
                .map(celluleCsv)
                .join(';'),
        );
    }

    const sortie = join(deps.dossierRapports, `infos-osm-${horodatage(deps.maintenant())}.csv`);

    deps.ecrireFichier(sortie, `﻿${lignes.join('\r\n')}\r\n`);
    deps.ecrire(`ÉTAPE PRÉPARER (lecture seule, aucune écriture dans la base).`);
    deps.ecrire(`Lieux avec au moins une info à ajouter : ${nbLieux}`);
    deps.ecrire(
        `  horaires : ${compte.horaire}   tarif : ${compte.prix}   accessibilité : ${compte.accessibilite}   ` +
        `(horaires OSM ignorés car trop complexes : ${compte.horaireIgnore})`,
    );
    deps.ecrire(`Fichier à relire : ${sortie}`);
    deps.ecrire('Colonne decision = OUI ou NON. Les valeurs « …_propose » peuvent être corrigées à la main.');
}

// ───────────────────────── Étape 2 : appliquer ─────────────────────────

interface Changement {
    id: number;
    nom: string;
    horaire: string;
    prix: string;
    accessibilite: string;
}

export async function appliquer(chemin: string, executer: boolean, deps: Dependances): Promise<void> {
    const lignes = analyserCsv(deps.lireFichier(chemin));
    const retenues = lignes.filter((l) => l.decision?.trim().toUpperCase() === 'OUI');
    const ids = retenues.map((l) => Number(l.id)).filter((n) => Number.isInteger(n) && n > 0);

    deps.ecrire(
        executer
            ? 'MODE ÉCRITURE demandé : une confirmation sera exigée.\n'
            : 'MODE À BLANC : aucune écriture dans la base de données.\n',
    );

    const actuels = new Map(
        (
            await deps.client.query(
                'SELECT id, nom, horaire, prix, accessibilite FROM places WHERE id = ANY($1::int[]) AND "estActif" = true',
                [ids],
            )
        ).rows.map((r) => [Number(r.id), r]),
    );

    const changements: Changement[] = [];

    for (const l of retenues) {
        const base = actuels.get(Number(l.id));

        if (!base) {
            deps.ecrire(`  ✗ lieu ${l.id} : introuvable ou inactif, ignoré`);
            continue;
        }

        const c: Changement = {
            id: Number(l.id),
            nom: String(base.nom),
            horaire: vide(base.horaire) ? (l.horaire_propose ?? '').trim() : '',
            prix: vide(base.prix) ? (l.prix_propose ?? '').trim() : '',
            accessibilite: vide(base.accessibilite) ? (l.accessibilite_proposee ?? '').trim() : '',
        };

        if (!c.horaire && !c.prix && !c.accessibilite) {
            deps.ecrire(`  – lieu ${c.id} « ${c.nom} » : rien à ajouter (champs déjà remplis ou propositions vides)`);
            continue;
        }

        changements.push(c);
        deps.ecrire(
            `  ✓ lieu ${c.id} « ${c.nom} »` +
            `${c.horaire ? `\n      horaire : ${c.horaire}` : ''}` +
            `${c.prix ? `\n      prix : ${c.prix}` : ''}` +
            `${c.accessibilite ? `\n      accessibilité : ${c.accessibilite}` : ''}`,
        );
    }

    deps.ecrire(
        `\n${changements.length} lieu(x) à compléter ` +
        `(horaires ${changements.filter((c) => c.horaire).length}, ` +
        `prix ${changements.filter((c) => c.prix).length}, ` +
        `accessibilité ${changements.filter((c) => c.accessibilite).length}). ` +
        'Champs vides seulement, aucune valeur existante écrasée, aucune suppression.',
    );

    if (!executer) {
        deps.ecrire('À blanc terminé. Ajoutez --executer pour écrire (une confirmation sera demandée).');

        return;
    }

    if (changements.length === 0) {
        deps.ecrire('Rien à faire.');

        return;
    }

    const reponse = await deps.demander(
        `\nCompléter ${changements.length} lieu(x) ? Tapez ${MOT_CONFIRMATION} pour confirmer : `,
    );

    if (reponse.trim() !== MOT_CONFIRMATION) {
        deps.ecrire('Confirmation incorrecte : aucune écriture effectuée.');

        return;
    }

    const colonnes = (
        await deps.client.query(
            `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'places'`,
        )
    ).rows.map((r) => String(r.column_name));
    const avecMiseAJour = colonnes.includes('updatedAt');
    const horo = horodatage(deps.maintenant()).replace('-', '');
    const table = `places_infos_osm_${horo}`;
    const idsModifies = changements.map((c) => c.id);

    await deps.client.query('BEGIN');

    try {
        await deps.client.query('CREATE SCHEMA IF NOT EXISTS sauvegardes');
        await deps.client.query(
            `CREATE TABLE sauvegardes."${table}" AS
             SELECT id, horaire, prix, accessibilite FROM places WHERE id = ANY($1::int[])`,
            [idsModifies],
        );

        for (const c of changements) {
            await deps.client.query(
                `UPDATE places SET
                    horaire = CASE WHEN coalesce(btrim(horaire), '') = '' AND $2 <> '' THEN $2 ELSE horaire END,
                    prix = CASE WHEN coalesce(btrim(prix), '') = '' AND $3 <> '' THEN $3 ELSE prix END,
                    accessibilite = CASE WHEN coalesce(btrim(accessibilite), '') = '' AND $4 <> '' THEN $4 ELSE accessibilite END
                    ${avecMiseAJour ? ', "updatedAt" = now()' : ''}
                 WHERE id = $1`,
                [c.id, c.horaire, c.prix, c.accessibilite],
            );
        }

        await deps.client.query('COMMIT');
    } catch (error: unknown) {
        await deps.client.query('ROLLBACK').catch(() => undefined);
        throw error;
    }

    const journal = join(deps.dossierRapports, `journal-infos-osm-${horo}.json`);

    deps.ecrireFichier(journal, JSON.stringify({ sauvegarde: `sauvegardes.${table}`, source: 'OpenStreetMap (ODbL)', changements }, null, 2));
    deps.ecrire(`\nSauvegarde créée : sauvegardes.${table}`);
    deps.ecrire(`${changements.length} lieu(x) complété(s). Journal : ${journal}`);
}

// ───────────────────────── Programme principal ─────────────────────────

export async function executer(argv: string[], deps: Dependances): Promise<void> {
    let preparerChemin: string | null = null;
    let appliquerChemin: string | null = null;
    let executerEcriture = false;

    for (const a of argv) {
        if (a.startsWith('--preparer=')) preparerChemin = a.slice('--preparer='.length);
        else if (a.startsWith('--appliquer=')) appliquerChemin = a.slice('--appliquer='.length);
        else if (a === '--executer') executerEcriture = true;
        else throw new Error(`Option inconnue : ${a}`);
    }

    if (preparerChemin && !appliquerChemin && !executerEcriture) return preparer(preparerChemin, deps);
    if (appliquerChemin && !preparerChemin) return appliquer(appliquerChemin, executerEcriture, deps);

    throw new Error('Utilisez --preparer=<essai-osm.json> OU --appliquer=<infos-osm.csv> [--executer].');
}

async function principal(): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('dotenv').config({ quiet: true });

    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL est absente du fichier .env.');

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Client } = require('pg') as typeof import('pg');
    const client = new Client({
        connectionString: process.env.DATABASE_URL,
        ssl: process.env.DATABASE_SSL === 'false' ? undefined : { rejectUnauthorized: false },
    });

    await client.connect();

    try {
        await executer(process.argv.slice(2), {
            client: client as unknown as ClientSql,
            lireFichier: (chemin) => readFileSync(chemin, 'utf-8'),
            dossierRapports: join(process.cwd(), 'rapports-enrichissement'),
            ecrire: (ligne) => console.log(ligne),
            ecrireFichier: (chemin, contenu) => {
                mkdirSync(join(chemin, '..'), { recursive: true });
                writeFileSync(chemin, contenu, 'utf-8');
            },
            demander: async (question) => {
                // eslint-disable-next-line @typescript-eslint/no-require-imports
                const readline = require('node:readline/promises') as typeof import('node:readline/promises');
                const interface_ = readline.createInterface({ input: process.stdin, output: process.stdout });
                const reponse = await interface_.question(question);

                interface_.close();

                return reponse;
            },
            maintenant: () => new Date(),
        });
    } finally {
        await client.end();
    }
}

if (require.main === module) {
    principal().catch((error: unknown) => {
        console.error(`\nErreur : ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
    });
}
