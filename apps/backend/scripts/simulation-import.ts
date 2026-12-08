/**
 * SIMULATION D'IMPORTATION — LECTURE SEULE
 *
 * Ce script n'écrit RIEN dans la base de données : la connexion est ouverte
 * dans une transaction `READ ONLY` (PostgreSQL refuse toute écriture) et
 * annulée à la fin. Il n'appelle ni Wikipédia ni Wikimedia ; il interroge
 * seulement Geoapify (quelques requêtes par région, voir quota ci-dessous).
 *
 * Il applique les mêmes règles que ImportService (import-regles.ts) et produit
 * un rapport : lieux qui seraient ajoutés, lieux déjà présents, doublons
 * probables, lieux attribués à une autre région, etc.
 *
 * Utilisation (depuis la racine du projet) :
 *
 *   npx tsx scripts/simulation-import.ts --liste
 *   npx tsx scripts/simulation-import.ts quebec bas-saint-laurent
 *   npx tsx scripts/simulation-import.ts quebec montreal --cible=15 --score-min=4
 *
 * Variables d'environnement lues dans .env :
 *   DATABASE_URL     (obligatoire) connexion PostgreSQL / Supabase
 *   GEOAPIFY_API_KEY (obligatoire, sauf avec --liste)
 *   GEOAPIFY_BASE_URL (facultative)
 *   DATABASE_SSL=false pour désactiver SSL (base locale seulement)
 *
 * Quota Geoapify : 5 requêtes (une par groupe de catégories) par point de recherche,
 * soit 5 pour la plupart des régions et jusqu'à 20 pour celles qui ont des points
 * supplémentaires (ex. Bas-Saint-Laurent)
 * simulée. Les requêtes sont limitées à 60 résultats chacune.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
    CandidatEvalue,
    FeatureGeoapify,
    LieuExistant,
    MAX_PARCS_NATIONAUX_PAR_DEFAUT,
    MAX_PAR_VILLE_PAR_DEFAUT,
    MAX_PAR_CATEGORIE_PAR_DEFAUT,
    SCORE_MINIMUM_PAR_DEFAUT,
    StatutCandidat,
    correspondAProvince,
    estFeatureValide,
    evaluerEtSelectionner,
} from '../apps/places-service/src/import/import-regles';
import {
    CIBLE_PAR_DEFAUT,
    REGIONS_A_IMPORTER,
    RegionImportConfig,
    listerPointsRecherche,
    listerRegionsDeProvince,
    trouverConfigRegion,
} from '../apps/places-service/src/import/regions-import.config';

// ---------------------------------------------------------------------------
// Dépendances injectables (pour les tests)
// ---------------------------------------------------------------------------

export interface DependancesSimulation {
    /** Exécute une requête SQL de lecture. */
    requeter: (
        sql: string,
        parametres?: unknown[],
    ) => Promise<Array<Record<string, unknown>>>;
    /** fetch (remplaçable pour les tests). */
    fetchFn: typeof fetch;
    cleGeoapify: string;
    urlGeoapify: string;
    /** Pause entre deux requêtes Geoapify, en millisecondes. */
    pauseMs: number;
    /** Dossier des rapports JSON (null : pas de fichier). */
    dossierRapports: string | null;
    ecrire: (ligne: string) => void;
}

const GROUPES_CATEGORIES: string[][] = [
    ['national_park'],
    ['heritage'],
    ['tourism'],
    ['natural'],
    ['entertainment'],
];

const RESULTATS_PAR_GROUPE = 60;


interface Options {
    liste: boolean;
    provinceSlug?: string;
    regionSlug?: string;
    cible?: number;
    scoreMin: number;
}

