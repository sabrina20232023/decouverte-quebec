/**
 * APPLICATION DE L'ENRICHISSEMENT VALIDÉ
 *
 * Applique EXACTEMENT les propositions que vous avez marquées « OUI » dans le CSV
 * produit par essai-enrichissement.ts (colonnes decision_texte / decision_image,
 * indépendantes : on peut valider le texte sans l'image, et inversement).
 * Aucun appel à Wikipédia, Wikidata ou Commons : tout vient du rapport .json
 * qui porte le même nom que le CSV.
 *
 * Garanties :
 *   - par défaut : MODE À BLANC (transaction READ ONLY, rien n'est écrit) ;
 *   - l'écriture exige --executer ET la saisie exacte de « ENRICHIR » ;
 *   - jamais de DELETE ; jamais d'écrasement : un lieu qui a déjà une description
 *     (ou un résumé) ou une image est ignoré pour cette partie ;
 *   - une ligne en erreur bloque toute écriture ;
 *   - avant d'écrire : copie des lieux concernés dans sauvegardes.places_enrichissement_<date> ;
 *   - un journal JSON liste les identifiants modifiés et le SQL de retour arrière.
 *
 * Règles de contenu :
 *   - TEXTE français : introduction Wikipédia raccourcie (colonne « texteCourt »), suivie de
 *     « Source : Wikipédia (CC BY-SA 4.0) — <lien> ». resume = version courte (≤ 280 car.).
 *   - TEXTE anglais : appliqué seulement s'il existe une traduction dans le fichier
 *     --textes-revus ; la mention devient « Traduit de Wikipédia en anglais (CC BY-SA 4.0) — <lien> ».
 *   - TEXTE revu à la main (mode « resume ») : « Adapté de Wikipédia (CC BY-SA 4.0) — <lien> ».
 *   - IMAGE : seulement statut OK (licence libre, auteur certain si la licence l'exige).
 *     Création d'une ligne place_images (image principale) ; Place.thumbnailUrl n'est jamais modifié.
 *     Statut par défaut : A_VERIFIER (non publique). Avec --public : VERIFIEE (publique).
 *   - Un auteur n'est jamais déduit : s'il est incertain, l'image est ignorée.
 *
 * Fichier --textes-revus (JSON) :
 *   { "498": { "texte": "…en français…", "mode": "traduction" },
 *     "413": { "texte": "…version resserrée…", "mode": "resume" } }
 *
 * Utilisation (depuis apps/backend) :
 *   npx tsx scripts/appliquer-enrichissement.ts --csv=rapports-enrichissement/essai-XXXX.csv
 *   npx tsx scripts/appliquer-enrichissement.ts --csv=... --textes-revus=rapports-enrichissement/textes-revus.json
 *   npx tsx scripts/appliquer-enrichissement.ts --csv=... --textes-revus=... --public --executer
 *
 * Variables .env : DATABASE_URL (obligatoire), DATABASE_SSL=false (base locale).
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';

import {
    auteurCertain,
    LONGUEUR_MAX_TEXTE,
    licenceExigeAuteur,
    raccourcirTexte,
    titreDepuisFichier,
    type Proposition,
} from './essai-enrichissement';
import { lireCsv } from './resume-simulations';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ClientSql {
    query(
        sql: string,
        parametres?: unknown[],
    ): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export interface DependancesApplication {
    client: ClientSql;
    lireFichier: (chemin: string) => string;
    ecrireFichier: (chemin: string, contenu: string) => void;
    confirmer: (question: string) => Promise<string>;
    ecrire: (ligne: string) => void;
    dossierJournaux: string;
    maintenant: () => Date;
}

interface Options {
    csv: string;
    textesRevus: string | null;
    executer: boolean;
    publique: boolean;
}

export type ModeTexte = 'extrait' | 'traduction' | 'resume';

export interface TexteRevu {
    texte: string;
    mode: 'traduction' | 'resume';
}

type Action = 'ecrire' | 'ignore' | 'rien' | 'erreur';

export interface ElementPlan {
    id: number;
    nom: string;
    texte: Action;
    image: Action;
    detail: string[];
    proposition: Proposition | null;
    texteFinal: string;
    mode: ModeTexte | null;
}

export interface LigneBase {
    id: number;
    nom: string;
    description: string;
    resume: string;
    wikidataId: string;
    estActif: boolean;
    nbImages: number;
}

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

export function lireArguments(argv: string[]): Options {
    const options: Options = { csv: '', textesRevus: null, executer: false, publique: false };

    for (const argument of argv) {
        if (argument.startsWith('--csv=')) {
            options.csv = argument.slice('--csv='.length);
        } else if (argument.startsWith('--textes-revus=')) {
            options.textesRevus = argument.slice('--textes-revus='.length) || null;
        } else if (argument === '--executer') {
            options.executer = true;
        } else if (argument === '--public') {
            options.publique = true;
        } else {
            throw new Error(`Option inconnue : ${argument}`);
        }
    }

    if (!options.csv.toLowerCase().endsWith('.csv')) {
        throw new Error('Indiquez le CSV à appliquer : --csv=rapports-enrichissement/essai-XXXX.csv');
    }

    return options;
}

export function lireTextesRevus(contenu: string): Map<number, TexteRevu> {
    const brut = JSON.parse(contenu) as unknown;

    if (brut === null || typeof brut !== 'object' || Array.isArray(brut)) {
        throw new Error('Le fichier --textes-revus doit être un objet { "<id>": { texte, mode } }.');
    }

    const revus = new Map<number, TexteRevu>();

    for (const [cle, valeur] of Object.entries(brut as Record<string, unknown>)) {
        const id = Number(cle);
        const entree = valeur as { texte?: unknown; mode?: unknown } | null;
        const texte = typeof entree?.texte === 'string' ? entree.texte.replace(/\s+/g, ' ').trim() : '';

        if (!Number.isInteger(id) || (entree?.mode !== 'traduction' && entree?.mode !== 'resume')) {
            throw new Error(`textes-revus : entrée invalide pour « ${cle} » (mode attendu : traduction ou resume).`);
        }

        if (texte.length < 60 || texte.length > 1200) {
            throw new Error(`textes-revus : le texte de « ${cle} » doit faire entre 60 et 1200 caractères.`);
        }

        revus.set(id, { texte, mode: entree.mode });
    }

    return revus;
}

// ---------------------------------------------------------------------------
// Règles de contenu
// ---------------------------------------------------------------------------

const DECISIONS_OUI = new Set(['OUI', 'O', 'YES', 'Y', 'X', '1']);
const LONGUEUR_RESUME = 280;
const LONGUEUR_MIN_TEXTE = 60;

export function estOui(valeur: string | undefined): boolean {
    return DECISIONS_OUI.has((valeur ?? '').trim().toUpperCase());
}

export function creerResume(texte: string): string {
    if (texte.length <= LONGUEUR_RESUME) {
        return texte;
    }

    const debut = texte.slice(0, LONGUEUR_RESUME + 1);
    const phrase = Math.max(debut.lastIndexOf('. '), debut.lastIndexOf('! '), debut.lastIndexOf('? '));

    if (phrase >= 100) {
        return debut.slice(0, phrase + 1).trim();
    }

    const espace = debut.lastIndexOf(' ');

    return `${debut.slice(0, espace > 0 ? espace : LONGUEUR_RESUME).trim()}…`;
}

const MENTIONS: Record<ModeTexte, string> = {
    extrait: 'Source : Wikipédia',
    resume: 'Adapté de Wikipédia',
    traduction: 'Traduit de Wikipédia en anglais',
};

/** Format reconnu par la fenêtre du lieu pour afficher le crédit avec ses liens. */
export function composerDescription(texte: string, urlArticle: string, mode: ModeTexte = 'extrait'): string {
    return `${texte.trim()}\n\n${MENTIONS[mode]} (CC BY-SA 4.0) — ${urlArticle}`;
}

