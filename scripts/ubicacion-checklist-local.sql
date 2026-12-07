\set ON_ERROR_STOP on
SELECT :'HOST' IN ('127.0.0.1', 'localhost', '::1') AS destino_local \gset
\if :destino_local
\else
  \echo Conecta psql a la instancia local antes de ingresar coordenadas de prueba.
  \quit
\endif
\prompt 'Código del inmueble de prueba: ' codigo
\prompt 'Latitud de prueba: ' lat
\prompt 'Longitud de prueba: ' lon
BEGIN;
CREATE TEMP TABLE punto_local (
  id uuid PRIMARY KEY, lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lon double precision NOT NULL CHECK (lon BETWEEN -180 AND 180)
) ON COMMIT DROP;
INSERT INTO punto_local
VALUES ((SELECT id FROM public.properties WHERE code = :'codigo'), :'lat', :'lon');
UPDATE public.properties AS p SET latitude = t.lat, longitude = t.lon,
  checklist_location_radius_m = 100
FROM punto_local AS t WHERE p.id = t.id;
COMMIT;
