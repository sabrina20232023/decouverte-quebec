/**
 * Règles pures de l'importation touristique.
 *
 * Ce fichier ne fait AUCUN accès réseau ni base de données : il est partagé
 * par ImportService (import réel) et par la simulation en lecture seule
 * (simulation-import.ts), afin que les deux appliquent exactement les mêmes
 * règles de filtrage, de choix de région et de sélection.
 */

// ---------------------------------------------------------------------------
// Types minimaux (compatibles avec GeoapifyFeature)
// ---------------------------------------------------------------------------

export interface ProprietesGeoapify {
    name?: string;
    country_code?: string;
    state?: string;
    state_code?: string;
    city?: string;
    municipality?: string;
    postcode?: string;
    street?: string;
    housenumber?: string;
    lat: number;
    lon: number;
    categories?: string[];
    place_id: string;
    website?: string;
    phone?: string;
    email?: string;
    contact?: {
        phone?: string;
        email?: string;
    };
    wiki_and_media?: {
        wikidata?: string;
        wikipedia?: string;
    };
}

export interface FeatureGeoapify {
    properties: ProprietesGeoapify;
    geometry?: {
        coordinates?: number[];
    };
}

export interface CentreRegion {
    slug: string;
    latitude: number;
    longitude: number;
}

export interface LieuExistant {
    id: number;
    nom: string;
    latitude: number;
    longitude: number;
    regionId: number;
    sourceExterne: string | null;
    sourceExterneId: string | null;
}

// ---------------------------------------------------------------------------
// Catégories et activités
// ---------------------------------------------------------------------------

const MAPPING_CATEGORIE: Array<{ motsCles: string[]; slug: string }> = [
    { motsCles: ['national_park'], slug: 'parc-national' },
    { motsCles: ['waterfall'], slug: 'chute-cascade' },
    { motsCles: ['viewpoint'], slug: 'point-de-vue' },
    { motsCles: ['museum'], slug: 'musee' },
    { motsCles: ['beach'], slug: 'plage' },
    { motsCles: ['zoo'], slug: 'zoo' },
    { motsCles: ['aquarium'], slug: 'aquarium' },
    { motsCles: ['botanical_garden'], slug: 'jardin-botanique' },
    { motsCles: ['ski'], slug: 'station-de-ski' },
    { motsCles: ['lighthouse'], slug: 'phare' },
    {
        motsCles: ['heritage', 'historic', 'memorial', 'monument', 'castle'],
        slug: 'site-historique',
    },
];

export const CATEGORIE_PAR_DEFAUT = 'quartier-touristique';

const MOTS_CLES_INCLUSION_TOURISTIQUE: string[] = [
    'park',
    'waterfall',
    'museum',
    'castle',
    'beach',
    'viewpoint',
    'attraction',
    'monument',
    'heritage',
    'information',
    'sights',
    'visitor',
    'natural',
    'national_park',
    'protected_area',
    'camp_site',
    'zoo',
    'aquarium',
    'botanical_garden',
    'theme_park',
    'ski',
    'marina',
    'lighthouse',
    'bridge',
    'cave',
];

const MAPPING_ACTIVITE: Array<{ motsCles: string[]; slug: string }> = [
    { motsCles: ['forest', 'wood', 'hiking'], slug: 'randonnee' },
    { motsCles: ['water', 'lake', 'river'], slug: 'kayak' },
    { motsCles: ['park', 'picnic'], slug: 'pique-nique' },
    { motsCles: ['wildlife', 'zoo', 'aquarium'], slug: 'observation-faune' },
    { motsCles: ['bicycle', 'cycling'], slug: 'cyclisme' },
    { motsCles: ['beach'], slug: 'baignade' },
    { motsCles: ['ski'], slug: 'ski' },
    { motsCles: ['camp_site'], slug: 'camping' },
    { motsCles: ['marina'], slug: 'bateau' },
    { motsCles: ['waterfall'], slug: 'photographie' },
    { motsCles: ['whale'], slug: 'observation-baleines' },
    { motsCles: ['climbing'], slug: 'escalade' },
    { motsCles: ['snowshoe'], slug: 'raquette' },
    { motsCles: ['canoe'], slug: 'canot' },
    { motsCles: ['surf'], slug: 'surf' },
    { motsCles: ['fishing'], slug: 'peche' },
    { motsCles: ['cave', 'speleology'], slug: 'speleologie' },
];

