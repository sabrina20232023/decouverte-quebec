import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CategoryResponseDto } from './category-response.dto';

export class RegionPlaceResponseDto {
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

  @ApiPropertyOptional({
    example: 'Magnifique chute pr�s de Qu�bec.',
    nullable: true,
    description: 'Description du lieu',
  })
  description: string | null;

  @ApiPropertyOptional({
    example: '5300 boulevard Sainte-Anne',
    nullable: true,
    description: 'Adresse du lieu',
  })
  adresse: string | null;

  @ApiPropertyOptional({
    example: 'Qu�bec',
    nullable: true,
    description: 'Ville du lieu',
  })
  ville: string | null;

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
    description: 'URL de l�image du lieu',
  })
  imageUrl: string | null;

  @ApiPropertyOptional({
    example: 'https://www.sepaq.com',
    nullable: true,
    description: 'Site Web du lieu',
  })
  siteWeb: string | null;

  @ApiPropertyOptional({
    example: '418-000-0000',
    nullable: true,
    description: 'Num�ro de t�l�phone',
  })
  telephone: string | null;

  @ApiProperty({
    example: 1,
    description: 'Identifiant de la r�gion',
  })
  regionId: number;

  @ApiProperty({
    example: 1,
    description: 'Identifiant de la cat�gorie',
  })
  categoryId: number;

  @ApiProperty({
    type: CategoryResponseDto,
    description: 'Cat�gorie associ�e au lieu',
  })
  category: CategoryResponseDto;
}

export class RegionDetailsResponseDto {
  @ApiProperty({
    example: 1,
    description: 'Identifiant de la r�gion',
  })
  id: number;

  @ApiProperty({
    example: 'Capitale-Nationale',
    description: 'Nom de la r�gion',
  })
  nom: string;

  @ApiProperty({
    example: 'capitale-nationale',
    description: 'Slug de la r�gion',
  })
  slug: string;

  @ApiPropertyOptional({
    example: 'R�gion de Qu�bec',
    nullable: true,
    description: 'Description de la r�gion',
  })
  description: string | null;

  @ApiProperty({
    type: RegionPlaceResponseDto,
    isArray: true,
    description: 'Lieux appartenant � la r�gion',
  })
  places: RegionPlaceResponseDto[];
}
