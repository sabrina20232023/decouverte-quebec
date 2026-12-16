/**
 * ESSAI À BLANC — DONNÉES OPENSTREETMAP VIA GEOAPIFY (place-details) — LECTURE SEULE
 *
 * Pour un échantillon de lieux importés via Geoapify (sourceExterne = 'geoapify'), réinterroge
 * l'API « place-details » avec l'identifiant conservé (sourceExterneId) afin de lire les
 * étiquettes OpenStreetMap brutes : horaires, site web, téléphone, courriel, accessibilité,
 * gratuité, Facebook, Instagram, Wikidata, Wikipédia.
 *
 * Aucune écriture dans la base (transaction READ ONLY). Seul un CSV/JSON de relecture est produit.
 * Données © contributeurs OpenStreetMap (licence ODbL).
 *
 * Utilisation (depuis apps/backend) :
 *   npx tsx scripts/essai-osm-geoapify.ts            (20 lieux au hasard, stable)
 *   npx tsx scripts/essai-osm-geoapify.ts --n=40
 * Options : --n=N (1 à 600, défaut 20 ; 600 = tous les lieux Geoapify)   --province=slug
 * Chaque lieu = 1 appel API. Le script s'arrête après 3 erreurs de suite.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface LieuOsm {
    id: number;
    nom: string;
    ville: string;
    sourceExterneId: string;
    dbSiteWeb: string;
    dbTelephone: string;
    dbEmail: string;
    dbWikidata: string;
}

export interface ResultatOsm {
    id: number;
    nom: string;
    ville: string;
    statut: 'DONNEES' | 'AUCUNE_INFO' | 'INTROUVABLE' | 'ERREUR';
    horaires: string;
    siteWeb: string;
    telephone: string;
    courriel: string;
    fauteuil: string;
    gratuit: string;
    facebook: string;
    instagram: string;
    wikidata: string;
    wikipedia: string;
    nbEtiquettes: number;
    nouveaux: string;
    erreur: string;
}

export interface DependancesOsm {
    requeter: (sql: string, parametres: unknown[]) => Promise<Record<string, unknown>[]>;
    fetchFn: typeof fetch;
    cle: string;
    origine: string;
    pauseMs: number;
    dossier: string;
    ecrire: (ligne: string) => void;
    ecrireFichier: (chemin: string, contenu: string) => void;
    maintenant: () => Date;
}

function texte(v: unknown): string {
    if (typeof v === 'string') return v.trim();
    if (typeof v === 'number') return String(v);
    return '';
}

function objet(v: unknown): Record<string, unknown> | null {
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function premier(...valeurs: unknown[]): string {
    for (const v of valeurs) {
        const t = texte(v);
        if (t) return t;
    }
    return '';
}

/** Extrait les informations utiles d'une réponse place-details (étiquettes OSM brutes + champs normalisés). */
export function analyserDetails(reponse: unknown): Omit<ResultatOsm, 'id' | 'nom' | 'ville' | 'statut' | 'erreur' | 'nouveaux'> | null {
    const racine = objet(reponse);
    const features = Array.isArray(racine?.features) ? (racine!.features as unknown[]) : [];

    if (features.length === 0) return null;

    const brut: Record<string, unknown> = {};
    const normalise: Record<string, unknown> = {};

    for (const f of features) {
        const props = objet(objet(f)?.properties);
        if (!props) continue;

        const raw = objet(objet(props.datasource)?.raw);
        if (raw) Object.assign(brut, raw);

        const contact = objet(props.contact);
        for (const [cle, val] of Object.entries({
            opening_hours: props.opening_hours,
            website: props.website,
            phone: contact?.phone,
            email: contact?.email,
        })) {
            if (val !== undefined && normalise[cle] === undefined) normalise[cle] = val;
        }
    }

    const facilities = objet(features.map((f) => objet(objet(f)?.properties)?.facilities).find((x) => objet(x)));
    const fauteuilNormalise = facilities && 'wheelchair' in facilities ? String(facilities.wheelchair) : '';

    const r = {
        horaires: premier(brut.opening_hours, normalise.opening_hours),
        siteWeb: premier(brut.website, brut['contact:website'], normalise.website),
        telephone: premier(brut.phone, brut['contact:phone'], normalise.phone),
        courriel: premier(brut.email, brut['contact:email'], normalise.email),
        fauteuil: premier(brut.wheelchair, fauteuilNormalise),
        gratuit: premier(brut.fee),
        facebook: premier(brut['contact:facebook'], brut.facebook),
        instagram: premier(brut['contact:instagram'], brut.instagram),
        wikidata: premier(brut.wikidata),
        wikipedia: premier(brut.wikipedia),
        nbEtiquettes: Object.keys(brut).length,
    };

    return r;
}

