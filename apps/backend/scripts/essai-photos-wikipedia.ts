/**
 * ESSAI À BLANC — PHOTOS PAR LES COORDONNÉES (WIKIPÉDIA) — LECTURE SEULE
 *
 * Complète essai-photos-ciblees.ts (qui passe par Wikidata). Pour les lieux actifs sans aucune
 * image, cherche les articles Wikipédia (fr, puis en) situés à moins de 1 km des coordonnées
 * du lieu, retient celui dont le titre correspond au nom du lieu, puis propose la photo
 * principale de l'article, hébergée sur Wikimedia Commons.
 *
 * Contrôles combinés (jamais un seul critère) :
 *   1. NOM      : le titre de l'article correspond au nom du lieu ;
 *   2. DISTANCE : l'article est localisé près du lieu (≤ 500 m pour « forte ») ;
 *   3. TYPE     : la description courte de l'article est compatible avec la catégorie ;
 *   4. IDENTITÉ : pas de page d'homonymie ; photo à licence libre et auteur certain ;
 *   5. UNICITÉ  : la même photo proposée pour deux lieux est rétrogradée en « faible ».
 *
 * Garanties : transaction READ ONLY ; aucune image existante n'est touchée ; aucun auteur n'est
 * deviné ; rien n'est appliqué. Le rapport (CSV + JSON) a le même format que
 * essai-photos-ciblees.ts : on l'applique ensuite avec appliquer-enrichissement.ts (à blanc par
 * défaut, --executer pour écrire).
 *
 * Utilisation (depuis apps/backend) :
 *   npx tsx scripts/essai-photos-wikipedia.ts --proposer-oui
 * Options : --n=N (défaut : tous)   --province=slug
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
    analyserCommons,
    auteurCertain,
    evaluerCoherence,
    licenceEstLibre,
    licenceExigeAuteur,
    titreDepuisFichier,
} from './essai-enrichissement';
import {
    decisionProposee,
    ecrireCsv,
    evaluerConfiance,
    lireArguments,
    typeCompatible,
    type Candidat,
    type DependancesPhotos,
    type LieuSansPhoto,
    type PropositionPhoto,
} from './essai-photos-ciblees';

const RAYON_M = 1000;
const MAX_ARTICLES_ESSAYES = 3;

type Langue = 'fr' | 'en';

interface Article {
    langue: Langue;
    titre: string;
    distanceM: number;
    nomOk: 'coherent' | 'probable';
}

function enregistrement(valeur: unknown): Record<string, unknown> | null {
    return valeur !== null && typeof valeur === 'object' && !Array.isArray(valeur)
        ? (valeur as Record<string, unknown>)
        : null;
}

function chaine(valeur: unknown): string | null {
    return typeof valeur === 'string' && valeur.trim() !== '' ? valeur.trim() : null;
}

class ErreurReseau extends Error { }

async function appelerJson(url: string, deps: DependancesPhotos): Promise<unknown | null> {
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

function propositionVide(lieu: LieuSansPhoto): PropositionPhoto {
    return {
        id: lieu.id,
        nom: lieu.nom,
        province: lieu.province,
        region: lieu.region,
        wikidataId: lieu.wikidataId,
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
        categorie: lieu.categorieNom,
        confiance: 'aucune',
        distanceM: null,
        libelleWikidata: '',
        typeWikidata: '',
        lienWikidata: '',
        sourceImage: '',
        raison: 'aucun article Wikipédia correspondant à proximité',
        autresCandidats: '',
    };
}

function urlArticle(langue: Langue, titre: string): string {
    return `https://${langue}.wikipedia.org/wiki/${encodeURIComponent(titre.replace(/ /g, '_'))}`;
}

function formatImageAccepte(fichier: string): boolean {
    return /\.(jpe?g|png|webp)$/i.test(fichier);
}

/** Articles Wikipédia proches du lieu dont le titre correspond à son nom, du meilleur au moins bon. */
async function chercherArticles(lieu: LieuSansPhoto, deps: DependancesPhotos): Promise<Article[]> {
    if (lieu.latitude === null || lieu.longitude === null) {
        return [];
    }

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

interface FicheArticle {
    fichier: string | null;
    description: string;
    homonymie: boolean;
}

async function lireArticle(article: Article, deps: DependancesPhotos): Promise<FicheArticle | null> {
    const reponse = await appelerJson(
        `https://${article.langue}.wikipedia.org/w/api.php?` +
        new URLSearchParams({
            action: 'query',
            prop: 'pageimages|pageprops|description',
            piprop: 'name',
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

    const nom = chaine(page.pageimage);

    return {
        fichier: nom ? nom.replace(/_/g, ' ') : null,
        description: chaine(page.description) ?? '',
        homonymie: enregistrement(page.pageprops)?.disambiguation !== undefined,
    };
}

export async function traiterLieuWikipedia(
    lieu: LieuSansPhoto,
    deps: DependancesPhotos,
): Promise<PropositionPhoto> {
    const proposition = propositionVide(lieu);
    const articles = await chercherArticles(lieu, deps);

    if (articles.length === 0) {
        return proposition;
    }

    let retenu: Article | null = null;
    let fiche: FicheArticle | null = null;
    const ecartes: string[] = [];

    for (const article of articles.slice(0, MAX_ARTICLES_ESSAYES)) {
        const lue = await lireArticle(article, deps);

        if (!lue) {
            continue;
        }

        if (lue.homonymie) {
            ecartes.push(`${article.titre} (homonymie)`);
            continue;
        }

        if (!lue.fichier || !formatImageAccepte(lue.fichier)) {
            ecartes.push(`${article.titre} (sans photo exploitable)`);
            continue;
        }

        retenu = article;
        fiche = lue;
        break;
    }

    proposition.autresCandidats = [
        ...ecartes,
        ...articles
            .filter((a) => a !== retenu)
            .slice(0, 4)
            .map((a) => `${a.langue}:${a.titre}`),
    ]
        .slice(0, 5)
        .join(' | ');

    if (!retenu || !fiche || !fiche.fichier) {
        proposition.raison = `articles trouvés mais aucune photo exploitable (${ecartes.join(' ; ') || 'aucun'})`;

        return proposition;
    }

    const typeOk = typeCompatible(lieu.categorieSlug, [], `${fiche.description} ${retenu.titre}`);

    const candidat: Candidat = {
        qid: '',
        libelle: retenu.titre,
        description: fiche.description,
        types: [],
        latitude: null,
        longitude: null,
        fichierP18: null,
        titreFr: retenu.langue === 'fr' ? retenu.titre : null,
        titreEn: retenu.langue === 'en' ? retenu.titre : null,
        exclu: false,
        nomOk: retenu.nomOk,
        distanceM: retenu.distanceM,
        typeOk,
    };

    proposition.libelleWikidata = retenu.titre;
    proposition.typeWikidata = fiche.description;
    proposition.lienWikidata = urlArticle(retenu.langue, retenu.titre);
    proposition.distanceM = retenu.distanceM;
    proposition.sourceImage = `image principale de l'article Wikipédia (${retenu.langue})`;
    proposition.fichierCommons = fiche.fichier;
    proposition.coherenceImage = evaluerCoherence(lieu.nom, titreDepuisFichier(fiche.fichier));

    const image = analyserCommons(
        await appelerJson(
            'https://commons.wikimedia.org/w/api.php?' +
            new URLSearchParams({
                action: 'query',
                format: 'json',
                formatversion: '2',
                titles: `File:${fiche.fichier}`,
                prop: 'imageinfo',
                iiprop: 'url|extmetadata',
                iiurlwidth: '1200',
            }).toString(),
            deps,
        ),
    );

    if (!image) {
        proposition.statutImage = 'AUCUNE';
    } else {
        const auteur = auteurCertain(image.auteurBrut);

        proposition.urlImage = image.url;
        proposition.urlPageCommons = image.pageUrl;
        proposition.licence = image.licence;
        proposition.auteur = auteur ?? '';

        if (!image.licence || !licenceEstLibre(image.licence)) {
            proposition.statutImage = 'LICENCE_A_VERIFIER';
        } else if (licenceExigeAuteur(image.licence) && !auteur) {
            proposition.statutImage = 'AUTEUR_INCERTAIN';
        } else {
            proposition.statutImage = 'OK';
        }
    }

    const evaluation = evaluerConfiance(candidat, proposition.statutImage);

    proposition.confiance = evaluation.confiance;
    proposition.raison = evaluation.raison;

    return proposition;
}

/** Une même photo proposée pour plusieurs lieux n'est jamais « forte ». */
export function marquerDoublons(propositions: PropositionPhoto[]): void {
    const parFichier = new Map<string, PropositionPhoto[]>();

    for (const p of propositions) {
        if (!p.fichierCommons) {
            continue;
        }

        parFichier.set(p.fichierCommons, [...(parFichier.get(p.fichierCommons) ?? []), p]);
    }

    for (const groupe of parFichier.values()) {
        if (groupe.length < 2) {
            continue;
        }

        for (const p of groupe) {
            if (p.confiance === 'forte' || p.confiance === 'moyenne') {
                p.confiance = 'faible';
            }

            p.raison += ` ; photo identique proposée pour ${groupe.length} lieux : à vérifier`;
        }
    }
}

function horodatage(date: Date): string {
    const d = (n: number) => String(n).padStart(2, '0');

    return (
        `${date.getFullYear()}${d(date.getMonth() + 1)}${d(date.getDate())}-` +
        `${d(date.getHours())}${d(date.getMinutes())}${d(date.getSeconds())}`
    );
}

export async function executer(argv: string[], deps: DependancesPhotos): Promise<PropositionPhoto[]> {
    const options = lireArguments(argv);

    const lignes = await deps.requeter(
        `SELECT p.id, p.nom, coalesce(btrim(p."wikidataId"), '') AS "wikidataId",
                c.slug AS categorie_slug, c.nom AS categorie_nom,
                pr.slug AS province, r.slug AS region, p.latitude, p.longitude
         FROM places p
         JOIN categories c ON c.id = p."categoryId"
         JOIN regions r ON r.id = p."regionId"
         JOIN provinces pr ON pr.id = r."provinceId"
         WHERE p."estActif" = true
           AND NOT EXISTS (SELECT 1 FROM place_images i WHERE i."placeId" = p.id)
           AND coalesce(btrim(p."thumbnailUrl"), '') = ''
           AND ($1::text IS NULL OR pr.slug = $1)
         ORDER BY p."estVedette" DESC, p.id
         LIMIT $2`,
        [options.province, options.n ?? 1000],
    );

    const lieux: LieuSansPhoto[] = lignes.map((l) => ({
        id: Number(l.id),
        nom: String(l.nom),
        wikidataId: String(l.wikidataId ?? ''),
        categorieSlug: String(l.categorie_slug ?? ''),
        categorieNom: String(l.categorie_nom ?? ''),
        province: String(l.province),
        region: String(l.region),
        latitude: l.latitude === null || l.latitude === undefined ? null : Number(l.latitude),
        longitude: l.longitude === null || l.longitude === undefined ? null : Number(l.longitude),
    }));

    deps.ecrire(
        `ESSAI À BLANC (Wikipédia, par coordonnées) — ${lieux.length} lieu(x) sans aucune image. ` +
        'Aucune écriture dans la base.\n',
    );

    const chemin = join(deps.dossier, `photos-wikipedia-${horodatage(deps.maintenant())}`);
    const propositions: PropositionPhoto[] = [];
    let erreursConsecutives = 0;

    const sauvegarder = (): void => {
        const copie = propositions.map((p) => ({ ...p }));

        marquerDoublons(copie);
        deps.ecrireFichier(`${chemin}.csv`, ecrireCsv(copie, options.proposerOui));
        deps.ecrireFichier(`${chemin}.json`, JSON.stringify(copie, null, 2));
    };

    for (const [index, lieu] of lieux.entries()) {
        try {
            const proposition = await traiterLieuWikipedia(lieu, deps);

            propositions.push(proposition);
            erreursConsecutives = 0;
            deps.ecrire(`  ${index + 1}/${lieux.length} ${lieu.nom} : ${proposition.confiance}`);
        } catch (error: unknown) {
            erreursConsecutives += 1;

            const p = propositionVide(lieu);

            p.statutImage = 'ERREUR';
            p.erreur = error instanceof Error ? error.message : String(error);
            propositions.push(p);
            deps.ecrire(`  ✗ ${lieu.nom} : ${p.erreur}`);

            if (erreursConsecutives >= 3) {
                deps.ecrire('\nTrois erreurs de suite : arrêt (service indisponible ou réseau coupé).');
                break;
            }
        }

        if ((index + 1) % 25 === 0) {
            sauvegarder();
        }
    }

    marquerDoublons(propositions);
    sauvegarder();

    const compte = propositions.reduce<Record<string, number>>((acc, p) => {
        acc[p.confiance] = (acc[p.confiance] ?? 0) + 1;

        return acc;
    }, {});

    deps.ecrire('\nRésultat par niveau de confiance :');
    console.table(compte);

    if (options.proposerOui) {
        deps.ecrire(
            `Décisions « OUI » proposées : ${propositions.filter((p) => decisionProposee(p) === 'OUI').length} ` +
            "(confiance forte seulement) — à relire avant d'appliquer.",
        );
    }

    deps.ecrire(`\nRapport : ${chemin}.csv (à ouvrir dans Excel) et ${chemin}.json`);
    deps.ecrire('Aucune écriture effectuée dans la base de données.');

    return propositions;
}

async function principal(): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('dotenv').config({ quiet: true });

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
            pauseMs: 400,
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
