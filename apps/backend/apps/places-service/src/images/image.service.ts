import { HttpService } from '@nestjs/axios';
import { Injectable, Logger } from '@nestjs/common';
import { AxiosError } from 'axios';
import { firstValueFrom } from 'rxjs';

export interface ImageLieu {
    url: string;
    thumbnailUrl: string;
    titre: string;
    altText: string;
    source: 'Wikimedia Commons';
    sourceUrl: string;
    auteur: string | null;
    licence: string | null;
}

interface WikimediaImageInfo {
    url?: string;
    thumburl?: string;
    descriptionurl?: string;
    extmetadata?: {
        Artist?: {
            value?: string;
        };
        LicenseShortName?: {
            value?: string;
        };
        ImageDescription?: {
            value?: string;
        };
    };
}

interface WikimediaPage {
    pageid?: number;
    title?: string;
    imageinfo?: WikimediaImageInfo[];
}

interface WikimediaSearchResponse {
    query?: {
        pages?: Record<string, WikimediaPage>;
    };
}

interface CandidatImage {
    image: ImageLieu;
    score: number;
}

interface EvaluationCandidat {
    accepte: boolean;
    score: number;
}

export type ResultatRechercheImage =
    | { statut: 'trouvee'; image: ImageLieu }
    | { statut: 'aucune' }
    | { statut: 'erreur_temporaire'; message: string }
    | { statut: 'erreur'; message: string };

/**
 * Levée quand Wikimedia refuse temporairement la requête (429,
 * 502, 503, 504 ou délai dépassé) même après plusieurs essais.
 */
export class ErreurTemporaireWikimedia extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ErreurTemporaireWikimedia';
    }
}

/** Erreur non temporaire renvoyée par Wikimedia (ex. HTTP 403/404). */
export class ErreurWikimedia extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ErreurWikimedia';
    }
}

const DELAI_MINIMAL_ENTRE_APPELS_MS = 600;
const NOMBRE_MAX_ESSAIS = 4;
const DELAI_BASE_RETRY_MS = 2_000;
const DELAI_MAX_RETRY_MS = 60_000;

const MOTS_GENERIQUES_A_RETIRER = [
    'parc national',
    'national park',
    'chutes',
    'chute',
    'waterfall',
    'falls',
    'fall',
    'rivière',
    'riviere',
    'réserve',
    'reserve',
    'plage',
    'mont',
    'lac',
    'île',
    'ile',
    'parc',
];

const MOTS_IGNORES_POUR_SCORE = new Set([
    'de',
    'du',
    'des',
    'la',
    'le',
    'les',
    'l',
    'd',
    'a',
    'au',
    'aux',
    'et',
    'en',
    'the',
    'of',
    'at',
    'in',
    'on',
    'canada',
    'quebec',
    'québec',
]);

/*
 * Termes géographiques génériques utilisés comme confirmation
 * lorsque ni la ville ni la province ne sont fournies. On ne
 * cherche jamais à lister les géographies à REJETER (liste
 * infinie et jamais complète) : on exige plutôt une confirmation
 * POSITIVE que le contenu se rattache bien au Québec/Canada.
 */
const TERMES_GEOGRAPHIQUES_GENERIQUES = [
    'quebec',
    'québec',
    'canada',
];

@Injectable()
export class ImageService {
    private readonly logger = new Logger(
        ImageService.name,
    );

    private readonly commonsApiUrl =
        'https://commons.wikimedia.org/w/api.php';

    private readonly userAgent =
        ImageService.construireUserAgent();

    private dernierAppelCommons = 0;

    private fileCadence: Promise<void> =
        Promise.resolve();

    constructor(
        private readonly httpService: HttpService,
    ) {
        if (!process.env.WIKIMEDIA_CONTACT?.trim()) {
            this.logger.warn(
                'Variable WIKIMEDIA_CONTACT absente : le User-Agent ' +
                'envoyé à Wikimedia ne contient pas de contact. ' +
                'Ajoutez-la dans votre fichier .env.',
            );
        }
    }

