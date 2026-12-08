import {
    BadRequestException,
    Body,
    ConflictException,
    Controller,
    Delete,
    Get,
    HttpCode,
    Inject,
    NotFoundException,
    Param,
    ParseIntPipe,
    Patch,
    Post,
    Query,
    Req,
    UseGuards,
} from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import {
    ApiBadRequestResponse,
    ApiBearerAuth,
    ApiBody,
    ApiNotFoundResponse,
    ApiOkResponse,
    ApiOperation,
    ApiParam,
    ApiQuery,
    ApiTags,
} from '@nestjs/swagger';
import {
    firstValueFrom,
    map,
    Observable,
} from 'rxjs';

import { PlaceFiltersDto } from './dto/place-filters.dto';
import { PlaceResponseDto } from './dto/place-response.dto';
import { PlacesResponseDto } from './dto/places-response.dto';
import { RegionCountResponseDto } from './dto/region-count-response.dto';
import { RegionDetailsResponseDto } from './dto/region-details-response.dto';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { Roles } from './auth/roles.decorator';
import { RolesGuard } from './auth/roles.guard';

interface ServiceHealth {
    service: string;
    status: string;
    timestamp: string;
}

interface ImportRegionPayload {
    provinceSlug: string;
    regionSlug: string;
}

interface ImportRegionResponse {
    provinceSlug: string;
    regionSlug: string;
    total: number;
    crees: number;
    misAJour: number;
    ignores: number;
    erreurs: Array<{
        placeId?: string;
        nom?: string;
        message: string;
    }>;
}

interface ImportAllResponse {
    regions: number;
    lieuxCrees: number;
    lieuxMisAJour: number;
    lieuxIgnores: number;
    erreurs: Array<{
        placeId?: string;
        nom?: string;
        message: string;
    }>;
}

interface WeatherCoordinatesPayload {
    latitude: number;
    longitude: number;
    placeId?: number;
}

interface PlaceDetailResponse {
    place: PlaceResponseDto;
    meteo: unknown | null;
}

interface AjouterFavoriBody {
    placeId: number;
}

interface ModifierUtilisateurBody {
    prenom?: string;
    nom?: string;
    displayName?: string;
    avatarUrl?: string | null;
}

interface ModifierStatutUtilisateurBody {
    estActif: boolean;
}

interface InscriptionBody {
    email: string;
    prenom: string;
    nom: string;
    password: string;
    displayName?: string;
}

interface ConnexionBody {
    email: string;
    password: string;
}

const STATUTS_IMAGE_ADMIN = [
    'NON_EVALUEE',
    'A_VERIFIER',
    'AUTO',
    'VERIFIEE',
    'REJETEE',
] as const;

type StatutImageAdmin = (typeof STATUTS_IMAGE_ADMIN)[number];

interface ValiderImageBody {
    principale?: boolean;
    licence?: string;
    auteur?: string;
}

interface AjouterImageBody {
    placeId: number;
    sourceUrl: string;
    auteur: string;
    licence: string;
    /** Facultatif : déduite de sourceUrl (largeur 1200 px) si absente. */
    url?: string;
    titre?: string;
    altText?: string;
}

interface AjouterImagePayload {
    placeId: number;
    url: string;
    sourceUrl: string;
    auteur: string;
    licence: string;
    titre?: string;
    altText?: string;
}

type ReponseAdminImage =
    | { ok: true; image: unknown }
    | {
        ok: false;
        code: 'INTROUVABLE' | 'LICENCE_REQUISE' | 'DOUBLON';
        message: string;
    };

interface RafraichissementBody {
    refreshToken: string;
}

interface DeconnexionBody {
    refreshToken: string;
}

@ApiTags('Lieux', 'Régions')
@Controller('api')
export class ApiGatewayController {
    constructor(
        @Inject('PLACES_SERVICE')
        private readonly placesClient: ClientProxy,

        @Inject('REGIONS_SERVICE')
        private readonly regionsClient: ClientProxy,

        @Inject('WEATHER_SERVICE')
        private readonly weatherClient: ClientProxy,

        @Inject('FAVORITES_SERVICE')
        private readonly favoritesClient: ClientProxy,

        @Inject('USERS_SERVICE')
        private readonly usersClient: ClientProxy,

        @Inject('AUTH_SERVICE')
        private readonly authClient: ClientProxy,
    ) { }

    @ApiTags('Santé')
    @ApiOperation({
        summary:
            'Vérifier l’état de l’API Gateway',
    })
    @ApiOkResponse({
        description:
            'API Gateway fonctionnelle',
    })
    @Get('health')
    getGatewayHealth(): {
        service: string;
        status: string;
    } {
        return {
            service: 'api-gateway',
            status: 'ok',
        };
    }

    @ApiTags('Santé')
    @ApiOperation({
        summary:
            'Vérifier l’état du service des lieux',
    })
    @ApiOkResponse({
        description:
            'Places Service fonctionnel',
    })
    @Get('places/health')
    getPlacesHealth(): Observable<ServiceHealth> {
        return this.placesClient.send<ServiceHealth>(
            {
                cmd: 'places.health',
            },
            {},
        );
    }

    @ApiTags('Geoapify')
    @ApiOperation({
        summary:
            'Tester la connexion avec Geoapify',
        description:
            'Appelle Geoapify avec des paramètres optionnels (position, rayon en mètres, limite, décalage). Sans paramètre, le Places Service utilise ses valeurs par défaut.',
    })
    @ApiQuery({
        name: 'latitude',
        required: false,
        type: Number,
        example: 46.8139,
        description: 'Latitude (-90 à 90)',
    })
    @ApiQuery({
        name: 'longitude',
        required: false,
        type: Number,
        example: -71.208,
        description: 'Longitude (-180 à 180)',
    })
    @ApiQuery({
        name: 'rayon',
        required: false,
        type: Number,
        example: 60000,
        description: 'Rayon de recherche en mètres (1 à 100000)',
    })
    @ApiQuery({
        name: 'limite',
        required: false,
        type: Number,
        example: 20,
        description: 'Nombre maximal de résultats (1 à 500)',
    })
    @ApiQuery({
        name: 'offset',
        required: false,
        type: Number,
        example: 0,
        description:
            'Nombre de résultats à ignorer, pour tester la pagination Geoapify (0 à 10000)',
    })
    @ApiOkResponse({
        description: 'Résultat du test Geoapify',
    })
    @ApiBadRequestResponse({
        description: 'Un des paramètres est invalide',
    })
    @ApiBearerAuth('access-token')
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('ADMIN')
    @Get('places/geoapify/test')
    testerGeoapify(
        @Query('latitude')
        latitude?: string,

        @Query('longitude')
        longitude?: string,

        @Query('rayon')
        rayon?: string,

        @Query('limite')
        limite?: string,

        @Query('offset')
        offset?: string,
    ) {
        return this.placesClient.send(
            {
                cmd: 'places.geoapify.test',
            },
            {
                latitude: this.validerNombreOptionnel(
                    latitude,
                    'latitude',
                    -90,
                    90,
                ),
                longitude: this.validerNombreOptionnel(
                    longitude,
                    'longitude',
                    -180,
                    180,
                ),
                rayon: this.validerNombreOptionnel(
                    rayon,
                    'rayon',
                    1,
                    100000,
                ),
                limite: this.validerNombreOptionnel(
                    limite,
                    'limite',
                    1,
                    500,
                    true,
                ),
                offset: this.validerNombreOptionnel(
                    offset,
                    'offset',
                    0,
                    10000,
                    true,
                ),
            },
        );
    }

    @ApiTags('Geoapify')
    @ApiOperation({
        summary:
            'Rechercher des lieux au Québec via Geoapify',
    })
    @ApiBearerAuth('access-token')
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('ADMIN')
    @Get('places/geoapify/quebec')
    geoapifyQuebec() {
        return this.placesClient.send(
            {
                cmd:
                    'places.geoapify.quebec',
            },
            {},
        );
    }

