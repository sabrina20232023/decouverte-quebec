import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CategoryResponseDto } from './category-response.dto';
import { RegionResponseDto } from './region-response.dto';

export class PlaceImageResponseDto {
  @ApiProperty({
    example: 1,
    description: 'Identifiant de l�image',
  })
  id: number;

  @ApiProperty({
    example: 'https://exemple.com/chute-montmorency.jpg',
    description: 'URL de l�image',
  })
  url: string;

  @ApiPropertyOptional({
    example: 'Vue de la chute Montmorency',
    nullable: true,
    description: 'Titre de l�image',
  })
  titre: string | null;

  @ApiPropertyOptional({
    example: 'Vue panoramique de la chute Montmorency',
    nullable: true,
    description: 'Texte alternatif de l�image',
  })
  altText: string | null;

  @ApiPropertyOptional({
    example: 1,
    description: 'Ordre d�affichage de l�image',
  })
  ordre?: number;

  @ApiPropertyOptional({
    example: true,
    description: 'Indique s�il s�agit de l�image principale',
  })
  estImagePrincipale?: boolean;
}

export class ActivityResponseDto {
  @ApiProperty({
    example: 1,
    description: 'Identifiant de l�activit�',
  })
  id: number;

  @ApiProperty({
    example: 'Randonn�e',
    description: 'Nom de l�activit�',
  })
  nom: string;

  @ApiProperty({
    example: 'randonnee',
    description: 'Slug de l�activit�',
  })
  slug: string;

  @ApiPropertyOptional({
    example: 'hiking',
    nullable: true,
    description: 'Ic�ne associ�e � l�activit�',
  })
  icone: string | null;
}

export class PlaceActivityResponseDto {
  @ApiProperty({
    example: 1,
    description: 'Ordre d�affichage de l�activit�',
  })
  ordre: number;

  @ApiProperty({
    type: ActivityResponseDto,
    description: 'Activit� associ�e au lieu',
  })
  activity: ActivityResponseDto;
}

export class PlaceLinkResponseDto {
  @ApiProperty({
    example: 1,
    description: 'Identifiant du lien',
  })
  id: number;

  @ApiProperty({
    example: 'WEBSITE',
    description: 'Type du lien',
  })
  type: string;

  @ApiProperty({
    example: 'https://www.sepaq.com/destinations/parc-chute-montmorency',
    description: 'Adresse du lien',
  })
  url: string;

  @ApiPropertyOptional({
    example: 'Site officiel',
    nullable: true,
    description: 'Libell� du lien',
  })
  label?: string | null;

  @ApiPropertyOptional({
    example: 1,
    description: 'Ordre d�affichage du lien',
  })
  ordre?: number;
}

export class PlaceResponseDto {
  @ApiProperty({
    example: 1,
    description: 'Identifiant du lieu',
  })
  id: number;

  @ApiProperty({
    example: 'Chute Montmorency',
    description: 'Nom du lieu',
  })
  nom: string;

  @ApiProperty({
    example: 'chute-montmorency',
    description: 'Slug du lieu',
  })
  slug: string;

  @ApiPropertyOptional({
    example: 'Une chute spectaculaire pr�s de Qu�bec.',
    nullable: true,
    description: 'R�sum� du lieu',
  })
  resume: string | null;

  @ApiPropertyOptional({
    example: 'La chute Montmorency mesure environ 83 m�tres de hauteur.',
    nullable: true,
    description: 'Description d�taill�e du lieu',
  })
  description?: string | null;

  @ApiPropertyOptional({
    example: 'Qu�bec',
    nullable: true,
    description: 'Ville du lieu',
  })
  ville: string | null;

  @ApiPropertyOptional({
    example: '5300 boulevard Sainte-Anne',
    nullable: true,
    description: 'Adresse du lieu',
  })
  adresse?: string | null;

  @ApiProperty({
    example: 46.8902,
    description: 'Latitude du lieu',
  })
  latitude: number;

  @ApiProperty({
    example: -71.1474,
    description: 'Longitude du lieu',
  })
  longitude: number;

  @ApiPropertyOptional({
    example: 'https://exemple.com/chute-montmorency.jpg',
    nullable: true,
    description: 'URL de l�image miniature du lieu',
  })
  thumbnailUrl: string | null;

  @ApiProperty({
    example: false,
    description: 'Indique si l�acc�s au lieu est gratuit',
  })
  estGratuit: boolean;

  @ApiProperty({
    example: true,
    description: 'Indique si le lieu est mis en vedette',
  })
  estVedette: boolean;

  @ApiPropertyOptional({
    example: 4.7,
    nullable: true,
    description: 'Note moyenne attribu�e au lieu',
  })
  note: number | null;

  @ApiProperty({
    example: 125,
    description: 'Nombre d�avis associ�s au lieu',
  })
  nombreAvis: number;

  @ApiPropertyOptional({
    example: '418-663-3330',
    nullable: true,
    description: 'Num�ro de t�l�phone du lieu',
  })
  telephone?: string | null;

  @ApiPropertyOptional({
    example: 'https://www.sepaq.com/destinations/parc-chute-montmorency',
    nullable: true,
    description: 'Site Web principal du lieu',
  })
  siteWeb?: string | null;

  @ApiPropertyOptional({
    example: true,
    description: 'Indique si le lieu est actif',
  })
  estActif?: boolean;

  @ApiPropertyOptional({
    example: 1,
    description: 'Identifiant de la r�gion',
  })
  regionId?: number;

  @ApiPropertyOptional({
    example: 1,
    description: 'Identifiant de la cat�gorie',
  })
  categoryId?: number;

  @ApiProperty({
    type: RegionResponseDto,
    description: 'R�gion associ�e au lieu',
  })
  region: RegionResponseDto;

  @ApiProperty({
    type: CategoryResponseDto,
    description: 'Cat�gorie associ�e au lieu',
  })
  category: CategoryResponseDto;

  @ApiProperty({
    type: PlaceImageResponseDto,
    isArray: true,
    description: 'Images associ�es au lieu',
  })
  images: PlaceImageResponseDto[];

  @ApiProperty({
    type: PlaceActivityResponseDto,
    isArray: true,
    description: 'Activit�s offertes dans le lieu',
  })
  placeActivities: PlaceActivityResponseDto[];

  @ApiPropertyOptional({
    type: PlaceLinkResponseDto,
    isArray: true,
    description: 'Liens associ�s au lieu',
  })
  links?: PlaceLinkResponseDto[];

  @ApiPropertyOptional({
    example: '2026-07-20T15:51:31.171Z',
    description: 'Date de cr�ation',
  })
  createdAt?: Date;

  @ApiPropertyOptional({
    example: '2026-07-20T15:51:31.171Z',
    description: 'Date de derni�re modification',
  })
  updatedAt?: Date;
}