    /**
     * Version compatible avec l'ancien appel : retourne null quand
     * rien n'est trouvé OU quand Wikimedia est temporairement
     * indisponible. Pour distinguer ces deux cas (enrichissement
     * en lot), utiliser rechercherImagePourLieuDetaille().
     */
    async rechercherImagePourLieu(
        nomLieu: string,
        ville?: string | null,
        province?: string | null,
    ): Promise<ImageLieu | null> {
        const resultat =
            await this.rechercherImagePourLieuDetaille(
                nomLieu,
                ville,
                province,
            );

        return resultat.statut === 'trouvee'
            ? resultat.image
            : null;
    }

    async rechercherImagePourLieuDetaille(
        nomLieu: string,
        ville?: string | null,
        province?: string | null,
    ): Promise<ResultatRechercheImage> {
        const nomNormalise = nomLieu.trim();

        if (!nomNormalise) {
            return { statut: 'aucune' };
        }

        const villeNormalisee =
            ville?.trim() || undefined;

        const provinceNormalisee =
            province?.trim() || undefined;

        const tentatives =
            this.construireTentativesRecherche(
                nomNormalise,
                villeNormalisee,
                provinceNormalisee,
            );

        let meilleurCandidat:
            | CandidatImage
            | null = null;

        for (const requete of tentatives) {
            let candidat: CandidatImage | null;

            try {
                candidat =
                    await this.executerRecherche(
                        requete,
                        nomNormalise,
                        villeNormalisee,
                        provinceNormalisee,
                    );
            } catch (error: unknown) {
                if (
                    error instanceof ErreurTemporaireWikimedia ||
                    error instanceof ErreurWikimedia
                ) {
                    // Une réponse HTTP en erreur ne doit jamais être
                    // interprétée comme « aucune photographie trouvée ».
                    if (meilleurCandidat) {
                        break;
                    }
                    return {
                        statut: error instanceof ErreurTemporaireWikimedia
                            ? 'erreur_temporaire'
                            : 'erreur',
                        message: error.message,
                    };
                }
                throw error;
            }

            if (
                candidat &&
                (
                    !meilleurCandidat ||
                    candidat.score >
                    meilleurCandidat.score
                )
            ) {
                meilleurCandidat = candidat;
            }

            /*
             * Un score très élevé signifie une correspondance
             * exacte du nom complet DANS LE TITRE, confirmée
             * géographiquement et accompagnée de la ville : on
             * peut arrêter la recherche sans risque.
             */
            if (
                meilleurCandidat &&
                meilleurCandidat.score >= 25
            ) {
                break;
            }
        }

        if (!meilleurCandidat) {
            this.logger.warn(
                `Aucune image suffisamment pertinente trouvée pour "${nomLieu}".`,
            );

            return { statut: 'aucune' };
        }

        this.logger.log(
            `Image Wikimedia retenue pour "${nomLieu}" ` +
            `(score ${meilleurCandidat.score}) : ` +
            `"${meilleurCandidat.image.titre}"`,
        );

        return {
            statut: 'trouvee',
            image: meilleurCandidat.image,
        };
    }

    private static construireUserAgent(): string {
        const contact =
            process.env.WIKIMEDIA_CONTACT?.trim();

        return (
            'DecouverteQuebec/1.0 ' +
            `(projet universitaire UQAR INF39615${contact ? `; ${contact}` : ''})`
        );
    }

