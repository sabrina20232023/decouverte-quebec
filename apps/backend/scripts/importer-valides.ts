/**
 * IMPORT DES LIEUX VALIDÉS
 *
 * Importe EXACTEMENT les lieux marqués « OUI » dans validation.csv, avec les
 * données enregistrées dans le rapport de simulation : aucune nouvelle sélection
 * automatique, aucun appel à Geoapify, Wikipédia ou Wikimedia (l'enrichissement
 * des descriptions et des images est une étape distincte).
 *
 * Garanties :
 *   - par défaut : MODE À BLANC. Rien n'est écrit (transaction READ ONLY) ;
 *   - l'écriture exige --executer ET la saisie d'une confirmation ;
 *   - uniquement des INSERT : aucun lieu existant n'est modifié ni supprimé ;
 *   - un lieu déjà présent (même identifiant Geoapify) ou ressemblant à un lieu
 *     existant (même nom à proximité) est ignoré, jamais écrasé ;
 *   - chaque lieu est enregistré dans sa propre transaction (lieu + liens + activités) ;
 *   - un journal JSON des lieux créés est écrit dans rapports-import/.
 *
 * Utilisation (depuis apps/backend) :
 *   npx tsx scripts/importer-valides.ts quebec bas-saint-laurent            (à blanc)
 *   npx tsx scripts/importer-valides.ts quebec bas-saint-laurent --executer
 *   npx tsx scripts/importer-valides.ts --toutes                            (à blanc)
 *
 * Options : --csv=chemin (défaut rapports-simulation/validation.csv)
 *           --max=N (plafond ; par défaut : cible de la région − lieux déjà présents)
 *           --inactifs (crée les lieux avec estActif=false ; le journal contient activationSql)
 *
 * Variables .env : DATABASE_URL (obligatoire), DATABASE_SSL=false (base locale).
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline/promises';

import {
    LieuExistant,
    construireAdresse,
    creerSlugDeBase,
    determinerActiviteSlugs,
    trouverDoublonProbable,
} from '../apps/places-service/src/import/import-regles';
import { lireCsv, type CandidatRapport, type Rapport } from './resume-simulations';

// ---------------------------------------------------------------------------
// Dépendances injectables (tests)
// ---------------------------------------------------------------------------

export interface ClientSql {
    query(
        sql: string,
        parametres?: unknown[],
    ): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export interface DependancesImport {
    client: ClientSql;
    lireFichier: (chemin: string) => string;
    ecrireJournal: (chemin: string, contenu: string) => void;
    confirmer: (question: string) => Promise<string>;
    ecrire: (ligne: string) => void;
    dossierJournaux: string;
    maintenant: () => Date;
}

interface Options {
    toutes: boolean;
    provinceSlug?: string;
    regionSlug?: string;
    executer: boolean;
    csv: string;
    /** null = plafond automatique : cible de la région − lieux déjà présents. */
    max: number | null;
    inactifs: boolean;
}

export function lireArguments(argv: string[]): Options {
    const options: Options = {
        toutes: false,
        executer: false,
        csv: join('rapports-simulation', 'validation.csv'),
        max: null,
        inactifs: false,
    };
    const positionnels: string[] = [];

    for (const argument of argv) {
        if (argument === '--toutes') {
            options.toutes = true;
        } else if (argument === '--executer') {
            options.executer = true;
        } else if (argument.startsWith('--csv=')) {
            options.csv = argument.slice('--csv='.length);
        } else if (argument === '--inactifs') {
            options.inactifs = true;
        } else if (argument.startsWith('--max=')) {
            options.max = Number(argument.slice('--max='.length));
        } else if (argument.startsWith('--')) {
            throw new Error(`Option inconnue : ${argument}`);
        } else {
            positionnels.push(argument);
        }
    }

    [options.provinceSlug, options.regionSlug] = positionnels;

    if (options.max !== null && (!Number.isInteger(options.max) || options.max < 1)) {
        throw new Error('--max doit être un entier ≥ 1.');
    }

    if (options.toutes && options.executer) {
        throw new Error('--toutes est réservé au mode à blanc : importez une région à la fois (--executer).');
    }

    if (!options.toutes && (!options.provinceSlug || !options.regionSlug)) {
        throw new Error(
            'Indiquez <province> <région> (ex. quebec bas-saint-laurent) ou --toutes.',
        );
    }

    return options;
}

// ---------------------------------------------------------------------------
// Plan d'import
// ---------------------------------------------------------------------------

type Action = 'creer' | 'existant' | 'doublon' | 'erreur';

