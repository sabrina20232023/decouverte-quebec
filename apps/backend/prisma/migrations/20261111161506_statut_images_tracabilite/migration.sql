-- CreateEnum
CREATE TYPE "ImageStatut" AS ENUM ('NON_EVALUEE', 'A_VERIFIER', 'AUTO', 'VERIFIEE', 'REJETEE');

-- AlterTable
ALTER TABLE "place_images" ADD COLUMN     "auteur" TEXT,
ADD COLUMN     "licence" TEXT,
ADD COLUMN     "statut" "ImageStatut" NOT NULL DEFAULT 'NON_EVALUEE';

-- AlterTable
ALTER TABLE "places" ADD COLUMN     "imageDerniereTentative" TIMESTAMP(3),
ADD COLUMN     "imageNombreTentatives" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "wikidataId" TEXT;

-- CreateIndex
CREATE INDEX "place_images_placeId_statut_idx" ON "place_images"("placeId", "statut");

-- CreateIndex
CREATE INDEX "places_wikidataId_idx" ON "places"("wikidataId");