export const ACTIVITE_PAR_DEFAUT = 'photographie';

function contientMotCle(categories: string[], motsCles: string[]): boolean {
    const categoriesMin = categories.map((c) => c.toLowerCase());

    return motsCles.some((motCle) =>
        categoriesMin.some((categorie) => categorie.includes(motCle)),
    );
}

export function estLieuTouristique(categories: string[]): boolean {
    return contientMotCle(categories, MOTS_CLES_INCLUSION_TOURISTIQUE);
}

/**
 * Un « parc national » est un vrai parc national ou provincial, pas un parc
 * municipal, un parc linéaire ou un sentier. On exige donc le nom ou la
 * catégorie Geoapify `national_park` (qui peut aussi couvrir des parcs
 * locaux : le nom sert alors à trancher).
 */
const NOM_PARC_NATIONAL =
    /\b(parc (national|provincial|marin)|national park|provincial park|reserve (faunique|ecologique|nationale)|parc de conservation)\b/;
const NOM_PARC_LOCAL = /\b(lineaire|sentier|promenade|piste|halte|espace vert)\b/;

/** Mots du nom qui permettent de corriger une catégorie trop pauvre. */
const MAPPING_NOM: Array<{ regex: RegExp; slug: string }> = [
    { regex: /\b(plage|beach)\b/, slug: 'plage' },
    { regex: /\b(chutes?|cascades?|saut|falls?)\b/, slug: 'chute-cascade' },
    { regex: /\b(phare|lighthouse)\b/, slug: 'phare' },
    { regex: /\b(musee|museum|centre d interpretation)\b/, slug: 'musee' },
    { regex: /\b(belvedere|point de vue|lookout|viewpoint)\b/, slug: 'point-de-vue' },
    {
        regex: /\b(national historic site|historic site|site historique|lieu historique|site patrimonial|fort|fortress|fortification|chateau|castle)\b/,
        slug: 'site-historique',
    },
];

/** Formations naturelles nommées : signal touristique même sans catégorie. */
const NOM_SITE_NATUREL =
    /\b(canyon|gorge|grotte|caverne|falaise|rocher|crique|archipel|reserve naturelle)\b/;

export function estSiteNaturelNomme(nom: string): boolean {
    return NOM_SITE_NATUREL.test(normaliser(nom));
}

export function determinerCategorieSlug(
    categories: string[],
    nom = '',
): string {
    const nomNormalise = normaliser(nom);

    if (NOM_PARC_NATIONAL.test(nomNormalise)) {
        return 'parc-national';
    }

    let slug = CATEGORIE_PAR_DEFAUT;

    for (const regle of MAPPING_CATEGORIE) {
        if (contientMotCle(categories, regle.motsCles)) {
            slug = regle.slug;
            break;
        }
    }

    // Catégorie Geoapify « parc national » mais nom de parc local : rétrograde.
    if (slug === 'parc-national' && NOM_PARC_LOCAL.test(nomNormalise)) {
        slug = CATEGORIE_PAR_DEFAUT;
    }

    // tourism.sights (bâtiments, mémoriaux, sites) : site historique, sauf place publique.
    if (
        slug === CATEGORIE_PAR_DEFAUT &&
        contientMotCle(categories, ['tourism.sights']) &&
        !contientMotCle(categories, ['sights.square'])
    ) {
        slug = 'site-historique';
    }

    // La catégorie par défaut est affinée par le nom (ex. « Plage Ste-Luce »).
    // Un point de vue nommé « Saut » ou « Chutes » est surtout une chute.
    if (slug === CATEGORIE_PAR_DEFAUT || slug === 'point-de-vue') {
        for (const regle of MAPPING_NOM) {
            const interditSurPointDeVue = slug === 'point-de-vue' && regle.slug === 'site-historique';

            if (
                regle.slug !== 'point-de-vue' &&
                !interditSurPointDeVue &&
                regle.regex.test(nomNormalise)
            ) {
                return regle.slug;
            }
        }
    }

    return slug;
}

