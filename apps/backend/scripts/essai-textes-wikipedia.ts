/**
 * ESSAI À BLANC — DESCRIPTIONS PAR LES COORDONNÉES (WIKIPÉDIA) — LECTURE SEULE
 *
 * Complète essai-enrichissement.ts --textes-pauvres (qui passe par Wikidata). Pour les lieux
 * actifs SANS identifiant Wikidata dont la description est absente ou n'est que l'adresse,
 * cherche les articles Wikipédia (fr, puis en) situés à moins de 1 km du lieu, retient celui
 * dont le titre correspond au nom du lieu, puis propose l'introduction de l'article.
 *
 * Contrôles combinés (jamais un seul critère) :
 *   1. NOM      : le titre de l'article contient le nom du lieu (ou l'inverse) ;
 *   2. DISTANCE : l'article est localisé à moins de 500 m du lieu pour être pré-rempli « OUI » ;
 *   3. IDENTITÉ : pas de page d'homonymie ; introduction d'au moins 60 caractères.
 *
 * Aucune écriture : transaction READ ONLY. Le rapport a le même format que
 * essai-enrichissement.ts : on l'applique avec appliquer-enrichissement.ts (à blanc par défaut).
 *
 * Utilisation (depuis apps/backend) :
 *   npx tsx scripts/essai-textes-wikipedia.ts --proposer-oui
 * Options : --n=N (1 à 700, défaut 700)   --province=slug   --proposer-oui
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
    LONGUEUR_MAX_TEXTE,
    ecrireCsv,
    evaluerCoherence,
    raccourcirTexte,
    textesATraduire,
    type Coherence,
    type DependancesEssai,
    type Proposition,
} from './essai-enrichissement';

const RAYON_M = 1000;
const DISTANCE_FORTE_M = 500;
const MAX_ARTICLES_ESSAYES = 3;
const LONGUEUR_MIN = 60;

type Langue = 'fr' | 'en';

export interface LieuTexte {
    id: number;
    nom: string;
    province: string;
    region: string;
    latitude: number;
    longitude: number;
}

interface Article {
    langue: Langue;
    titre: string;
    distanceM: number;
    nomOk: 'coherent' | 'probable';
}

interface Options {
    n: number;
    province: string | null;
    proposerOui: boolean;
}

export function lireArguments(argv: string[]): Options {
    const options: Options = { n: 700, province: null, proposerOui: false };

    for (const argument of argv) {
        if (argument.startsWith('--n=')) {
            options.n = Number(argument.slice('--n='.length));
        } else if (argument.startsWith('--province=')) {
            options.province = argument.slice('--province='.length).trim() || null;
        } else if (argument === '--proposer-oui') {
            options.proposerOui = true;
        } else {
            throw new Error(`Option inconnue : ${argument}`);
        }
    }

    if (!Number.isInteger(options.n) || options.n < 1 || options.n > 700) {
        throw new Error('--n doit être un entier entre 1 et 700.');
    }

    return options;
}

function enregistrement(valeur: unknown): Record<string, unknown> | null {
    return typeof valeur === 'object' && valeur !== null && !Array.isArray(valeur)
        ? (valeur as Record<string, unknown>)
        : null;
}

function chaine(valeur: unknown): string | null {
    return typeof valeur === 'string' && valeur.trim() !== '' ? valeur : null;
}

class ErreurReseau extends Error { }

async function appelerJson(url: string, deps: DependancesEssai): Promise<unknown | null> {
    const userAgent =
        'DecouverteQuebec/1.0 (projet universitaire UQAR INF39615' +
        (deps.contact ? `; ${deps.contact}` : '') +
        ')';

    let dernierMessage = 'erreur inconnue';

    for (let essai = 1; essai <= 2; essai += 1) {
        await new Promise<void>((resolve) => setTimeout(resolve, deps.pauseMs));

        try {
            const reponse = await deps.fetchFn(url, {
                headers: { 'User-Agent': userAgent, Accept: 'application/json' },
                signal: AbortSignal.timeout(15_000),
            });

            if (reponse.status === 404) {
                return null;
            }

            if (reponse.status === 429 || reponse.status >= 500) {
                dernierMessage = `HTTP ${reponse.status}`;
                await new Promise<void>((resolve) => setTimeout(resolve, 2_000 * essai));
                continue;
            }

            if (!reponse.ok) {
                throw new ErreurReseau(`HTTP ${reponse.status}`);
            }

            return (await reponse.json()) as unknown;
        } catch (error: unknown) {
            if (error instanceof ErreurReseau) {
                throw error;
            }

            dernierMessage = error instanceof Error ? error.message : String(error);
        }
    }

    throw new ErreurReseau(`Service indisponible (${dernierMessage})`);
}

function urlArticle(langue: Langue, titre: string): string {
    return `https://${langue}.wikipedia.org/wiki/${encodeURIComponent(titre.replace(/ /g, '_'))}`;
}

/** Articles proches dont le titre correspond au nom du lieu, du meilleur au moins bon. */
async function chercherArticles(lieu: LieuTexte, deps: DependancesEssai): Promise<Article[]> {
    const trouves: Article[] = [];

    for (const langue of ['fr', 'en'] as const) {
        const reponse = await appelerJson(
            `https://${langue}.wikipedia.org/w/api.php?` +
            new URLSearchParams({
                action: 'query',
                list: 'geosearch',
                gscoord: `${lieu.latitude}|${lieu.longitude}`,
                gsradius: String(RAYON_M),
                gslimit: '15',
                format: 'json',
                formatversion: '2',
            }).toString(),
            deps,
        );

        const liste = enregistrement(enregistrement(reponse)?.query)?.geosearch;

        if (!Array.isArray(liste)) {
            continue;
        }

        for (const element of liste) {
            const e = enregistrement(element);
            const titre = chaine(e?.title);
            const distance = typeof e?.dist === 'number' ? Math.round(e.dist) : null;

            if (!titre || distance === null) {
                continue;
            }

            const nomOk = evaluerCoherence(lieu.nom, titre);

            if (nomOk !== 'a verifier') {
                trouves.push({ langue, titre, distanceM: distance, nomOk });
            }
        }
    }

    const ordre = { coherent: 0, probable: 1 } as const;

    return trouves.sort(
        (a, b) =>
            ordre[a.nomOk] - ordre[b.nomOk] ||
            a.distanceM - b.distanceM ||
            (a.langue === 'fr' ? -1 : 1) - (b.langue === 'fr' ? -1 : 1),
    );
}

