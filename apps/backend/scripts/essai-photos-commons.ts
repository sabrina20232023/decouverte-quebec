/**
 * ESSAI À BLANC — PHOTOS PAR RECHERCHE DIRECTE DANS WIKIMEDIA COMMONS — LECTURE SEULE
 *
 * Complète essai-photos-ciblees.ts (Wikidata) et essai-photos-wikipedia.ts (articles Wikipédia).
 * Beaucoup de petits lieux n'ont ni élément Wikidata ni article, mais ont des photos libres sur
 * Commons, parfois géolocalisées. Pour chaque lieu actif sans aucune image, on cherche donc
 * directement dans les FICHIERS de Commons :
 *   - les fichiers géolocalisés à moins de 1 km du lieu (distance connue) ;
 *   - les fichiers dont le titre contient le nom du lieu (recherche texte, sans distance).
 *
 * Confiance :
 *   forte   = titre du fichier cohérent avec le nom ET fichier géolocalisé à ≤ 300 m
 *             ET licence libre ET auteur certain  → seule confiance pré-remplie « OUI »
 *   moyenne = titre partiellement cohérent, fichier géolocalisé à ≤ 300 m, photo valide
 *   faible  = le reste, dont tout fichier trouvé par le titre seul (sans coordonnées proches) : à vérifier
 * La même photo proposée pour deux lieux est rétrogradée en « faible ».
 *
 * Garanties : transaction READ ONLY ; aucune image existante n'est touchée ; aucun auteur n'est
 * deviné ; rien n'est appliqué. Le rapport (CSV + JSON) a le même format que les autres : on
 * l'applique avec appliquer-enrichissement.ts (à blanc par défaut, puis --executer).
 *
 * Utilisation (depuis apps/backend) :
 *   npx tsx scripts/essai-photos-commons.ts --proposer-oui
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
    lireArguments,
    type DependancesPhotos,
    type LieuSansPhoto,
    type PropositionPhoto,
} from './essai-photos-ciblees';
import { marquerDoublons } from './essai-photos-wikipedia';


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
        raison: 'aucun fichier Commons correspondant',
        autresCandidats: '',
    };
}


const RAYON_M = 1000;
const MAX_ESSAIS_IMAGES = 4;
const FICHIER_PHOTO = /\.(jpe?g|png|webp)$/i;
const FICHIER_NON_PHOTO = /logo|\bmap\b|carte|plan\b|locator|flag|drapeau|coat of arms|blason|diagram|sch[ée]ma|panneau|signage|poster|affiche|screenshot|icon/i;

interface FichierCandidat {
    titre: string; // sans le préfixe « File: »
    distanceM: number | null;
    nomOk: 'coherent' | 'probable' | 'a verifier';
}

function titreFichier(titre: string): string {
    return titre.replace(/^(File|Fichier):/i, '').trim();
}

async function chercherFichiers(lieu: LieuSansPhoto, deps: DependancesPhotos): Promise<FichierCandidat[]> {
    const parTitre = new Map<string, FichierCandidat>();

    const ajouter = (titre: string, distanceM: number | null): void => {
        const nom = titreFichier(titre);

        if (!FICHIER_PHOTO.test(nom) || FICHIER_NON_PHOTO.test(nom)) {
            return;
        }

        const nomOk = evaluerCoherence(lieu.nom, titreDepuisFichier(nom));
        const existant = parTitre.get(nom);

        if (!existant || (distanceM !== null && (existant.distanceM === null || distanceM < existant.distanceM))) {
            parTitre.set(nom, { titre: nom, distanceM, nomOk });
        }
    };

    if (lieu.latitude !== null && lieu.longitude !== null) {
        const geo = await appelerJson(
            'https://commons.wikimedia.org/w/api.php?' +
            new URLSearchParams({
                action: 'query',
                list: 'geosearch',
                gscoord: `${lieu.latitude}|${lieu.longitude}`,
                gsradius: String(RAYON_M),
                gslimit: '30',
                gsnamespace: '6',
                format: 'json',
                formatversion: '2',
            }).toString(),
            deps,
        );
        const liste = enregistrement(enregistrement(geo)?.query)?.geosearch;

        if (Array.isArray(liste)) {
            for (const element of liste) {
                const e = enregistrement(element);
                const titre = chaine(e?.title);

                if (titre && typeof e?.dist === 'number') {
                    ajouter(titre, Math.round(e.dist));
                }
            }
        }
    }

    const texte = await appelerJson(
        'https://commons.wikimedia.org/w/api.php?' +
        new URLSearchParams({
            action: 'query',
            list: 'search',
            srsearch: lieu.nom,
            srnamespace: '6',
            srlimit: '10',
            format: 'json',
            formatversion: '2',
        }).toString(),
        deps,
    );
    const resultats = enregistrement(enregistrement(texte)?.query)?.search;

    if (Array.isArray(resultats)) {
        for (const element of resultats) {
            const titre = chaine(enregistrement(element)?.title);

            if (titre) {
                ajouter(titre, null);
            }
        }
    }

    // On ne garde que : titre cohérent/probable avec le nom, ou fichier géolocalisé très proche.
    return [...parTitre.values()]
        .filter((f) => f.nomOk !== 'a verifier' || (f.distanceM !== null && f.distanceM <= 100))
        .sort((a, b) => score(b) - score(a));
}

function score(f: FichierCandidat): number {
    const nom = f.nomOk === 'coherent' ? 100 : f.nomOk === 'probable' ? 40 : 0;
    const dist =
        f.distanceM === null ? 0 : f.distanceM <= 100 ? 60 : f.distanceM <= 300 ? 40 : f.distanceM <= 1000 ? 20 : 0;

    return nom + dist;
}

export function evaluerConfianceCommons(
    f: FichierCandidat,
    statutImage: PropositionPhoto['statutImage'],
): { confiance: PropositionPhoto['confiance']; raison: string } {
    const raison = [
        `titre du fichier ${f.nomOk}`,
        f.distanceM === null ? 'trouvé par le titre (sans coordonnées)' : `géolocalisé à ${f.distanceM} m`,
        `image ${statutImage}`,
    ].join(' ; ');

    if (statutImage !== 'OK') {
        return { confiance: 'faible', raison };
    }

    // Un titre qui correspond au nom SANS coordonnées proches n'est jamais fiable : un nom générique
    // (« Muraille », « La Rencontre ») trouve des photos d'autres pays. Au mieux « faible ».
    if (f.distanceM === null || f.distanceM > 300) {
        return { confiance: 'faible', raison: `${raison} ; sans photo géolocalisée à ≤ 300 m : à vérifier` };
    }

    if (f.nomOk === 'coherent') {
        return { confiance: 'forte', raison };
    }

    if (f.nomOk === 'probable') {
        return { confiance: 'moyenne', raison };
    }

    return { confiance: 'faible', raison };
}

export async function traiterLieuCommons(
    lieu: LieuSansPhoto,
    deps: DependancesPhotos,
): Promise<PropositionPhoto> {
    const proposition = propositionVide(lieu);
    const fichiers = await chercherFichiers(lieu, deps);

    if (fichiers.length === 0) {
        return proposition;
    }

    const ecartes: string[] = [];
    let meilleurNonValide: PropositionPhoto | null = null;

    for (const f of fichiers.slice(0, MAX_ESSAIS_IMAGES)) {
        const image = analyserCommons(
            await appelerJson(
                'https://commons.wikimedia.org/w/api.php?' +
                new URLSearchParams({
                    action: 'query',
                    format: 'json',
                    formatversion: '2',
                    titles: `File:${f.titre}`,
                    prop: 'imageinfo',
                    iiprop: 'url|extmetadata',
                    iiurlwidth: '1200',
                }).toString(),
                deps,
            ),
        );

        if (!image) {
            ecartes.push(`${f.titre} (introuvable)`);
            continue;
        }

        const auteur = auteurCertain(image.auteurBrut);
        let statut: PropositionPhoto['statutImage'];

        if (!image.licence || !licenceEstLibre(image.licence)) {
            statut = 'LICENCE_A_VERIFIER';
        } else if (licenceExigeAuteur(image.licence) && !auteur) {
            statut = 'AUTEUR_INCERTAIN';
        } else {
            statut = 'OK';
        }

        const proposee: PropositionPhoto = {
            ...proposition,
            fichierCommons: f.titre,
            coherenceImage: f.nomOk,
            urlImage: image.url,
            urlPageCommons: image.pageUrl,
            licence: image.licence,
            auteur: auteur ?? '',
            statutImage: statut,
            distanceM: f.distanceM,
            libelleWikidata: titreDepuisFichier(f.titre),
            lienWikidata: image.pageUrl,
            sourceImage:
                f.distanceM === null
                    ? 'recherche Commons par le titre'
                    : `fichier Commons géolocalisé à ${f.distanceM} m`,
        };
        const evaluation = evaluerConfianceCommons(f, statut);

        proposee.confiance = evaluation.confiance;
        proposee.raison = evaluation.raison;

        if (statut === 'OK') {
            proposee.autresCandidats = [
                ...ecartes,
                ...fichiers.filter((x) => x !== f).slice(0, 3).map((x) => x.titre),
            ]
                .slice(0, 5)
                .join(' | ');

            return proposee;
        }

        ecartes.push(`${f.titre} (${statut})`);
        meilleurNonValide ??= proposee;
    }

    if (meilleurNonValide) {
        meilleurNonValide.autresCandidats = ecartes.slice(0, 5).join(' | ');

        return meilleurNonValide;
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
        `ESSAI À BLANC (Commons, recherche directe) — ${lieux.length} lieu(x) sans aucune image. ` +
        'Aucune écriture dans la base.\n',
    );

    const chemin = join(deps.dossier, `photos-commons-${horodatage(deps.maintenant())}`);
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
            const proposition = await traiterLieuCommons(lieu, deps);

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