export function determinerActiviteSlugs(categories: string[]): string[] {
    const slugs = new Set<string>([ACTIVITE_PAR_DEFAUT]);

    for (const regle of MAPPING_ACTIVITE) {
        if (contientMotCle(categories, regle.motsCles)) {
            slugs.add(regle.slug);
        }
    }

    return Array.from(slugs);
}

// ---------------------------------------------------------------------------
// Texte, slug, adresse, distance
// ---------------------------------------------------------------------------

/** Minuscules, sans accents, ponctuation remplacée par des espaces. */
export function normaliser(texte: string): string {
    return texte
        .toLowerCase()
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
}

export function creerSlugDeBase(nom: string): string {
    const base = normaliser(nom).replace(/\s+/g, '-');

    return base || 'lieu';
}

/**
 * Adresse postale : numéro + rue, uniquement.
 *
 * Geoapify place le NOM du lieu dans address_line1 lorsque le lieu a un nom
 * (c'est ce qui avait rempli la colonne adresse avec le nom du lieu).
 * On n'utilise donc que `street` et `housenumber`, et on renvoie null si
 * l'adresse obtenue ne diffère pas du nom.
 */
export function construireAdresse(
    proprietes: Pick<ProprietesGeoapify, 'street' | 'housenumber'>,
    nom: string,
): string | null {
    const rue = proprietes.street?.trim();

    if (!rue) {
        return null;
    }

    const numero = proprietes.housenumber?.trim();
    const adresse = numero ? `${numero} ${rue}` : rue;

    return normaliser(adresse) === normaliser(nom) ? null : adresse;
}