interface Introduction {
    texte: string;
    homonymie: boolean;
}

async function lireIntroduction(article: Article, deps: DependancesEssai): Promise<Introduction | null> {
    const reponse = await appelerJson(
        `https://${article.langue}.wikipedia.org/w/api.php?` +
        new URLSearchParams({
            action: 'query',
            prop: 'extracts|pageprops',
            exintro: '1',
            explaintext: '1',
            ppprop: 'disambiguation',
            titles: article.titre,
            redirects: '1',
            format: 'json',
            formatversion: '2',
        }).toString(),
        deps,
    );

    const pages = enregistrement(enregistrement(reponse)?.query)?.pages;
    const page = Array.isArray(pages) ? enregistrement(pages[0]) : null;

    if (!page || page.missing === true) {
        return null;
    }

    return {
        texte: (chaine(page.extract) ?? '').replace(/\s+/g, ' ').trim(),
        homonymie: enregistrement(page.pageprops)?.disambiguation !== undefined,
    };
}

function propositionVide(lieu: LieuTexte): Proposition {
    return {
        id: lieu.id,
        nom: lieu.nom,
        province: lieu.province,
        region: lieu.region,
        wikidataId: '',
        statutTexte: 'AUCUN',
        langue: '',
        titreArticle: '',
        coherence: '',
        texte: '',
        texteCourt: '',
        tronque: false,
        urlArticle: '',
        statutImage: 'AUCUNE',
        coherenceImage: '',
        fichierCommons: '',
        urlImage: '',
        urlPageCommons: '',
        licence: '',
        auteur: '',
        erreur: '',
    };
}

export async function traiterLieuTexte(lieu: LieuTexte, deps: DependancesEssai): Promise<Proposition> {
    const proposition = propositionVide(lieu);
    const articles = await chercherArticles(lieu, deps);

    for (const article of articles.slice(0, MAX_ARTICLES_ESSAYES)) {
        const intro = await lireIntroduction(article, deps);

        if (!intro || intro.homonymie) {
            continue;
        }

        if (intro.texte.length < LONGUEUR_MIN) {
            proposition.statutTexte = 'TROP_COURT';
            continue;
        }

        const court = raccourcirTexte(intro.texte, LONGUEUR_MAX_TEXTE);
        // « coherent » seulement si le titre correspond ET si l'article est à moins de 500 m.
        const coherence: Coherence =
            article.nomOk === 'coherent' && article.distanceM <= DISTANCE_FORTE_M ? 'coherent' : 'probable';

        proposition.statutTexte = article.langue === 'fr' ? 'FR' : 'EN_SEULEMENT';
        proposition.langue = article.langue;
        proposition.titreArticle = `${article.titre} (à ${article.distanceM} m)`;
        proposition.coherence = coherence;
        proposition.texte = intro.texte;
        proposition.texteCourt = court.texte;
        proposition.tronque = court.tronque;
        proposition.urlArticle = urlArticle(article.langue, article.titre);

        return proposition;
    }

    return proposition;
}

