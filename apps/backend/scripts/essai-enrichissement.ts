/**
 * ESSAI À BLANC DE L'ENRICHISSEMENT — LECTURE SEULE
 *
 * Pour les lieux qui ont un identifiant Wikidata (fourni par Geoapify à l'import)
 * et qui n'ont pas encore de description ou pas encore d'image, propose :
 *   - un TEXTE : l'introduction de l'article Wikipédia lié à l'élément Wikidata
 *     (français, sinon anglais), raccourcie à une longueur raisonnable ;
 *   - une IMAGE : la photo principale (propriété P18) de l'élément Wikidata,
 *     hébergée sur Wikimedia Commons, avec auteur et licence.
 *
 * Garanties :
 *   - AUCUNE écriture : transaction READ ONLY, annulée à la fin ;
 *   - aucune recherche « par nom » : sans identifiant Wikidata, rien n'est proposé ;
 *   - un texte ou une image DÉJÀ présent n'est jamais proposé de nouveau ;
 *   - un auteur incertain (« assumed », « Own work », inconnu) n'est JAMAIS deviné :
 *     l'image est alors marquée AUTEUR_INCERTAIN et reste en attente ;
 *   - rien n'est appliqué : le script produit un rapport à relire.
 *
 * Fichiers produits dans rapports-enrichissement/ :
 *   essai-<date>.csv        tableau à ouvrir dans Excel (colonnes de décision)
 *   essai-<date>.json       propositions complètes (lu par appliquer-enrichissement.ts)
 *   a-traduire-<date>.json  textes ANGLAIS pertinents, à me renvoyer pour traduction
 *
 * Utilisation (depuis apps/backend) :
 *   npx tsx scripts/essai-enrichissement.ts --n=300 --proposer-oui
 *
 * Options : --n=N (1 à 300, défaut 20)   --province=slug
 *           --proposer-oui : pré-remplit « OUI » seulement pour les contenus fiables
 *             - texte : article français, titre qui contient le nom du lieu (ou l'inverse) ;
 *             - image : licence libre, auteur certain, et nom du lieu retrouvé dans le
 *               titre de l'article ou le nom du fichier.
 *             Les cas probables ou douteux restent vides : à vous de décider.
 * Variables .env : DATABASE_URL (obligatoire), DATABASE_SSL=false (base locale),
 *                  WIKIMEDIA_CONTACT (facultative, ajoutée au User-Agent).
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { echapperCsv } from './resume-simulations';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Lieu {
    id: number;
    nom: string;
    ville: string | null;
    province: string;
    region: string;
    wikidataId: string;
    /** Le lieu a déjà une description ou un résumé : on n'y touche pas. */
    aTexte: boolean;
    /** Le lieu a déjà une image (ou une miniature historique) : on n'y touche pas. */
    aImage: boolean;
}

export type StatutTexte =
    | 'FR'
    | 'EN_SEULEMENT'
    | 'AUCUN'
    | 'HOMONYMIE'
    | 'TROP_COURT'
    | 'DEJA_PRESENT'
    | 'ERREUR';

export type StatutImage =
    | 'OK'
    | 'AUTEUR_INCERTAIN'
    | 'LICENCE_A_VERIFIER'
    | 'FORMAT_REFUSE'
    | 'AUCUNE'
    | 'DEJA_PRESENTE'
    | 'ERREUR';

export type Coherence = 'coherent' | 'probable' | 'a verifier' | '';

export interface Proposition {
    id: number;
    nom: string;
    province: string;
    region: string;
    wikidataId: string;
    statutTexte: StatutTexte;
    langue: string;
    titreArticle: string;
    coherence: Coherence;
    /** Introduction complète de l'article. */
    texte: string;
    /** Introduction raccourcie (celle qui sera publiée sauf texte revu). */
    texteCourt: string;
    tronque: boolean;
    urlArticle: string;
    statutImage: StatutImage;
    coherenceImage: Coherence;
    fichierCommons: string;
    urlImage: string;
    urlPageCommons: string;
    licence: string;
    /** Vide si l'auteur est incertain : il n'est jamais déduit. */
    auteur: string;
    erreur: string;
}