export function lireArguments(argv: string[]): Options {
    const options: Options = {
        liste: false,
        scoreMin: SCORE_MINIMUM_PAR_DEFAUT,
    };
    const positionnels: string[] = [];

    for (const argument of argv) {
        if (argument === '--liste') {
            options.liste = true;
        } else if (argument.startsWith('--cible=')) {
            options.cible = Number(argument.slice('--cible='.length));
        } else if (argument.startsWith('--score-min=')) {
            options.scoreMin = Number(argument.slice('--score-min='.length));
        } else if (argument.startsWith('--')) {
            throw new Error(`Option inconnue : ${argument}`);
        } else {
            positionnels.push(argument);
        }
    }

    [options.provinceSlug, options.regionSlug] = positionnels;

    if (
        (options.cible !== undefined &&
            (!Number.isInteger(options.cible) || options.cible < 1)) ||
        !Number.isFinite(options.scoreMin)
    ) {
        throw new Error('--cible doit être un entier ≥ 1 et --score-min un nombre.');
    }

    return options;
}

// ---------------------------------------------------------------------------
// Mode --liste : état des régions configurées par rapport à la base
// ---------------------------------------------------------------------------

async function afficherListe(deps: DependancesSimulation): Promise<void> {
    const lignes = await deps.requeter(
        `SELECT p.slug AS province, r.slug AS region, count(pl.id)::int AS lieux
         FROM regions r
         JOIN provinces p ON p.id = r."provinceId"
         LEFT JOIN places pl ON pl."regionId" = r.id
         GROUP BY p.slug, r.slug`,
    );

    const lieuxParRegion = new Map<string, number>();

    for (const ligne of lignes) {
        lieuxParRegion.set(`${ligne.province}/${ligne.region}`, Number(ligne.lieux));
    }

    deps.ecrire('Régions configurées (simulation : aucune écriture)\n');

    const tableau = REGIONS_A_IMPORTER.map((config) => {
        const cle = `${config.provinceSlug}/${config.regionSlug}`;
        const enBase = lieuxParRegion.has(cle);
        const lieux = lieuxParRegion.get(cle) ?? 0;

        return {
            province: config.provinceSlug,
            region: config.regionSlug,
            'en base': enBase ? 'oui' : 'NON (à créer)',
            lieux,
            cible: config.cibleLieux,
            'à ajouter': enBase ? Math.max(0, config.cibleLieux - lieux) : config.cibleLieux,
        };
    });

    console.table(tableau);
}

// ---------------------------------------------------------------------------
// Geoapify (lecture)
// ---------------------------------------------------------------------------

interface BilanGroupe {
    categories: string;
    recus: number;
    conserves: number;
    erreur?: string;
}

async function pause(ms: number): Promise<void> {
    if (ms > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, ms));
    }
}

async function collecterFeatures(
    config: RegionImportConfig,
    deps: DependancesSimulation,
): Promise<{ features: FeatureGeoapify[]; groupes: BilanGroupe[] }> {
    const features: FeatureGeoapify[] = [];
    const groupes: BilanGroupe[] = [];

    for (const point of listerPointsRecherche(config)) {
        for (const categories of GROUPES_CATEGORIES) {
            const bilan: BilanGroupe = {
                categories: `${point.nom} · ${categories.join(',')}`,
                recus: 0,
                conserves: 0,
            };

            try {
                const parametres = new URLSearchParams({
                    categories: categories.join(','),
                    filter: `circle:${point.longitude},${point.latitude},${point.rayonMetres}`,
                    bias: `proximity:${point.longitude},${point.latitude}`,
                    limit: String(RESULTATS_PAR_GROUPE),
                    offset: '0',
                    lang: 'fr',
                    apiKey: deps.cleGeoapify,
                });

                // Jusqu'à 3 essais (timeouts ponctuels de Geoapify).
                let recus: FeatureGeoapify[] = [];
                let derniereErreur: unknown;
                let reussi = false;

                for (let essai = 0; essai < 3 && !reussi; essai += 1) {
                    try {
                        // Dernier essai : requête allégée (groupes lents en grande ville).
                        parametres.set('limit', String(essai >= 2 ? 25 : RESULTATS_PAR_GROUPE));

                        const reponse = await deps.fetchFn(
                            `${deps.urlGeoapify}/places?${parametres.toString()}`,
                            { signal: AbortSignal.timeout(30_000) },
                        );

                        if (!reponse.ok) {
                            // Le message ne contient jamais l'URL, donc jamais la clé API.
                            throw new Error(`HTTP ${reponse.status}`);
                        }

                        const donnees = (await reponse.json()) as {
                            features?: FeatureGeoapify[];
                        };

                        recus = Array.isArray(donnees.features) ? donnees.features : [];
                        reussi = true;
                    } catch (error: unknown) {
                        derniereErreur = error;
                        await pause(deps.pauseMs * (essai + 1) + (essai > 0 ? 800 : 0));
                    }
                }

                if (!reussi) {
                    throw derniereErreur instanceof Error
                        ? derniereErreur
                        : new Error(String(derniereErreur));
                }

                bilan.recus = recus.length;

                const conserves = recus.filter(
                    (feature) =>
                        estFeatureValide(feature) &&
                        feature.properties.country_code?.toLowerCase() === 'ca' &&
                        correspondAProvince(feature.properties, config.provinceCode),
                );

                bilan.conserves = conserves.length;
                features.push(...conserves);
            } catch (error: unknown) {
                bilan.erreur = error instanceof Error ? error.message : String(error);
            }

            groupes.push(bilan);
            await pause(deps.pauseMs);
        }
    }

    return { features, groupes };
}