    @ApiTags('Images')
    @ApiOperation({
        summary:
            'Tester la recherche d’une image sur Wikimedia Commons',
        description:
            'Recherche une image correspondant à un lieu touristique sans l’enregistrer dans la base de données.',
    })
    @ApiOkResponse({
        description:
            'Résultat de la recherche Wikimedia',
    })
    @ApiBadRequestResponse({
        description:
            'Le nom du lieu est absent',
    })
    @ApiBearerAuth('access-token')
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('ADMIN')
    @Get('places/images/test')
    testerImageWikimedia(
        @Query('nom')
        nom: string,

        @Query('ville')
        ville?: string,

        @Query('province')
        province?: string,
    ) {
        const nomNormalise =
            nom?.trim();

        if (!nomNormalise) {
            throw new BadRequestException(
                'Le paramètre nom est obligatoire.',
            );
        }

        return this.placesClient.send(
            {
                cmd:
                    'places.images.test',
            },
            {
                nom:
                    nomNormalise,
                ville:
                    ville?.trim() ||
                    undefined,
                province:
                    province?.trim() ||
                    undefined,
            },
        );
    }

    @ApiTags('Images')
    @ApiOperation({
        summary:
            'Enrichir les lieux sans image avec Wikimedia Commons',
        description:
            'Recherche et enregistre automatiquement une image Wikimedia pour les lieux actifs ne possédant pas encore de miniature.',
    })
    @ApiQuery({
        name: 'limite',
        required: false,
        type: Number,
        example: 5,
        description:
            'Nombre maximal de lieux sans image à traiter.',
    })
    @ApiQuery({
        name: 'offset',
        required: false,
        type: Number,
        example: 0,
        description:
            'Nombre de lieux sans image à ignorer avant de commencer le traitement.',
    })
    @ApiOkResponse({
        description:
            'Enrichissement des images terminé',
    })
    @ApiBadRequestResponse({
        description:
            'La limite doit être un entier positif et l’offset un entier positif ou nul.',
    })
    @ApiBearerAuth('access-token')
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('ADMIN')
    @Post('places/images/enrich')
    enrichirImagesWikimedia(
        @Query('limite')
        limite?: string,

        @Query('offset')
        offset?: string,
    ) {
        let limiteValide: number | undefined;
        let offsetValide: number | undefined;

        if (limite !== undefined) {
            const valeur = Number(limite);

            if (
                !Number.isInteger(valeur) ||
                valeur <= 0
            ) {
                throw new BadRequestException(
                    'Le paramètre limite doit être un entier positif.',
                );
            }

            limiteValide = valeur;
        }

        if (offset !== undefined) {
            const valeur = Number(offset);

            if (
                !Number.isInteger(valeur) ||
                valeur < 0
            ) {
                throw new BadRequestException(
                    'Le paramètre offset doit être un entier positif ou nul.',
                );
            }

            offsetValide = valeur;
        }

        return this.placesClient.send(
            {
                cmd: 'places.images.enrich',
            },
            {
                limite: limiteValide,
                offset: offsetValide,
            },
        );
    }

    @ApiTags('Images (administration)')
    @ApiOperation({
        summary:
            'Ajouter manuellement une image Wikimedia Commons à un lieu',
        description:
            'Réservé aux administrateurs. L’image est enregistrée en A_VERIFIER : elle n’est pas publique avant d’avoir été approuvée avec /valider. sourceUrl est la page « File: » de Commons. Si url est absente, elle est déduite de sourceUrl (Special:FilePath, largeur 1200 px). Aucune image existante n’est modifiée.',
    })
    @ApiBearerAuth('access-token')
    @ApiBody({
        schema: {
            type: 'object',
            required: ['placeId', 'sourceUrl', 'auteur', 'licence'],
            properties: {
                placeId: { type: 'integer', example: 1 },
                sourceUrl: {
                    type: 'string',
                    example:
                        'https://commons.wikimedia.org/wiki/File:Chute_Montmorency6.JPG',
                },
                auteur: { type: 'string', example: 'Nom de l’auteur' },
                licence: { type: 'string', example: 'CC BY-SA 4.0' },
                url: {
                    type: 'string',
                    example:
                        'https://commons.wikimedia.org/wiki/Special:FilePath/Chute_Montmorency6.JPG?width=1200',
                },
                titre: { type: 'string' },
                altText: { type: 'string' },
            },
        },
    })
    @ApiOkResponse({ description: 'Image enregistrée en A_VERIFIER' })
    @ApiBadRequestResponse({
        description: 'Données ou adresses Wikimedia Commons invalides',
    })
    @ApiNotFoundResponse({ description: 'Lieu introuvable' })
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('ADMIN')
    @Post('admin/images')
    async ajouterImageAdmin(
        @Body()
        body: AjouterImageBody,
    ) {
        const donnees = this.validerImageManuelle(body);

        const reponse = await firstValueFrom(
            this.placesClient.send<ReponseAdminImage>(
                { cmd: 'places.images.admin.create' },
                donnees,
            ),
        );

        return this.resultatAdminImage(reponse);
    }

    private validerImageManuelle(
        body: AjouterImageBody,
    ): AjouterImagePayload {
        const corps: Partial<AjouterImageBody> = body ?? {};

        if (
            typeof corps.placeId !== 'number' ||
            !Number.isSafeInteger(corps.placeId) ||
            corps.placeId <= 0
        ) {
            throw new BadRequestException(
                'placeId doit être un entier positif.',
            );
        }

        const auteur = this.texteImage(corps.auteur, 'auteur', 300, true);
        const licence = this.texteImage(corps.licence, 'licence', 300, true);
        const titre = this.texteImage(corps.titre, 'titre', 300, false);
        const altText = this.texteImage(corps.altText, 'altText', 500, false);

        const sourceUrl = this.urlCommons(corps.sourceUrl, 'sourceUrl');

        if (
            sourceUrl.hostname !== 'commons.wikimedia.org' ||
            !sourceUrl.pathname.startsWith('/wiki/File:') ||
            sourceUrl.pathname.length <= '/wiki/File:'.length
        ) {
            throw new BadRequestException(
                'sourceUrl doit être la page du fichier sur Wikimedia Commons ' +
                '(https://commons.wikimedia.org/wiki/File:...).',
            );
        }

        let url: URL;

        if (corps.url === undefined || corps.url === null || corps.url === '') {
            const nomFichier = sourceUrl.pathname.slice('/wiki/File:'.length);
            url = new URL(
                `https://commons.wikimedia.org/wiki/Special:FilePath/${nomFichier}?width=1200`,
            );
        } else {
            url = this.urlCommons(corps.url, 'url');

            const adresseCommons =
                url.hostname === 'commons.wikimedia.org' &&
                url.pathname.startsWith('/wiki/Special:FilePath/') &&
                url.pathname.length > '/wiki/Special:FilePath/'.length;
            const adresseUpload =
                url.hostname === 'upload.wikimedia.org' &&
                url.pathname.startsWith('/wikipedia/commons/');

            if (!adresseCommons && !adresseUpload) {
                throw new BadRequestException(
                    'url doit être une adresse d’image Wikimedia Commons ' +
                    '(Special:FilePath ou upload.wikimedia.org), pas la page du fichier.',
                );
            }
        }

        return {
            placeId: corps.placeId,
            url: url.toString(),
            sourceUrl: sourceUrl.toString(),
            auteur: auteur as string,
            licence: licence as string,
            ...(titre ? { titre } : {}),
            ...(altText ? { altText } : {}),
        };
    }

    private texteImage(
        valeur: unknown,
        nom: string,
        max: number,
        obligatoire: boolean,
    ): string | undefined {
        if (valeur === undefined || valeur === null) {
            if (obligatoire) {
                throw new BadRequestException(`${nom} est obligatoire.`);
            }

            return undefined;
        }

        if (typeof valeur !== 'string') {
            throw new BadRequestException(`${nom} doit être un texte.`);
        }

        const texte = valeur.trim();

        if (!texte) {
            if (obligatoire) {
                throw new BadRequestException(`${nom} est obligatoire.`);
            }

            return undefined;
        }

        if (texte.length > max) {
            throw new BadRequestException(
                `${nom} doit contenir ${max} caractères au plus.`,
            );
        }

        return texte;
    }