function horodatage(date: Date): string {
    const d = (n: number) => String(n).padStart(2, '0');

    return (
        `${date.getFullYear()}${d(date.getMonth() + 1)}${d(date.getDate())}-` +
        `${d(date.getHours())}${d(date.getMinutes())}${d(date.getSeconds())}`
    );
}

export async function executer(argv: string[], deps: DependancesEssai): Promise<Proposition[]> {
    const options = lireArguments(argv);
    const pauvre = (colonne: string): string =>
        `(coalesce(btrim(${colonne}), '') = '' OR lower(btrim(${colonne})) = lower(btrim(coalesce(p.adresse, ''))))`;

    const lignes = await deps.requeter(
        `SELECT p.id, p.nom, p.latitude, p.longitude, pr.slug AS province, r.slug AS region
         FROM places p
         JOIN regions r ON r.id = p."regionId"
         JOIN provinces pr ON pr.id = r."provinceId"
         WHERE p."estActif" = true
           AND (p."wikidataId" IS NULL OR btrim(p."wikidataId") = '')
           AND ${pauvre('p.description')} AND ${pauvre('p.resume')}
           AND ($2::text IS NULL OR pr.slug = $2)
         ORDER BY p."estVedette" DESC,
                  (EXISTS (SELECT 1 FROM place_images i WHERE i."placeId" = p.id)) DESC,
                  md5(p.id::text)
         LIMIT $1`,
        [options.n, options.province],
    );

    const lieux: LieuTexte[] = lignes.map((l) => ({
        id: Number(l.id),
        nom: String(l.nom),
        province: String(l.province),
        region: String(l.region),
        latitude: Number(l.latitude),
        longitude: Number(l.longitude),
    }));

    deps.ecrire(
        `ESSAI À BLANC — ${lieux.length} lieu(x) sans identifiant Wikidata et sans vraie description. ` +
        'Aucune écriture dans la base.\n',
    );

    const propositions: Proposition[] = [];
    let erreursConsecutives = 0;

    for (const lieu of lieux) {
        try {
            const p = await traiterLieuTexte(lieu, deps);

            propositions.push(p);
            erreursConsecutives = 0;
            deps.ecrire(`  ${p.statutTexte === 'FR' || p.statutTexte === 'EN_SEULEMENT' ? '✓' : '·'} ${lieu.nom} : ${p.statutTexte}`);
        } catch (error: unknown) {
            erreursConsecutives += 1;

            const p = propositionVide(lieu);

            p.statutTexte = 'ERREUR';
            p.erreur = error instanceof Error ? error.message : String(error);
            propositions.push(p);
            deps.ecrire(`  ✗ ${lieu.nom} : ${p.erreur}`);

            if (erreursConsecutives >= 3) {
                deps.ecrire('\nTrois erreurs de suite : arrêt (service indisponible ou réseau coupé).');
                break;
            }
        }
    }

    const horo = horodatage(deps.maintenant());
    const chemin = join(deps.dossier, `essai-textes-${horo}`);
    const cheminTraduire = join(deps.dossier, `a-traduire-textes-${horo}.json`);
    const aTraduire = textesATraduire(propositions);

    deps.ecrireFichier(`${chemin}.csv`, ecrireCsv(propositions, options.proposerOui));
    deps.ecrireFichier(`${chemin}.json`, JSON.stringify(propositions, null, 2));
    deps.ecrireFichier(cheminTraduire, JSON.stringify(aTraduire, null, 2));

    const compte: Record<string, number> = {};

    for (const p of propositions) {
        compte[p.statutTexte] = (compte[p.statutTexte] ?? 0) + 1;
    }

    deps.ecrire('\nTextes :');
    console.table(compte);
    deps.ecrire(`Textes anglais à traduire : ${aTraduire.length}`);
    deps.ecrire(`\nRapport : ${chemin}.csv et ${chemin}.json`);
    deps.ecrire(`À me renvoyer pour la traduction : ${cheminTraduire}`);
    deps.ecrire('Aucune écriture effectuée dans la base de données.');

    return propositions;
}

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

    try {
        await client.query('BEGIN READ ONLY');

        await executer(process.argv.slice(2), {
            requeter: async (sql, parametres) => (await client.query(sql, parametres as unknown[])).rows,
            fetchFn: fetch,
            pauseMs: 700,
            contact: process.env.WIKIMEDIA_CONTACT?.trim() || null,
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