// ---------------------------------------------------------------------------
// Simulation d'une région
// ---------------------------------------------------------------------------

function formaterHorodatage(date: Date): string {
    const deuxChiffres = (n: number) => String(n).padStart(2, '0');

    return (
        `${date.getFullYear()}${deuxChiffres(date.getMonth() + 1)}${deuxChiffres(date.getDate())}-` +
        `${deuxChiffres(date.getHours())}${deuxChiffres(date.getMinutes())}${deuxChiffres(date.getSeconds())}`
    );
}

function resumerCandidat(candidat: CandidatEvalue) {
    return {
        nom: candidat.nom,
        ville: candidat.ville,
        categorie: candidat.categorieSlug,
        'catégories Geoapify': (candidat.feature?.properties?.categories ?? []).slice(0, 4).join(' '),
        score: candidat.score,
        'dist. centre (km)':
            candidat.distanceCentreM === null
                ? ''
                : (candidat.distanceCentreM / 1000).toFixed(1),
        wikipedia: candidat.feature?.properties?.wiki_and_media?.wikipedia ? 'oui' : '',
        'région attribuée': candidat.regionAttribuee ?? '',
        méthode: candidat.methodeAttribution ?? '',
        'doublon de': candidat.doublonDe
            ? `${candidat.doublonDe.id === null ? 'autre candidat' : '#' + candidat.doublonDe.id} ${candidat.doublonDe.nom} (${candidat.doublonDe.distanceM} m)`
            : '',
    };
}

/** Sous-ensemble des propriétés Geoapify conservé dans le rapport (utilisé à l'import). */
function extraireProprietes(candidat: CandidatEvalue) {
    const p = candidat.feature?.properties;

    return {
        name: p?.name ?? null,
        street: p?.street ?? null,
        housenumber: p?.housenumber ?? null,
        postcode: p?.postcode ?? null,
        city: p?.city ?? null,
        municipality: p?.municipality ?? null,
        state: p?.state ?? null,
        state_code: p?.state_code ?? null,
        website: p?.website ?? null,
        phone: p?.phone ?? p?.contact?.phone ?? null,
        email: p?.email ?? p?.contact?.email ?? null,
        wikidata: p?.wiki_and_media?.wikidata ?? null,
        wikipedia: p?.wiki_and_media?.wikipedia ?? null,
    };
}