    private urlCommons(valeur: unknown, nom: string): URL {
        if (typeof valeur !== 'string' || !valeur.trim()) {
            throw new BadRequestException(`${nom} est obligatoire.`);
        }

        if (valeur.length > 1000) {
            throw new BadRequestException(
                `${nom} doit contenir 1000 caractères au plus.`,
            );
        }

        let adresse: URL;

        try {
            adresse = new URL(valeur.trim());
        } catch {
            throw new BadRequestException(`${nom} n’est pas une adresse valide.`);
        }

        if (
            adresse.protocol !== 'https:' ||
            adresse.username ||
            adresse.password ||
            adresse.port
        ) {
            throw new BadRequestException(
                `${nom} doit être une adresse https Wikimedia Commons.`,
            );
        }

        return adresse;
    }

    @ApiTags('Images (administration)')
    @ApiOperation({
        summary:
            'Lister les images à examiner',
        description:
            'Réservé aux administrateurs. Liste les images d’un statut donné (A_VERIFIER par défaut) avec le lieu concerné, la source, l’auteur et la licence.',
    })
    @ApiBearerAuth('access-token')
    @ApiQuery({
        name: 'statut',
        required: false,
        enum: STATUTS_IMAGE_ADMIN,
        example: 'A_VERIFIER',
    })
    @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
    @ApiQuery({ name: 'limite', required: false, type: Number, example: 20 })
    @ApiOkResponse({ description: 'Images à examiner' })
    @ApiBadRequestResponse({
        description: 'Statut, page ou limite invalide',
    })
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('ADMIN')
    @Get('admin/images')
    listerImagesAdmin(
        @Query('statut')
        statut?: string,

        @Query('page')
        page?: string,

        @Query('limite')
        limite?: string,
    ) {
        const statutValide: StatutImageAdmin = statut
            ? this.validerStatutImage(statut)
            : 'A_VERIFIER';

        return this.placesClient.send(
            { cmd: 'places.images.admin.list' },
            {
                statut: statutValide,
                page: this.validerEntierPositifOptionnel(page, 'page'),
                limite: this.validerEntierPositifOptionnel(limite, 'limite'),
            },
        );
    }

    @ApiTags('Images (administration)')
    @ApiOperation({
        summary:
            'Approuver une image',
        description:
            'Réservé aux administrateurs. L’image devient publique (VERIFIEE). Une licence est obligatoire : celle de la source ou celle fournie dans le corps de la requête. Avec principale=true, l’image devient l’image principale du lieu.',
    })
    @ApiBearerAuth('access-token')
    @ApiParam({ name: 'id', type: Number, example: 12 })
    @ApiBody({
        required: false,
        schema: {
            type: 'object',
            properties: {
                principale: { type: 'boolean', example: true },
                licence: { type: 'string', example: 'CC BY-SA 4.0' },
                auteur: { type: 'string', example: 'Nom de l’auteur' },
            },
        },
    })
    @ApiOkResponse({ description: 'Image approuvée' })
    @ApiBadRequestResponse({
        description: 'Corps invalide ou licence manquante',
    })
    @ApiNotFoundResponse({ description: 'Image introuvable' })
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('ADMIN')
    @Post('admin/images/:id/valider')
    @HttpCode(200)
    async validerImageAdmin(
        @Param('id', ParseIntPipe)
        id: number,

        @Body()
        body: ValiderImageBody = {},
    ) {
        if (id <= 0) {
            throw new BadRequestException(
                'L’identifiant de l’image doit être supérieur à zéro.',
            );
        }

        const corps = body ?? {};

        if (
            corps.principale !== undefined &&
            typeof corps.principale !== 'boolean'
        ) {
            throw new BadRequestException(
                'principale doit être un booléen.',
            );
        }

        for (const champ of ['licence', 'auteur'] as const) {
            const valeur = corps[champ];

            if (
                valeur !== undefined &&
                (typeof valeur !== 'string' || valeur.length > 300)
            ) {
                throw new BadRequestException(
                    `${champ} doit être un texte de 300 caractères au plus.`,
                );
            }
        }

        const reponse = await firstValueFrom(
            this.placesClient.send<ReponseAdminImage>(
                { cmd: 'places.images.admin.validate' },
                {
                    imageId: id,
                    principale: corps.principale,
                    licence: corps.licence,
                    auteur: corps.auteur,
                },
            ),
        );

        return this.resultatAdminImage(reponse);
    }

    @ApiTags('Images (administration)')
    @ApiOperation({
        summary:
            'Rejeter une image',
        description:
            'Réservé aux administrateurs. L’image n’est plus publique (REJETEE) mais reste enregistrée pour la traçabilité.',
    })
    @ApiBearerAuth('access-token')
    @ApiParam({ name: 'id', type: Number, example: 12 })
    @ApiOkResponse({ description: 'Image rejetée' })
    @ApiNotFoundResponse({ description: 'Image introuvable' })
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('ADMIN')
    @Post('admin/images/:id/rejeter')
    @HttpCode(200)
    async rejeterImageAdmin(
        @Param('id', ParseIntPipe)
        id: number,
    ) {
        if (id <= 0) {
            throw new BadRequestException(
                'L’identifiant de l’image doit être supérieur à zéro.',
            );
        }

        const reponse = await firstValueFrom(
            this.placesClient.send<ReponseAdminImage>(
                { cmd: 'places.images.admin.reject' },
                { imageId: id },
            ),
        );

        return this.resultatAdminImage(reponse);
    }

    private validerStatutImage(valeur: string): StatutImageAdmin {
        const statut = STATUTS_IMAGE_ADMIN.find((s) => s === valeur);

        if (!statut) {
            throw new BadRequestException(
                `Le statut doit être l’un de : ${STATUTS_IMAGE_ADMIN.join(', ')}.`,
            );
        }

        return statut;
    }

    private validerEntierPositifOptionnel(
        valeur: string | undefined,
        nom: string,
    ): number | undefined {
        if (valeur === undefined) {
            return undefined;
        }

        const nombre = Number(valeur);

        if (!Number.isInteger(nombre) || nombre <= 0) {
            throw new BadRequestException(
                `Le paramètre ${nom} doit être un entier positif.`,
            );
        }

        return nombre;
    }

    private resultatAdminImage(reponse: ReponseAdminImage) {
        if (reponse.ok) {
            return reponse.image;
        }

        if (reponse.code === 'INTROUVABLE') {
            throw new NotFoundException(reponse.message);
        }

        if (reponse.code === 'DOUBLON') {
            throw new ConflictException(reponse.message);
        }

        throw new BadRequestException(reponse.message);
    }

    @ApiTags('Importation')
    @ApiOperation({
        summary:
            'Importer les lieux Geoapify d’une région',
        description:
            'Déclenche l’importation des lieux Geoapify pour une région configurée dans le Places Service.',
    })
    @ApiBody({
        schema: {
            type: 'object',
            required: [
                'provinceSlug',
                'regionSlug',
            ],
            properties: {
                provinceSlug: {
                    type: 'string',
                    example:
                        'quebec',
                },
                regionSlug: {
                    type: 'string',
                    example:
                        'capitale-nationale',
                },
            },
        },
    })
    @ApiOkResponse({
        description:
            'Importation terminée avec succès',
        schema: {
            example: {
                provinceSlug:
                    'quebec',
                regionSlug:
                    'capitale-nationale',
                total: 20,
                crees: 18,
                misAJour: 0,
                ignores: 2,
                erreurs: [],
            },
        },
    })
    @ApiBadRequestResponse({
        description:
            'Province ou région manquante dans la requête',
    })
    @ApiBearerAuth('access-token')
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('ADMIN')
    @Post('places/import/region')
    importerRegion(
        @Body()
        body: ImportRegionPayload,
    ): Observable<ImportRegionResponse> {
        const provinceSlug =
            body.provinceSlug
                ?.trim()
                .toLowerCase();

        const regionSlug =
            body.regionSlug
                ?.trim()
                .toLowerCase();

        if (
            !provinceSlug ||
            !regionSlug
        ) {
            throw new BadRequestException(
                'provinceSlug et regionSlug sont obligatoires.',
            );
        }

        return this.placesClient.send<ImportRegionResponse>(
            {
                cmd:
                    'places.import.region',
            },
            {
                provinceSlug,
                regionSlug,
            },
        );
    }