interface LigneApprouvee {
    regionCle: string; // « province/région »
    placeId: string;
    rapport: string;
    /** Valeurs lues dans le CSV, comparées au rapport JSON avant toute écriture. */
    nom: string;
    categorie: string;
    score: string;
    latitude: string;
    longitude: string;
}

interface Planifie {
    ligne: LigneApprouvee;
    candidat: CandidatRapport | null;
    action: Action;
    detail: string;
}

const DECISIONS_OUI = new Set(['OUI', 'O', 'YES', 'Y', 'X', '1']);

export function lignesApprouvees(texteCsv: string): LigneApprouvee[] {
    return lireCsv(texteCsv)
        .filter((l) => DECISIONS_OUI.has((l.decision ?? '').trim().toUpperCase()))
        .map((l) => ({
            regionCle: (l.region ?? '').trim(),
            placeId: (l.place_id ?? '').trim(),
            rapport: (l.rapport ?? '').trim(),
            nom: l.nom ?? '',
            categorie: (l.categorie ?? '').trim(),
            score: (l.score ?? '').trim(),
            latitude: (l.latitude ?? '').trim(),
            longitude: (l.longitude ?? '').trim(),
        }))
        .filter((l) => l.regionCle && l.placeId && l.rapport);
}

function texteOuNull(valeur: unknown): string | null {
    return typeof valeur === 'string' && valeur.trim() !== '' ? valeur.trim() : null;
}

interface ContexteRegion {
    provinceId: number;
    regionId: number;
    categories: Map<string, number>;
    activites: Map<string, number>;
    existants: LieuExistant[];
    idsGeoapify: Set<string>;
    slugs: Set<string>;
}

async function chargerContexte(
    client: ClientSql,
    provinceSlug: string,
    regionSlug: string,
    slugs: Set<string>,
): Promise<ContexteRegion | string> {
    const province = (await client.query('SELECT id FROM provinces WHERE slug = $1', [provinceSlug])).rows[0];

    if (!province) {
        return `province « ${provinceSlug} » absente de la base`;
    }

    const region = (
        await client.query('SELECT id FROM regions WHERE "provinceId" = $1 AND slug = $2', [
            province.id,
            regionSlug,
        ])
    ).rows[0];

    if (!region) {
        return `région « ${provinceSlug}/${regionSlug} » absente de la base`;
    }

    const categories = new Map(
        (await client.query('SELECT id, slug FROM categories')).rows.map((r) => [String(r.slug), Number(r.id)]),
    );
    const activites = new Map(
        (await client.query('SELECT id, slug FROM activities')).rows.map((r) => [String(r.slug), Number(r.id)]),
    );
    const lieux = (
        await client.query(
            `SELECT pl.id, pl.nom, pl.latitude, pl.longitude, pl."regionId",
                    pl."sourceExterne", pl."sourceExterneId"
             FROM places pl JOIN regions r ON r.id = pl."regionId"
             WHERE r."provinceId" = $1`,
            [province.id],
        )
    ).rows;
    // Ensemble partagé entre les régions : deux lieux de régions différentes ne reçoivent pas le même slug.
    for (const ligne of (await client.query('SELECT slug FROM places')).rows) {
        slugs.add(String(ligne.slug));
    }

    const existants: LieuExistant[] = lieux.map((l) => ({
        id: Number(l.id),
        nom: String(l.nom),
        latitude: Number(l.latitude),
        longitude: Number(l.longitude),
        regionId: Number(l.regionId),
        sourceExterne: (l.sourceExterne as string | null) ?? null,
        sourceExterneId: (l.sourceExterneId as string | null) ?? null,
    }));

    return {
        provinceId: Number(province.id),
        regionId: Number(region.id),
        categories,
        activites,
        existants,
        idsGeoapify: new Set(
            existants
                .filter((l) => l.sourceExterne === 'geoapify' && l.sourceExterneId)
                .map((l) => l.sourceExterneId as string),
        ),
        slugs,
    };
}

export function slugUnique(nom: string, utilises: Set<string>): string {
    const base = creerSlugDeBase(nom);
    let slug = base;
    let compteur = 1;

    while (utilises.has(slug)) {
        compteur += 1;
        slug = `${base}-${compteur}`;
    }

    return slug;
}

