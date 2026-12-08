-- Categorías de ticket v2 (catálogo confirmado con el negocio el 2026-12-07).
--
-- Las categorías anteriores (Acceso, Hardware, Software, Red) eran de soporte de TI y no aplican a
-- un taller de motocicletas. No se borran: hay tickets que las referencian. Se marcan como inactivas
-- para que ya no aparezcan al crear o reclasificar, pero los tickets viejos conservan su nombre.
--
-- "Otro" exige el sistema afectado de la moto (tickets.problem_area). Si es "Otro" también, se pide
-- una descripción corta (tickets.problem_area_detail). La regla "categoría Otro => problem_area
-- obligatorio" cruza dos tablas y la aplica el servicio; aquí solo se garantiza que los valores sean válidos.
BEGIN;

ALTER TABLE ticket_categories
  ADD COLUMN IF NOT EXISTS active                BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS requires_problem_area BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS sort_order            INTEGER NOT NULL DEFAULT 100;

-- El script seed-ticket-categories.ts pudo haber creado "Ensamblado" y "Problema de tienda".
-- Se renombran (si el nombre nuevo no existe) para que sus tickets queden en la categoría nueva.
UPDATE ticket_categories SET name = 'Armado'
 WHERE name = 'Ensamblado'
   AND NOT EXISTS (SELECT 1 FROM ticket_categories WHERE name = 'Armado');

UPDATE ticket_categories SET name = 'Problema en tienda'
 WHERE name = 'Problema de tienda'
   AND NOT EXISTS (SELECT 1 FROM ticket_categories WHERE name = 'Problema en tienda');

-- Todo lo que no sea del catálogo nuevo queda inactivo.
UPDATE ticket_categories SET active = FALSE, requires_problem_area = FALSE;

INSERT INTO ticket_categories (name, active, requires_problem_area, sort_order)
VALUES
  ('Problema en tienda', TRUE, FALSE, 1),
  ('Activado',           TRUE, FALSE, 2),
  ('Armado',             TRUE, FALSE, 3),
  ('Garantía',           TRUE, FALSE, 4),
  ('Servicio',           TRUE, FALSE, 5),
  ('Otro',               TRUE, TRUE,  6)
ON CONFLICT (name) DO UPDATE
  SET active                = TRUE,
      requires_problem_area = EXCLUDED.requires_problem_area,
      sort_order            = EXCLUDED.sort_order;

ALTER TABLE tickets
  ADD COLUMN IF NOT EXISTS problem_area        TEXT,
  ADD COLUMN IF NOT EXISTS problem_area_detail TEXT;

-- Debe coincidir con PROBLEM_AREAS en src/modules/tickets/tickets.types.ts.
ALTER TABLE tickets
  ADD CONSTRAINT tickets_problem_area_valid
  CHECK (problem_area IS NULL OR problem_area IN (
    'Motor',
    'Sistema eléctrico',
    'Frenos',
    'Suspensión y dirección',
    'Transmisión',
    'Combustible y escape',
    'Llantas y rines',
    'Carrocería y accesorios',
    'Otro'
  ));

-- El detalle solo existe cuando el sistema es "Otro", y en ese caso es obligatorio.
ALTER TABLE tickets
  ADD CONSTRAINT tickets_problem_area_detail_valid
  CHECK (
    (problem_area = 'Otro' AND problem_area_detail IS NOT NULL
       AND char_length(problem_area_detail) BETWEEN 1 AND 200)
    OR (problem_area IS DISTINCT FROM 'Otro' AND problem_area_detail IS NULL)
  );

CREATE INDEX IF NOT EXISTS idx_tickets_problem_area
  ON tickets (problem_area) WHERE problem_area IS NOT NULL;

COMMIT;