export async function simulerRegion(
    options: Options,
    deps: DependancesSimulation,
): Promise<{ candidats: CandidatEvalue[] }> {
    if (!options.provinceSlug || !options.regionSlug) {
        throw new Error('Indiquez la province et la région : simulation-import.ts <province> <région>');
    }

    const config = trouverConfigRegion(options.provinceSlug, options.regionSlug);

    if (!config) {
        throw new Error(
            `Aucune configuration pour ${options.provinceSlug}/${options.regionSlug}. ` +
            `Utilisez --liste pour voir les régions configurées.`,
        );
    }

    const cible = options.cible ?? config.cibleLieux ?? CIBLE_PAR_DEFAUT;

    // --- Lecture de la base ---------------------------------------------
    const provinces = await deps.requeter(
        'SELECT id, code FROM provinces WHERE slug = $1',
        [config.provinceSlug],
    );
    const province = provinces[0];

    const regionsEnBase = province
        ? await deps.requeter(
            'SELECT id, slug FROM regions WHERE "provinceId" = $1',
            [province.id],
        )
        : [];

    const regionEnBase = regionsEnBase.find((r) => r.slug === config.regionSlug);

    const lignesExistantes = province
        ? await deps.requeter(
            `SELECT pl.id, pl.nom, pl.latitude, pl.longitude, pl."regionId",
                    pl."sourceExterne", pl."sourceExterneId"
             FROM places pl
             JOIN regions r ON r.id = pl."regionId"
             WHERE r."provinceId" = $1`,
            [province.id],
        )
        : [];

    const existants: LieuExistant[] = lignesExistantes.map((ligne) => ({
        id: Number(ligne.id),
        nom: String(ligne.nom),
        latitude: Number(ligne.latitude),
        longitude: Number(ligne.longitude),
        regionId: Number(ligne.regionId),
        sourceExterne: (ligne.sourceExterne as string | null) ?? null,
        sourceExterneId: (ligne.sourceExterneId as string | null) ?? null,
    }));

    // Comme l'import réel : seules les régions présentes en base reçoivent des
    // lieux, donc seules elles servent à l'attribution géographique.
    // Exception : si la région simulée n'existe pas encore, elle est ajoutée
    // pour l'aperçu (l'import réel la refuserait tant qu'elle n'est pas créée).
    const configsProvince = listerRegionsDeProvince(config.provinceSlug);
    const centres = configsProvince
        .filter(
            (c) =>
                regionsEnBase.some((r) => r.slug === c.regionSlug) ||
                c.regionSlug === config.regionSlug,
        )
        .flatMap((c) =>
            listerPointsRecherche(c).map((point) => ({
                slug: c.regionSlug,
                latitude: point.latitude,
                longitude: point.longitude,
            })),
        );
    const regionsAbsentes = configsProvince
        .filter((c) => !regionsEnBase.some((r) => r.slug === c.regionSlug))
        .map((c) => c.regionSlug);

    const regionId = regionEnBase ? Number(regionEnBase.id) : -1;
    const nbDansRegion = existants.filter((lieu) => lieu.regionId === regionId).length;

    deps.ecrire(`\nSIMULATION — ${config.regionNom} (${config.provinceSlug}/${config.regionSlug})`);
    deps.ecrire('Aucune écriture ne sera effectuée.\n');

    if (!province) {
        deps.ecrire(`⚠ La province "${config.provinceSlug}" n'existe pas encore en base.`);
    }

    if (province && !regionEnBase) {
        deps.ecrire(`⚠ La région "${config.regionSlug}" n'existe pas encore en base (voir scripts/sql/03-creation-provinces-regions.sql).`);
    }

    if (regionsAbsentes.length > 0 && regionEnBase) {
        deps.ecrire(`ℹ Régions configurées absentes de la base (ignorées pour l'attribution, comme à l'import réel) : ${regionsAbsentes.join(', ')}.`);
    }

    deps.ecrire(`Lieux déjà dans la région : ${nbDansRegion} — objectif : ${cible} — à ajouter au maximum : ${Math.max(0, cible - nbDansRegion)}`);

    if (nbDansRegion >= cible) {
        deps.ecrire('Objectif déjà atteint : un import réel n\'ajouterait rien et n\'appellerait pas Geoapify.');

        return { candidats: [] };
    }

    // --- Geoapify ---------------------------------------------------------
    const { features, groupes } = await collecterFeatures(config, deps);

    deps.ecrire('\nRequêtes Geoapify :');
    console.table(
        groupes.map((g) => ({
            catégories: g.categories,
            reçus: g.recus,
            conservés: g.conserves,
            erreur: g.erreur ?? '',
        })),
    );

    if (groupes.every((g) => g.erreur)) {
        throw new Error('Toutes les requêtes Geoapify ont échoué (clé API, quota ou réseau).');
    }

    // --- Évaluation -------------------------------------------------------
    const candidats = evaluerEtSelectionner(features, {
        regionSlug: config.regionSlug,
        centres,
        existants,
        regionId,
        cibleLieux: cible,
        scoreMinimum: options.scoreMin,
        maxParCategorie: MAX_PAR_CATEGORIE_PAR_DEFAUT,
        maxParcsNationaux: MAX_PARCS_NATIONAUX_PAR_DEFAUT,
        maxParVille: MAX_PAR_VILLE_PAR_DEFAUT,
        lieuxPhares: config.lieuxPhares,
    });

    const comptes = new Map<StatutCandidat, number>();

    for (const candidat of candidats) {
        comptes.set(candidat.statut, (comptes.get(candidat.statut) ?? 0) + 1);
    }

    deps.ecrire(`\nRésultats évalués : ${candidats.length}`);
    console.table(
        Array.from(comptes.entries()).map(([statut, nombre]) => ({ statut, nombre })),
    );

    const retenus = candidats.filter((c) => c.statut === 'retenu');

    // Les catégories internes utilisées doivent exister en base (sinon l'import réel échouerait).
    const categoriesEnBase = new Set(
        (await deps.requeter('SELECT slug FROM categories')).map((ligne) => String(ligne.slug)),
    );
    const categoriesManquantes = [
        ...new Set(retenus.map((c) => c.categorieSlug).filter((slug) => !categoriesEnBase.has(slug))),
    ];

    deps.ecrire(`\nLIEUX QUI SERAIENT AJOUTÉS (${retenus.length}) :`);
    console.table(retenus.map(resumerCandidat));

    const parCategorie = new Map<string, number>();

    for (const candidat of retenus) {
        parCategorie.set(candidat.categorieSlug, (parCategorie.get(candidat.categorieSlug) ?? 0) + 1);
    }

    if (categoriesManquantes.length > 0) {
        deps.ecrire(
            `⛔ Catégories absentes de la table categories : ${categoriesManquantes.join(', ')}. ` +
            `L'import réel échouerait pour ces lieux : créez-les (seed) ou changez le mappage.`,
        );
    } else {
        deps.ecrire('✔ Toutes les catégories des lieux retenus existent en base.');
    }

    deps.ecrire(`Répartition : ${Array.from(parCategorie.entries()).map(([c, n]) => `${c} ${n}`).join(', ') || 'aucun'}`);

    const aExaminer = (statut: StatutCandidat, titre: string, max: number) => {
        const lot = candidats.filter((c) => c.statut === statut);

        if (lot.length === 0) {
            return;
        }

        deps.ecrire(`\n${titre} (${lot.length}${lot.length > max ? `, ${max} affichés` : ''}) :`);
        console.table(lot.slice(0, max).map(resumerCandidat));
    };

    aExaminer('doublon-probable', 'DOUBLONS PROBABLES (non importés)', 15);
    aExaminer('autre-region', 'ATTRIBUÉS À UNE AUTRE RÉGION (non importés ici)', 10);
    aExaminer('score-insuffisant', 'SCORE INSUFFISANT (non importés)', 10);
    aExaminer('diversite', 'ÉCARTÉS POUR DIVERSITÉ (catégorie ou ville pleine)', 10);

    if (retenus.length < Math.max(0, cible - nbDansRegion)) {
        deps.ecrire(
            `\n⚠ Seulement ${retenus.length} lieux retenus pour ${Math.max(0, cible - nbDansRegion)} souhaités : ` +
            `essayez un score minimum plus bas (--score-min=2) ou revoyez le centre/le rayon de la région.`,
        );
    }

    // --- Rapport JSON -----------------------------------------------------
    if (deps.dossierRapports) {
        mkdirSync(deps.dossierRapports, { recursive: true });

        const chemin = join(
            deps.dossierRapports,
            `${config.provinceSlug}-${config.regionSlug}-${formaterHorodatage(new Date())}.json`,
        );

        writeFileSync(
            chemin,
            JSON.stringify(
                {
                    region: `${config.provinceSlug}/${config.regionSlug}`,
                    parametres: {
                        cible,
                        scoreMinimum: options.scoreMin,
                        dejaPresents: nbDansRegion,
                        rayonMetres: config.rayonMetres,
                    },
                    groupesGeoapify: groupes,
                    candidats: candidats.map((c) => ({
                        statut: c.statut,
                        placeId: c.placeId,
                        nom: c.nom,
                        ville: c.ville,
                        categorie: c.categorieSlug,
                        categoriesGeoapify: c.feature?.properties?.categories ?? [],
                        score: c.score,
                        raisons: c.raisons,
                        distanceCentreM: c.distanceCentreM,
                        regionAttribuee: c.regionAttribuee,
                        methodeAttribution: c.methodeAttribution,
                        doublonDe: c.doublonDe,
                        latitude: c.latitude,
                        longitude: c.longitude,
                        wikipedia: c.feature?.properties?.wiki_and_media?.wikipedia ?? null,
                        // Données nécessaires à importer-valides.ts : l'import reprend exactement
                        // ces valeurs, sans nouvel appel à Geoapify.
                        proprietes: extraireProprietes(c),
                    })),
                },
                null,
                2,
            ),
            'utf-8',
        );

        deps.ecrire(`\nRapport complet : ${chemin}`);
    }

    deps.ecrire('\nAucune écriture effectuée dans la base de données.');

    return { candidats };
}