function aDesInfos(r: NonNullable<ReturnType<typeof analyserDetails>>): boolean {
    return Boolean(
        r.horaires || r.siteWeb || r.telephone || r.courriel || r.fauteuil || r.gratuit ||
        r.facebook || r.instagram || r.wikidata || r.wikipedia,
    );
}

function celluleCsv(v: unknown): string {
    const s = String(v ?? '');
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function ecrireCsvOsm(resultats: ResultatOsm[]): string {
    const colonnes: (keyof ResultatOsm)[] = [
        'id', 'nom', 'ville', 'statut', 'horaires', 'siteWeb', 'telephone', 'courriel', 'fauteuil',
        'gratuit', 'facebook', 'instagram', 'wikidata', 'wikipedia', 'nbEtiquettes', 'nouveaux', 'erreur',
    ];
    const lignes = [colonnes.join(',')];
    for (const r of resultats) lignes.push(colonnes.map((c) => celluleCsv(r[c])).join(','));
    return '﻿' + lignes.join('\r\n') + '\r\n';
}

function vide(lieu: LieuOsm): ResultatOsm {
    return {
        id: lieu.id, nom: lieu.nom, ville: lieu.ville, statut: 'AUCUNE_INFO', horaires: '', siteWeb: '',
        telephone: '', courriel: '', fauteuil: '', gratuit: '', facebook: '', instagram: '', wikidata: '',
        wikipedia: '', nbEtiquettes: 0, nouveaux: '', erreur: '',
    };
}

export async function interroger(lieu: LieuOsm, deps: DependancesOsm): Promise<ResultatOsm> {
    await new Promise<void>((resolve) => setTimeout(resolve, deps.pauseMs));

    const url =
        `${deps.origine}/v2/place-details?id=${encodeURIComponent(lieu.sourceExterneId)}` +
        `&features=details&lang=fr&apiKey=${encodeURIComponent(deps.cle)}`;
    const reponse = await deps.fetchFn(url, { signal: AbortSignal.timeout(20_000) });
    const resultat = vide(lieu);

    if (reponse.status === 404) {
        resultat.statut = 'INTROUVABLE';
        return resultat;
    }
    if (!reponse.ok) {
        // On n'inclut jamais l'URL (elle contient la clé) dans le message.
        throw new Error(`Geoapify a répondu HTTP ${reponse.status}`);
    }

    const infos = analyserDetails(await reponse.json());

    if (!infos) {
        resultat.statut = 'INTROUVABLE';
        return resultat;
    }

    Object.assign(resultat, infos);
    resultat.statut = aDesInfos(infos) ? 'DONNEES' : 'AUCUNE_INFO';

    // Gains réels : valeur OSM présente alors que la base est vide (jamais d'écrasement).
    const nouveaux: string[] = [];
    if (resultat.siteWeb && !lieu.dbSiteWeb) nouveaux.push('siteWeb');
    if (resultat.telephone && !lieu.dbTelephone) nouveaux.push('telephone');
    if (resultat.courriel && !lieu.dbEmail) nouveaux.push('courriel');
    if (resultat.wikidata && !lieu.dbWikidata) nouveaux.push('wikidata');
    resultat.nouveaux = nouveaux.join(' ');
    return resultat;
}

export function lireArguments(argv: string[]): { n: number; province: string | null } {
    const o = { n: 20, province: null as string | null };
    for (const a of argv) {
        if (a.startsWith('--n=')) o.n = Number(a.slice(4));
        else if (a.startsWith('--province=')) o.province = a.slice(11).trim() || null;
        else throw new Error(`Option inconnue : ${a}`);
    }
    if (!Number.isInteger(o.n) || o.n < 1 || o.n > 600) throw new Error('--n doit être un entier entre 1 et 600.');
    return o;
}

function horodatage(d: Date): string {
    const x = (n: number): string => String(n).padStart(2, '0');
    return `${d.getFullYear()}${x(d.getMonth() + 1)}${x(d.getDate())}-${x(d.getHours())}${x(d.getMinutes())}${x(d.getSeconds())}`;
}

export async function executer(argv: string[], deps: DependancesOsm): Promise<ResultatOsm[]> {
    const options = lireArguments(argv);

    const lignes = await deps.requeter(
        `SELECT p.id, p.nom, p.ville, p."sourceExterneId", p."siteWeb", p.telephone, p.email, p."wikidataId"
         FROM places p
         JOIN regions r ON r.id = p."regionId"
         JOIN provinces pr ON pr.id = r."provinceId"
         WHERE p."estActif" = true AND p."sourceExterne" = 'geoapify'
           AND coalesce(btrim(p."sourceExterneId"), '') <> ''
           AND ($2::text IS NULL OR pr.slug = $2)
         ORDER BY md5(p.id::text)
         LIMIT $1`,
        [options.n, options.province],
    );

    const lieux: LieuOsm[] = lignes.map((l) => ({
        id: Number(l.id), nom: String(l.nom), ville: String(l.ville ?? ''), sourceExterneId: String(l.sourceExterneId),
        dbSiteWeb: String(l.siteWeb ?? '').trim(), dbTelephone: String(l.telephone ?? '').trim(),
        dbEmail: String(l.email ?? '').trim(), dbWikidata: String(l.wikidataId ?? '').trim(),
    }));

    deps.ecrire(`ESSAI À BLANC — ${lieux.length} lieu(x) Geoapify. Aucune écriture dans la base.\n`);

    const resultats: ResultatOsm[] = [];
    let erreurs = 0;

    for (const lieu of lieux) {
        try {
            const r = await interroger(lieu, deps);
            resultats.push(r);
            erreurs = 0;
            deps.ecrire(`  ${r.statut === 'DONNEES' ? '✓' : '·'} ${lieu.nom} : ${r.statut}`);
        } catch (error: unknown) {
            erreurs += 1;
            const r = vide(lieu);
            r.statut = 'ERREUR';
            r.erreur = error instanceof Error ? error.message : String(error);
            resultats.push(r);
            deps.ecrire(`  ✗ ${lieu.nom} : ${r.erreur}`);
            if (erreurs >= 3) {
                deps.ecrire('\nTrois erreurs de suite : arrêt (clé, quota ou réseau).');
                break;
            }
        }
    }

    const chemin = join(deps.dossier, `essai-osm-${horodatage(deps.maintenant())}`);
    deps.ecrireFichier(`${chemin}.csv`, ecrireCsvOsm(resultats));
    deps.ecrireFichier(`${chemin}.json`, JSON.stringify(resultats, null, 2));

    const champs: (keyof ResultatOsm)[] = ['horaires', 'siteWeb', 'telephone', 'courriel', 'fauteuil', 'gratuit', 'facebook', 'instagram', 'wikidata', 'wikipedia'];
    const bilan: Record<string, number> = {};
    for (const r of resultats) bilan[r.statut] = (bilan[r.statut] ?? 0) + 1;
    const champsRemplis: Record<string, number> = {};
    for (const c of champs) champsRemplis[c] = resultats.filter((r) => r[c] !== '').length;

    const gains: Record<string, number> = { siteWeb: 0, telephone: 0, courriel: 0, wikidata: 0 };
    for (const r of resultats) for (const g of r.nouveaux.split(' ').filter(Boolean)) gains[g] += 1;

    deps.ecrire('\nStatuts :');
    console.table(bilan);
    deps.ecrire(`Champs renseignés (sur ${resultats.length} lieux) :`);
    console.table(champsRemplis);
    deps.ecrire('Gains NETS (valeur OSM trouvée alors que la base est vide) :');
    console.table(gains);
    deps.ecrire(`\nRapport : ${chemin}.csv et ${chemin}.json`);
    deps.ecrire('Aucune écriture effectuée dans la base de données.');

    return resultats;
}

async function principal(): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('dotenv').config();

    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL est absente du fichier .env.');
    if (!process.env.GEOAPIFY_API_KEY) throw new Error('GEOAPIFY_API_KEY est absente du fichier .env.');

    let origine = 'https://api.geoapify.com';
    try {
        if (process.env.GEOAPIFY_BASE_URL) origine = new URL(process.env.GEOAPIFY_BASE_URL).origin;
    } catch {
        /* valeur invalide : origine par défaut */
    }

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Client } = require('pg') as typeof import('pg');
    const client = new Client({
        connectionString: process.env.DATABASE_URL,
        ssl: process.env.DATABASE_SSL === 'false' ? undefined : { rejectUnauthorized: false },
    });

    await client.connect();

    try {
        await client.query('BEGIN READ ONLY');
        await executer(process.argv.slice(2), {
            requeter: async (sql, parametres) => (await client.query(sql, parametres as unknown[])).rows,
            fetchFn: fetch,
            cle: process.env.GEOAPIFY_API_KEY,
            origine,
            pauseMs: 300,
            dossier: join(process.cwd(), 'rapports-enrichissement'),
            ecrire: (ligne) => console.log(ligne),
            ecrireFichier: (chemin, contenu) => {
                mkdirSync(join(chemin, '..'), { recursive: true });
                writeFileSync(chemin, contenu, 'utf-8');
            },
            maintenant: () => new Date(),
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