function planifier(
    lignes: LigneApprouvee[],
    rapports: Map<string, Rapport>,
    contexte: ContexteRegion,
    maxOption: number | null,
    regionCle: string,
): Planifie[] {
    const plan: Planifie[] = [];
    const premier = lignes.map((l) => rapports.get(l.rapport)).find((r) => r);
    const cible = premier?.parametres.cible ?? 10;
    const dejaEnRegion = contexte.existants.filter((l) => l.regionId === contexte.regionId).length;
    const max = maxOption ?? Math.max(0, cible - dejaEnRegion);
    const existants = [...contexte.existants];
    const idsVus = new Set(contexte.idsGeoapify);
    let acreer = 0;

    for (const ligne of lignes) {
        const rapport = rapports.get(ligne.rapport);
        const candidat = rapport?.candidats.find((c) => c.placeId === ligne.placeId) ?? null;

        if (!candidat) {
            plan.push({ ligne, candidat, action: 'erreur', detail: `place_id introuvable dans ${ligne.rapport}` });
            continue;
        }

        if (candidat) {
            const differences: string[] = [];
            const proche = (texte: string, valeur: number): boolean =>
                texte === '' || Math.abs(Number(texte.replace(',', '.')) - valeur) < 1e-6;

            // Le nom du CSV peut avoir été modifié par Excel : on compare sans tenir compte des espaces.
            if (ligne.nom.trim() !== '' && ligne.nom.trim() !== candidat.nom.trim()) differences.push('nom');
            if (ligne.categorie !== '' && ligne.categorie !== candidat.categorie) differences.push('catégorie');
            if (!proche(ligne.score, candidat.score)) differences.push('score');
            if (!proche(ligne.latitude, candidat.latitude)) differences.push('latitude');
            if (!proche(ligne.longitude, candidat.longitude)) differences.push('longitude');

            if (differences.length > 0) {
                plan.push({
                    ligne,
                    candidat,
                    action: 'erreur',
                    detail: `le CSV ne correspond plus au rapport (${differences.join(', ')}) : régénérez le CSV et revalidez`,
                });
                continue;
            }
        }

        if (rapport && rapport.region !== regionCle) {
            plan.push({
                ligne,
                candidat,
                action: 'erreur',
                detail: `le rapport ${ligne.rapport} concerne « ${rapport.region} », pas « ${regionCle} »`,
            });
            continue;
        }

        if (!candidat.proprietes) {
            plan.push({
                ligne,
                candidat,
                action: 'erreur',
                detail: 'rapport ancien (sans adresse ni site web) : relancer la simulation puis resume-simulations',
            });
            continue;
        }

        if (!Number.isFinite(candidat.latitude) || !Number.isFinite(candidat.longitude) || !candidat.nom?.trim()) {
            plan.push({ ligne, candidat, action: 'erreur', detail: 'nom ou coordonnées invalides' });
            continue;
        }

        if (!contexte.categories.has(candidat.categorie)) {
            plan.push({
                ligne,
                candidat,
                action: 'erreur',
                detail: `catégorie « ${candidat.categorie} » absente de la table categories`,
            });
            continue;
        }

        if (idsVus.has(candidat.placeId)) {
            plan.push({ ligne, candidat, action: 'existant', detail: 'identifiant Geoapify déjà en base' });
            continue;
        }

        const doublon = trouverDoublonProbable(candidat.nom, candidat.latitude, candidat.longitude, existants);

        if (doublon) {
            plan.push({
                ligne,
                candidat,
                action: 'doublon',
                detail: `ressemble à #${doublon.id} « ${doublon.nom} » (${doublon.distanceM} m)`,
            });
            continue;
        }

        if (acreer >= max) {
            plan.push({ ligne, candidat, action: 'erreur', detail: `plafond de ${max} lieu(x) atteint (cible ${cible}, ${dejaEnRegion} déjà en région ; --max=N pour forcer)` });
            continue;
        }

        acreer += 1;
        idsVus.add(candidat.placeId);
        // Pour détecter aussi deux lieux approuvés qui se ressemblent entre eux.
        existants.push({
            id: -acreer,
            nom: candidat.nom,
            latitude: candidat.latitude,
            longitude: candidat.longitude,
            regionId: contexte.regionId,
            sourceExterne: 'geoapify',
            sourceExterneId: candidat.placeId,
        });
        plan.push({ ligne, candidat, action: 'creer', detail: '' });
    }

    return plan;
}

// ---------------------------------------------------------------------------
// Écriture
// ---------------------------------------------------------------------------

interface LieuCree {
    id: number;
    slug: string;
    nom: string;
    placeId: string;
    wikipedia: string | null;
}