    @ApiTags('Importation')
    @ApiOperation({
        summary:
            'Importer les lieux Geoapify de toutes les régions actives',
        description:
            'Déclenche l’importation Geoapify pour chaque région marquée estActive: true dans la configuration du Places Service, puis retourne un bilan agrégé.',
    })
    @ApiOkResponse({
        description:
            'Importation terminée avec succès',
        schema: {
            example: {
                regions: 5,
                lieuxCrees: 268,
                lieuxMisAJour: 41,
                lieuxIgnores: 3,
                erreurs: [],
            },
        },
    })
    @ApiBearerAuth('access-token')
    @UseGuards(JwtAuthGuard, RolesGuard)
    @Roles('ADMIN')
    @Post('places/import/all')
    importerToutesLesRegions(): Observable<ImportAllResponse> {
        return this.placesClient
            .send<ImportRegionResponse[]>(
                {
                    cmd:
                        'places.import.all',
                },
                {},
            )
            .pipe(
                map((bilans) =>
                    this.agregerBilans(
                        bilans,
                    ),
                ),
            );
    }

    private agregerBilans(
        bilans: ImportRegionResponse[],
    ): ImportAllResponse {
        return {
            regions:
                bilans.length,

            lieuxCrees:
                bilans.reduce(
                    (
                        total,
                        bilan,
                    ) =>
                        total +
                        bilan.crees,
                    0,
                ),

            lieuxMisAJour:
                bilans.reduce(
                    (
                        total,
                        bilan,
                    ) =>
                        total +
                        bilan.misAJour,
                    0,
                ),

            lieuxIgnores:
                bilans.reduce(
                    (
                        total,
                        bilan,
                    ) =>
                        total +
                        bilan.ignores,
                    0,
                ),

            erreurs:
                bilans.flatMap(
                    (bilan) =>
                        bilan.erreurs,
                ),
        };
    }

    @ApiTags('Lieux')
    @ApiOperation({
        summary:
            'Récupérer la liste paginée des lieux',
        description:
            'Retourne les lieux avec filtres de recherche, région, catégorie, pagination et tri.',
    })
    @ApiOkResponse({
        description:
            'Liste paginée des lieux récupérée avec succès',
        type:
            PlacesResponseDto,
    })
    @Get('places')
    getPlaces(
        @Query()
        filters: PlaceFiltersDto,
    ): Observable<PlacesResponseDto> {
        const normalizedFilters: PlaceFiltersDto =
        {
            recherche:
                filters.recherche
                    ?.trim() ||
                undefined,

            province:
                filters.province
                    ?.trim() ||
                undefined,

            region:
                filters.region
                    ?.trim() ||
                undefined,

            categorie:
                filters.categorie
                    ?.trim() ||
                undefined,

            activite:
                filters.activite
                    ?.trim() ||
                undefined,

            ville:
                filters.ville
                    ?.trim() ||
                undefined,

            estVedette:
                filters.estVedette,

            page:
                filters.page ??
                1,

            limit:
                filters.limit ??
                10,

            tri:
                filters.tri ??
                'nom',

            ordre:
                filters.ordre ??
                'asc',
        };

        return this.placesClient.send<PlacesResponseDto>(
            {
                cmd:
                    'places.findAll',
            },
            normalizedFilters,
        );
    }

    @ApiTags('Lieux')
    @ApiOperation({
        summary:
            'Récupérer un lieu par son identifiant',
        description:
            'Retourne les informations détaillées d’un lieu, incluant sa région et sa catégorie.',
    })
    @ApiParam({
        name: 'id',
        required: true,
        type: Number,
        example: 1,
        description:
            'Identifiant numérique du lieu',
    })
    @ApiOkResponse({
        description:
            'Lieu récupéré avec succès',
        type:
            PlaceResponseDto,
    })
    @ApiBadRequestResponse({
        description:
            'Identifiant invalide ou inférieur ou égal à zéro',
    })
    @ApiNotFoundResponse({
        description:
            'Lieu introuvable',
    })
    @Get('places/:id')
    async getPlaceById(
        @Param(
            'id',
            ParseIntPipe,
        )
        id: number,
    ): Promise<PlaceResponseDto> {
        if (id <= 0) {
            throw new BadRequestException(
                'L’identifiant du lieu doit être supérieur à zéro.',
            );
        }

        return this.recupererLieuParId(id);
    }

    @ApiTags('Lieux')
    @ApiOperation({
        summary:
            'Récupérer la fiche enrichie d’un lieu (lieu + météo)',
        description:
            'Combine en un seul appel les informations du lieu (Places Service) et sa météo complète (Weather Service, avec cache Prisma activé via placeId). Évite au frontend de faire deux requêtes séparées.',
    })
    @ApiParam({
        name: 'id',
        required: true,
        type: Number,
        example: 1,
        description: 'Identifiant numérique du lieu',
    })
    @ApiOkResponse({
        description:
            'Fiche enrichie récupérée avec succès',
        schema: {
            example: {
                place: {
                    id: 1,
                    nom: 'Chute Montmorency',
                    latitude: 46.8878,
                    longitude: -71.1497,
                },
                meteo: {
                    fournisseur: 'OpenWeather',
                    actuelle: {},
                    previsions: [],
                },
            },
        },
    })
    @ApiBadRequestResponse({
        description:
            'Identifiant invalide ou inférieur ou égal à zéro',
    })
    @ApiNotFoundResponse({
        description: 'Lieu introuvable',
    })
    @Get('places/:id/detail')
    async getPlaceDetail(
        @Param(
            'id',
            ParseIntPipe,
        )
        id: number,
    ): Promise<PlaceDetailResponse> {
        if (id <= 0) {
            throw new BadRequestException(
                'L’identifiant du lieu doit être supérieur à zéro.',
            );
        }

        const place =
            await this.recupererLieuParId(id);

        if (
            place.latitude == null ||
            place.longitude == null
        ) {
            return {
                place,
                meteo: null,
            };
        }

        let meteo: unknown | null = null;

        try {
            meteo =
                await firstValueFrom(
                    this.weatherClient.send(
                        {
                            cmd: 'weather.complete',
                        },
                        {
                            latitude:
                                place.latitude,
                            longitude:
                                place.longitude,
                            placeId:
                                place.id,
                        },
                    ),
                );
        } catch {
            meteo = null;
        }

        return {
            place,
            meteo,
        };
    }

    /**
     * Récupère un lieu par son identifiant auprès du Places
     * Service, ou lève NotFoundException s'il n'existe pas.
     * Factorisé car utilisé par getPlaceById() et getPlaceDetail().
     */
    private async recupererLieuParId(
        id: number,
    ): Promise<PlaceResponseDto> {
        const place =
            await firstValueFrom(
                this.placesClient.send<PlaceResponseDto | null>(
                    {
                        cmd:
                            'places.findOne',
                    },
                    {
                        id,
                    },
                ),
            );

        if (!place) {
            throw new NotFoundException(
                'Lieu introuvable',
            );
        }

        return place;
    }

