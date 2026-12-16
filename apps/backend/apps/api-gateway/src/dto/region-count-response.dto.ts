import { ApiProperty } from '@nestjs/swagger';

export class RegionPlacesCountDto {
  @ApiProperty({
    example: 2,
    description: 'Nombre de lieux associ�s � la r�gion',
  })
  places: number;
}

export class RegionCountResponseDto {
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

  @ApiProperty({
    example: 'R�gion de Qu�bec',
    nullable: true,
    description: 'Description de la r�gion',
  })
  description: string | null;

  @ApiProperty({
    type: RegionPlacesCountDto,
    description: 'Nombre de lieux associ�s � la r�gion',
  })
  _count: RegionPlacesCountDto;
}