async function creerLieu(
    client: ClientSql,
    candidat: CandidatRapport,
    contexte: ContexteRegion,
    actif: boolean,
): Promise<LieuCree> {
    const p = candidat.proprietes ?? {};
    const slug = slugUnique(candidat.nom, contexte.slugs);
    const adresse = construireAdresse(
        { street: texteOuNull(p.street) ?? undefined, housenumber: texteOuNull(p.housenumber) ?? undefined },
        candidat.nom,
    );
    const siteBrut = texteOuNull(p.website);
    const siteWeb = siteBrut && /^https?:\/\/[^\s]+$/i.test(siteBrut) ? siteBrut : null;

    await client.query('BEGIN');

    try {
        const insertion = await client.query(
            `INSERT INTO places
                (nom, slug, adresse, ville, "codePostal", latitude, longitude,
                 telephone, email, "siteWeb", "estGratuit", "estActif",
                 "sourceExterne", "sourceExterneId", "wikidataId",
                 "regionId", "categoryId", "updatedAt")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, false, $15,
                     'geoapify', $11, $12, $13, $14, now())
             RETURNING id`,
            [
                candidat.nom,
                slug,
                adresse,
                candidat.ville ?? texteOuNull(p.city) ?? texteOuNull(p.municipality),
                texteOuNull(p.postcode),
                candidat.latitude,
                candidat.longitude,
                texteOuNull(p.phone),
                texteOuNull(p.email),
                siteWeb,
                candidat.placeId,
                texteOuNull(p.wikidata),
                contexte.regionId,
                contexte.categories.get(candidat.categorie),
                actif,
            ],
        );
        const id = Number(insertion.rows[0]?.id);

        if (!Number.isInteger(id)) {
            throw new Error("l'insertion n'a pas renvoyé d'identifiant");
        }

        if (siteWeb) {
            await client.query(
                `INSERT INTO place_links (titre, url, type, ordre, "placeId", "updatedAt")
                 VALUES ('Site web (source Geoapify)', $1, 'OFFICIAL'::"PlaceLinkType", 1, $2, now())`,
                [siteWeb, id],
            );
        }

        const activites = determinerActiviteSlugs(candidat.categoriesGeoapify ?? [])
            .map((slugActivite) => contexte.activites.get(slugActivite))
            .filter((valeur): valeur is number => valeur !== undefined);

        for (const [index, idActivite] of activites.entries()) {
            await client.query(
                `INSERT INTO place_activities ("placeId", "activityId", ordre)
                 VALUES ($1, $2, $3) ON CONFLICT ("placeId", "activityId") DO NOTHING`,
                [id, idActivite, index + 1],
            );
        }

        await client.query('COMMIT');
        contexte.slugs.add(slug);
        contexte.idsGeoapify.add(candidat.placeId);

        return { id, slug, nom: candidat.nom, placeId: candidat.placeId, wikipedia: texteOuNull(p.wikipedia) };
    } catch (error: unknown) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
    }
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

function horodatage(date: Date): string {
    const d = (n: number) => String(n).padStart(2, '0');

    return (
        `${date.getFullYear()}${d(date.getMonth() + 1)}${d(date.getDate())}-` +
        `${d(date.getHours())}${d(date.getMinutes())}${d(date.getSeconds())}`
    );
}