    /**
     * Appelle l'API Commons en respectant la cadence minimale et
     * en réessayant sur 429 / 502 / 503 / 504 / délai dépassé.
     * Le délai d'attente respecte l'en-tête Retry-After quand il
     * est présent, sinon un backoff exponentiel est utilisé.
     * Après NOMBRE_MAX_ESSAIS échecs, lève
     * ErreurTemporaireWikimedia (et non un simple null) pour que
     * l'appelant ne confonde pas « Wikimedia refuse » avec
     * « aucune image trouvée ».
     */
    private async appelerCommons(
        requete: string,
    ): Promise<WikimediaSearchResponse> {
        let dernierMessage = 'erreur inconnue';

        for (
            let essai = 1;
            essai <= NOMBRE_MAX_ESSAIS;
            essai += 1
        ) {
            await this.respecterCadence();

            try {
                const response =
                    await firstValueFrom(
                        this.httpService.get<WikimediaSearchResponse>(
                            this.commonsApiUrl,
                            {
                                params: {
                                    action:
                                        'query',
                                    format:
                                        'json',
                                    formatversion:
                                        2,

                                    generator:
                                        'search',
                                    gsrsearch:
                                        requete,
                                    gsrnamespace:
                                        6,
                                    gsrlimit:
                                        15,

                                    prop:
                                        'imageinfo',
                                    iiprop:
                                        'url|extmetadata',
                                    iiurlwidth:
                                        1200,

                                    origin:
                                        '*',
                                },
                                timeout:
                                    10_000,
                                headers: {
                                    'User-Agent':
                                        this.userAgent,
                                },
                            },
                        ),
                    );

                return response.data;
            } catch (error: unknown) {
                if (
                    !this.estErreurTemporaire(
                        error,
                    )
                ) {
                    throw error;
                }

                const statut =
                    error instanceof AxiosError
                        ? error.response?.status
                        : undefined;

                dernierMessage =
                    statut !== undefined
                        ? `HTTP ${statut}`
                        : 'aucune réponse (délai dépassé ou réseau)';

                if (essai === NOMBRE_MAX_ESSAIS) {
                    break;
                }

                const delai =
                    this.calculerDelaiRetry(
                        error,
                        essai,
                    );

                this.logger.warn(
                    `Wikimedia : ${dernierMessage} ` +
                    `(essai ${essai}/${NOMBRE_MAX_ESSAIS}). ` +
                    `Nouvel essai dans ${Math.round(delai / 1000)} s.`,
                );

                await this.attendre(delai);
            }
        }

        throw new ErreurTemporaireWikimedia(
            `Wikimedia indisponible ou limite de requêtes atteinte ` +
            `après ${NOMBRE_MAX_ESSAIS} essais ` +
            `(${dernierMessage}) pour la requête "${requete}".`,
        );
    }

    private estErreurTemporaire(
        error: unknown,
    ): boolean {
        if (!(error instanceof AxiosError)) {
            return false;
        }

        const statut = error.response?.status;

        // Pas de réponse : délai dépassé ou coupure réseau.
        if (statut === undefined) {
            return true;
        }

        return (
            statut === 429 ||
            statut === 502 ||
            statut === 503 ||
            statut === 504
        );
    }

    private calculerDelaiRetry(
        error: unknown,
        essai: number,
    ): number {
        let delai =
            DELAI_BASE_RETRY_MS * 2 ** (essai - 1);

        if (error instanceof AxiosError) {
            const entete: unknown =
                error.response?.headers?.[
                'retry-after'
                ];

            const valeur = Array.isArray(entete)
                ? entete[0]
                : entete;

            if (
                typeof valeur === 'string' ||
                typeof valeur === 'number'
            ) {
                const secondes = Number(valeur);

                if (
                    Number.isFinite(secondes) &&
                    secondes >= 0
                ) {
                    delai = Math.max(
                        delai,
                        secondes * 1000,
                    );
                } else {
                    // Retry-After peut aussi être une date HTTP.
                    const date = Date.parse(
                        String(valeur),
                    );

                    if (!Number.isNaN(date)) {
                        delai = Math.max(
                            delai,
                            date - Date.now(),
                        );
                    }
                }
            }
        }

        return Math.min(
            Math.max(delai, 0),
            DELAI_MAX_RETRY_MS,
        );
    }

