/**
 * ESSAI À BLANC — RECHERCHE CIBLÉE DE PHOTOGRAPHIES — LECTURE SEULE
 *
 * Pour les lieux actifs qui n'ont AUCUNE image (aucune ligne place_images, pas de miniature),
 * cherche dans Wikidata un élément qui est bien ce lieu, puis propose sa photo Wikimedia Commons.
 *
 * Un candidat n'est jamais accepté sur un seul critère. Quatre contrôles sont combinés :
 *   1. NOM        : le nom (ou un alias) de l'élément Wikidata correspond au nom du lieu ;
 *   2. DISTANCE   : coordonnées de l'élément proches de celles du lieu (≤ 500 m pour « forte ») ;
 *   3. TYPE       : « nature » de l'élément (parc, musée, chute, tour…) compatible avec la catégorie ;
 *   4. IDENTITÉ   : ni page d'homonymie, ni personne ; photo à licence libre et auteur certain.
 *
 * Confiance :
 *   forte   = les 4 contrôles OK, distance ≤ 500 m  → seule confiance pré-remplie « OUI » (--proposer-oui)
 *   moyenne = nom OK, distance ≤ 2 km, photo OK     → à vérifier par vous
 *   faible  = le reste                              → à vérifier par vous (jamais pré-rempli)
 *
 * Garanties : transaction READ ONLY ; aucune image existante n'est touchée ; aucun auteur n'est deviné ;
 * rien n'est appliqué (utiliser ensuite appliquer-enrichissement.ts, à blanc par défaut).
 *
 * Utilisation (depuis apps/backend) :
 *   npx tsx scripts/essai-photos-ciblees.ts --proposer-oui
 * Options : --n=N (défaut : tous)   --province=slug
 * Fichiers produits : rapports-enrichissement/photos-<date>.csv et .json
 * Variables .env : DATABASE_URL, DATABASE_SSL=false (local), WIKIMEDIA_CONTACT (facultative).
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
    type Proposition,
} from './essai-enrichissement';
import { echapperCsv } from './resume-simulations';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface LieuSansPhoto {
    id: number;
    nom: string;
    wikidataId: string;
    categorieSlug: string;
    categorieNom: string;
    province: string;
    region: string;
    latitude: number | null;
    longitude: number | null;
}

export type Confiance = 'forte' | 'moyenne' | 'faible' | 'aucune';

export interface Candidat {
    qid: string;
    libelle: string;
    description: string;
    types: string[];
    latitude: number | null;
    longitude: number | null;
    fichierP18: string | null;
    titreFr: string | null;
    titreEn: string | null;
    exclu: boolean;
    nomOk: 'coherent' | 'probable' | 'a verifier';
    distanceM: number | null;
    typeOk: 'ok' | 'incertain';
}

export interface PropositionPhoto extends Proposition {
    categorie: string;
    confiance: Confiance;
    distanceM: number | null;
    libelleWikidata: string;
    typeWikidata: string;
    lienWikidata: string;
    sourceImage: string;
    raison: string;
    autresCandidats: string;
}

export interface DependancesPhotos {
    requeter: (sql: string, parametres?: unknown[]) => Promise<Array<Record<string, unknown>>>;
    fetchFn: typeof fetch;
    pauseMs: number;
    contact: string | null;
    dossier: string;
    ecrire: (ligne: string) => void;
    ecrireFichier: (chemin: string, contenu: string) => void;
    maintenant: () => Date;
}

interface Options {
    n: number | null;
    province: string | null;
    proposerOui: boolean;
}

// ---------------------------------------------------------------------------
// Arguments et utilitaires
// ---------------------------------------------------------------------------

export function lireArguments(argv: string[]): Options {
    const options: Options = { n: null, province: null, proposerOui: false };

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

    if (options.n !== null && (!Number.isInteger(options.n) || options.n < 1 || options.n > 1000)) {
        throw new Error('--n doit être un entier entre 1 et 1000.');
    }

    return options;
}

function enregistrement(valeur: unknown): Record<string, unknown> | null {
    return valeur !== null && typeof valeur === 'object' && !Array.isArray(valeur)
        ? (valeur as Record<string, unknown>)
        : null;
}

function chaine(valeur: unknown): string | null {
    return typeof valeur === 'string' && valeur.trim() !== '' ? valeur.trim() : null;
}

/** Distance en mètres entre deux points (formule de haversine). */
export function distanceMetres(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const rad = (degres: number): number => (degres * Math.PI) / 180;
    const dLat = rad(lat2 - lat1);
    const dLon = rad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLon / 2) ** 2;

    return Math.round(6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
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

// ---------------------------------------------------------------------------
// Type de l'élément Wikidata vs catégorie du lieu
// ---------------------------------------------------------------------------

const MOTS_PAR_CATEGORIE: Record<string, RegExp> = {
    musee: /mus[ée]e|museum|galler|galerie|archive|heritage centre|interpretation/i,
    'parc-national': /park|parc|reserve|r[ée]serve|forest|for[êe]t|protected|conservation|wilderness|nature|island|[îi]le/i,
    'site-historique': /histor|fort|fortress|house|maison|church|[ée]glise|lighthouse|phare|castle|ch[âa]teau|site|monument|building|b[âa]timent|bridge|pont|station|gare|cemetery|manor|manoir|cathedral|cath[ée]drale/i,
    'point-de-vue': /tower|tour|viewpoint|observation|lookout|belv[ée]d[èe]re|mountain|montagne|peak|sommet|hill|colline|building|skyscraper|bridge|pont/i,
    'chute-cascade': /waterfall|falls|chute|cascade|rapids|rapides|gorge|canyon|river|rivi[èe]re/i,
    zoo: /zoo|aquarium|safari|wildlife|animal|park|parc/i,
    'quartier-touristique': /neighbo|quartier|district|street|rue|square|place|market|march[ée]|village|town|ville|city|area|plaza|promenade|waterfront|historic/i,
};

export function typeCompatible(categorieSlug: string, types: string[], description: string): 'ok' | 'incertain' {
    const regle = MOTS_PAR_CATEGORIE[categorieSlug];

    if (!regle) {
        return 'incertain';
    }

    return regle.test(`${types.join(' ; ')} ; ${description}`) ? 'ok' : 'incertain';
}

// ---------------------------------------------------------------------------
// Lecture Wikidata
// ---------------------------------------------------------------------------

function libelle(entite: Record<string, unknown> | null, cle: 'labels' | 'descriptions'): string[] {
    const bloc = enregistrement(entite?.[cle]);

    return ['fr', 'en']
        .map((langue) => chaine(enregistrement(bloc?.[langue])?.value))
        .filter((valeur): valeur is string => valeur !== null);
}

function aliases(entite: Record<string, unknown> | null): string[] {
    const bloc = enregistrement(entite?.aliases);

    return ['fr', 'en'].flatMap((langue) => {
        const liste = bloc?.[langue];

        return Array.isArray(liste)
            ? liste
                .map((element) => chaine(enregistrement(element)?.value))
                .filter((valeur): valeur is string => valeur !== null)
            : [];
    });
}

function valeurRevendication(entite: Record<string, unknown> | null, propriete: string): unknown[] {
    const liste = enregistrement(entite?.claims)?.[propriete];

    if (!Array.isArray(liste)) {
        return [];
    }

    return liste
        .map(enregistrement)
        .filter((c): c is Record<string, unknown> => c !== null && c.rank !== 'deprecated')
        .map((c) => enregistrement(enregistrement(c.mainsnak)?.datavalue)?.value);
}

const QID_EXCLUS = new Set(['Q5', 'Q4167410', 'Q13406463', 'Q4167836']); // personne, homonymie, liste, catégorie

export function analyserEntite(
    qid: string,
    entite: Record<string, unknown> | null,
    lieu: Pick<LieuSansPhoto, 'nom' | 'latitude' | 'longitude'>,
    libellesTypes: Map<string, string>,
): Candidat {
    const noms = [...libelle(entite, 'labels'), ...aliases(entite)];
    const typesQid = valeurRevendication(entite, 'P31')
        .map((v) => chaine(enregistrement(v)?.id))
        .filter((v): v is string => v !== null);

    const coordonnees = enregistrement(valeurRevendication(entite, 'P625')[0]);
    const lat = typeof coordonnees?.latitude === 'number' ? coordonnees.latitude : null;
    const lon = typeof coordonnees?.longitude === 'number' ? coordonnees.longitude : null;

    const p18 = valeurRevendication(entite, 'P18').find((v) => typeof v === 'string');
    const sitelinks = enregistrement(entite?.sitelinks);

    let nomOk: Candidat['nomOk'] = 'a verifier';

    for (const nom of noms) {
        const resultat = evaluerCoherence(lieu.nom, nom);

        if (resultat === 'coherent') {
            nomOk = 'coherent';
            break;
        }

        if (resultat === 'probable') {
            nomOk = 'probable';
        }
    }

    const types = typesQid.map((id) => libellesTypes.get(id) ?? id);
    const description = libelle(entite, 'descriptions').join(' ; ');

    return {
        qid,
        libelle: noms[0] ?? qid,
        description,
        types,
        latitude: lat,
        longitude: lon,
        fichierP18: typeof p18 === 'string' ? p18 : null,
        titreFr: chaine(enregistrement(sitelinks?.frwiki)?.title),
        titreEn: chaine(enregistrement(sitelinks?.enwiki)?.title),
        exclu: typesQid.some((id) => QID_EXCLUS.has(id)),
        nomOk,
        distanceM:
            lat !== null && lon !== null && lieu.latitude !== null && lieu.longitude !== null
                ? distanceMetres(lieu.latitude, lieu.longitude, lat, lon)
                : null,
        typeOk: 'incertain',
    };
}

function resultatsRecherche(reponse: unknown): string[] {
    const liste = enregistrement(reponse)?.search;

    return Array.isArray(liste)
        ? liste
            .map((element) => chaine(enregistrement(element)?.id))
            .filter((id): id is string => id !== null && /^Q\d+$/.test(id))
        : [];
}

async function chercherCandidats(lieu: LieuSansPhoto, deps: DependancesPhotos): Promise<Candidat[]> {
    let identifiants: string[] = [];

    if (/^Q\d+$/.test(lieu.wikidataId)) {
        identifiants = [lieu.wikidataId];
    } else {
        for (const langue of ['fr', 'en']) {
            const recherche = await appelerJson(
                'https://www.wikidata.org/w/api.php?' +
                new URLSearchParams({
                    action: 'wbsearchentities',
                    search: lieu.nom,
                    language: langue,
                    uselang: langue,
                    type: 'item',
                    limit: '5',
                    format: 'json',
                }).toString(),
                deps,
            );

            identifiants = [...new Set([...identifiants, ...resultatsRecherche(recherche)])];

            if (identifiants.length >= 5) {
                break;
            }
        }
    }

    if (identifiants.length === 0) {
        return [];
    }

    const entites = enregistrement(
        enregistrement(
            await appelerJson(
                'https://www.wikidata.org/w/api.php?' +
                new URLSearchParams({
                    action: 'wbgetentities',
                    ids: identifiants.join('|'),
                    props: 'labels|aliases|descriptions|claims|sitelinks',
                    languages: 'fr|en',
                    sitefilter: 'frwiki|enwiki',
                    format: 'json',
                }).toString(),
                deps,
            ),
        )?.entities,
    );

    if (!entites) {
        return [];
    }

    // Libellés des « natures » (P31), en une seule requête.
    const idsTypes = new Set<string>();

    for (const qid of identifiants) {
        for (const valeur of valeurRevendication(enregistrement(entites[qid]), 'P31')) {
            const id = chaine(enregistrement(valeur)?.id);

            if (id) {
                idsTypes.add(id);
            }
        }
    }

    const libellesTypes = new Map<string, string>();

    if (idsTypes.size > 0) {
        const reponse = enregistrement(
            enregistrement(
                await appelerJson(
                    'https://www.wikidata.org/w/api.php?' +
                    new URLSearchParams({
                        action: 'wbgetentities',
                        ids: [...idsTypes].slice(0, 50).join('|'),
                        props: 'labels',
                        languages: 'fr|en',
                        format: 'json',
                    }).toString(),
                    deps,
                ),
            )?.entities,
        );

        for (const [id, entite] of Object.entries(reponse ?? {})) {
            const nom = libelle(enregistrement(entite), 'labels').join(' / ');

            if (nom) {
                libellesTypes.set(id, nom);
            }
        }
    }

    return identifiants
        .map((qid) => {
            const candidat = analyserEntite(qid, enregistrement(entites[qid]), lieu, libellesTypes);

            candidat.typeOk = typeCompatible(lieu.categorieSlug, candidat.types, candidat.description);

            return candidat;
        })
        .filter((c) => !c.exclu);
}

// ---------------------------------------------------------------------------
// Choix du meilleur candidat et de l'image
// ---------------------------------------------------------------------------

function score(c: Candidat): number {
    const nom = c.nomOk === 'coherent' ? 100 : c.nomOk === 'probable' ? 40 : 0;
    const dist = c.distanceM === null ? 0 : c.distanceM <= 500 ? 60 : c.distanceM <= 2000 ? 30 : 0;
    const type = c.typeOk === 'ok' ? 20 : 0;

    return nom + dist + type;
}

export function choisirCandidat(candidats: Candidat[]): Candidat | null {
    const retenus = candidats
        .filter((c) => c.nomOk !== 'a verifier')
        .filter((c) => c.distanceM === null || c.distanceM <= 5000)
        .sort((a, b) => score(b) - score(a));

    return retenus[0] ?? null;
}

async function fichierImageArticle(candidat: Candidat, deps: DependancesPhotos): Promise<string | null> {
    for (const [langue, titre] of [
        ['fr', candidat.titreFr],
        ['en', candidat.titreEn],
    ] as const) {
        if (!titre) {
            continue;
        }

        const reponse = await appelerJson(
            `https://${langue}.wikipedia.org/w/api.php?` +
            new URLSearchParams({
                action: 'query',
                prop: 'pageimages',
                piprop: 'name',
                titles: titre,
                format: 'json',
                formatversion: '2',
            }).toString(),
            deps,
        );

        const pages = enregistrement(enregistrement(reponse)?.query)?.pages;
        const nom = Array.isArray(pages) ? chaine(enregistrement(pages[0])?.pageimage) : null;

        if (nom) {
            return nom.replace(/_/g, ' ');
        }
    }

    return null;
}

function formatImageAccepte(fichier: string): boolean {
    return /\.(jpe?g|png|webp)$/i.test(fichier);
}

export function evaluerConfiance(
    candidat: Candidat,
    statutImage: Proposition['statutImage'],
): { confiance: Confiance; raison: string } {
    const raisons: string[] = [];

    raisons.push(`nom ${candidat.nomOk}`);
    raisons.push(candidat.distanceM === null ? 'coordonnées absentes' : `distance ${candidat.distanceM} m`);
    raisons.push(`type ${candidat.typeOk}`);
    raisons.push(`image ${statutImage}`);

    const texte = raisons.join(' ; ');

    if (statutImage !== 'OK') {
        return { confiance: 'faible', raison: texte };
    }

    if (
        candidat.nomOk === 'coherent' &&
        candidat.distanceM !== null &&
        candidat.distanceM <= 500 &&
        candidat.typeOk === 'ok'
    ) {
        return { confiance: 'forte', raison: texte };
    }

    if (candidat.nomOk === 'coherent' && candidat.distanceM !== null && candidat.distanceM <= 2000) {
        return { confiance: 'moyenne', raison: texte };
    }

    return { confiance: 'faible', raison: texte };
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
        raison: 'aucun candidat Wikidata fiable',
        autresCandidats: '',
    };
}