export function distanceMetres(
    latitudeA: number,
    longitudeA: number,
    latitudeB: number,
    longitudeB: number,
): number {
    const RAYON_TERRE_M = 6_371_000;
    const enRadians = (degres: number) => (degres * Math.PI) / 180;

    const dLat = enRadians(latitudeB - latitudeA);
    const dLon = enRadians(longitudeB - longitudeA);

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(enRadians(latitudeA)) *
        Math.cos(enRadians(latitudeB)) *
        Math.sin(dLon / 2) ** 2;

    return 2 * RAYON_TERRE_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

// ---------------------------------------------------------------------------
// Filtrage des résultats Geoapify (équivalent de GeoapifyService)
// ---------------------------------------------------------------------------

const NOMS_PROVINCES: Record<string, string[]> = {
    qc: ['quebec', 'québec'],
    on: ['ontario'],
    nb: ['new brunswick', 'nouveau-brunswick'],
    ns: ['nova scotia', 'nouvelle-écosse'],
    pe: ['prince edward island', 'île-du-prince-édouard'],
    nl: ['newfoundland and labrador', 'terre-neuve-et-labrador'],
    mb: ['manitoba'],
    sk: ['saskatchewan'],
    ab: ['alberta'],
    bc: ['british columbia', 'colombie-britannique'],
};

export function correspondAProvince(
    proprietes: Pick<ProprietesGeoapify, 'state' | 'state_code'>,
    provinceCode: string,
): boolean {
    const state = proprietes.state?.trim().toLowerCase() ?? '';
    const stateCode = proprietes.state_code?.trim().toLowerCase() ?? '';
    const code = provinceCode.toLowerCase();

    if (stateCode === code || stateCode === `ca-${code}`) {
        return true;
    }

    return NOMS_PROVINCES[code]?.includes(state) ?? false;
}

export function estFeatureValide(feature: FeatureGeoapify): boolean {
    if (!feature?.properties?.place_id) {
        return false;
    }

    if (!feature.properties.name?.trim()) {
        return false;
    }

    const latitude = Number(
        feature.properties.lat ?? feature.geometry?.coordinates?.[1],
    );
    const longitude = Number(
        feature.properties.lon ?? feature.geometry?.coordinates?.[0],
    );

    return Number.isFinite(latitude) && Number.isFinite(longitude);
}

// ---------------------------------------------------------------------------
// Attribution d'un lieu à une région
// ---------------------------------------------------------------------------

/**
 * Villes pour lesquelles le centre le plus proche donnerait un mauvais
 * résultat (agglomérations où les cercles de recherche se chevauchent).
 * Clé : nom de ville normalisé. Valeur : slug de la région.
 * Une entrée n'est appliquée que si la région existe dans la province.
 */
const REGION_PAR_VILLE: Record<string, string> = {
    // Capitale-Nationale
    quebec: 'capitale-nationale',
    beauport: 'capitale-nationale',
    charlesbourg: 'capitale-nationale',
    'sainte foy': 'capitale-nationale',
    sillery: 'capitale-nationale',
    'cap rouge': 'capitale-nationale',
    'val belair': 'capitale-nationale',
    loretteville: 'capitale-nationale',
    'l ancienne lorette': 'capitale-nationale',
    'saint augustin de desmaures': 'capitale-nationale',
    wendake: 'capitale-nationale',
    shannon: 'capitale-nationale',
    'lac beauport': 'capitale-nationale',
    'stoneham et tewkesbury': 'capitale-nationale',
    boischatel: 'capitale-nationale',
    'l ange gardien': 'capitale-nationale',
    'chateau richer': 'capitale-nationale',
    beaupre: 'capitale-nationale',
    // Chaudière-Appalaches
    levis: 'chaudiere-appalaches',
    'saint nicolas': 'chaudiere-appalaches',
    'saint romuald': 'chaudiere-appalaches',
    charny: 'chaudiere-appalaches',
    'saint redempteur': 'chaudiere-appalaches',
    // Montréal, Laval, Montérégie, Lanaudière, Laurentides
    montreal: 'montreal',
    westmount: 'montreal',
    outremont: 'montreal',
    verdun: 'montreal',
    lasalle: 'montreal',
    lachine: 'montreal',
    anjou: 'montreal',
    pierrefonds: 'montreal',
    laval: 'laval',
    longueuil: 'monteregie',
    brossard: 'monteregie',
    boucherville: 'monteregie',
    'saint lambert': 'monteregie',
    candiac: 'monteregie',
    chambly: 'monteregie',
    terrebonne: 'lanaudiere',
    repentigny: 'lanaudiere',
    mascouche: 'lanaudiere',
    joliette: 'lanaudiere',
    'saint jerome': 'laurentides',
    blainville: 'laurentides',
    boisbriand: 'laurentides',
    mirabel: 'laurentides',
    'saint eustache': 'laurentides',
    oka: 'laurentides',
    'saint joseph du lac': 'laurentides',
    'pointe calumet': 'laurentides',
    'deux montagnes': 'laurentides',
    'sainte therese': 'laurentides',
    rosemere: 'laurentides',
    'saint colomban': 'laurentides',
    'mont tremblant': 'laurentides',
    // Outaouais
    gatineau: 'outaouais',
    hull: 'outaouais',
    aylmer: 'outaouais',
};

export type MethodeAttribution = 'ville' | 'centre-proche';

export function attribuerRegion(
    centres: CentreRegion[],
    ville: string | null,
    latitude: number,
    longitude: number,
): { regionSlug: string; methode: MethodeAttribution } | null {
    if (centres.length === 0) {
        return null;
    }

    if (ville) {
        const regionVille = REGION_PAR_VILLE[normaliser(ville)];

        if (regionVille && centres.some((c) => c.slug === regionVille)) {
            return { regionSlug: regionVille, methode: 'ville' };
        }
    }

    let meilleur = centres[0];
    let meilleureDistance = Number.POSITIVE_INFINITY;

    for (const centre of centres) {
        const distance = distanceMetres(
            latitude,
            longitude,
            centre.latitude,
            centre.longitude,
        );

        if (distance < meilleureDistance) {
            meilleureDistance = distance;
            meilleur = centre;
        }
    }

    return { regionSlug: meilleur.slug, methode: 'centre-proche' };
}

// ---------------------------------------------------------------------------
// Doublons
// ---------------------------------------------------------------------------

export interface DoublonProbable {
    /** Id du lieu en base, ou null si le doublon est un autre candidat du même import. */
    id: number | null;
    nom: string;
    distanceM: number;
}

/**
 * Cherche un lieu existant qui semble être le même endroit : nom identique
 * à moins de 1 km, ou nom inclus dans l'autre (6 caractères minimum) à moins
 * de 400 m. Sert à protéger les lieux saisis à la main, qui n'ont pas
 * d'identifiant Geoapify.
 */
export function trouverDoublonProbable(
    nom: string,
    latitude: number,
    longitude: number,
    existants: LieuExistant[],
): DoublonProbable | null {
    const nomNormalise = normaliser(nom);

    if (!nomNormalise) {
        return null;
    }

    let meilleur: DoublonProbable | null = null;

    for (const existant of existants) {
        const nomExistant = normaliser(existant.nom);

        if (!nomExistant) {
            continue;
        }

        const distanceM = distanceMetres(
            latitude,
            longitude,
            existant.latitude,
            existant.longitude,
        );

        const identique = nomExistant === nomNormalise;
        const inclus =
            Math.min(nomExistant.length, nomNormalise.length) >= 6 &&
            (nomExistant.includes(nomNormalise) ||
                nomNormalise.includes(nomExistant));

        const estDoublon =
            (identique && distanceM <= 1_000) || (inclus && distanceM <= 400);

        if (estDoublon && (!meilleur || distanceM < meilleur.distanceM)) {
            meilleur = {
                id: existant.id,
                nom: existant.nom,
                distanceM: Math.round(distanceM),
            };
        }
    }

    return meilleur;
}

// ---------------------------------------------------------------------------
// Pertinence et sélection
// ---------------------------------------------------------------------------

const POIDS_CATEGORIE: Record<string, number> = {
    'parc-national': 6,
    'chute-cascade': 4,
    'site-historique': 4,
    musee: 4,
    phare: 4,
    'jardin-botanique': 3,
    plage: 3,
    zoo: 3,
    aquarium: 3,
    'point-de-vue': 3,
    'station-de-ski': 2,
    [CATEGORIE_PAR_DEFAUT]: 1,
};

/** Noms trop vagues pour être affichés seuls (le lieu est pénalisé). */
const NOMS_GENERIQUES = new Set([
    'belvedere',
    'parc',
    'jardin',
    'sentier',
    'plage',
    'quai',
    'pont',
    'statue',
    'monument',
    'fontaine',
    'abri',
    'halte',
    'point de vue',
    'kiosque',
    'pavillon',
    'eglise',
    'chapelle',
    'cimetiere',
    'ancre',
    'arbre',
    'banc',
    'place',
    'esplanade',
    'park',
    'viewpoint',
    'lookout',
    'beach',
    'bridge',
    'trail',
]);

export function estNomGenerique(nom: string): boolean {
    const n = normaliser(nom);

    return n.length < 4 || NOMS_GENERIQUES.has(n);
}

export function evaluerPertinence(feature: FeatureGeoapify): {
    score: number;
    categorieSlug: string;
    raisons: string[];
} {
    const proprietes = feature.properties;
    const categorieSlug = determinerCategorieSlug(
        proprietes.categories ?? [],
        proprietes.name ?? '',
    );
    const raisons: string[] = [];

    let score = POIDS_CATEGORIE[categorieSlug] ?? 1;
    raisons.push(`catégorie ${categorieSlug} (+${score})`);

    if (proprietes.wiki_and_media?.wikipedia) {
        score += 5;
        raisons.push('article Wikipédia (+5)');
    } else if (proprietes.wiki_and_media?.wikidata) {
        score += 3;
        raisons.push('Wikidata (+3)');
    }

    const categoriesBrutes = proprietes.categories ?? [];

    if (
        categorieSlug === CATEGORIE_PAR_DEFAUT &&
        contientMotCle(categoriesBrutes, ['tourism.sights'])
    ) {
        score += 2;
        raisons.push('site d\'intérêt touristique (+2)');
    }

    // Statues, sculptures et murales de rue : très nombreuses en ville, rarement
    // une destination en soi, même quand elles ont un article.
    if (contientMotCle(categoriesBrutes, ['artwork'])) {
        score -= 4;
        raisons.push('œuvre d\'art de rue (-4)');
    }

    if (
        categorieSlug === CATEGORIE_PAR_DEFAUT &&
        estSiteNaturelNomme(proprietes.name ?? '')
    ) {
        score += 2;
        raisons.push('site naturel nommé (+2)');
    }

    if (proprietes.website?.trim()) {
        score += 1;
        raisons.push('site web (+1)');
    }

    if (estNomGenerique(proprietes.name ?? '')) {
        score -= 4;
        raisons.push('nom trop générique (-4)');
    }

    return { score, categorieSlug, raisons };
}

export type StatutCandidat =
    | 'retenu'
    | 'existant'
    | 'doublon-probable'
    | 'autre-region'
    | 'non-touristique'
    | 'invalide'
    | 'score-insuffisant'
    | 'diversite'
    | 'objectif-atteint';

export interface CandidatEvalue {
    feature: FeatureGeoapify;
    placeId: string;
    nom: string;
    ville: string | null;
    latitude: number;
    longitude: number;
    categorieSlug: string;
    score: number;
    raisons: string[];
    distanceCentreM: number | null;
    regionAttribuee: string | null;
    methodeAttribution: MethodeAttribution | null;
    doublonDe: DoublonProbable | null;
    statut: StatutCandidat;
}

export interface ParametresSelection {
    /** Région demandée (slug). */
    regionSlug: string;
    /** Régions de la même province (pour l'attribution). */
    centres: CentreRegion[];
    /** Tous les lieux déjà en base dans la province. */
    existants: LieuExistant[];
    /** Identifiant de la région demandée en base. */
    regionId: number;
    /** Nombre de lieux souhaités dans la région. */
    cibleLieux: number;
    scoreMinimum: number;
    maxParCategorie: number;
    maxParcsNationaux: number;
    /** Plafond de lieux retenus par ville (diversité géographique). */
    maxParVille?: number;
    /** Fragments de noms (normalisés) des lieux phares de la région : bonus de score. */
    lieuxPhares?: string[];
}

export const SCORE_MINIMUM_PAR_DEFAUT = 3;
export const MAX_PAR_CATEGORIE_PAR_DEFAUT = 4;
export const MAX_PARCS_NATIONAUX_PAR_DEFAUT = 5;
export const MAX_PAR_VILLE_PAR_DEFAUT = 3;

/** Catégories « naturelles » : deux entrées très proches sont le même site. */
const CATEGORIES_SITE_UNIQUE = new Set([
    'point-de-vue',
    'chute-cascade',
    'plage',
    'parc-national',
]);
const DISTANCE_MEME_SITE_M = 150;
/** Deux candidats de même catégorie à moins de 80 m sont presque toujours le même endroit. */
const DISTANCE_QUASI_IDENTIQUE_M = 80;

/**
 * Compare deux candidats du même import : même nom (ou nom inclus) à moins
 * de 1 km / 400 m, ou même site naturel à moins de 150 m.
 */
/** Panneaux, stationnements, départs de sentiers : jamais des lieux phares. */
const NOM_SANS_BONUS = /\b(sign|panneau|parking|stationnement|trailhead|entree|welcome|bienvenue)\b/;

export function sontMemeLieu(a: CandidatEvalue, b: CandidatEvalue): number | null {
    const nomA = normaliser(a.nom);
    const nomB = normaliser(b.nom);
    const distance = distanceMetres(a.latitude, a.longitude, b.latitude, b.longitude);
    const identique = nomA !== '' && nomA === nomB;
    const inclus =
        Math.min(nomA.length, nomB.length) >= 6 &&
        (nomA.includes(nomB) || nomB.includes(nomA));
    const memeSite =
        distance <= DISTANCE_MEME_SITE_M &&
        a.categorieSlug === b.categorieSlug &&
        CATEGORIES_SITE_UNIQUE.has(a.categorieSlug);

    return (distance <= DISTANCE_QUASI_IDENTIQUE_M && a.categorieSlug === b.categorieSlug) ||
        (identique && distance <= 1_000) || (inclus && distance <= 400) || memeSite
        ? Math.round(distance)
        : null;
}

/**
 * Évalue chaque résultat Geoapify puis retient, parmi les nouveaux lieux
 * pertinents, ceux qui comblent l'écart entre l'objectif et le nombre de
 * lieux déjà présents dans la région. Les lieux existants sont conservés
 * même s'ils dépassent l'objectif : ils ne sont jamais modifiés.
 */
export function evaluerEtSelectionner(
    features: FeatureGeoapify[],
    parametres: ParametresSelection,
): CandidatEvalue[] {
    const centresRegion = parametres.centres.filter(
        (c) => c.slug === parametres.regionSlug,
    );
    const phares = (parametres.lieuxPhares ?? []).map((p) => normaliser(p));

    const idsGeoapifyExistants = new Set(
        parametres.existants
            .filter(
                (lieu) =>
                    lieu.sourceExterne === 'geoapify' && lieu.sourceExterneId,
            )
            .map((lieu) => lieu.sourceExterneId as string),
    );

    const dejaVus = new Set<string>();
    const resultats: CandidatEvalue[] = [];

    for (const feature of features) {
        const proprietes = feature?.properties;
        const placeId = proprietes?.place_id;

        if (placeId && dejaVus.has(placeId)) {
            continue;
        }

        if (placeId) {
            dejaVus.add(placeId);
        }

        const latitude = Number(
            proprietes?.lat ?? feature?.geometry?.coordinates?.[1],
        );
        const longitude = Number(
            proprietes?.lon ?? feature?.geometry?.coordinates?.[0],
        );
        const nom = proprietes?.name?.trim() ?? '';
        const ville =
            proprietes?.city?.trim() || proprietes?.municipality?.trim() || null;

        const base: CandidatEvalue = {
            feature,
            placeId: placeId ?? '',
            nom,
            ville,
            latitude,
            longitude,
            categorieSlug: CATEGORIE_PAR_DEFAUT,
            score: 0,
            raisons: [],
            distanceCentreM: null,
            regionAttribuee: null,
            methodeAttribution: null,
            doublonDe: null,
            statut: 'invalide',
        };

        if (!estFeatureValide(feature)) {
            resultats.push(base);
            continue;
        }

        if (!estLieuTouristique(proprietes.categories ?? [])) {
            resultats.push({ ...base, statut: 'non-touristique' });
            continue;
        }

        const pertinence = evaluerPertinence(feature);
        const nomNormalise = normaliser(nom);

        if (
            !NOM_SANS_BONUS.test(nomNormalise) &&
            phares.some((phare) => phare && nomNormalise.includes(phare))
        ) {
            pertinence.score += 6;
            pertinence.raisons.push('lieu phare de la région (+6)');
        }
        const attribution = attribuerRegion(
            parametres.centres,
            ville,
            latitude,
            longitude,
        );

        const enrichi: CandidatEvalue = {
            ...base,
            categorieSlug: pertinence.categorieSlug,
            score: pertinence.score,
            raisons: pertinence.raisons,
            distanceCentreM:
                centresRegion.length > 0
                    ? Math.round(
                        Math.min(
                            ...centresRegion.map((centre) =>
                                distanceMetres(
                                    latitude,
                                    longitude,
                                    centre.latitude,
                                    centre.longitude,
                                ),
                            ),
                        ),
                    )
                    : null,
            regionAttribuee: attribution?.regionSlug ?? null,
            methodeAttribution: attribution?.methode ?? null,
        };

        if (idsGeoapifyExistants.has(placeId)) {
            resultats.push({ ...enrichi, statut: 'existant' });
            continue;
        }

        const doublon = trouverDoublonProbable(
            nom,
            latitude,
            longitude,
            parametres.existants,
        );

        if (doublon) {
            resultats.push({
                ...enrichi,
                doublonDe: doublon,
                statut: 'doublon-probable',
            });
            continue;
        }

        if (enrichi.regionAttribuee !== parametres.regionSlug) {
            resultats.push({ ...enrichi, statut: 'autre-region' });
            continue;
        }

        if (enrichi.score < parametres.scoreMinimum) {
            resultats.push({ ...enrichi, statut: 'score-insuffisant' });
            continue;
        }

        resultats.push({ ...enrichi, statut: 'retenu' });
    }

    // Parmi les candidats admissibles, on garde les meilleurs en limitant
    // le nombre par catégorie pour diversifier la sélection.
    const nbExistantsRegion = parametres.existants.filter(
        (lieu) => lieu.regionId === parametres.regionId,
    ).length;

    let places = Math.max(0, parametres.cibleLieux - nbExistantsRegion);

    const admissibles = resultats
        .filter((candidat) => candidat.statut === 'retenu')
        .sort(
            (a, b) =>
                b.score - a.score ||
                (a.distanceCentreM ?? 0) - (b.distanceCentreM ?? 0) ||
                a.nom.localeCompare(b.nom, 'fr-CA'),
        );

    const parCategorie = new Map<string, number>();
    const parVille = new Map<string, number>();
    const maxParVille = parametres.maxParVille ?? MAX_PAR_VILLE_PAR_DEFAUT;
    const gardes: CandidatEvalue[] = [];

    for (const candidat of admissibles) {
        if (places <= 0) {
            candidat.statut = 'objectif-atteint';
            continue;
        }

        // Doublon avec un candidat déjà retenu dans ce même import.
        // Les candidats sont triés par score : on garde donc le meilleur.
        let doublonInterne: DoublonProbable | null = null;

        for (const garde of gardes) {
            const distance = sontMemeLieu(candidat, garde);

            if (distance !== null) {
                doublonInterne = { id: null, nom: garde.nom, distanceM: distance };
                break;
            }
        }

        if (doublonInterne) {
            candidat.doublonDe = doublonInterne;
            candidat.statut = 'doublon-probable';
            continue;
        }

        const plafond =
            candidat.categorieSlug === 'parc-national'
                ? parametres.maxParcsNationaux
                : parametres.maxParCategorie;
        const deja = parCategorie.get(candidat.categorieSlug) ?? 0;

        if (deja >= plafond) {
            candidat.statut = 'diversite';
            continue;
        }

        const cleVille = normaliser(candidat.ville ?? '');
        const dejaVille = cleVille ? (parVille.get(cleVille) ?? 0) : 0;

        if (cleVille && dejaVille >= maxParVille) {
            candidat.statut = 'diversite';
            continue;
        }

        parCategorie.set(candidat.categorieSlug, deja + 1);

        if (cleVille) {
            parVille.set(cleVille, dejaVille + 1);
        }

        gardes.push(candidat);
        places -= 1;
    }

    // Deuxième passage : la diversité est une préférence, pas une interdiction.
    // S'il reste de la place (ex. région dominée par une seule grande ville),
    // on reprend les meilleurs candidats écartés pour diversité, toujours en
    // éliminant les doublons.
    for (const candidat of admissibles) {
        if (places <= 0) {
            break;
        }

        if (candidat.statut !== 'diversite') {
            continue;
        }

        const doublon = gardes.find((garde) => sontMemeLieu(candidat, garde) !== null);

        if (doublon) {
            candidat.doublonDe = {
                id: null,
                nom: doublon.nom,
                distanceM: sontMemeLieu(candidat, doublon) ?? 0,
            };
            candidat.statut = 'doublon-probable';
            continue;
        }

        candidat.statut = 'retenu';
        candidat.raisons.push('retenu après assouplissement de la diversité');
        gardes.push(candidat);
        places -= 1;
    }

    return resultats;
}