    /**
     * Garantit un écart minimal entre deux appels Commons, même
     * si plusieurs recherches sont lancées en parallèle (les
     * appels sont mis en file).
     */
    private respecterCadence(): Promise<void> {
        const suite = this.fileCadence.then(
            async () => {
                const attente =
                    DELAI_MINIMAL_ENTRE_APPELS_MS -
                    (Date.now() -
                        this.dernierAppelCommons);

                if (attente > 0) {
                    await this.attendre(attente);
                }

                this.dernierAppelCommons =
                    Date.now();
            },
        );

        this.fileCadence = suite.catch(
            () => undefined,
        );

        return suite;
    }

    private attendre(ms: number): Promise<void> {
        return new Promise<void>((resolve) => {
            setTimeout(resolve, ms);
        });
    }

    private construireTentativesRecherche(
        nom: string,
        ville?: string,
        province?: string,
    ): string[] {
        const tentatives =
            new Set<string>();

        const ajouter = (
            termes: Array<string | undefined>,
        ) => {
            const requete = termes
                .filter(
                    (
                        valeur,
                    ): valeur is string =>
                        Boolean(valeur),
                )
                .join(' ')
                .trim();

            if (requete) {
                tentatives.add(
                    requete,
                );
            }
        };

        ajouter([
            nom,
            ville,
            province,
            'Canada',
        ]);

        ajouter([
            nom,
            ville,
            'Canada',
        ]);

        ajouter([
            nom,
            province,
            'Canada',
        ]);

        ajouter([
            nom,
            'Quebec',
            'Canada',
        ]);

        ajouter([
            nom,
            'Canada',
        ]);

        ajouter([
            nom,
            ville,
        ]);

        ajouter([
            nom,
        ]);

        const nomSansMotsGeneriques =
            this.retirerMotsGeneriques(
                nom,
            );

        if (
            nomSansMotsGeneriques &&
            this.normaliserTexte(
                nomSansMotsGeneriques,
            ) !==
            this.normaliserTexte(
                nom,
            )
        ) {
            ajouter([
                nomSansMotsGeneriques,
                ville,
                'Quebec',
            ]);

            ajouter([
                nomSansMotsGeneriques,
                'Quebec',
            ]);

            ajouter([
                nomSansMotsGeneriques,
            ]);
        }

        return Array.from(
            tentatives,
        );
    }

    private retirerMotsGeneriques(
        nom: string,
    ): string {
        let resultat = nom;

        const motsTries = [
            ...MOTS_GENERIQUES_A_RETIRER,
        ].sort(
            (a, b) =>
                b.length - a.length,
        );

        for (const mot of motsTries) {
            const motif =
                new RegExp(
                    `\\b${this.echapperRegExp(
                        mot,
                    )}\\b`,
                    'gi',
                );

            resultat =
                resultat.replace(
                    motif,
                    ' ',
                );
        }

        return resultat
            .replace(/\s+/g, ' ')
            .trim();
    }