export async function traiterLieu(lieu: LieuSansPhoto, deps: DependancesPhotos): Promise<PropositionPhoto> {
    const proposition = propositionVide(lieu);
    const candidats = await chercherCandidats(lieu, deps);
    const choisi = choisirCandidat(candidats);

    proposition.autresCandidats = candidats
        .filter((c) => c !== choisi)
        .map((c) => `${c.qid} ${c.libelle}`)
        .slice(0, 4)
        .join(' | ');

    if (!choisi) {
        return proposition;
    }

    proposition.wikidataId = /^Q\d+$/.test(lieu.wikidataId) ? lieu.wikidataId : choisi.qid;
    proposition.libelleWikidata = choisi.libelle;
    proposition.typeWikidata = choisi.types.join(' / ');
    proposition.lienWikidata = `https://www.wikidata.org/wiki/${choisi.qid}`;
    proposition.distanceM = choisi.distanceM;

    let fichier = choisi.fichierP18;
    proposition.sourceImage = fichier ? 'Wikidata P18' : '';

    if (!fichier) {
        fichier = await fichierImageArticle(choisi, deps);
        proposition.sourceImage = fichier ? "image principale de l'article Wikipédia" : '';
    }

    if (!fichier) {
        const { raison } = evaluerConfiance(choisi, 'AUCUNE');

        proposition.raison = `aucune photo associée ; ${raison}`;

        return proposition;
    }

    proposition.fichierCommons = fichier;
    proposition.coherenceImage = evaluerCoherence(lieu.nom, titreDepuisFichier(fichier));

    const parametres = new URLSearchParams({
        action: 'query',
        format: 'json',
        formatversion: '2',
        titles: `File:${fichier}`,
        prop: 'imageinfo',
        iiprop: 'url|extmetadata',
        iiurlwidth: '1200',
    });
    const image = analyserCommons(
        await appelerJson(`https://commons.wikimedia.org/w/api.php?${parametres.toString()}`, deps),
    );

    if (!image) {
        proposition.statutImage = 'AUCUNE';
    } else if (!formatImageAccepte(fichier)) {
        proposition.statutImage = 'FORMAT_REFUSE';
        proposition.urlPageCommons = image.pageUrl;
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

    const evaluation = evaluerConfiance(choisi, proposition.statutImage);

    proposition.confiance = evaluation.confiance;
    proposition.raison = evaluation.raison;

    return proposition;
}

// ---------------------------------------------------------------------------
// Rapport
// ---------------------------------------------------------------------------

const COLONNES = [
    'decision_texte',
    'decision_image',
    'id',
    'nom',
    'categorie',
    'province',
    'region',
    'confiance',
    'distance_m',
    'libelle_wikidata',
    'type_wikidata',
    'lien_wikidata',
    'source_image',
    'fichier_commons',
    'statut_image',
    'licence',
    'auteur',
    'url_page_commons',
    'raison',
    'autres_candidats',
    'erreur',
] as const;

export function decisionProposee(p: PropositionPhoto): string {
    return p.confiance === 'forte' && p.statutImage === 'OK' ? 'OUI' : '';
}

export function ecrireCsv(propositions: PropositionPhoto[], proposerOui: boolean): string {
    const ordre: Record<Confiance, number> = { forte: 0, moyenne: 1, faible: 2, aucune: 3 };
    const triees = [...propositions].sort(
        (a, b) => ordre[a.confiance] - ordre[b.confiance] || a.nom.localeCompare(b.nom, 'fr-CA'),
    );

    const lignes = triees.map((p) => {
        const valeurs: Record<(typeof COLONNES)[number], string> = {
            decision_texte: '',
            decision_image: proposerOui ? decisionProposee(p) : '',
            id: String(p.id),
            nom: p.nom,
            categorie: p.categorie,
            province: p.province,
            region: p.region,
            confiance: p.confiance,
            distance_m: p.distanceM === null ? '' : String(p.distanceM),
            libelle_wikidata: p.libelleWikidata,
            type_wikidata: p.typeWikidata,
            lien_wikidata: p.lienWikidata,
            source_image: p.sourceImage,
            fichier_commons: p.fichierCommons,
            statut_image: p.statutImage,
            licence: p.licence,
            auteur: p.auteur,
            url_page_commons: p.urlPageCommons,
            raison: p.raison,
            autres_candidats: p.autresCandidats,
            erreur: p.erreur,
        };

        return COLONNES.map((colonne) => echapperCsv(valeurs[colonne])).join(';');
    });

    return `﻿${[COLONNES.join(';'), ...lignes].join('\r\n')}\r\n`;
}

function horodatage(date: Date): string {
    const d = (n: number) => String(n).padStart(2, '0');

    return (
        `${date.getFullYear()}${d(date.getMonth() + 1)}${d(date.getDate())}-` +
        `${d(date.getHours())}${d(date.getMinutes())}${d(date.getSeconds())}`
    );
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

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
         ORDER BY (coalesce(btrim(p."wikidataId"), '') <> '') DESC, p."estVedette" DESC, p.id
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
        `ESSAI À BLANC — ${lieux.length} lieu(x) actif(s) sans aucune image. Aucune écriture dans la base.\n`,
    );

    const chemin = join(deps.dossier, `photos-${horodatage(deps.maintenant())}`);
    const propositions: PropositionPhoto[] = [];
    let erreursConsecutives = 0;

    const sauvegarder = (): void => {
        deps.ecrireFichier(`${chemin}.csv`, ecrireCsv(propositions, options.proposerOui));
        deps.ecrireFichier(`${chemin}.json`, JSON.stringify(propositions, null, 2));
    };

    for (const [index, lieu] of lieux.entries()) {
        try {
            const proposition = await traiterLieu(lieu, deps);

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

        // Sauvegarde progressive : rien n'est perdu si vous interrompez (Ctrl+C).
        if ((index + 1) % 25 === 0) {
            sauvegarder();
        }
    }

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
            '(confiance forte seulement) — à relire avant d\'appliquer.',
        );
    }

    deps.ecrire(`\nRapport : ${chemin}.csv (à ouvrir dans Excel) et ${chemin}.json`);
    deps.ecrire('Aucune écriture effectuée dans la base de données.');

    return propositions;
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

    try {
        await client.query('BEGIN READ ONLY');

        await executer(process.argv.slice(2), {
            requeter: async (sql, parametres) => (await client.query(sql, parametres as unknown[])).rows,
            fetchFn: fetch,
            pauseMs: 600,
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