export interface DependancesEssai {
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
    n: number;
    province: string | null;
    proposerOui: boolean;
}

// ---------------------------------------------------------------------------
// Arguments
// ---------------------------------------------------------------------------

export function lireArguments(argv: string[]): Options {
    const options: Options = { n: 20, province: null, proposerOui: false };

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

    if (!Number.isInteger(options.n) || options.n < 1 || options.n > 300) {
        throw new Error('--n doit être un entier entre 1 et 300.');
    }

    return options;
}

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

function enregistrement(valeur: unknown): Record<string, unknown> | null {
    return valeur !== null && typeof valeur === 'object' && !Array.isArray(valeur)
        ? (valeur as Record<string, unknown>)
        : null;
}

function chaine(valeur: unknown): string | null {
    return typeof valeur === 'string' && valeur.trim() !== '' ? valeur.trim() : null;
}

function normaliser(texte: string): string {
    return texte
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

const MOTS_IGNORES = new Set([
    'parc', 'national', 'nationale', 'site', 'lieu', 'historique', 'park', 'the', 'of',
    'des', 'les', 'une', 'aux', 'sur', 'canada', 'quebec',
]);

/**
 * - coherent   : le titre contient le nom du lieu (ou l'inverse) → fiable ;
 * - probable   : un mot significatif en commun seulement → à vérifier par vous ;
 * - a verifier : rien en commun.
 */
export function evaluerCoherence(nomLieu: string, titre: string): 'coherent' | 'probable' | 'a verifier' {
    const t = normaliser(titre);
    const nom = normaliser(nomLieu);

    if (!t || !nom) {
        return 'a verifier';
    }

    if (t.includes(nom) || nom.includes(t)) {
        return 'coherent';
    }

    const motsTitre = new Set(t.split(' '));
    const motsNom = nom.split(' ').filter((mot) => mot.length >= 4 && !MOTS_IGNORES.has(mot));

    return motsNom.some((mot) => motsTitre.has(mot)) ? 'probable' : 'a verifier';
}

export function nettoyerHtml(valeur: unknown): string {
    return (chaine(valeur) ?? '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/\s+/g, ' ')
        .trim();
}

/**
 * Retourne l'auteur seulement s'il est CERTAIN. Les mentions du type
 * « No machine-readable author provided. X assumed », « Own work », « Unknown »
 * ou un texte trop long (crédit complexe) donnent null : on ne devine jamais.
 */
export function auteurCertain(brut: string): string | null {
    const texte = brut.replace(/\s+/g, ' ').trim();

    if (
        !texte ||
        texte.length > 120 ||
        /no machine-readable author/i.test(texte) ||
        /\bassumed\b/i.test(texte) ||
        /^(own work|unknown|anonymous|anonyme|inconnu|n\/a|\?+|none|-)\b/i.test(texte)
    ) {
        return null;
    }

    return texte;
}

const LICENCES_LIBRES = /^(cc[ -]|cc0|public domain|pd[ -]|pd$|gfdl|attribution|copyrighted free use|free art)/i;

export function licenceEstLibre(licence: string): boolean {
    return LICENCES_LIBRES.test(licence.trim());
}

/** Les licences CC BY (BY, BY-SA…) exigent le nom de l'auteur ; CC0 et domaine public non. */
export function licenceExigeAuteur(licence: string): boolean {
    return /^cc[ -]by/i.test(licence.trim());
}

function formatImageAccepte(nomFichier: string): boolean {
    return /\.(jpe?g|png|webp)$/i.test(nomFichier);
}

export function titreDepuisFichier(fichier: string): string {
    return fichier.replace(/\.[a-z0-9]+$/i, '').replace(/_/g, ' ').trim();
}

const LONGUEUR_MIN_TEXTE = 60;
export const LONGUEUR_MAX_TEXTE = 480;

/**
 * Garde les premières phrases (celles qui définissent le lieu) jusqu'à
 * LONGUEUR_MAX_TEXTE caractères, en coupant à une fin de phrase.
 */
export function raccourcirTexte(
    texte: string,
    max = LONGUEUR_MAX_TEXTE,
): { texte: string; tronque: boolean } {
    const propre = texte.replace(/\s+/g, ' ').trim();

    if (propre.length <= max) {
        return { texte: propre, tronque: false };
    }

    const finsDePhrase = /[.!?»)](?=\s+[A-ZÀ-ÖØ-Þ«"“(]|$)/g;
    let derniere = -1;
    let correspondance: RegExpExecArray | null;

    while ((correspondance = finsDePhrase.exec(propre)) !== null) {
        const fin = correspondance.index + 1;

        if (fin > max) {
            break;
        }

        derniere = fin;
    }

    if (derniere >= 120) {
        return { texte: propre.slice(0, derniere).trim(), tronque: true };
    }

    const espace = propre.lastIndexOf(' ', max - 1);

    return { texte: `${propre.slice(0, espace > 0 ? espace : max - 1).trim()}…`, tronque: true };
}

// ---------------------------------------------------------------------------
// Appels HTTP (cadence limitée, 2 essais sur erreur temporaire)
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Wikidata → titres d'articles + image principale
// ---------------------------------------------------------------------------

interface DonneesWikidata {
    titreFr: string | null;
    titreEn: string | null;
    fichierImage: string | null;
}

export function analyserWikidata(reponse: unknown, id: string): DonneesWikidata {
    const entite = enregistrement(enregistrement(enregistrement(reponse)?.entities)?.[id]);
    const sitelinks = enregistrement(entite?.sitelinks);
    const titreFr = chaine(enregistrement(sitelinks?.frwiki)?.title);
    const titreEn = chaine(enregistrement(sitelinks?.enwiki)?.title);

    let fichierImage: string | null = null;
    const p18 = enregistrement(entite?.claims)?.P18;

    if (Array.isArray(p18)) {
        const valides = p18
            .map(enregistrement)
            .filter((c): c is Record<string, unknown> => c !== null && c.rank !== 'deprecated');
        const choisi = valides.find((c) => c.rank === 'preferred') ?? valides[0];

        fichierImage = chaine(
            enregistrement(enregistrement(choisi?.mainsnak)?.datavalue)?.value,
        );
    }

    return { titreFr, titreEn, fichierImage };
}

// ---------------------------------------------------------------------------
// Wikipédia (introduction)
// ---------------------------------------------------------------------------

interface ResumeArticle {
    type: 'ok' | 'homonymie' | 'absent';
    titre: string;
    texte: string;
    url: string;
}

export function analyserResume(reponse: unknown, langue: string, titreDemande: string): ResumeArticle {
    const donnees = enregistrement(reponse);

    if (!donnees || !chaine(donnees.title)) {
        return { type: 'absent', titre: titreDemande, texte: '', url: '' };
    }

    const titre = chaine(donnees.title) ?? titreDemande;
    const url =
        chaine(enregistrement(enregistrement(donnees.content_urls)?.desktop)?.page) ??
        `https://${langue}.wikipedia.org/wiki/${encodeURIComponent(titre.replace(/ /g, '_'))}`;

    if (chaine(donnees.type)?.toLowerCase().includes('disambiguation')) {
        return { type: 'homonymie', titre, texte: '', url };
    }

    const texte = (chaine(donnees.extract) ?? '').replace(/\s+/g, ' ');

    return { type: 'ok', titre, texte, url };
}

async function lireArticle(
    langue: string,
    titre: string,
    deps: DependancesEssai,
): Promise<ResumeArticle> {
    const url =
        `https://${langue}.wikipedia.org/api/rest_v1/page/summary/` + encodeURIComponent(titre);

    return analyserResume(await appelerJson(url, deps), langue, titre);
}

// ---------------------------------------------------------------------------
// Commons (métadonnées de l'image)
// ---------------------------------------------------------------------------

interface ImageCommons {
    url: string;
    pageUrl: string;
    licence: string;
    auteurBrut: string;
}

export function analyserCommons(reponse: unknown): ImageCommons | null {
    const pages = enregistrement(enregistrement(reponse)?.query)?.pages;
    const page = Array.isArray(pages) ? enregistrement(pages[0]) : null;

    if (!page || page.missing === true) {
        return null;
    }

    const infos = Array.isArray(page.imageinfo) ? enregistrement(page.imageinfo[0]) : null;
    const meta = enregistrement(infos?.extmetadata);
    const brute = chaine(infos?.thumburl) ?? chaine(infos?.url);

    if (!infos || !brute) {
        return null;
    }

    return {
        // Largeur 1200 px ; les paramètres de suivi (?utm_…) sont retirés.
        url: brute.split('?')[0],
        pageUrl: chaine(infos.descriptionurl) ?? '',
        licence: nettoyerHtml(enregistrement(meta?.LicenseShortName)?.value),
        auteurBrut: nettoyerHtml(enregistrement(meta?.Artist)?.value),
    };
}

async function lireImage(fichier: string, deps: DependancesEssai): Promise<ImageCommons | null> {
    const parametres = new URLSearchParams({
        action: 'query',
        format: 'json',
        formatversion: '2',
        titles: `File:${fichier}`,
        prop: 'imageinfo',
        iiprop: 'url|extmetadata',
        iiurlwidth: '1200',
    });

    return analyserCommons(
        await appelerJson(`https://commons.wikimedia.org/w/api.php?${parametres.toString()}`, deps),
    );
}

// ---------------------------------------------------------------------------
// Traitement d'un lieu
// ---------------------------------------------------------------------------

function propositionVide(lieu: Lieu): Proposition {
    return {
        id: lieu.id,
        nom: lieu.nom,
        province: lieu.province,
        region: lieu.region,
        wikidataId: lieu.wikidataId,
        statutTexte: lieu.aTexte ? 'DEJA_PRESENT' : 'AUCUN',
        langue: '',
        titreArticle: '',
        coherence: '',
        texte: '',
        texteCourt: '',
        tronque: false,
        urlArticle: '',
        statutImage: lieu.aImage ? 'DEJA_PRESENTE' : 'AUCUNE',
        coherenceImage: '',
        fichierCommons: '',
        urlImage: '',
        urlPageCommons: '',
        licence: '',
        auteur: '',
        erreur: '',
    };
}

export async function traiterLieu(lieu: Lieu, deps: DependancesEssai): Promise<Proposition> {
    const proposition = propositionVide(lieu);

    if (!/^Q\d+$/.test(lieu.wikidataId)) {
        proposition.erreur = `identifiant Wikidata invalide : ${lieu.wikidataId}`;
        proposition.statutTexte = lieu.aTexte ? 'DEJA_PRESENT' : 'ERREUR';
        proposition.statutImage = lieu.aImage ? 'DEJA_PRESENTE' : 'ERREUR';

        return proposition;
    }

    const wikidata = analyserWikidata(
        await appelerJson(
            'https://www.wikidata.org/w/api.php?' +
            new URLSearchParams({
                action: 'wbgetentities',
                ids: lieu.wikidataId,
                props: 'sitelinks|claims',
                sitefilter: 'frwiki|enwiki',
                format: 'json',
            }).toString(),
            deps,
        ),
        lieu.wikidataId,
    );

    // --- Texte (seulement si le lieu n'en a pas) -----------------------------
    const langue = wikidata.titreFr ? 'fr' : wikidata.titreEn ? 'en' : null;
    const titre = wikidata.titreFr ?? wikidata.titreEn;

    if (!lieu.aTexte && langue && titre) {
        const article = await lireArticle(langue, titre, deps);

        proposition.langue = langue;
        proposition.titreArticle = article.titre;
        proposition.urlArticle = article.url;

        if (article.type === 'homonymie') {
            proposition.statutTexte = 'HOMONYMIE';
        } else if (article.type === 'absent') {
            proposition.statutTexte = 'AUCUN';
        } else if (article.texte.length < LONGUEUR_MIN_TEXTE) {
            proposition.statutTexte = 'TROP_COURT';
            proposition.texte = article.texte;
            proposition.texteCourt = article.texte;
        } else {
            const court = raccourcirTexte(article.texte);

            proposition.statutTexte = langue === 'fr' ? 'FR' : 'EN_SEULEMENT';
            proposition.texte = article.texte;
            proposition.texteCourt = court.texte;
            proposition.tronque = court.tronque;
            proposition.coherence = evaluerCoherence(lieu.nom, article.titre);
        }
    }

    // --- Image (seulement si le lieu n'en a pas) -----------------------------
    if (!lieu.aImage && wikidata.fichierImage) {
        proposition.fichierCommons = wikidata.fichierImage;
        proposition.coherenceImage = evaluerCoherence(lieu.nom, titreDepuisFichier(wikidata.fichierImage));

        const image = await lireImage(wikidata.fichierImage, deps);

        if (!image) {
            proposition.statutImage = 'AUCUNE';
        } else if (!formatImageAccepte(wikidata.fichierImage)) {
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
    }

    return proposition;
}

// ---------------------------------------------------------------------------
// Décisions proposées (seulement avec --proposer-oui)
// ---------------------------------------------------------------------------

export function decisionTexteProposee(p: Proposition): string {
    return p.statutTexte === 'FR' && p.coherence === 'coherent' ? 'OUI' : '';
}

export function decisionImageProposee(p: Proposition): string {
    const nomRetrouve = p.coherence === 'coherent' || p.coherenceImage === 'coherent';

    return p.statutImage === 'OK' && nomRetrouve ? 'OUI' : '';
}

// ---------------------------------------------------------------------------
// Rapport
// ---------------------------------------------------------------------------

const COLONNES_CSV = [
    'decision_texte',
    'decision_image',
    'id',
    'nom',
    'province',
    'region',
    'wikidata',
    'statut_texte',
    'langue',
    'titre_article',
    'coherence',
    'tronque',
    'apercu_texte',
    'url_article',
    'statut_image',
    'coherence_image',
    'fichier_commons',
    'licence',
    'auteur',
    'url_page_commons',
    'erreur',
] as const;

function ligneCsv(p: Proposition, proposerOui: boolean): string {
    const valeurs: Record<(typeof COLONNES_CSV)[number], string> = {
        decision_texte: proposerOui ? decisionTexteProposee(p) : '',
        decision_image: proposerOui ? decisionImageProposee(p) : '',
        id: String(p.id),
        nom: p.nom,
        province: p.province,
        region: p.region,
        wikidata: p.wikidataId,
        statut_texte: p.statutTexte,
        langue: p.langue,
        titre_article: p.titreArticle,
        coherence: p.coherence,
        tronque: p.tronque ? 'oui' : '',
        apercu_texte: p.texteCourt.length > 300 ? `${p.texteCourt.slice(0, 300)}…` : p.texteCourt,
        url_article: p.urlArticle,
        statut_image: p.statutImage,
        coherence_image: p.coherenceImage,
        fichier_commons: p.fichierCommons,
        licence: p.licence,
        auteur: p.auteur,
        url_page_commons: p.urlPageCommons,
        erreur: p.erreur,
    };

    return COLONNES_CSV.map((colonne) => echapperCsv(valeurs[colonne])).join(';');
}

export function ecrireCsv(propositions: Proposition[], proposerOui = false): string {
    return `﻿${[
        COLONNES_CSV.join(';'),
        ...propositions.map((p) => ligneCsv(p, proposerOui)),
    ].join('\r\n')}\r\n`;
}

export interface TexteATraduire {
    id: number;
    nom: string;
    titreArticle: string;
    urlArticle: string;
    texte: string;
}

/** Textes anglais pertinents (titre cohérent ou probable) à me renvoyer pour traduction. */
export function textesATraduire(propositions: Proposition[]): TexteATraduire[] {
    return propositions
        .filter(
            (p) =>
                p.statutTexte === 'EN_SEULEMENT' &&
                p.coherence !== 'a verifier' &&
                p.texteCourt.length >= 80,
        )
        .map((p) => ({
            id: p.id,
            nom: p.nom,
            titreArticle: p.titreArticle,
            urlArticle: p.urlArticle,
            texte: p.texteCourt,
        }));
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

export async function executer(argv: string[], deps: DependancesEssai): Promise<Proposition[]> {
    const options = lireArguments(argv);

    const lignes = await deps.requeter(
        `SELECT * FROM (
             SELECT p.id, p.nom, p.ville, p."wikidataId", pr.slug AS province, r.slug AS region,
                    (coalesce(btrim(p.description), '') <> '' OR coalesce(btrim(p.resume), '') <> '') AS a_texte,
                    (EXISTS (SELECT 1 FROM place_images i WHERE i."placeId" = p.id)
                     OR coalesce(btrim(p."thumbnailUrl"), '') <> '') AS a_image
             FROM places p
             JOIN regions r ON r.id = p."regionId"
             JOIN provinces pr ON pr.id = r."provinceId"
             WHERE p."estActif" = true
               AND p."wikidataId" IS NOT NULL AND btrim(p."wikidataId") <> ''
               AND ($2::text IS NULL OR pr.slug = $2)
         ) t
         WHERE NOT t.a_texte OR NOT t.a_image
         ORDER BY md5(t.id::text)
         LIMIT $1`,
        [options.n, options.province],
    );

    const lieux: Lieu[] = lignes.map((l) => ({
        id: Number(l.id),
        nom: String(l.nom),
        ville: (l.ville as string | null) ?? null,
        province: String(l.province),
        region: String(l.region),
        wikidataId: String(l.wikidataId).trim(),
        aTexte: l.a_texte === true,
        aImage: l.a_image === true,
    }));

    deps.ecrire(
        `ESSAI À BLANC — ${lieux.length} lieu(x) avec identifiant Wikidata et sans description ` +
        'ou sans image. Aucune écriture dans la base.\n',
    );

    const propositions: Proposition[] = [];
    let erreursConsecutives = 0;

    for (const lieu of lieux) {
        try {
            propositions.push(await traiterLieu(lieu, deps));
            erreursConsecutives = 0;
            deps.ecrire(`  ✓ ${lieu.nom}`);
        } catch (error: unknown) {
            erreursConsecutives += 1;

            const p = propositionVide(lieu);

            p.statutTexte = lieu.aTexte ? 'DEJA_PRESENT' : 'ERREUR';
            p.statutImage = lieu.aImage ? 'DEJA_PRESENTE' : 'ERREUR';
            p.erreur = error instanceof Error ? error.message : String(error);
            propositions.push(p);
            deps.ecrire(`  ✗ ${lieu.nom} : ${p.erreur}`);

            if (erreursConsecutives >= 3) {
                deps.ecrire('\nTrois erreurs de suite : arrêt (service indisponible ou réseau coupé).');
                break;
            }
        }
    }

    const chemin = join(deps.dossier, `essai-${horodatage(deps.maintenant())}`);
    const cheminTraduire = join(deps.dossier, `a-traduire-${horodatage(deps.maintenant())}.json`);
    const aTraduire = textesATraduire(propositions);

    deps.ecrireFichier(`${chemin}.csv`, ecrireCsv(propositions, options.proposerOui));
    deps.ecrireFichier(`${chemin}.json`, JSON.stringify(propositions, null, 2));
    deps.ecrireFichier(cheminTraduire, JSON.stringify(aTraduire, null, 2));

    const compter = (valeurs: string[]): Record<string, number> =>
        valeurs.reduce<Record<string, number>>((acc, v) => {
            acc[v] = (acc[v] ?? 0) + 1;

            return acc;
        }, {});

    deps.ecrire('\nTextes :');
    console.table(compter(propositions.map((p) => p.statutTexte)));
    deps.ecrire('Images :');
    console.table(compter(propositions.map((p) => p.statutImage)));

    if (options.proposerOui) {
        deps.ecrire(
            `Décisions proposées : ${propositions.filter((p) => decisionTexteProposee(p) === 'OUI').length} texte(s), ` +
            `${propositions.filter((p) => decisionImageProposee(p) === 'OUI').length} image(s) — à relire avant d'appliquer.`,
        );
    }

    deps.ecrire(`\nTextes anglais à traduire : ${aTraduire.length}`);
    deps.ecrire(`\nRapport : ${chemin}.csv (à ouvrir dans Excel) et ${chemin}.json`);
    deps.ecrire(`À me renvoyer pour la traduction : ${cheminTraduire}`);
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
        // Toute tentative d'écriture sera refusée par PostgreSQL.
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
