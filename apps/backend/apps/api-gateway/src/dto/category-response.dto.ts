import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class CategoryResponseDto {
  @ApiProperty({
    example: 1,
    description: 'Identifiant de la cat�gorie',
  })
  id: number;

  @ApiProperty({
    example: 'Parcs',
    description: 'Nom de la cat�gorie',
  })
  nom: string;

  @ApiProperty({
    example: 'parcs',
    description: 'Slug de la cat�gorie',
  })
  slug: string;

  @ApiPropertyOptional({
    example: 'park',
    nullable: true,
    description: 'Ic�ne associ�e � la cat�gorie',
  })
  icone: string | null;
}
