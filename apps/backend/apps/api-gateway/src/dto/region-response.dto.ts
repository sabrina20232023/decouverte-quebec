import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ProvinceResponseDto {
  @ApiProperty({
    example: 1,
    description: 'Identifiant de la province',
  })
  id: number;

  @ApiProperty({
    example: 'Qu�bec',
    description: 'Nom de la province',
  })
  nom: string;

  @ApiProperty({
    example: 'QC',
    description: 'Code de la province',
  })
  code: string;

  @ApiProperty({
    example: 'quebec',
    description: 'Slug de la province',
  })
  slug: string;
}

export class RegionResponseDto {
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
    example: 'R�gion touristique de Qu�bec',
    nullable: true,
    description: 'Description de la r�gion',
  })
  description?: string | null;

  @ApiPropertyOptional({
    type: ProvinceResponseDto,
    description: 'Province associ�e � la r�gion',
  })
  province?: ProvinceResponseDto;
}