    @ApiTags('Lieux')
    @ApiOperation({
        summary:
            'Récupérer un lieu par son slug',
        description:
            'Retourne les informations détaillées d’un lieu à partir de son slug.',
    })
    @ApiParam({
        name: 'slug',
        type: String,
        example:
            'chute-montmorency',
        description:
            'Slug du lieu',
    })
    @ApiOkResponse({
        description:
            'Lieu récupéré avec succès',
        type:
            PlaceResponseDto,
    })
    @ApiNotFoundResponse({
        description:
            'Lieu introuvable',
    })
    @Get('places/slug/:slug')
    async getPlaceBySlug(
        @Param('slug')
        slug: string,
    ): Promise<PlaceResponseDto> {
        const normalizedSlug =
            slug
                .trim()
                .toLowerCase();

        const place =
            await firstValueFrom(
                this.placesClient.send<PlaceResponseDto | null>(
                    {
                        cmd:
                            'places.findBySlug',
                    },
                    {
                        slug:
                            normalizedSlug,
                    },
                ),
            );

        if (!place) {
            throw new NotFoundException(
                'Lieu introuvable',
            );
        }

        return place;
    }

    @ApiTags('Santé')
    @ApiOperation({
        summary:
            'Vérifier l’état du service des régions',
    })
    @ApiOkResponse({
        description:
            'Regions Service fonctionnel',
    })
    @Get('regions/health')
    getRegionsHealth(): Observable<ServiceHealth> {
        return this.regionsClient.send<ServiceHealth>(
            {
                cmd:
                    'regions.health',
            },
            {},
        );
    }

    @ApiTags('Régions')
    @ApiOperation({
        summary:
            'Récupérer toutes les régions',
        description:
            'Retourne les régions avec le nombre de lieux associés.',
    })
    @ApiOkResponse({
        description:
            'Liste des régions récupérée avec succès',
        type:
            RegionCountResponseDto,
        isArray: true,
    })
    @Get('regions')
    getRegions(): Observable<RegionCountResponseDto[]> {
        return this.regionsClient.send<RegionCountResponseDto[]>(
            {
                cmd:
                    'regions.findAll',
            },
            {},
        );
    }

    @ApiTags('Régions')
    @ApiOperation({
        summary:
            'Récupérer une région par son slug',
        description:
            'Retourne une région et tous les lieux qui lui sont associés.',
    })
    @ApiParam({
        name: 'slug',
        type: String,
        example:
            'capitale-nationale',
        description:
            'Slug de la région',
    })
    @ApiOkResponse({
        description:
            'Région récupérée avec succès',
        type:
            RegionDetailsResponseDto,
    })
    @ApiNotFoundResponse({
        description:
            'Région introuvable',
    })
    @Get('regions/slug/:slug')
    async getRegionBySlug(
        @Param('slug')
        slug: string,
    ): Promise<RegionDetailsResponseDto> {
        const normalizedSlug =
            slug
                .trim()
                .toLowerCase();

        const region =
            await firstValueFrom(
                this.regionsClient.send<RegionDetailsResponseDto | null>(
                    {
                        cmd:
                            'regions.findBySlug',
                    },
                    {
                        slug:
                            normalizedSlug,
                    },
                ),
            );

        if (!region) {
            throw new NotFoundException(
                'Région introuvable',
            );
        }

        return region;
    }

    @ApiTags('Régions')
    @ApiOperation({
        summary:
            'Récupérer une région par son identifiant',
    })
    @ApiParam({
        name: 'id',
        type: Number,
        example: 1,
        description:
            'Identifiant numérique de la région',
    })
    @ApiOkResponse({
        description:
            'Région récupérée avec succès',
        type:
            RegionCountResponseDto,
    })
    @ApiBadRequestResponse({
        description:
            'Identifiant invalide ou inférieur ou égal à zéro',
    })
    @ApiNotFoundResponse({
        description:
            'Région introuvable',
    })
    @Get('regions/:id')
    async getRegionById(
        @Param(
            'id',
            ParseIntPipe,
        )
        id: number,
    ): Promise<RegionCountResponseDto> {
        if (id <= 0) {
            throw new BadRequestException(
                'L’identifiant de la région doit être supérieur à zéro.',
            );
        }

        const region =
            await firstValueFrom(
                this.regionsClient.send<RegionCountResponseDto | null>(
                    {
                        cmd:
                            'regions.findOne',
                    },
                    {
                        id,
                    },
                ),
            );

        if (!region) {
            throw new NotFoundException(
                'Région introuvable',
            );
        }

        return region;
    }

    @ApiTags('Météo')
    @ApiOperation({
        summary:
            'Vérifier l’état du service météo',
    })
    @ApiOkResponse({
        description:
            'Weather Service fonctionnel',
    })
    @Get('weather/health')
    getWeatherHealth(): Observable<ServiceHealth> {
        return this.weatherClient.send<ServiceHealth>(
            {
                cmd: 'weather.health',
            },
            {},
        );
    }

    @ApiTags('Météo')
    @ApiOperation({
        summary:
            'Récupérer la météo actuelle pour des coordonnées',
        description:
            'Retourne la température, l’humidité, le vent et les conditions actuelles pour la position donnée.',
    })
    @ApiQuery({
        name: 'latitude',
        type: Number,
        example: 46.8139,
        description: 'Latitude du lieu (-90 à 90)',
    })
    @ApiQuery({
        name: 'longitude',
        type: Number,
        example: -71.208,
        description: 'Longitude du lieu (-180 à 180)',
    })
    @ApiOkResponse({
        description:
            'Météo actuelle récupérée avec succès',
    })
    @ApiBadRequestResponse({
        description:
            'Latitude ou longitude manquante ou invalide',
    })
    @Get('weather/current')
    getWeatherCurrent(
        @Query('latitude')
        latitude?: string,

        @Query('longitude')
        longitude?: string,
    ) {
        const coordonnees =
            this.validerCoordonneesMeteo(
                latitude,
                longitude,
            );

        return this.weatherClient.send(
            {
                cmd: 'weather.current',
            },
            coordonnees,
        );
    }

    @ApiTags('Météo')
    @ApiOperation({
        summary:
            'Récupérer les prévisions météo (jusqu’à 5 jours)',
        description:
            'Retourne un tableau de prévisions quotidiennes pour la position donnée. Si placeId est fourni, la réponse passe par le cache Prisma du Weather Service.',
    })
    @ApiQuery({
        name: 'latitude',
        type: Number,
        example: 46.8139,
        description: 'Latitude du lieu (-90 à 90)',
    })
    @ApiQuery({
        name: 'longitude',
        type: Number,
        example: -71.208,
        description: 'Longitude du lieu (-180 à 180)',
    })
    @ApiQuery({
        name: 'placeId',
        type: Number,
        required: false,
        example: 1,
        description:
            'Identifiant du lieu, optionnel. Active le cache Prisma des prévisions quand fourni.',
    })
    @ApiOkResponse({
        description:
            'Prévisions météo récupérées avec succès',
    })
    @ApiBadRequestResponse({
        description:
            'Latitude, longitude ou placeId manquant ou invalide',
    })
    @Get('weather/forecast')
    getWeatherForecast(
        @Query('latitude')
        latitude?: string,

        @Query('longitude')
        longitude?: string,

        @Query('placeId')
        placeId?: string,
    ) {
        const coordonnees =
            this.validerCoordonneesMeteo(
                latitude,
                longitude,
            );

        const placeIdValide =
            this.validerPlaceId(
                placeId,
            );

        return this.weatherClient.send(
            {
                cmd: 'weather.forecast',
            },
            {
                ...coordonnees,
                placeId: placeIdValide,
            },
        );
    }