export async function executer(
    argv: string[],
    deps: DependancesSimulation,
): Promise<void> {
    const options = lireArguments(argv);

    if (options.liste) {
        await afficherListe(deps);

        return;
    }

    await simulerRegion(options, deps);
}

// ---------------------------------------------------------------------------
// Point d'entrée en ligne de commande
// ---------------------------------------------------------------------------

async function principal(): Promise<void> {
    // dotenv est installé avec @nestjs/config.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('dotenv').config();

    const urlBase = process.env.DATABASE_URL;

    if (!urlBase) {
        throw new Error('DATABASE_URL est absente du fichier .env.');
    }

    const options = lireArguments(process.argv.slice(2));
    const cleGeoapify = process.env.GEOAPIFY_API_KEY?.trim() ?? '';

    if (!options.liste && !cleGeoapify) {
        throw new Error('GEOAPIFY_API_KEY est absente du fichier .env.');
    }

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Client } = require('pg') as typeof import('pg');

    const client = new Client({
        connectionString: urlBase,
        ssl: process.env.DATABASE_SSL === 'false' ? undefined : { rejectUnauthorized: false },
    });

    await client.connect();

    try {
        // Toute tentative d'écriture sera refusée par PostgreSQL.
        await client.query('BEGIN READ ONLY');

        await executer(process.argv.slice(2), {
            requeter: async (sql, parametres) => (await client.query(sql, parametres as unknown[])).rows,
            fetchFn: fetch,
            cleGeoapify,
            urlGeoapify: process.env.GEOAPIFY_BASE_URL?.trim() || 'https://api.geoapify.com/v2',
            pauseMs: 300,
            dossierRapports: join(process.cwd(), 'rapports-simulation'),
            ecrire: (ligne) => console.log(ligne),
        });
    } finally {
        await client.query('ROLLBACK').catch(() => undefined);
        await client.end();
    }
}

if (require.main === module) {
    principal().catch((error: unknown) => {
        console.error(`\nErreur : ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
    });
}