export function urlImageSansParametres(url: string): string {
    return url.split('?')[0];
}

function urlImageAutorisee(url: string): boolean {
    return /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(url);
}

function urlArticleAutorisee(url: string): boolean {
    return /^https:\/\/[a-z-]{2,12}\.wikipedia\.org\/wiki\//.test(url);
}

// ---------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------

export function planifier(
    lignesCsv: Array<Record<string, string>>,
    propositions: Proposition[],
    base: Map<number, LigneBase>,
    revus: Map<number, TexteRevu> = new Map(),
): ElementPlan[] {
    const plan: ElementPlan[] = [];
    const parId = new Map(propositions.map((p) => [p.id, p]));
    const vus = new Set<number>();

    for (const ligne of lignesCsv) {
        const veutTexte = estOui(ligne.decision_texte);
        const veutImage = estOui(ligne.decision_image);

        if (!veutTexte && !veutImage) {
            continue;
        }

        const id = Number(ligne.id);
        const element: ElementPlan = {
            id,
            nom: ligne.nom ?? '',
            texte: 'rien',
            image: 'rien',
            detail: [],
            proposition: parId.get(id) ?? null,
            texteFinal: '',
            mode: null,
        };

        plan.push(element);

        const erreur = (message: string): void => {
            element.texte = veutTexte ? 'erreur' : element.texte;
            element.image = veutImage ? 'erreur' : element.image;
            element.detail.push(message);
        };

        if (!Number.isInteger(id) || vus.has(id)) {
            erreur(vus.has(id) ? 'identifiant en double dans le CSV' : 'identifiant invalide');
            continue;
        }

        vus.add(id);

        const proposition = element.proposition;
        const lieu = base.get(id);

        if (!proposition) {
            erreur(`lieu ${id} absent du rapport .json`);
            continue;
        }

        if (!lieu || !lieu.estActif) {
            erreur('lieu introuvable ou inactif en base');
            continue;
        }

        if (lieu.nom.trim() !== proposition.nom.trim() || proposition.nom.trim() !== (ligne.nom ?? '').trim()) {
            erreur("le nom du lieu ne correspond plus (CSV, rapport ou base) : refaites l'essai");
            continue;
        }

        // Un lieu sans identifiant Wikidata (recherche ciblée de photos) accepte celui de la proposition.
        if (lieu.wikidataId.trim() !== '' && lieu.wikidataId.trim() !== proposition.wikidataId.trim()) {
            erreur("l'identifiant Wikidata ne correspond plus : refaites l'essai");
            continue;
        }

        // --- Texte --------------------------------------------------------
        if (veutTexte) {
            const revu = revus.get(id);
            const articleExiste = proposition.statutTexte === 'FR' || proposition.statutTexte === 'EN_SEULEMENT';

            if (lieu.description.trim() !== '' || lieu.resume.trim() !== '') {
                element.texte = 'ignore';
                element.detail.push('texte ignoré : le lieu a déjà une description (conservée)');
            } else if (!articleExiste || !urlArticleAutorisee(proposition.urlArticle)) {
                element.texte = 'ignore';
                element.detail.push(`texte ignoré : pas d'article source exploitable (${proposition.statutTexte})`);
            } else if (revu) {
                if (revu.mode === 'traduction' && proposition.langue !== 'en') {
                    element.texte = 'erreur';
                    element.detail.push('traduction fournie pour un article qui n\'est pas en anglais');
                } else {
                    element.texte = 'ecrire';
                    element.texteFinal = revu.texte;
                    element.mode = revu.mode;
                }
            } else if (proposition.statutTexte === 'EN_SEULEMENT') {
                element.texte = 'ignore';
                element.detail.push('texte anglais ignoré : aucune traduction fournie (--textes-revus)');
            } else {
                const court =
                    proposition.texteCourt?.trim() ||
                    raccourcirTexte(proposition.texte, LONGUEUR_MAX_TEXTE).texte;

                if (court.length < LONGUEUR_MIN_TEXTE) {
                    element.texte = 'ignore';
                    element.detail.push('texte ignoré : trop court');
                } else {
                    element.texte = 'ecrire';
                    element.texteFinal = court;
                    element.mode = 'extrait';
                }
            }
        }

        // --- Image --------------------------------------------------------
        if (veutImage) {
            const auteur = auteurCertain(proposition.auteur ?? '');

            if (lieu.nbImages > 0) {
                element.image = 'ignore';
                element.detail.push('image ignorée : le lieu a déjà une image (conservée)');
            } else if (proposition.statutImage !== 'OK' || !proposition.urlImage || !proposition.licence) {
                element.image = 'ignore';
                element.detail.push(`image ignorée : statut ${proposition.statutImage} (seul OK est appliqué)`);
            } else if (!urlImageAutorisee(proposition.urlImage)) {
                element.image = 'erreur';
                element.detail.push("adresse d'image hors de Wikimedia : refusée");
            } else if (licenceExigeAuteur(proposition.licence) && !auteur) {
                element.image = 'ignore';
                element.detail.push('image ignorée : auteur incertain (jamais deviné)');
            } else {
                element.image = 'ecrire';
            }
        }
    }

    return plan;
}