    @ApiTags('Météo')
    @ApiOperation({
        summary:
            'Récupérer la météo complète (actuelle + prévisions)',
        description:
            'Retourne en une seule réponse la météo actuelle et les prévisions pour la position donnée. Utilisée notamment par la fiche détaillée d’un lieu. Si placeId est fourni, les prévisions passent par le cache Prisma du Weather Service.',
    })
    @ApiQuery({
        name: 'latitude',
        type: Number,
        example: 46.8139,
        description: 'Latitude du lieu (-90 à 90)',
    })
    @ApiQuery({
        name: 'longitude',
        type: Number,
        example: -71.208,
        description: 'Longitude du lieu (-180 à 180)',
    })
    @ApiQuery({
        name: 'placeId',
        type: Number,
        required: false,
        example: 1,
        description:
            'Identifiant du lieu, optionnel. Active le cache Prisma des prévisions quand fourni.',
    })
    @ApiOkResponse({
        description:
            'Météo complète récupérée avec succès',
    })
    @ApiBadRequestResponse({
        description:
            'Latitude, longitude ou placeId manquant ou invalide',
    })
    @Get('weather/complete')
    getWeatherComplete(
        @Query('latitude')
        latitude?: string,

        @Query('longitude')
        longitude?: string,

        @Query('placeId')
        placeId?: string,
    ) {
        const coordonnees =
            this.validerCoordonneesMeteo(
                latitude,
                longitude,
            );

        const placeIdValide =
            this.validerPlaceId(
                placeId,
            );

        return this.weatherClient.send(
            {
                cmd: 'weather.complete',
            },
            {
                ...coordonnees,
                placeId: placeIdValide,
            },
        );
    }

    private validerCoordonneesMeteo(
        latitude?: string,
        longitude?: string,
    ): WeatherCoordinatesPayload {
        const latitudeNormalisee =
            latitude?.trim();

        const longitudeNormalisee =
            longitude?.trim();

        if (!latitudeNormalisee) {
            throw new BadRequestException(
                'Le paramètre latitude est obligatoire.',
            );
        }

        if (!longitudeNormalisee) {
            throw new BadRequestException(
                'Le paramètre longitude est obligatoire.',
            );
        }

        const latitudeNombre =
            Number(
                latitudeNormalisee,
            );

        const longitudeNombre =
            Number(
                longitudeNormalisee,
            );

        if (
            !Number.isFinite(
                latitudeNombre,
            ) ||
            latitudeNombre < -90 ||
            latitudeNombre > 90
        ) {
            throw new BadRequestException(
                'La latitude doit être comprise entre -90 et 90.',
            );
        }

        if (
            !Number.isFinite(
                longitudeNombre,
            ) ||
            longitudeNombre < -180 ||
            longitudeNombre > 180
        ) {
            throw new BadRequestException(
                'La longitude doit être comprise entre -180 et 180.',
            );
        }

        return {
            latitude:
                latitudeNombre,
            longitude:
                longitudeNombre,
        };
    }

    /**
     * placeId est optionnel — il n'active que le cache Prisma des
     * prévisions côté Weather Service. Retourne undefined quand il
     * est absent (le microservice fonctionne alors sans cache), et
     * lève une erreur seulement s'il est fourni mais invalide.
     */
    private validerPlaceId(
        placeId?: string,
    ): number | undefined {
        const placeIdNormalise =
            placeId?.trim();

        if (!placeIdNormalise) {
            return undefined;
        }

        const placeIdNombre =
            Number(placeIdNormalise);

        if (
            !Number.isInteger(
                placeIdNombre,
            ) ||
            placeIdNombre <= 0
        ) {
            throw new BadRequestException(
                'Le paramètre placeId doit être un entier positif.',
            );
        }

        return placeIdNombre;
    }

    /**
     * Valide un paramètre numérique optionnel provenant d'une
     * query string. Retourne undefined s'il est absent, et lève
     * une BadRequestException s'il est fourni mais invalide
     * (vide, non numérique, hors bornes ou non entier si requis).
     * Utilisé par la route de test Geoapify.
     */
    private validerNombreOptionnel(
        valeur: string | undefined,
        nomParametre: string,
        min: number,
        max: number,
        entier = false,
    ): number | undefined {
        if (valeur === undefined) {
            return undefined;
        }

        const valeurNormalisee =
            valeur.trim();

        if (!valeurNormalisee) {
            throw new BadRequestException(
                `Le paramètre ${nomParametre} ne peut pas être vide.`,
            );
        }

        const nombre =
            Number(valeurNormalisee);

        if (
            !Number.isFinite(nombre) ||
            nombre < min ||
            nombre > max
        ) {
            throw new BadRequestException(
                `Le paramètre ${nomParametre} doit être compris entre ${min} et ${max}.`,
            );
        }

        if (
            entier &&
            !Number.isInteger(nombre)
        ) {
            throw new BadRequestException(
                `Le paramètre ${nomParametre} doit être un entier.`,
            );
        }

        return nombre;
    }

    // ======================================================
    // AUTHENTIFICATION
    // ======================================================

    @ApiTags('Authentification')
    @ApiOperation({
        summary:
            'Vérifier l’état du service d’authentification',
    })
    @ApiOkResponse({
        description:
            'Auth Service fonctionnel',
    })
    @Get('auth/health')
    getAuthHealth(): Observable<ServiceHealth> {
        return this.authClient.send<ServiceHealth>(
            {
                cmd: 'auth.health',
            },
            {},
        );
    }

    @ApiTags('Authentification')
    @ApiOperation({
        summary:
            'Créer un nouveau compte utilisateur',
        description:
            'Inscrit un utilisateur en transmettant son mot de passe au Auth Service. Le mot de passe est haché avec bcrypt avant la création de l’utilisateur.',
    })
    @ApiBody({
        schema: {
            type: 'object',
            required: [
                'email',
                'prenom',
                'nom',
                'password',
            ],
            properties: {
                email: {
                    type: 'string',
                    format: 'email',
                    example: 'sabrina@example.com',
                },
                prenom: {
                    type: 'string',
                    example: 'Sabrina',
                },
                nom: {
                    type: 'string',
                    example: 'Ouali',
                },
                password: {
                    type: 'string',
                    format: 'password',
                    example: 'MotDePasse123!',
                    minLength: 8,
                },
                displayName: {
                    type: 'string',
                    example: 'Sabrina O.',
                },
            },
        },
    })
    @ApiOkResponse({
        description:
            'Compte utilisateur créé avec succès',
    })
    @ApiBadRequestResponse({
        description:
            'Données d’inscription manquantes ou invalides',
    })
    @Post('auth/register')
    inscrireUtilisateur(
        @Body()
        body: InscriptionBody,
    ) {
        return this.authClient.send(
            {
                cmd: 'auth.register',
            },
            {
                email:
                    body?.email,
                prenom:
                    body?.prenom,
                nom:
                    body?.nom,
                password:
                    body?.password,
                displayName:
                    body?.displayName,
            },
        );
    }

    @ApiTags('Authentification')
    @ApiOperation({
        summary:
            'Connecter un utilisateur',
        description:
            'Vérifie l’adresse courriel et le mot de passe de l’utilisateur. Le mot de passe est comparé au hash bcrypt enregistré dans la base de données.',
    })
    @ApiBody({
        schema: {
            type: 'object',
            required: [
                'email',
                'password',
            ],
            properties: {
                email: {
                    type: 'string',
                    format: 'email',
                    example:
                        'auth.test3@example.com',
                },
                password: {
                    type: 'string',
                    format: 'password',
                    example:
                        'MotDePasse123!',
                },
            },
        },
    })
    @ApiOkResponse({
        description:
            'Connexion réussie',
    })
    @ApiBadRequestResponse({
        description:
            'Adresse courriel ou mot de passe invalide',
    })
    @Post('auth/login')
    @HttpCode(200)
    async connecterUtilisateur(
        @Body()
        body: ConnexionBody,
    ) {
        return firstValueFrom(
            this.authClient.send(
                {
                    cmd: 'auth.login',
                },
                {
                    email:
                        body?.email,
                    password:
                        body?.password,
                },
            ),
        );
    }

    @ApiTags('Authentification')
    @ApiOperation({
        summary:
            'Récupérer l’utilisateur connecté',
        description:
            'Retourne les informations de l’utilisateur contenues dans le jeton JWT.',
    })
    @ApiBearerAuth('access-token')
    @ApiOkResponse({
        description:
            'Utilisateur authentifié avec succès',
        schema: {
            example: {
                utilisateur: {
                    userId: 3,
                    email:
                        'auth.test3@example.com',
                    role: 'USER',
                },
            },
        },
    })
    @UseGuards(JwtAuthGuard)
    @Get('auth/me')
    getUtilisateurConnecte(
        @Req()
        request: {
            user: {
                userId: number;
                email: string;
                role: string;
            };
        },
    ) {
        return {
            utilisateur:
                request.user,
        };
    }

