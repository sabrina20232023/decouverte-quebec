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
import { firstValueFrom, map, Observable } from 'rxjs';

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
  /** Facultatif : d�duite de sourceUrl (largeur 1200 px) si absente. */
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

@ApiTags('Lieux', 'R�gions')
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
  ) {}

  @ApiTags('Sant�')
  @ApiOperation({
    summary: 'V�rifier l��tat de l�API Gateway',
  })
  @ApiOkResponse({
    description: 'API Gateway fonctionnelle',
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

  @ApiTags('Sant�')
  @ApiOperation({
    summary: 'V�rifier l��tat du service des lieux',
  })
  @ApiOkResponse({
    description: 'Places Service fonctionnel',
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
    summary: 'Tester la connexion avec Geoapify',
    description:
      'Appelle Geoapify avec des param�tres optionnels (position, rayon en m�tres, limite, d�calage). Sans param�tre, le Places Service utilise ses valeurs par d�faut.',
  })
  @ApiQuery({
    name: 'latitude',
    required: false,
    type: Number,
    example: 46.8139,
    description: 'Latitude (-90 � 90)',
  })
  @ApiQuery({
    name: 'longitude',
    required: false,
    type: Number,
    example: -71.208,
    description: 'Longitude (-180 � 180)',
  })
  @ApiQuery({
    name: 'rayon',
    required: false,
    type: Number,
    example: 60000,
    description: 'Rayon de recherche en m�tres (1 � 100000)',
  })
  @ApiQuery({
    name: 'limite',
    required: false,
    type: Number,
    example: 20,
    description: 'Nombre maximal de r�sultats (1 � 500)',
  })
  @ApiQuery({
    name: 'offset',
    required: false,
    type: Number,
    example: 0,
    description:
      'Nombre de r�sultats � ignorer, pour tester la pagination Geoapify (0 � 10000)',
  })
  @ApiOkResponse({
    description: 'R�sultat du test Geoapify',
  })
  @ApiBadRequestResponse({
    description: 'Un des param�tres est invalide',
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
        latitude: this.validerNombreOptionnel(latitude, 'latitude', -90, 90),
        longitude: this.validerNombreOptionnel(
          longitude,
          'longitude',
          -180,
          180,
        ),
        rayon: this.validerNombreOptionnel(rayon, 'rayon', 1, 100000),
        limite: this.validerNombreOptionnel(limite, 'limite', 1, 500, true),
        offset: this.validerNombreOptionnel(offset, 'offset', 0, 10000, true),
      },
    );
  }

  @ApiTags('Geoapify')
  @ApiOperation({
    summary: 'Rechercher des lieux au Qu�bec via Geoapify',
  })
  @ApiBearerAuth('access-token')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Get('places/geoapify/quebec')
  geoapifyQuebec() {
    return this.placesClient.send(
      {
        cmd: 'places.geoapify.quebec',
      },
      {},
    );
  }

  @ApiTags('Images')
  @ApiOperation({
    summary: 'Tester la recherche d�une image sur Wikimedia Commons',
    description:
      'Recherche une image correspondant � un lieu touristique sans l�enregistrer dans la base de donn�es.',
  })
  @ApiOkResponse({
    description: 'R�sultat de la recherche Wikimedia',
  })
  @ApiBadRequestResponse({
    description: 'Le nom du lieu est absent',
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
    const nomNormalise = nom?.trim();

    if (!nomNormalise) {
      throw new BadRequestException('Le param�tre nom est obligatoire.');
    }

    return this.placesClient.send(
      {
        cmd: 'places.images.test',
      },
      {
        nom: nomNormalise,
        ville: ville?.trim() || undefined,
        province: province?.trim() || undefined,
      },
    );
  }

  @ApiTags('Images')
  @ApiOperation({
    summary: 'Enrichir les lieux sans image avec Wikimedia Commons',
    description:
      'Recherche et enregistre automatiquement une image Wikimedia pour les lieux actifs ne poss�dant pas encore de miniature.',
  })
  @ApiQuery({
    name: 'limite',
    required: false,
    type: Number,
    example: 5,
    description: 'Nombre maximal de lieux sans image � traiter.',
  })
  @ApiQuery({
    name: 'offset',
    required: false,
    type: Number,
    example: 0,
    description:
      'Nombre de lieux sans image � ignorer avant de commencer le traitement.',
  })
  @ApiOkResponse({
    description: 'Enrichissement des images termin�',
  })
  @ApiBadRequestResponse({
    description:
      'La limite doit �tre un entier positif et l�offset un entier positif ou nul.',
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

      if (!Number.isInteger(valeur) || valeur <= 0) {
        throw new BadRequestException(
          'Le param�tre limite doit �tre un entier positif.',
        );
      }

      limiteValide = valeur;
    }

    if (offset !== undefined) {
      const valeur = Number(offset);

      if (!Number.isInteger(valeur) || valeur < 0) {
        throw new BadRequestException(
          'Le param�tre offset doit �tre un entier positif ou nul.',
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
    summary: 'Ajouter manuellement une image Wikimedia Commons � un lieu',
    description:
      'R�serv� aux administrateurs. L�image est enregistr�e en A_VERIFIER : elle n�est pas publique avant d�avoir �t� approuv�e avec /valider. sourceUrl est la page � File: � de Commons. Si url est absente, elle est d�duite de sourceUrl (Special:FilePath, largeur 1200 px). Aucune image existante n�est modifi�e.',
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
        auteur: { type: 'string', example: 'Nom de l�auteur' },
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
  @ApiOkResponse({ description: 'Image enregistr�e en A_VERIFIER' })
  @ApiBadRequestResponse({
    description: 'Donn�es ou adresses Wikimedia Commons invalides',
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

  private validerImageManuelle(body: AjouterImageBody): AjouterImagePayload {
    const corps: Partial<AjouterImageBody> = body ?? {};

    if (
      typeof corps.placeId !== 'number' ||
      !Number.isSafeInteger(corps.placeId) ||
      corps.placeId <= 0
    ) {
      throw new BadRequestException('placeId doit �tre un entier positif.');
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
        'sourceUrl doit �tre la page du fichier sur Wikimedia Commons ' +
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
          'url doit �tre une adresse d�image Wikimedia Commons ' +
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
      throw new BadRequestException(`${nom} doit �tre un texte.`);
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
        `${nom} doit contenir ${max} caract�res au plus.`,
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
        `${nom} doit contenir 1000 caract�res au plus.`,
      );
    }

    let adresse: URL;

    try {
      adresse = new URL(valeur.trim());
    } catch {
      throw new BadRequestException(`${nom} n�est pas une adresse valide.`);
    }

    if (
      adresse.protocol !== 'https:' ||
      adresse.username ||
      adresse.password ||
      adresse.port
    ) {
      throw new BadRequestException(
        `${nom} doit �tre une adresse https Wikimedia Commons.`,
      );
    }

    return adresse;
  }

  @ApiTags('Images (administration)')
  @ApiOperation({
    summary: 'Lister les images � examiner',
    description:
      'R�serv� aux administrateurs. Liste les images d�un statut donn� (A_VERIFIER par d�faut) avec le lieu concern�, la source, l�auteur et la licence.',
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
  @ApiOkResponse({ description: 'Images � examiner' })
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
    summary: 'Approuver une image',
    description:
      'R�serv� aux administrateurs. L�image devient publique (VERIFIEE). Une licence est obligatoire : celle de la source ou celle fournie dans le corps de la requ�te. Avec principale=true, l�image devient l�image principale du lieu.',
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
        auteur: { type: 'string', example: 'Nom de l�auteur' },
      },
    },
  })
  @ApiOkResponse({ description: 'Image approuv�e' })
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
        'L�identifiant de l�image doit �tre sup�rieur � z�ro.',
      );
    }

    const corps = body ?? {};

    if (
      corps.principale !== undefined &&
      typeof corps.principale !== 'boolean'
    ) {
      throw new BadRequestException('principale doit �tre un bool�en.');
    }

    for (const champ of ['licence', 'auteur'] as const) {
      const valeur = corps[champ];

      if (
        valeur !== undefined &&
        (typeof valeur !== 'string' || valeur.length > 300)
      ) {
        throw new BadRequestException(
          `${champ} doit �tre un texte de 300 caract�res au plus.`,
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
    summary: 'Rejeter une image',
    description:
      'R�serv� aux administrateurs. L�image n�est plus publique (REJETEE) mais reste enregistr�e pour la tra�abilit�.',
  })
  @ApiBearerAuth('access-token')
  @ApiParam({ name: 'id', type: Number, example: 12 })
  @ApiOkResponse({ description: 'Image rejet�e' })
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
        'L�identifiant de l�image doit �tre sup�rieur � z�ro.',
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
        `Le statut doit �tre l�un de : ${STATUTS_IMAGE_ADMIN.join(', ')}.`,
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
        `Le param�tre ${nom} doit �tre un entier positif.`,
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
    summary: 'Importer les lieux Geoapify d�une r�gion',
    description:
      'D�clenche l�importation des lieux Geoapify pour une r�gion configur�e dans le Places Service.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['provinceSlug', 'regionSlug'],
      properties: {
        provinceSlug: {
          type: 'string',
          example: 'quebec',
        },
        regionSlug: {
          type: 'string',
          example: 'capitale-nationale',
        },
      },
    },
  })
  @ApiOkResponse({
    description: 'Importation termin�e avec succ�s',
    schema: {
      example: {
        provinceSlug: 'quebec',
        regionSlug: 'capitale-nationale',
        total: 20,
        crees: 18,
        misAJour: 0,
        ignores: 2,
        erreurs: [],
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Province ou r�gion manquante dans la requ�te',
  })
  @ApiBearerAuth('access-token')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Post('places/import/region')
  importerRegion(
    @Body()
    body: ImportRegionPayload,
  ): Observable<ImportRegionResponse> {
    const provinceSlug = body.provinceSlug?.trim().toLowerCase();

    const regionSlug = body.regionSlug?.trim().toLowerCase();

    if (!provinceSlug || !regionSlug) {
      throw new BadRequestException(
        'provinceSlug et regionSlug sont obligatoires.',
      );
    }

    return this.placesClient.send<ImportRegionResponse>(
      {
        cmd: 'places.import.region',
      },
      {
        provinceSlug,
        regionSlug,
      },
    );
  }

  @ApiTags('Importation')
  @ApiOperation({
    summary: 'Importer les lieux Geoapify de toutes les r�gions actives',
    description:
      'D�clenche l�importation Geoapify pour chaque r�gion marqu�e estActive: true dans la configuration du Places Service, puis retourne un bilan agr�g�.',
  })
  @ApiOkResponse({
    description: 'Importation termin�e avec succ�s',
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
          cmd: 'places.import.all',
        },
        {},
      )
      .pipe(map((bilans) => this.agregerBilans(bilans)));
  }

  private agregerBilans(bilans: ImportRegionResponse[]): ImportAllResponse {
    return {
      regions: bilans.length,

      lieuxCrees: bilans.reduce((total, bilan) => total + bilan.crees, 0),

      lieuxMisAJour: bilans.reduce((total, bilan) => total + bilan.misAJour, 0),

      lieuxIgnores: bilans.reduce((total, bilan) => total + bilan.ignores, 0),

      erreurs: bilans.flatMap((bilan) => bilan.erreurs),
    };
  }

  @ApiTags('Lieux')
  @ApiOperation({
    summary: 'R�cup�rer la liste pagin�e des lieux',
    description:
      'Retourne les lieux avec filtres de recherche, r�gion, cat�gorie, pagination et tri.',
  })
  @ApiOkResponse({
    description: 'Liste pagin�e des lieux r�cup�r�e avec succ�s',
    type: PlacesResponseDto,
  })
  @Get('places')
  getPlaces(
    @Query()
    filters: PlaceFiltersDto,
  ): Observable<PlacesResponseDto> {
    const normalizedFilters: PlaceFiltersDto = {
      recherche: filters.recherche?.trim() || undefined,

      province: filters.province?.trim() || undefined,

      region: filters.region?.trim() || undefined,

      categorie: filters.categorie?.trim() || undefined,

      activite: filters.activite?.trim() || undefined,

      ville: filters.ville?.trim() || undefined,

      estVedette: filters.estVedette,

      page: filters.page ?? 1,

      limit: filters.limit ?? 10,

      tri: filters.tri ?? 'nom',

      ordre: filters.ordre ?? 'asc',
    };

    return this.placesClient.send<PlacesResponseDto>(
      {
        cmd: 'places.findAll',
      },
      normalizedFilters,
    );
  }

  @ApiTags('Lieux')
  @ApiOperation({
    summary: 'R�cup�rer un lieu par son identifiant',
    description:
      'Retourne les informations d�taill�es d�un lieu, incluant sa r�gion et sa cat�gorie.',
  })
  @ApiParam({
    name: 'id',
    required: true,
    type: Number,
    example: 1,
    description: 'Identifiant num�rique du lieu',
  })
  @ApiOkResponse({
    description: 'Lieu r�cup�r� avec succ�s',
    type: PlaceResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Identifiant invalide ou inf�rieur ou �gal � z�ro',
  })
  @ApiNotFoundResponse({
    description: 'Lieu introuvable',
  })
  @Get('places/:id')
  async getPlaceById(
    @Param('id', ParseIntPipe)
    id: number,
  ): Promise<PlaceResponseDto> {
    if (id <= 0) {
      throw new BadRequestException(
        'L�identifiant du lieu doit �tre sup�rieur � z�ro.',
      );
    }

    return this.recupererLieuParId(id);
  }

  @ApiTags('Lieux')
  @ApiOperation({
    summary: 'R�cup�rer la fiche enrichie d�un lieu (lieu + m�t�o)',
    description:
      'Combine en un seul appel les informations du lieu (Places Service) et sa m�t�o compl�te (Weather Service, avec cache Prisma activ� via placeId). �vite au frontend de faire deux requ�tes s�par�es.',
  })
  @ApiParam({
    name: 'id',
    required: true,
    type: Number,
    example: 1,
    description: 'Identifiant num�rique du lieu',
  })
  @ApiOkResponse({
    description: 'Fiche enrichie r�cup�r�e avec succ�s',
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
    description: 'Identifiant invalide ou inf�rieur ou �gal � z�ro',
  })
  @ApiNotFoundResponse({
    description: 'Lieu introuvable',
  })
  @Get('places/:id/detail')
  async getPlaceDetail(
    @Param('id', ParseIntPipe)
    id: number,
  ): Promise<PlaceDetailResponse> {
    if (id <= 0) {
      throw new BadRequestException(
        'L�identifiant du lieu doit �tre sup�rieur � z�ro.',
      );
    }

    const place = await this.recupererLieuParId(id);

    if (place.latitude == null || place.longitude == null) {
      return {
        place,
        meteo: null,
      };
    }

    let meteo: unknown | null = null;

    try {
      meteo = await firstValueFrom(
        this.weatherClient.send(
          {
            cmd: 'weather.complete',
          },
          {
            latitude: place.latitude,
            longitude: place.longitude,
            placeId: place.id,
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
   * R�cup�re un lieu par son identifiant aupr�s du Places
   * Service, ou l�ve NotFoundException s'il n'existe pas.
   * Factoris� car utilis� par getPlaceById() et getPlaceDetail().
   */
  private async recupererLieuParId(id: number): Promise<PlaceResponseDto> {
    const place = await firstValueFrom(
      this.placesClient.send<PlaceResponseDto | null>(
        {
          cmd: 'places.findOne',
        },
        {
          id,
        },
      ),
    );

    if (!place) {
      throw new NotFoundException('Lieu introuvable');
    }

    return place;
  }

  @ApiTags('Lieux')
  @ApiOperation({
    summary: 'R�cup�rer un lieu par son slug',
    description:
      'Retourne les informations d�taill�es d�un lieu � partir de son slug.',
  })
  @ApiParam({
    name: 'slug',
    type: String,
    example: 'chute-montmorency',
    description: 'Slug du lieu',
  })
  @ApiOkResponse({
    description: 'Lieu r�cup�r� avec succ�s',
    type: PlaceResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'Lieu introuvable',
  })
  @Get('places/slug/:slug')
  async getPlaceBySlug(
    @Param('slug')
    slug: string,
  ): Promise<PlaceResponseDto> {
    const normalizedSlug = slug.trim().toLowerCase();

    const place = await firstValueFrom(
      this.placesClient.send<PlaceResponseDto | null>(
        {
          cmd: 'places.findBySlug',
        },
        {
          slug: normalizedSlug,
        },
      ),
    );

    if (!place) {
      throw new NotFoundException('Lieu introuvable');
    }

    return place;
  }

  @ApiTags('Sant�')
  @ApiOperation({
    summary: 'V�rifier l��tat du service des r�gions',
  })
  @ApiOkResponse({
    description: 'Regions Service fonctionnel',
  })
  @Get('regions/health')
  getRegionsHealth(): Observable<ServiceHealth> {
    return this.regionsClient.send<ServiceHealth>(
      {
        cmd: 'regions.health',
      },
      {},
    );
  }

  @ApiTags('R�gions')
  @ApiOperation({
    summary: 'R�cup�rer toutes les r�gions',
    description: 'Retourne les r�gions avec le nombre de lieux associ�s.',
  })
  @ApiOkResponse({
    description: 'Liste des r�gions r�cup�r�e avec succ�s',
    type: RegionCountResponseDto,
    isArray: true,
  })
  @Get('regions')
  getRegions(): Observable<RegionCountResponseDto[]> {
    return this.regionsClient.send<RegionCountResponseDto[]>(
      {
        cmd: 'regions.findAll',
      },
      {},
    );
  }

  @ApiTags('R�gions')
  @ApiOperation({
    summary: 'R�cup�rer une r�gion par son slug',
    description: 'Retourne une r�gion et tous les lieux qui lui sont associ�s.',
  })
  @ApiParam({
    name: 'slug',
    type: String,
    example: 'capitale-nationale',
    description: 'Slug de la r�gion',
  })
  @ApiOkResponse({
    description: 'R�gion r�cup�r�e avec succ�s',
    type: RegionDetailsResponseDto,
  })
  @ApiNotFoundResponse({
    description: 'R�gion introuvable',
  })
  @Get('regions/slug/:slug')
  async getRegionBySlug(
    @Param('slug')
    slug: string,
  ): Promise<RegionDetailsResponseDto> {
    const normalizedSlug = slug.trim().toLowerCase();

    const region = await firstValueFrom(
      this.regionsClient.send<RegionDetailsResponseDto | null>(
        {
          cmd: 'regions.findBySlug',
        },
        {
          slug: normalizedSlug,
        },
      ),
    );

    if (!region) {
      throw new NotFoundException('R�gion introuvable');
    }

    return region;
  }

  @ApiTags('R�gions')
  @ApiOperation({
    summary: 'R�cup�rer une r�gion par son identifiant',
  })
  @ApiParam({
    name: 'id',
    type: Number,
    example: 1,
    description: 'Identifiant num�rique de la r�gion',
  })
  @ApiOkResponse({
    description: 'R�gion r�cup�r�e avec succ�s',
    type: RegionCountResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Identifiant invalide ou inf�rieur ou �gal � z�ro',
  })
  @ApiNotFoundResponse({
    description: 'R�gion introuvable',
  })
  @Get('regions/:id')
  async getRegionById(
    @Param('id', ParseIntPipe)
    id: number,
  ): Promise<RegionCountResponseDto> {
    if (id <= 0) {
      throw new BadRequestException(
        'L�identifiant de la r�gion doit �tre sup�rieur � z�ro.',
      );
    }

    const region = await firstValueFrom(
      this.regionsClient.send<RegionCountResponseDto | null>(
        {
          cmd: 'regions.findOne',
        },
        {
          id,
        },
      ),
    );

    if (!region) {
      throw new NotFoundException('R�gion introuvable');
    }

    return region;
  }

  @ApiTags('M�t�o')
  @ApiOperation({
    summary: 'V�rifier l��tat du service m�t�o',
  })
  @ApiOkResponse({
    description: 'Weather Service fonctionnel',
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

  @ApiTags('M�t�o')
  @ApiOperation({
    summary: 'R�cup�rer la m�t�o actuelle pour des coordonn�es',
    description:
      'Retourne la temp�rature, l�humidit�, le vent et les conditions actuelles pour la position donn�e.',
  })
  @ApiQuery({
    name: 'latitude',
    type: Number,
    example: 46.8139,
    description: 'Latitude du lieu (-90 � 90)',
  })
  @ApiQuery({
    name: 'longitude',
    type: Number,
    example: -71.208,
    description: 'Longitude du lieu (-180 � 180)',
  })
  @ApiOkResponse({
    description: 'M�t�o actuelle r�cup�r�e avec succ�s',
  })
  @ApiBadRequestResponse({
    description: 'Latitude ou longitude manquante ou invalide',
  })
  @Get('weather/current')
  getWeatherCurrent(
    @Query('latitude')
    latitude?: string,

    @Query('longitude')
    longitude?: string,
  ) {
    const coordonnees = this.validerCoordonneesMeteo(latitude, longitude);

    return this.weatherClient.send(
      {
        cmd: 'weather.current',
      },
      coordonnees,
    );
  }

  @ApiTags('M�t�o')
  @ApiOperation({
    summary: 'R�cup�rer les pr�visions m�t�o (jusqu�� 5 jours)',
    description:
      'Retourne un tableau de pr�visions quotidiennes pour la position donn�e. Si placeId est fourni, la r�ponse passe par le cache Prisma du Weather Service.',
  })
  @ApiQuery({
    name: 'latitude',
    type: Number,
    example: 46.8139,
    description: 'Latitude du lieu (-90 � 90)',
  })
  @ApiQuery({
    name: 'longitude',
    type: Number,
    example: -71.208,
    description: 'Longitude du lieu (-180 � 180)',
  })
  @ApiQuery({
    name: 'placeId',
    type: Number,
    required: false,
    example: 1,
    description:
      'Identifiant du lieu, optionnel. Active le cache Prisma des pr�visions quand fourni.',
  })
  @ApiOkResponse({
    description: 'Pr�visions m�t�o r�cup�r�es avec succ�s',
  })
  @ApiBadRequestResponse({
    description: 'Latitude, longitude ou placeId manquant ou invalide',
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
    const coordonnees = this.validerCoordonneesMeteo(latitude, longitude);

    const placeIdValide = this.validerPlaceId(placeId);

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

  @ApiTags('M�t�o')
  @ApiOperation({
    summary: 'R�cup�rer la m�t�o compl�te (actuelle + pr�visions)',
    description:
      'Retourne en une seule r�ponse la m�t�o actuelle et les pr�visions pour la position donn�e. Utilis�e notamment par la fiche d�taill�e d�un lieu. Si placeId est fourni, les pr�visions passent par le cache Prisma du Weather Service.',
  })
  @ApiQuery({
    name: 'latitude',
    type: Number,
    example: 46.8139,
    description: 'Latitude du lieu (-90 � 90)',
  })
  @ApiQuery({
    name: 'longitude',
    type: Number,
    example: -71.208,
    description: 'Longitude du lieu (-180 � 180)',
  })
  @ApiQuery({
    name: 'placeId',
    type: Number,
    required: false,
    example: 1,
    description:
      'Identifiant du lieu, optionnel. Active le cache Prisma des pr�visions quand fourni.',
  })
  @ApiOkResponse({
    description: 'M�t�o compl�te r�cup�r�e avec succ�s',
  })
  @ApiBadRequestResponse({
    description: 'Latitude, longitude ou placeId manquant ou invalide',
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
    const coordonnees = this.validerCoordonneesMeteo(latitude, longitude);

    const placeIdValide = this.validerPlaceId(placeId);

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
    const latitudeNormalisee = latitude?.trim();

    const longitudeNormalisee = longitude?.trim();

    if (!latitudeNormalisee) {
      throw new BadRequestException('Le param�tre latitude est obligatoire.');
    }

    if (!longitudeNormalisee) {
      throw new BadRequestException('Le param�tre longitude est obligatoire.');
    }

    const latitudeNombre = Number(latitudeNormalisee);

    const longitudeNombre = Number(longitudeNormalisee);

    if (
      !Number.isFinite(latitudeNombre) ||
      latitudeNombre < -90 ||
      latitudeNombre > 90
    ) {
      throw new BadRequestException(
        'La latitude doit �tre comprise entre -90 et 90.',
      );
    }

    if (
      !Number.isFinite(longitudeNombre) ||
      longitudeNombre < -180 ||
      longitudeNombre > 180
    ) {
      throw new BadRequestException(
        'La longitude doit �tre comprise entre -180 et 180.',
      );
    }

    return {
      latitude: latitudeNombre,
      longitude: longitudeNombre,
    };
  }

  /**
   * placeId est optionnel � il n'active que le cache Prisma des
   * pr�visions c�t� Weather Service. Retourne undefined quand il
   * est absent (le microservice fonctionne alors sans cache), et
   * l�ve une erreur seulement s'il est fourni mais invalide.
   */
  private validerPlaceId(placeId?: string): number | undefined {
    const placeIdNormalise = placeId?.trim();

    if (!placeIdNormalise) {
      return undefined;
    }

    const placeIdNombre = Number(placeIdNormalise);

    if (!Number.isInteger(placeIdNombre) || placeIdNombre <= 0) {
      throw new BadRequestException(
        'Le param�tre placeId doit �tre un entier positif.',
      );
    }

    return placeIdNombre;
  }

  /**
   * Valide un param�tre num�rique optionnel provenant d'une
   * query string. Retourne undefined s'il est absent, et l�ve
   * une BadRequestException s'il est fourni mais invalide
   * (vide, non num�rique, hors bornes ou non entier si requis).
   * Utilis� par la route de test Geoapify.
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

    const valeurNormalisee = valeur.trim();

    if (!valeurNormalisee) {
      throw new BadRequestException(
        `Le param�tre ${nomParametre} ne peut pas �tre vide.`,
      );
    }

    const nombre = Number(valeurNormalisee);

    if (!Number.isFinite(nombre) || nombre < min || nombre > max) {
      throw new BadRequestException(
        `Le param�tre ${nomParametre} doit �tre compris entre ${min} et ${max}.`,
      );
    }

    if (entier && !Number.isInteger(nombre)) {
      throw new BadRequestException(
        `Le param�tre ${nomParametre} doit �tre un entier.`,
      );
    }

    return nombre;
  }

  // ======================================================
  // AUTHENTIFICATION
  // ======================================================

  @ApiTags('Authentification')
  @ApiOperation({
    summary: 'V�rifier l��tat du service d�authentification',
  })
  @ApiOkResponse({
    description: 'Auth Service fonctionnel',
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
    summary: 'Cr�er un nouveau compte utilisateur',
    description:
      'Inscrit un utilisateur en transmettant son mot de passe au Auth Service. Le mot de passe est hach� avec bcrypt avant la cr�ation de l�utilisateur.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['email', 'prenom', 'nom', 'password'],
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
    description: 'Compte utilisateur cr�� avec succ�s',
  })
  @ApiBadRequestResponse({
    description: 'Donn�es d�inscription manquantes ou invalides',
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
        email: body?.email,
        prenom: body?.prenom,
        nom: body?.nom,
        password: body?.password,
        displayName: body?.displayName,
      },
    );
  }

  @ApiTags('Authentification')
  @ApiOperation({
    summary: 'Connecter un utilisateur',
    description:
      'V�rifie l�adresse courriel et le mot de passe de l�utilisateur. Le mot de passe est compar� au hash bcrypt enregistr� dans la base de donn�es.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['email', 'password'],
      properties: {
        email: {
          type: 'string',
          format: 'email',
          example: 'auth.test3@example.com',
        },
        password: {
          type: 'string',
          format: 'password',
          example: 'MotDePasse123!',
        },
      },
    },
  })
  @ApiOkResponse({
    description: 'Connexion r�ussie',
  })
  @ApiBadRequestResponse({
    description: 'Adresse courriel ou mot de passe invalide',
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
          email: body?.email,
          password: body?.password,
        },
      ),
    );
  }

  @ApiTags('Authentification')
  @ApiOperation({
    summary: 'R�cup�rer l�utilisateur connect�',
    description:
      'Retourne les informations de l�utilisateur contenues dans le jeton JWT.',
  })
  @ApiBearerAuth('access-token')
  @ApiOkResponse({
    description: 'Utilisateur authentifi� avec succ�s',
    schema: {
      example: {
        utilisateur: {
          userId: 3,
          email: 'auth.test3@example.com',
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
      utilisateur: request.user,
    };
  }

  @ApiTags('Authentification')
  @ApiOperation({
    summary: 'Renouveler le jeton d�acc�s',
    description:
      'Utilise un refresh token valide afin de g�n�rer un nouvel access token sans redemander le mot de passe.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['refreshToken'],
      properties: {
        refreshToken: {
          type: 'string',
          example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
        },
      },
    },
  })
  @ApiOkResponse({
    description: 'Jeton d�acc�s renouvel� avec succ�s',
    schema: {
      example: {
        accessToken: 'eyJhbGciOiJIUzI1NiIs...',
        accessTokenExpiresIn: '15m',
        message: 'Jeton d�acc�s renouvel� avec succ�s.',
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Refresh token manquant, invalide, expir� ou r�voqu�',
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
          refreshToken: body?.refreshToken,
        },
      ),
    );
  }

  @ApiTags('Authentification')
  @ApiOperation({
    summary: 'D�connecter un utilisateur',
    description:
      'R�voque le refresh token de l�utilisateur afin qu�il ne puisse plus �tre utilis� pour g�n�rer un nouveau jeton d�acc�s.',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['refreshToken'],
      properties: {
        refreshToken: {
          type: 'string',
          example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
        },
      },
    },
  })
  @ApiOkResponse({
    description: 'D�connexion r�ussie',
    schema: {
      example: {
        message: 'D�connexion r�ussie.',
      },
    },
  })
  @ApiBadRequestResponse({
    description: 'Refresh token manquant, invalide ou d�j� r�voqu�',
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
          refreshToken: body?.refreshToken,
        },
      ),
    );
  }

  // ======================================================
  // UTILISATEURS
  // ======================================================

  @ApiTags('Utilisateurs')
  @ApiOperation({
    summary: 'V�rifier l��tat du service des utilisateurs',
  })
  @ApiOkResponse({
    description: 'Users Service fonctionnel',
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
    summary: 'R�cup�rer un utilisateur par son adresse courriel',
    description: 'Route r�serv�e aux administrateurs.',
  })
  @ApiBearerAuth('access-token')
  @ApiQuery({
    name: 'email',
    type: String,
    example: 'sabrina@example.com',
    description: 'Adresse courriel de l�utilisateur',
  })
  @ApiOkResponse({
    description: 'Utilisateur r�cup�r� avec succ�s',
  })
  @ApiBadRequestResponse({
    description: 'Le param�tre email est absent',
  })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Get('users/by-email')
  trouverUtilisateurParEmail(
    @Query('email')
    email?: string,
  ) {
    const emailNormalise = email?.trim();

    if (!emailNormalise) {
      throw new BadRequestException('Le param�tre email est obligatoire.');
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
    summary: 'R�cup�rer le profil complet de l�utilisateur connect�',
    description:
      'Retourne le profil complet de l�utilisateur authentifi� depuis la base de donn�es. L�identifiant utilisateur est r�cup�r� automatiquement depuis le JWT.',
  })
  @ApiBearerAuth('access-token')
  @ApiOkResponse({
    description: 'Profil utilisateur r�cup�r� avec succ�s',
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
    const userId = this.validerIdRequis(request.user.userId, 'userId');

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
    summary: 'R�cup�rer un utilisateur par son identifiant',
    description: 'Route r�serv�e aux administrateurs.',
  })
  @ApiParam({
    name: 'id',
    type: Number,
    example: 1,
    description: 'Identifiant num�rique de l�utilisateur',
  })
  @ApiOkResponse({
    description: 'Utilisateur r�cup�r� avec succ�s',
  })
  @ApiBadRequestResponse({
    description: 'Identifiant invalide ou inf�rieur ou �gal � z�ro',
  })
  @ApiBearerAuth('access-token')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Get('users/:id')
  trouverUtilisateurParId(
    @Param('id', ParseIntPipe)
    id: number,
  ) {
    if (id <= 0) {
      throw new BadRequestException(
        'L�identifiant utilisateur doit �tre sup�rieur � z�ro.',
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
    summary: 'Modifier le profil de l�utilisateur connect�',
    description:
      'Met � jour les informations du profil de l�utilisateur authentifi�. L�identifiant utilisateur est r�cup�r� automatiquement depuis le JWT.',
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
          example: 'https://example.com/avatar.png',
        },
      },
    },
  })
  @ApiOkResponse({
    description: 'Profil mis � jour avec succ�s',
  })
  @ApiBadRequestResponse({
    description: 'Aucune donn�e � modifier ou donn�es invalides',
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
    const userId = this.validerIdRequis(request.user.userId, 'userId');

    return this.usersClient.send(
      {
        cmd: 'users.update',
      },
      {
        id: userId,
        prenom: body.prenom,
        nom: body.nom,
        displayName: body.displayName,
        avatarUrl: body.avatarUrl,
      },
    );
  }

  @ApiTags('Utilisateurs')
  @ApiOperation({
    summary: 'Activer ou d�sactiver un utilisateur',
    description: 'Route r�serv�e aux administrateurs.',
  })
  @ApiParam({
    name: 'id',
    type: Number,
    example: 1,
    description: 'Identifiant num�rique de l�utilisateur',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['estActif'],
      properties: {
        estActif: {
          type: 'boolean',
          example: false,
        },
      },
    },
  })
  @ApiOkResponse({
    description: 'Statut utilisateur modifi� avec succ�s',
  })
  @ApiBadRequestResponse({
    description: 'Identifiant ou statut invalide',
  })
  @ApiBearerAuth('access-token')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Patch('users/:id/status')
  modifierStatutUtilisateur(
    @Param('id', ParseIntPipe)
    id: number,

    @Body()
    body: ModifierStatutUtilisateurBody,
  ) {
    if (id <= 0) {
      throw new BadRequestException(
        'L�identifiant utilisateur doit �tre sup�rieur � z�ro.',
      );
    }

    if (typeof body?.estActif !== 'boolean') {
      throw new BadRequestException(
        'Le param�tre estActif doit �tre un bool�en.',
      );
    }

    return this.usersClient.send(
      {
        cmd: 'users.setActive',
      },
      {
        id,
        estActif: body.estActif,
      },
    );
  }

  @ApiTags('Favoris')
  @ApiOperation({
    summary: 'V�rifier l��tat du service des favoris',
  })
  @ApiOkResponse({
    description: 'Favorites Service fonctionnel',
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
    summary: 'Ajouter un lieu aux favoris de l�utilisateur connect�',
    description:
      'Ajoute un lieu aux favoris de l�utilisateur authentifi�. L�identifiant utilisateur est r�cup�r� automatiquement depuis le JWT.',
  })
  @ApiBearerAuth('access-token')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['placeId'],
      properties: {
        placeId: {
          type: 'number',
          example: 1,
        },
      },
    },
  })
  @ApiOkResponse({
    description: 'Favori ajout� (ou d�j� pr�sent) avec succ�s',
  })
  @ApiBadRequestResponse({
    description: 'placeId manquant ou invalide',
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
    const userId = this.validerIdRequis(request.user.userId, 'userId');

    const placeId = this.validerIdRequis(body?.placeId, 'placeId');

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
    summary: 'Lister les favoris de l�utilisateur connect�',
    description:
      'Retourne les favoris de l�utilisateur authentifi�. L�identifiant utilisateur est r�cup�r� automatiquement depuis le JWT.',
  })
  @ApiBearerAuth('access-token')
  @ApiOkResponse({
    description: 'Liste des favoris r�cup�r�e avec succ�s',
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
    const userId = this.validerIdRequis(request.user.userId, 'userId');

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
      'V�rifier si un lieu est dans les favoris de l�utilisateur connect�',
    description:
      'V�rifie si un lieu appartient aux favoris de l�utilisateur authentifi�. L�identifiant utilisateur est r�cup�r� automatiquement depuis le JWT.',
  })
  @ApiBearerAuth('access-token')
  @ApiQuery({
    name: 'placeId',
    type: Number,
    example: 1,
    description: 'Identifiant num�rique du lieu',
  })
  @ApiOkResponse({
    description: 'Statut du favori r�cup�r� avec succ�s',
  })
  @ApiBadRequestResponse({
    description: 'placeId manquant ou invalide',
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
    const userId = this.validerIdRequis(request.user.userId, 'userId');

    const placeIdValide = this.validerIdRequisChaine(placeId, 'placeId');

    return this.favoritesClient.send(
      {
        cmd: 'favorites.exists',
      },
      {
        userId,
        placeId: placeIdValide,
      },
    );
  }

  @ApiTags('Favoris')
  @ApiOperation({
    summary: 'Retirer un lieu des favoris de l�utilisateur connect�',
    description:
      'Retire un lieu des favoris de l�utilisateur authentifi�. L�identifiant utilisateur est r�cup�r� automatiquement depuis le JWT.',
  })
  @ApiBearerAuth('access-token')
  @ApiParam({
    name: 'placeId',
    type: Number,
    example: 1,
    description: 'Identifiant num�rique du lieu � retirer des favoris',
  })
  @ApiOkResponse({
    description: 'Favori supprim� (ou d�j� absent) avec succ�s',
  })
  @ApiBadRequestResponse({
    description: 'placeId invalide',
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

    @Param('placeId', ParseIntPipe)
    placeId: number,
  ) {
    if (placeId <= 0) {
      throw new BadRequestException(
        'Le param�tre placeId doit �tre un entier positif.',
      );
    }

    const userId = this.validerIdRequis(request.user.userId, 'userId');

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
   * Valide un identifiant num�rique requis provenant d'un body
   * JSON (d�j� de type number, mais potentiellement absent).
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
        `Le param�tre ${nomParametre} doit �tre un entier positif.`,
      );
    }

    return valeur;
  }

  /**
   * Valide un identifiant num�rique requis provenant d'un
   * param�tre de requ�te (query string, donc re�u en cha�ne).
   */
  private validerIdRequisChaine(
    valeur: string | undefined,
    nomParametre: string,
  ): number {
    const valeurNormalisee = valeur?.trim();

    if (!valeurNormalisee) {
      throw new BadRequestException(
        `Le param�tre ${nomParametre} est obligatoire.`,
      );
    }

    const valeurNombre = Number(valeurNormalisee);

    if (!Number.isInteger(valeurNombre) || valeurNombre <= 0) {
      throw new BadRequestException(
        `Le param�tre ${nomParametre} doit �tre un entier positif.`,
      );
    }

    return valeurNombre;
  }
}