export async function executer(argv: string[], deps: DependancesImport): Promise<void> {
    const options = lireArguments(argv);
    const lignes = lignesApprouvees(deps.lireFichier(options.csv));

    const regions = [...new Set(lignes.map((l) => l.regionCle))].filter(
        (cle) => options.toutes || cle === `${options.provinceSlug}/${options.regionSlug}`,
    );

    if (regions.length === 0) {
        deps.ecrire('Aucune ligne « OUI » pour cette sélection dans le CSV. Rien à faire.');

        return;
    }

    const rapports = new Map<string, Rapport>();
    const dossierCsv = dirname(options.csv);

    for (const nom of new Set(lignes.filter((l) => regions.includes(l.regionCle)).map((l) => l.rapport))) {
        rapports.set(nom, JSON.parse(deps.lireFichier(join(dossierCsv, nom))) as Rapport);
    }

    deps.ecrire(
        options.executer
            ? 'MODE ÉCRITURE demandé (--executer) : le plan s\'affiche d\'abord, puis une confirmation est exigée.'
            : 'MODE À BLANC : aucune écriture dans la base de données.',
    );

    // Plan (lecture seule) --------------------------------------------------
    await deps.client.query('BEGIN READ ONLY');

    const plans: Array<{ regionCle: string; plan: Planifie[]; contexte: ContexteRegion }> = [];
    const slugsPartages = new Set<string>();

    try {
        for (const regionCle of regions) {
            const [provinceSlug, regionSlug] = regionCle.split('/');
            const contexte = await chargerContexte(deps.client, provinceSlug, regionSlug, slugsPartages);

            if (typeof contexte === 'string') {
                deps.ecrire(`\n⚠ ${regionCle} : ${contexte}. Région ignorée.`);
                continue;
            }

            const plan = planifier(
                lignes.filter((l) => l.regionCle === regionCle),
                rapports,
                contexte,
                options.max,
                regionCle,
            );

            plans.push({ regionCle, plan, contexte });
        }
    } finally {
        await deps.client.query('ROLLBACK');
    }

    let totalACreer = 0;

    for (const { regionCle, plan } of plans) {
        const nombre = plan.filter((p) => p.action === 'creer').length;

        totalACreer += nombre;
        deps.ecrire(`\n=== ${regionCle} : ${nombre} lieu(x) à créer ===`);
        console.table(
            plan.map((p) => ({
                action: p.action,
                nom: p.candidat?.nom ?? p.ligne.placeId.slice(0, 12),
                ville: p.candidat?.ville ?? '',
                catégorie: p.candidat?.categorie ?? '',
                détail: p.detail,
            })),
        );
    }

    deps.ecrire(`\nTotal à créer : ${totalACreer}`);

    if (!options.executer) {
        deps.ecrire('À blanc terminé. Ajoutez --executer pour écrire (une confirmation sera demandée).');

        return;
    }

    const nbErreurs = plans.reduce((n, p) => n + p.plan.filter((e) => e.action === 'erreur').length, 0);

    if (nbErreurs > 0) {
        deps.ecrire(
            `\n${nbErreurs} ligne(s) en erreur : aucune écriture n'est faite tant qu'il en reste. ` +
            'Corrigez le CSV (mettez NON ou résolvez le détail indiqué), puis relancez.',
        );

        return;
    }

    if (totalACreer === 0) {
        deps.ecrire('Rien à écrire.');

        return;
    }

    const attendu = options.toutes ? 'IMPORTER TOUT' : `IMPORTER ${options.regionSlug}`;
    const reponse = await deps.confirmer(
        `\nPour écrire ${totalACreer} lieu(x) dans la base, tapez exactement « ${attendu} » : `,
    );

    if (reponse.trim() !== attendu) {
        deps.ecrire('Confirmation incorrecte : aucune écriture effectuée.');

        return;
    }

    // Écriture --------------------------------------------------------------
    for (const { regionCle, plan, contexte } of plans) {
        const crees: LieuCree[] = [];
        const echecs: Array<{ nom: string; erreur: string }> = [];

        const chemin = join(
            deps.dossierJournaux,
            `${regionCle.replace('/', '-')}-${horodatage(deps.maintenant())}.json`,
        );
        // Journal réécrit après CHAQUE lieu : une interruption ne fait jamais perdre les identifiants créés.
        const ecrireJournal = (): void => {
            const idsCrees = crees.map((c) => c.id);

            deps.ecrireJournal(
                chemin,
                JSON.stringify(
                    {
                        region: regionCle,
                        crees,
                        ignores: plan
                            .filter((p) => p.action !== 'creer')
                            .map((p) => ({ nom: p.candidat?.nom ?? p.ligne.placeId, action: p.action, detail: p.detail })),
                        echecs,
                        // Retour arrière SANS suppression (les favoris sont supprimés en cascade avec un lieu).
                        retourArriereSql:
                            idsCrees.length > 0
                                ? `UPDATE places SET "estActif" = false, "updatedAt" = now() WHERE id IN (${idsCrees.join(', ')});`
                                : null,
                        activationSql:
                            idsCrees.length > 0
                                ? `UPDATE places SET "estActif" = true, "updatedAt" = now() WHERE id IN (${idsCrees.join(', ')});`
                                : null,
                    },
                    null,
                    2,
                ),
            );
        };

        ecrireJournal();

        for (const element of plan.filter((p) => p.action === 'creer' && p.candidat)) {
            try {
                crees.push(
                    await creerLieu(deps.client, element.candidat as CandidatRapport, contexte, !options.inactifs),
                );
            } catch (error: unknown) {
                echecs.push({
                    nom: element.candidat?.nom ?? '?',
                    erreur: error instanceof Error ? error.message : String(error),
                });
            }

            ecrireJournal();
        }

        deps.ecrire(
            `\n${regionCle} : ${crees.length} créé(s), ${echecs.length} échec(s). Journal : ${chemin}`,
        );

        for (const echec of echecs) {
            deps.ecrire(`  ✗ ${echec.nom} : ${echec.erreur}`);
        }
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
            ecrireJournal: (chemin, contenu) => {
                mkdirSync(dirname(chemin), { recursive: true });
                writeFileSync(chemin, contenu, 'utf-8');
            },
            confirmer: (question) => entree.question(question),
            ecrire: (ligne) => console.log(ligne),
            dossierJournaux: join(process.cwd(), 'rapports-import'),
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