// ---------------------------------------------------------------------------
// Écriture
// ---------------------------------------------------------------------------

interface ColonneImage {
    nom: string;
    sansDefaut: boolean;
    type: string;
}

function identifiantSql(valeur: string): string {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(valeur)) {
        throw new Error(`identifiant SQL suspect : ${valeur}`);
    }

    return `"${valeur}"`;
}

async function lireColonnesImages(client: ClientSql): Promise<Map<string, ColonneImage>> {
    const lignes = (
        await client.query(
            `SELECT column_name, column_default, udt_name
             FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'place_images'`,
        )
    ).rows;

    return new Map(
        lignes.map((l) => [
            String(l.column_name),
            {
                nom: String(l.column_name),
                sansDefaut: l.column_default === null || l.column_default === undefined,
                type: String(l.udt_name),
            },
        ]),
    );
}

async function insererImage(
    client: ClientSql,
    colonnes: Map<string, ColonneImage>,
    placeId: number,
    p: Proposition,
    statut: string,
): Promise<number> {
    const colonneStatut = colonnes.get('statut');

    if (!colonneStatut) {
        throw new Error('colonne place_images.statut introuvable');
    }

    const supplementaires = ['createdAt', 'updatedAt'].filter((nom) => colonnes.get(nom)?.sansDefaut);

    const resultat = await client.query(
        `INSERT INTO place_images
            ("placeId", url, titre, "altText", ordre, "estImagePrincipale",
             source, "sourceUrl", auteur, licence, statut${supplementaires
            .map((nom) => `, ${identifiantSql(nom)}`)
            .join('')})
         VALUES ($1, $2, $3, $4, 1, true, 'Wikimedia Commons', $5, $6, $7,
                 $8::${identifiantSql(colonneStatut.type)}${supplementaires.map(() => ', now()').join('')})
         RETURNING id`,
        [
            placeId,
            urlImageSansParametres(p.urlImage),
            titreDepuisFichier(p.fichierCommons) || p.nom,
            `Photographie de ${p.nom}`,
            p.urlPageCommons,
            auteurCertain(p.auteur ?? ''),
            p.licence,
            statut,
        ],
    );

    const id = Number(resultat.rows[0]?.id);

    if (!Number.isInteger(id)) {
        throw new Error("l'insertion de l'image n'a pas renvoyé d'identifiant");
    }

    return id;
}