    private async executerRecherche(
        requete: string,
        nomLieu: string,
        ville?: string,
        province?: string,
    ): Promise<CandidatImage | null> {
        try {
            const donnees =
                await this.appelerCommons(
                    requete,
                );

            const pages =
                donnees.query
                    ?.pages;

            if (!pages) {
                return null;
            }

            const motsImportants =
                this.extraireMotsImportants(
                    nomLieu,
                );

            const termesGeographiquesPositifs =
                this.construireTermesGeographiquesPositifs(
                    ville,
                    province,
                );

            let meilleurCandidat:
                | CandidatImage
                | null = null;

            for (
                const candidat of
                Object.values(pages)
            ) {
                const imageInfo =
                    candidat
                        .imageinfo?.[0];

                const urlOriginale =
                    imageInfo?.url;

                const thumbnailUrl =
                    imageInfo
                        ?.thumburl ??
                    urlOriginale;

                if (
                    !urlOriginale ||
                    !thumbnailUrl
                ) {
                    continue;
                }

                if (
                    !this.estFormatImageAccepte(
                        urlOriginale,
                    )
                ) {
                    continue;
                }

                const titre =
                    candidat.title
                        ?.replace(
                            /^File:/i,
                            '',
                        )
                        .trim() ||
                    nomLieu;

                const description =
                    this.nettoyerTexteHtml(
                        imageInfo
                            .extmetadata
                            ?.ImageDescription
                            ?.value,
                    );

                const evaluation =
                    this.evaluerPertinence(
                        nomLieu,
                        motsImportants,
                        ville,
                        termesGeographiquesPositifs,
                        titre,
                        description,
                    );

                if (!evaluation.accepte) {
                    continue;
                }

                const image: ImageLieu = {
                    url:
                        urlOriginale,
                    thumbnailUrl,
                    titre,
                    altText:
                        description ||
                        nomLieu,
                    source:
                        'Wikimedia Commons',
                    sourceUrl:
                        imageInfo
                            .descriptionurl ??
                        urlOriginale,
                    auteur:
                        this.nettoyerTexteHtml(
                            imageInfo
                                .extmetadata
                                ?.Artist
                                ?.value,
                        ),
                    licence:
                        this.nettoyerTexteHtml(
                            imageInfo
                                .extmetadata
                                ?.LicenseShortName
                                ?.value,
                        ),
                };

                if (
                    !meilleurCandidat ||
                    evaluation.score >
                    meilleurCandidat.score
                ) {
                    meilleurCandidat = {
                        image,
                        score: evaluation.score,
                    };
                }
            }

            return meilleurCandidat;
        } catch (error: unknown) {
            if (error instanceof ErreurTemporaireWikimedia) {
                throw error;
            }

            const message = this.construireMessageErreur(
                nomLieu,
                requete,
                error,
            );
            this.logger.warn(message);
            throw new ErreurWikimedia(message);
        }
    }

    /**
     * Construit la liste des termes géographiques dont la
     * présence dans le titre OU la description constitue une
     * CONFIRMATION que l'image se rattache bien au bon endroit.
     * Priorité à la ville et à la province fournies (les plus
     * précises) ; à défaut, on retombe sur "Québec"/"Canada" en
     * général. La description reste utile ICI, uniquement pour
     * la confirmation géographique — jamais pour matcher le nom
     * du lieu (voir evaluerPertinence).
     */
    private construireTermesGeographiquesPositifs(
        ville?: string,
        province?: string,
    ): string[] {
        const termes = new Set<string>();

        const villeNormalisee =
            ville
                ? this.normaliserTexte(ville)
                : '';

        const provinceNormalisee =
            province
                ? this.normaliserTexte(province)
                : '';

        if (villeNormalisee) {
            termes.add(villeNormalisee);
        }

        if (provinceNormalisee) {
            termes.add(provinceNormalisee);
        }

        for (
            const terme of
            TERMES_GEOGRAPHIQUES_GENERIQUES
        ) {
            termes.add(
                this.normaliserTexte(terme),
            );
        }

        return Array.from(termes).filter(
            (terme) => terme.length > 0,
        );
    }

    /**
     * Vérifie si le contenu analysé (titre + description) contient
     * au moins un des termes géographiques de confirmation.
     */
    private aConfirmationGeographique(
        contenu: string,
        termesGeographiquesPositifs: string[],
    ): boolean {
        return termesGeographiquesPositifs.some(
            (terme) => contenu.includes(terme),
        );
    }

