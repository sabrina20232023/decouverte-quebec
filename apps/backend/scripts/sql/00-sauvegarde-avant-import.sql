BEGIN ISOLATION LEVEL REPEATABLE READ;
CREATE SCHEMA IF NOT EXISTS sauvegardes;
REVOKE ALL ON SCHEMA sauvegardes FROM PUBLIC, anon, authenticated;
DO $$
DECLARE
 t text;
 tables text[] := ARRAY['places','place_images','place_links','place_activities','favorites','recently_viewed','user_preferences','user_preferred_provinces','user_preferred_categories','user_preferred_activities','provinces','regions','categories','activities'];
 n bigint;
 m bigint;
 copie text;
BEGIN
 FOREACH t IN ARRAY tables LOOP
  copie := t || '_20261203';
  IF to_regclass(format('public.%I',t)) IS NULL THEN
   RAISE EXCEPTION 'Table absente : %',t;
  END IF;
  IF to_regclass(format('sauvegardes.%I',copie)) IS NOT NULL THEN
   RAISE EXCEPTION 'Sauvegarde existante : %',copie;
  END IF;
 END LOOP;
 FOREACH t IN ARRAY tables LOOP
  copie := t || '_20261203';
  EXECUTE format('CREATE TABLE sauvegardes.%I AS SELECT * FROM public.%I',copie,t);
  EXECUTE format('REVOKE ALL ON TABLE sauvegardes.%I FROM PUBLIC, anon, authenticated',copie);
  EXECUTE format('SELECT count(*) FROM public.%I',t) INTO n;
  EXECUTE format('SELECT count(*) FROM sauvegardes.%I',copie) INTO m;
  IF n <> m THEN RAISE EXCEPTION 'Comptes differents : %',t; END IF;
  RAISE NOTICE '% : % lignes, OK',t,n;
 END LOOP;
END $$;
COMMIT;
SELECT table_name FROM information_schema.tables
WHERE table_schema='sauvegardes' AND right(table_name,9)='_20261203'
ORDER BY table_name;
