-- A component is a real equipment record with its own type, schedule and responses.
-- The composite FK accepts only roots in the same property, preventing cycles
-- and cross-property links, including during concurrent reparenting.
ALTER TABLE public.equipos
  ADD COLUMN checklist_parent_id uuid,
  ADD COLUMN checklist_root_id uuid GENERATED ALWAYS AS (
    CASE WHEN checklist_parent_id IS NULL THEN id END
  ) STORED,
  ADD CONSTRAINT equipos_checklist_parent_property CHECK (
    checklist_parent_id IS NULL OR id_property IS NOT NULL
  ),
  ADD CONSTRAINT equipos_checklist_root_property UNIQUE (checklist_root_id, id_property),
  ADD CONSTRAINT equipos_checklist_parent_fk FOREIGN KEY (checklist_parent_id, id_property)
    REFERENCES public.equipos (checklist_root_id, id_property);

CREATE INDEX equipos_checklist_parent_idx ON public.equipos (checklist_parent_id)
  WHERE checklist_parent_id IS NOT NULL;