    /**
     * Évalue si un candidat Wikimedia correspond véritablement au
     * lieu recherché.
     *
     * Deux exigences INDÉPENDANTES et toutes deux obligatoires :
     *
     * A) Confirmation géographique — dans le TITRE OU la
     *    description (Québec/Canada/ville/province). La
     *    description est acceptée ici : une photo légitime du
     *    bon lieu peut très bien ne mentionner la géographie que
     *    dans sa description.
     *
     * B) Correspondance du NOM DU LIEU — mais celle-ci doit
     *    obligatoirement se faire DANS LE TITRE, jamais dans la
     *    description. C'est la correction clé : auparavant, deux
     *    mots distinctifs comme "cannonball" et "tree" pouvaient
     *    être trouvés séparément, dispersés dans une longue
     *    description sans rapport ("A cannonball is cemented in
     *    the muzzle... near a tree..."), ce qui validait à tort
     *    des photos sans lien avec le lieu "Cannonball Tree". En
     *    limitant le matching du nom au titre — généralement
     *    court et descriptif du sujet réel de la photo — ce genre
     *    de faux positif disparaît : un titre du type "German
     *    First World War 21-cm Mörser... Quebec City..." ne
     *    contient ni "cannonball" ni "tree" et sera rejeté.
     *
     * Sous-règles pour (B), toujours appliquées au TITRE
     * uniquement :
     *   - Nom complet présent dans le titre → excellent signal.
     *   - Nom composé (≥ 2 mots distinctifs) → au moins 2 de ces
     *     mots doivent apparaître dans le titre.
     *   - Nom simple (1 mot distinctif) → ce mot doit apparaître
     *     dans le titre, ET tous les autres mots du nom (chiffres
     *     compris) doivent y figurer comme mots entiers. Ainsi
     *     « 4 Pins » n'est plus validé par « Avenue des Pins ».
     */
    private evaluerPertinence(
        nomLieu: string,
        motsImportants: string[],
        ville: string | undefined,
        termesGeographiquesPositifs: string[],
        titre: string,
        description: string | null,
    ): EvaluationCandidat {
        const titreNormalise =
            this.normaliserTexte(
                titre,
            );

        const descriptionNormalisee =
            this.normaliserTexte(
                description ?? '',
            );

        const contenu =
            `${titreNormalise} ${descriptionNormalisee}`;

        const confirmationGeographique =
            this.aConfirmationGeographique(
                contenu,
                termesGeographiquesPositifs,
            );

        /*
         * Aucune confirmation géographique positive : on rejette
         * par prudence, peu importe la correspondance du nom.
         */
        if (!confirmationGeographique) {
            return {
                accepte: false,
                score: 0,
            };
        }

        const nomNormalise =
            this.normaliserTexte(
                nomLieu,
            );

        /*
         * La correspondance exacte du nom ne compte que si elle
         * apparaît DANS LE TITRE — jamais dans la description
         * seule.
         */
        const correspondanceExacteDansTitre =
            nomNormalise.length > 0 &&
            titreNormalise.includes(
                nomNormalise,
            );

        const villePresente =
            Boolean(
                ville &&
                this.normaliserTexte(
                    ville,
                ) &&
                contenu.includes(
                    this.normaliserTexte(
                        ville,
                    ),
                ),
            );

        if (correspondanceExacteDansTitre) {
            const score =
                20 +
                (
                    villePresente
                        ? 5
                        : 0
                );

            return {
                accepte: true,
                score,
            };
        }

        /*
         * Comptage des mots distinctifs — UNIQUEMENT dans le
         * titre. C'est ce qui empêche des mots dispersés dans une
         * longue description de valider un candidat sans lien
         * réel avec le lieu.
         */
        let motsCorrespondantsDansTitre = 0;

        for (
            const mot of
            motsImportants
        ) {
            if (
                titreNormalise.includes(
                    mot,
                )
            ) {
                motsCorrespondantsDansTitre += 1;
            }
        }

        const nomEstCompose =
            motsImportants.length >= 2;

        if (nomEstCompose) {
            /*
             * Pour un nom composé, il faut au moins deux des mots
             * distinctifs présents DANS LE TITRE. Un seul mot
             * (ex. juste "tree" ou juste "cannonball") reste
             * insuffisant.
             */
            if (motsCorrespondantsDansTitre < 2) {
                return {
                    accepte: false,
                    score: 0,
                };
            }

            const score =
                8 +
                motsCorrespondantsDansTitre * 3 +
                (
                    villePresente
                        ? 4
                        : 0
                );

            return {
                accepte: true,
                score,
            };
        }

        /*
         * Nom simple (un seul mot distinctif après filtrage) :
         * ce mot doit apparaître dans le titre. La confirmation
         * géographique est déjà acquise à ce stade.
         */
        if (motsCorrespondantsDansTitre >= 1) {
            const motsDuTitre = new Set(
                titreNormalise.split(' '),
            );

            const motsDuNom = nomNormalise
                .split(' ')
                .filter(
                    (mot) =>
                        mot.length > 0 &&
                        !MOTS_IGNORES_POUR_SCORE.has(
                            mot,
                        ),
                );

            const nomCompletPresent =
                motsDuNom.every((mot) =>
                    motsDuTitre.has(mot),
                );

            if (nomCompletPresent) {
                return {
                    accepte: true,
                    score: villePresente ? 10 : 6,
                };
            }
        }

        return {
            accepte: false,
            score: 0,
        };
    }