    @ApiTags('Authentification')
    @ApiOperation({
        summary:
            'Renouveler le jeton d’accès',
        description:
            'Utilise un refresh token valide afin de générer un nouvel access token sans redemander le mot de passe.',
    })
    @ApiBody({
        schema: {
            type: 'object',
            required: [
                'refreshToken',
            ],
            properties: {
                refreshToken: {
                    type: 'string',
                    example:
                        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
                },
            },
        },
    })
    @ApiOkResponse({
        description:
            'Jeton d’accès renouvelé avec succès',
        schema: {
            example: {
                accessToken:
                    'eyJhbGciOiJIUzI1NiIs...',
                accessTokenExpiresIn:
                    '15m',
                message:
                    'Jeton d’accès renouvelé avec succès.',
            },
        },
    })
    @ApiBadRequestResponse({
        description:
            'Refresh token manquant, invalide, expiré ou révoqué',
    })
    @Post('auth/refresh')
    @HttpCode(200)
    async rafraichirAccessToken(
        @Body()
        body: RafraichissementBody,
    ) {
        return firstValueFrom(
            this.authClient.send(
                {
                    cmd: 'auth.refresh',
                },
                {
                    refreshToken:
                        body?.refreshToken,
                },
            ),
        );
    }

    @ApiTags('Authentification')
    @ApiOperation({
        summary:
            'Déconnecter un utilisateur',
        description:
            'Révoque le refresh token de l’utilisateur afin qu’il ne puisse plus être utilisé pour générer un nouveau jeton d’accès.',
    })
    @ApiBody({
        schema: {
            type: 'object',
            required: [
                'refreshToken',
            ],
            properties: {
                refreshToken: {
                    type: 'string',
                    example:
                        'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
                },
            },
        },
    })
    @ApiOkResponse({
        description:
            'Déconnexion réussie',
        schema: {
            example: {
                message:
                    'Déconnexion réussie.',
            },
        },
    })
    @ApiBadRequestResponse({
        description:
            'Refresh token manquant, invalide ou déjà révoqué',
    })
    @Post('auth/logout')
    @HttpCode(200)
    async deconnecterUtilisateur(
        @Body()
        body: DeconnexionBody,
    ) {
        return firstValueFrom(
            this.authClient.send(
                {
                    cmd: 'auth.logout',
                },
                {
                    refreshToken:
                        body?.refreshToken,
                },
            ),
        );
    }

    // ======================================================
    // UTILISATEURS
    // ======================================================

    @ApiTags('Utilisateurs')
    @ApiOperation({
        summary:
            'Vérifier l’état du service des utilisateurs',
    })
    @ApiOkResponse({
        description:
            'Users Service fonctionnel',
    })
    @Get('users/health')
    getUsersHealth(): Observable<ServiceHealth> {
        return this.usersClient.send<ServiceHealth>(
            {
                cmd: 'users.health',
            },
            {},
        );
    }

    @ApiTags('Utilisateurs')
    @ApiOperation({
        summary:
            'Récupérer un utilisateur par son adresse courriel',
        description:
            'Route réservée aux administrateurs.',
    })
    @ApiBearerAuth('access-token')
    @ApiQuery({
        name: 'email',
        type: String,
        example: 'sabrina@example.com',
        description:
            'Adresse courriel de l’utilisateur',
    })
    @ApiOkResponse({
        description:
            'Utilisateur récupéré avec succès',
    })
    @ApiBadRequestResponse({
        description:
            'Le paramètre email est absent',
    })
    @UseGuards(
        JwtAuthGuard,
        RolesGuard,
    )
    @Roles('ADMIN')
    @Get('users/by-email')
    trouverUtilisateurParEmail(
        @Query('email')
        email?: string,
    ) {
        const emailNormalise =
            email?.trim();

        if (!emailNormalise) {
            throw new BadRequestException(
                'Le paramètre email est obligatoire.',
            );
        }

        return this.usersClient.send(
            {
                cmd: 'users.findByEmail',
            },
            {
                email: emailNormalise,
            },
        );
    }

    @ApiTags('Utilisateurs')
    @ApiOperation({
        summary:
            'Récupérer le profil complet de l’utilisateur connecté',
        description:
            'Retourne le profil complet de l’utilisateur authentifié depuis la base de données. L’identifiant utilisateur est récupéré automatiquement depuis le JWT.',
    })
    @ApiBearerAuth('access-token')
    @ApiOkResponse({
        description:
            'Profil utilisateur récupéré avec succès',
    })
    @UseGuards(JwtAuthGuard)
    @Get('users/me')
    getProfilUtilisateurConnecte(
        @Req()
        request: {
            user: {
                userId: number;
                email: string;
                role: string;
            };
        },
    ) {
        const userId =
            this.validerIdRequis(
                request.user.userId,
                'userId',
            );

        return this.usersClient.send(
            {
                cmd: 'users.findOne',
            },
            {
                id: userId,
            },
        );
    }

    @ApiTags('Utilisateurs')
    @ApiOperation({
        summary:
            'Récupérer un utilisateur par son identifiant',
        description:
            'Route réservée aux administrateurs.',
    })
    @ApiParam({
        name: 'id',
        type: Number,
        example: 1,
        description:
            'Identifiant numérique de l’utilisateur',
    })
    @ApiOkResponse({
        description:
            'Utilisateur récupéré avec succès',
    })
    @ApiBadRequestResponse({
        description:
            'Identifiant invalide ou inférieur ou égal à zéro',
    })
    @ApiBearerAuth('access-token')
    @UseGuards(
        JwtAuthGuard,
        RolesGuard,
    )
    @Roles('ADMIN')
    @Get('users/:id')
    trouverUtilisateurParId(
        @Param(
            'id',
            ParseIntPipe,
        )
        id: number,
    ) {
        if (id <= 0) {
            throw new BadRequestException(
                'L’identifiant utilisateur doit être supérieur à zéro.',
            );
        }

        return this.usersClient.send(
            {
                cmd: 'users.findOne',
            },
            {
                id,
            },
        );
    }

    @ApiTags('Utilisateurs')
    @ApiOperation({
        summary:
            'Modifier le profil de l’utilisateur connecté',
        description:
            'Met à jour les informations du profil de l’utilisateur authentifié. L’identifiant utilisateur est récupéré automatiquement depuis le JWT.',
    })
    @ApiBearerAuth('access-token')
    @ApiBody({
        schema: {
            type: 'object',
            properties: {
                prenom: {
                    type: 'string',
                    example: 'Sabrina',
                },
                nom: {
                    type: 'string',
                    example: 'Ouali',
                },
                displayName: {
                    type: 'string',
                    example: 'Sabrina O.',
                },
                avatarUrl: {
                    type: 'string',
                    example:
                        'https://example.com/avatar.png',
                },
            },
        },
    })
    @ApiOkResponse({
        description:
            'Profil mis à jour avec succès',
    })
    @ApiBadRequestResponse({
        description:
            'Aucune donnée à modifier ou données invalides',
    })
    @UseGuards(JwtAuthGuard)
    @Patch('users/me')
    modifierUtilisateur(
        @Req()
        request: {
            user: {
                userId: number;
                email: string;
                role: string;
            };
        },

        @Body()
        body: ModifierUtilisateurBody,
    ) {
        const userId =
            this.validerIdRequis(
                request.user.userId,
                'userId',
            );

        return this.usersClient.send(
            {
                cmd: 'users.update',
            },
            {
                id: userId,
                prenom:
                    body.prenom,
                nom:
                    body.nom,
                displayName:
                    body.displayName,
                avatarUrl:
                    body.avatarUrl,
            },
        );
    }

