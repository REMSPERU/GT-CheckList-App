-- A positive radius enables foreground location at checklist opening.
ALTER TABLE public.properties
  ADD COLUMN checklist_location_radius_m integer
  CHECK (checklist_location_radius_m > 0);

UPDATE public.properties
SET checklist_location_radius_m = 100
WHERE code = 'LEU';
