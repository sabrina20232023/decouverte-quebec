-- =============================================================================
-- 04 — AJOUT DES 4 CATÉGORIES MANQUANTES : zoo, aquarium, phare, plage
-- À exécuter dans le SQL Editor de Supabase (après la sauvegarde 00).
--  - Ajoute uniquement les catégories dont le slug n'existe pas encore.
--  - Ne modifie aucune catégorie ni aucun lieu existant.
--  - Peut être relancé sans danger (rien n'est ajouté deux fois).
--  - Une seule transaction : en cas de problème, rien n'est créé.
--  - Arrêt avec un message clair si la table contient une autre colonne
--    obligatoire sans valeur par défaut (dans ce cas, envoyez-moi le message).
-- =============================================================================

BEGIN;

DO $$
DECLARE
  nouvelles text[][] := ARRAY[
    ['zoo',      'Zoo',      'Zoos et parcs animaliers'],
    ['aquarium', 'Aquarium', 'Aquariums et centres de découverte marine'],
    ['phare',    'Phare',    'Phares et sites de navigation historiques'],
    ['plage',    'Plage',    'Plages et accès aux plans d''eau']
  ];
  i int;
  bloquantes text;
  colonnes text := '"nom", "slug", "description"';
  valeurs_dates text := '';
BEGIN
  SELECT string_agg(column_name, ', ') INTO bloquantes
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'categories'
    AND is_nullable = 'NO' AND column_default IS NULL
    AND is_identity = 'NO'
    AND column_name NOT IN ('nom', 'slug', 'description', 'createdAt', 'updatedAt');

  IF bloquantes IS NOT NULL THEN
    RAISE EXCEPTION 'Colonnes obligatoires non prévues dans categories : % (rien n''a été créé)', bloquantes;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'categories' AND column_name = 'createdAt') THEN
    colonnes := colonnes || ', "createdAt"';
    valeurs_dates := valeurs_dates || ', now()';
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'categories' AND column_name = 'updatedAt') THEN
    colonnes := colonnes || ', "updatedAt"';
    valeurs_dates := valeurs_dates || ', now()';
  END IF;

  FOR i IN 1 .. array_length(nouvelles, 1) LOOP
    IF NOT EXISTS (SELECT 1 FROM categories WHERE slug = nouvelles[i][1]) THEN
      EXECUTE format(
        'INSERT INTO categories (%s) VALUES (%L, %L, %L%s)',
        colonnes, nouvelles[i][2], nouvelles[i][1], nouvelles[i][3], valeurs_dates
      );
    END IF;
  END LOOP;
END $$;

COMMIT;

-- Résultat attendu : 10 catégories, dont zoo, aquarium, phare et plage.
SELECT id, nom, slug FROM categories ORDER BY id;

-- Si l'insertion échoue avec « duplicate key value violates unique constraint
-- categories_pkey », la séquence des identifiants est en retard. Corrigez-la puis relancez :
-- SELECT setval(pg_get_serial_sequence('categories', 'id'), (SELECT max(id) FROM categories));