    private extraireMotsImportants(
        texte: string,
    ): string[] {
        const texteNormalise =
            this.normaliserTexte(
                texte,
            );

        return Array.from(
            new Set(
                texteNormalise
                    .split(' ')
                    .map((mot) =>
                        mot.trim(),
                    )
                    .filter(
                        (mot) =>
                            mot.length >= 3 &&
                            !MOTS_IGNORES_POUR_SCORE.has(
                                mot,
                            ),
                    ),
            ),
        );
    }

    private normaliserTexte(
        valeur: string,
    ): string {
        return valeur
            .normalize('NFD')
            .replace(
                /[\u0300-\u036f]/g,
                '',
            )
            .toLowerCase()
            .replace(
                /[^a-z0-9]+/g,
                ' ',
            )
            .replace(/\s+/g, ' ')
            .trim();
    }

    private echapperRegExp(
        valeur: string,
    ): string {
        return valeur.replace(
            /[.*+?^${}()|[\]\\]/g,
            '\\$&',
        );
    }

    private estFormatImageAccepte(
        url: string,
    ): boolean {
        const urlSansParametres =
            url
                .split('?')[0]
                .toLowerCase();

        return [
            '.jpg',
            '.jpeg',
            '.png',
            '.webp',
        ].some(
            (extension) =>
                urlSansParametres.endsWith(
                    extension,
                ),
        );
    }

    private nettoyerTexteHtml(
        valeur?: string,
    ): string | null {
        if (!valeur) {
            return null;
        }

        const texte = valeur
            .replace(
                /<[^>]*>/g,
                ' ',
            )
            .replace(
                /&nbsp;/gi,
                ' ',
            )
            .replace(
                /&amp;/gi,
                '&',
            )
            .replace(
                /&quot;/gi,
                '"',
            )
            .replace(
                /&#39;/gi,
                "'",
            )
            .replace(
                /\s+/g,
                ' ',
            )
            .trim();

        return texte || null;
    }

    private construireMessageErreur(
        nomLieu: string,
        requete: string,
        error: unknown,
    ): string {
        if (
            error instanceof
            AxiosError
        ) {
            return (
                `Recherche Wikimedia échouée pour ` +
                `"${nomLieu}" (requête "${requete}"). ` +
                `Statut HTTP : ` +
                `${error.response?.status ?? 'inconnu'}`
            );
        }

        return (
            `Recherche Wikimedia échouée pour ` +
            `"${nomLieu}" (requête "${requete}") : ` +
            `${error instanceof Error
                ? error.message
                : String(error)
            }`
        );
    }
}