    @ApiTags('Utilisateurs')
    @ApiOperation({
        summary:
            'Activer ou désactiver un utilisateur',
        description:
            'Route réservée aux administrateurs.',
    })
    @ApiParam({
        name: 'id',
        type: Number,
        example: 1,
        description:
            'Identifiant numérique de l’utilisateur',
    })
    @ApiBody({
        schema: {
            type: 'object',
            required: [
                'estActif',
            ],
            properties: {
                estActif: {
                    type: 'boolean',
                    example: false,
                },
            },
        },
    })
    @ApiOkResponse({
        description:
            'Statut utilisateur modifié avec succès',
    })
    @ApiBadRequestResponse({
        description:
            'Identifiant ou statut invalide',
    })
    @ApiBearerAuth('access-token')
    @UseGuards(
        JwtAuthGuard,
        RolesGuard,
    )
    @Roles('ADMIN')
    @Patch('users/:id/status')
    modifierStatutUtilisateur(
        @Param(
            'id',
            ParseIntPipe,
        )
        id: number,

        @Body()
        body: ModifierStatutUtilisateurBody,
    ) {
        if (id <= 0) {
            throw new BadRequestException(
                'L’identifiant utilisateur doit être supérieur à zéro.',
            );
        }

        if (
            typeof body?.estActif !==
            'boolean'
        ) {
            throw new BadRequestException(
                'Le paramètre estActif doit être un booléen.',
            );
        }

        return this.usersClient.send(
            {
                cmd: 'users.setActive',
            },
            {
                id,
                estActif:
                    body.estActif,
            },
        );
    }

    @ApiTags('Favoris')
    @ApiOperation({
        summary:
            'Vérifier l’état du service des favoris',
    })
    @ApiOkResponse({
        description:
            'Favorites Service fonctionnel',
    })
    @Get('favorites/health')
    getFavoritesHealth(): Observable<ServiceHealth> {
        return this.favoritesClient.send<ServiceHealth>(
            {
                cmd: 'favorites.health',
            },
            {},
        );
    }

    @ApiTags('Favoris')
    @ApiOperation({
        summary:
            'Ajouter un lieu aux favoris de l’utilisateur connecté',
        description:
            'Ajoute un lieu aux favoris de l’utilisateur authentifié. L’identifiant utilisateur est récupéré automatiquement depuis le JWT.',
    })
    @ApiBearerAuth('access-token')
    @ApiBody({
        schema: {
            type: 'object',
            required: [
                'placeId',
            ],
            properties: {
                placeId: {
                    type: 'number',
                    example: 1,
                },
            },
        },
    })
    @ApiOkResponse({
        description:
            'Favori ajouté (ou déjà présent) avec succès',
    })
    @ApiBadRequestResponse({
        description:
            'placeId manquant ou invalide',
    })
    @UseGuards(JwtAuthGuard)
    @Post('favorites')
    ajouterFavori(
        @Req()
        request: {
            user: {
                userId: number;
                email: string;
                role: string;
            };
        },

        @Body()
        body: AjouterFavoriBody,
    ) {
        const userId =
            this.validerIdRequis(
                request.user.userId,
                'userId',
            );

        const placeId =
            this.validerIdRequis(
                body?.placeId,
                'placeId',
            );

        return this.favoritesClient.send(
            {
                cmd: 'favorites.add',
            },
            {
                userId,
                placeId,
            },
        );
    }

    @ApiTags('Favoris')
    @ApiOperation({
        summary:
            'Lister les favoris de l’utilisateur connecté',
        description:
            'Retourne les favoris de l’utilisateur authentifié. L’identifiant utilisateur est récupéré automatiquement depuis le JWT.',
    })
    @ApiBearerAuth('access-token')
    @ApiOkResponse({
        description:
            'Liste des favoris récupérée avec succès',
    })
    @UseGuards(JwtAuthGuard)
    @Get('favorites')
    listerFavoris(
        @Req()
        request: {
            user: {
                userId: number;
                email: string;
                role: string;
            };
        },
    ) {
        const userId =
            this.validerIdRequis(
                request.user.userId,
                'userId',
            );

        return this.favoritesClient.send(
            {
                cmd: 'favorites.list',
            },
            {
                userId,
            },
        );
    }

    @ApiTags('Favoris')
    @ApiOperation({
        summary:
            'Vérifier si un lieu est dans les favoris de l’utilisateur connecté',
        description:
            'Vérifie si un lieu appartient aux favoris de l’utilisateur authentifié. L’identifiant utilisateur est récupéré automatiquement depuis le JWT.',
    })
    @ApiBearerAuth('access-token')
    @ApiQuery({
        name: 'placeId',
        type: Number,
        example: 1,
        description:
            'Identifiant numérique du lieu',
    })
    @ApiOkResponse({
        description:
            'Statut du favori récupéré avec succès',
    })
    @ApiBadRequestResponse({
        description:
            'placeId manquant ou invalide',
    })
    @UseGuards(JwtAuthGuard)
    @Get('favorites/exists')
    estFavori(
        @Req()
        request: {
            user: {
                userId: number;
                email: string;
                role: string;
            };
        },

        @Query('placeId')
        placeId?: string,
    ) {
        const userId =
            this.validerIdRequis(
                request.user.userId,
                'userId',
            );

        const placeIdValide =
            this.validerIdRequisChaine(
                placeId,
                'placeId',
            );

        return this.favoritesClient.send(
            {
                cmd: 'favorites.exists',
            },
            {
                userId,
                placeId:
                    placeIdValide,
            },
        );
    }

    @ApiTags('Favoris')
    @ApiOperation({
        summary:
            'Retirer un lieu des favoris de l’utilisateur connecté',
        description:
            'Retire un lieu des favoris de l’utilisateur authentifié. L’identifiant utilisateur est récupéré automatiquement depuis le JWT.',
    })
    @ApiBearerAuth('access-token')
    @ApiParam({
        name: 'placeId',
        type: Number,
        example: 1,
        description:
            'Identifiant numérique du lieu à retirer des favoris',
    })
    @ApiOkResponse({
        description:
            'Favori supprimé (ou déjà absent) avec succès',
    })
    @ApiBadRequestResponse({
        description:
            'placeId invalide',
    })
    @UseGuards(JwtAuthGuard)
    @Delete('favorites/:placeId')
    supprimerFavori(
        @Req()
        request: {
            user: {
                userId: number;
                email: string;
                role: string;
            };
        },

        @Param(
            'placeId',
            ParseIntPipe,
        )
        placeId: number,
    ) {
        if (placeId <= 0) {
            throw new BadRequestException(
                'Le paramètre placeId doit être un entier positif.',
            );
        }

        const userId =
            this.validerIdRequis(
                request.user.userId,
                'userId',
            );

        return this.favoritesClient.send(
            {
                cmd: 'favorites.remove',
            },
            {
                userId,
                placeId,
            },
        );
    }

    /**
     * Valide un identifiant numérique requis provenant d'un body
     * JSON (déjà de type number, mais potentiellement absent).
     */
    private validerIdRequis(
        valeur: number | undefined,
        nomParametre: string,
    ): number {
        if (
            valeur === undefined ||
            valeur === null ||
            !Number.isInteger(valeur) ||
            valeur <= 0
        ) {
            throw new BadRequestException(
                `Le paramètre ${nomParametre} doit être un entier positif.`,
            );
        }

        return valeur;
    }

    /**
     * Valide un identifiant numérique requis provenant d'un
     * paramètre de requête (query string, donc reçu en chaîne).
     */
    private validerIdRequisChaine(
        valeur: string | undefined,
        nomParametre: string,
    ): number {
        const valeurNormalisee =
            valeur?.trim();

        if (!valeurNormalisee) {
            throw new BadRequestException(
                `Le paramètre ${nomParametre} est obligatoire.`,
            );
        }

        const valeurNombre =
            Number(valeurNormalisee);

        if (
            !Number.isInteger(
                valeurNombre,
            ) ||
            valeurNombre <= 0
        ) {
            throw new BadRequestException(
                `Le paramètre ${nomParametre} doit être un entier positif.`,
            );
        }

        return valeurNombre;
    }
}