function horodatage(date: Date): string {
    const d = (n: number) => String(n).padStart(2, '0');

    return (
        `${date.getFullYear()}${d(date.getMonth() + 1)}${d(date.getDate())}` +
        `${d(date.getHours())}${d(date.getMinutes())}${d(date.getSeconds())}`
    );
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

export async function executer(argv: string[], deps: DependancesApplication): Promise<void> {
    const options = lireArguments(argv);
    const lignesCsv = lireCsv(deps.lireFichier(options.csv));
    const cheminJson = options.csv.replace(/\.csv$/i, '.json');
    const propositions = JSON.parse(deps.lireFichier(cheminJson)) as Proposition[];
    const revus = options.textesRevus
        ? lireTextesRevus(deps.lireFichier(options.textesRevus))
        : new Map<number, TexteRevu>();

    const identifiants = [
        ...new Set(
            lignesCsv
                .filter((l) => estOui(l.decision_texte) || estOui(l.decision_image))
                .map((l) => Number(l.id))
                .filter((id) => Number.isInteger(id)),
        ),
    ];

    if (identifiants.length === 0) {
        deps.ecrire('Aucune ligne « OUI » dans le CSV. Rien à faire.');

        return;
    }

    deps.ecrire(
        options.executer
            ? "MODE ÉCRITURE demandé (--executer) : le plan s'affiche d'abord, puis une confirmation est exigée."
            : 'MODE À BLANC : aucune écriture dans la base de données.',
    );

    // Lecture (transaction READ ONLY) ---------------------------------------
    await deps.client.query('BEGIN READ ONLY');

    let plan: ElementPlan[];
    let colonnesImages: Map<string, ColonneImage>;

    try {
        const lignesBase = (
            await deps.client.query(
                `SELECT p.id, p.nom, p."wikidataId", p."estActif", p.description, p.resume,
                        (SELECT count(*) FROM place_images i WHERE i."placeId" = p.id)::int
                          + (CASE WHEN coalesce(btrim(p."thumbnailUrl"), '') <> '' THEN 1 ELSE 0 END)
                          AS "nbImages"
                 FROM places p
                 WHERE p.id = ANY($1::int[])`,
                [identifiants],
            )
        ).rows;

        const base = new Map<number, LigneBase>(
            lignesBase.map((l) => [
                Number(l.id),
                {
                    id: Number(l.id),
                    nom: String(l.nom ?? ''),
                    description: String(l.description ?? ''),
                    resume: String(l.resume ?? ''),
                    wikidataId: String(l.wikidataId ?? ''),
                    estActif: l.estActif === true,
                    nbImages: Number(l.nbImages ?? 0),
                },
            ]),
        );

        plan = planifier(lignesCsv, propositions, base, revus);
        colonnesImages = await lireColonnesImages(deps.client);
    } finally {
        await deps.client.query('ROLLBACK');
    }

    console.table(
        plan.map((e) => ({
            id: e.id,
            nom: e.nom,
            texte: e.texte,
            mode: e.mode ?? '',
            image: e.image,
            aperçu: e.texteFinal.slice(0, 70),
            détail: e.detail.join(' ; '),
        })),
    );

    const nbTextes = plan.filter((e) => e.texte === 'ecrire').length;
    const nbImages = plan.filter((e) => e.image === 'ecrire').length;
    const nbErreurs = plan.filter((e) => e.texte === 'erreur' || e.image === 'erreur').length;
    const statutImage = options.publique ? 'VERIFIEE' : 'A_VERIFIER';

    deps.ecrire(
        `\nÀ écrire : ${nbTextes} texte(s), ${nbImages} image(s) (statut ${statutImage}). ` +
        `Erreurs : ${nbErreurs}.`,
    );

    if (!options.executer) {
        deps.ecrire('À blanc terminé. Ajoutez --executer pour écrire (une confirmation sera demandée).');

        return;
    }

    if (nbErreurs > 0) {
        deps.ecrire(
            `\n${nbErreurs} ligne(s) en erreur : aucune écriture n'est faite tant qu'il en reste. ` +
            "Corrigez le CSV (mettez NON ou refaites l'essai), puis relancez.",
        );

        return;
    }

    if (nbTextes + nbImages === 0) {
        deps.ecrire('Rien à écrire.');

        return;
    }

    if (nbImages > 0 && !colonnesImages.has('statut')) {
        deps.ecrire('Table place_images inattendue (colonne statut absente) : aucune écriture.');

        return;
    }

    const reponse = await deps.confirmer(
        `\nPour écrire ${nbTextes} texte(s) et ${nbImages} image(s) (${statutImage}), tapez exactement « ENRICHIR » : `,
    );

    if (reponse.trim() !== 'ENRICHIR') {
        deps.ecrire('Confirmation incorrecte : aucune écriture effectuée.');

        return;
    }

    // Sauvegarde ------------------------------------------------------------
    const horo = horodatage(deps.maintenant());
    const aModifier = plan.filter((e) => e.texte === 'ecrire' || e.image === 'ecrire');
    const idsSql = aModifier.map((e) => Math.trunc(e.id)).join(', ');
    const tableSauvegarde = `places_enrichissement_${horo}`;

    await deps.client.query('BEGIN');

    try {
        await deps.client.query('CREATE SCHEMA IF NOT EXISTS sauvegardes');
        await deps.client.query(
            `CREATE TABLE sauvegardes.${identifiantSql(tableSauvegarde)} AS
             SELECT * FROM places WHERE id IN (${idsSql})`,
        );
        await deps.client.query('COMMIT');
    } catch (error: unknown) {
        await deps.client.query('ROLLBACK').catch(() => undefined);
        deps.ecrire(
            `Sauvegarde impossible (${error instanceof Error ? error.message : String(error)}) : ` +
            'aucune écriture effectuée.',
        );

        return;
    }

    deps.ecrire(`Sauvegarde créée : sauvegardes.${tableSauvegarde}`);

    // Écriture --------------------------------------------------------------
    const textesEcrits: Array<{ id: number; mode: ModeTexte }> = [];
    const imagesCreees: Array<{ placeId: number; imageId: number }> = [];
    const echecs: Array<{ id: number; nom: string; erreur: string }> = [];
    const chemin = join(deps.dossierJournaux, `enrichissement-${horo}.json`);

    const ecrireJournal = (): void => {
        const idsTextes = textesEcrits.map((t) => t.id).join(', ');
        const idsImages = imagesCreees.map((i) => i.imageId).join(', ');

        deps.ecrireFichier(
            chemin,
            JSON.stringify(
                {
                    csv: options.csv,
                    textesRevus: options.textesRevus,
                    sauvegarde: `sauvegardes.${tableSauvegarde}`,
                    statutImage,
                    textesEcrits,
                    imagesCreees,
                    echecs,
                    // Retour arrière SANS suppression.
                    retourArriereTextes:
                        textesEcrits.length > 0
                            ? `UPDATE places p SET description = b.description, resume = b.resume, "updatedAt" = now() ` +
                            `FROM sauvegardes.${tableSauvegarde} b WHERE p.id = b.id AND p.id IN (${idsTextes});`
                            : null,
                    retourArriereImages:
                        imagesCreees.length > 0
                            ? `UPDATE place_images SET statut = 'REJETEE', "estImagePrincipale" = false WHERE id IN (${idsImages});`
                            : null,
                },
                null,
                2,
            ),
        );
    };

    ecrireJournal();

    for (const element of aModifier) {
        const p = element.proposition as Proposition;

        await deps.client.query('BEGIN');

        try {
            let texteEcrit = false;
            let imageId: number | null = null;

            if (element.texte === 'ecrire' && element.mode) {
                const maj = await deps.client.query(
                    `UPDATE places
                     SET description = $2, resume = $3, "updatedAt" = now()
                     WHERE id = $1
                       AND coalesce(btrim(description), '') = ''
                       AND coalesce(btrim(resume), '') = ''
                     RETURNING id`,
                    [
                        element.id,
                        composerDescription(element.texteFinal, p.urlArticle, element.mode),
                        creerResume(element.texteFinal),
                    ],
                );

                if (maj.rows.length !== 1) {
                    throw new Error('le lieu a reçu une description entre-temps : texte non écrit');
                }

                texteEcrit = true;
            }

            if (element.image === 'ecrire') {
                imageId = await insererImage(deps.client, colonnesImages, element.id, p, statutImage);
            }

            await deps.client.query('COMMIT');

            if (texteEcrit && element.mode) {
                textesEcrits.push({ id: element.id, mode: element.mode });
            }

            if (imageId !== null) {
                imagesCreees.push({ placeId: element.id, imageId });
            }
        } catch (error: unknown) {
            await deps.client.query('ROLLBACK').catch(() => undefined);
            echecs.push({
                id: element.id,
                nom: element.nom,
                erreur: error instanceof Error ? error.message : String(error),
            });
        }

        ecrireJournal();
    }

    deps.ecrire(
        `\n${textesEcrits.length} texte(s) et ${imagesCreees.length} image(s) écrits, ` +
        `${echecs.length} échec(s). Journal : ${chemin}`,
    );

    for (const echec of echecs) {
        deps.ecrire(`  ✗ ${echec.nom} : ${echec.erreur}`);
    }
}

// ---------------------------------------------------------------------------
// Point d'entrée
// ---------------------------------------------------------------------------

async function principal(): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('dotenv').config();

    if (!process.env.DATABASE_URL) {
        throw new Error('DATABASE_URL est absente du fichier .env.');
    }

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Client } = require('pg') as typeof import('pg');
    const client = new Client({
        connectionString: process.env.DATABASE_URL,
        ssl: process.env.DATABASE_SSL === 'false' ? undefined : { rejectUnauthorized: false },
    });

    await client.connect();

    const entree = createInterface({ input: process.stdin, output: process.stdout });

    try {
        await executer(process.argv.slice(2), {
            client,
            lireFichier: (chemin) => readFileSync(chemin, 'utf-8'),
            ecrireFichier: (chemin, contenu) => {
                mkdirSync(dirname(chemin), { recursive: true });
                writeFileSync(chemin, contenu, 'utf-8');
            },
            confirmer: (question) => entree.question(question),
            ecrire: (ligne) => console.log(ligne),
            dossierJournaux: join(process.cwd(), 'rapports-enrichissement'),
            maintenant: () => new Date(),
        });
    } finally {
        entree.close();
        await client.end();
    }
}

if (require.main === module) {
    principal().catch((error: unknown) => {
        console.error(`\nErreur : ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
    });
}
