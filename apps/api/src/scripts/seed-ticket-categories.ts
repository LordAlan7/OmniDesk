import { getPool } from '../shared/db/pool';

async function main(): Promise<void> {
  const pool = getPool();

  try {
    // Mismo catálogo que la migración 020. Requiere esa migración (columnas active,
    // requires_problem_area y sort_order).
    const categories = [
      'Problema en tienda',
      'Activado',
      'Armado',
      'Garantía',
      'Servicio',
      'Otro',
    ];

    await pool.query(
      `INSERT INTO ticket_categories (name, active, requires_problem_area, sort_order)
       SELECT name, TRUE, name = 'Otro', ord::int
       FROM unnest($1::text[]) WITH ORDINALITY AS c(name, ord)
       ON CONFLICT (name) DO UPDATE
         SET active = TRUE,
             requires_problem_area = EXCLUDED.requires_problem_area,
             sort_order = EXCLUDED.sort_order`,
      [categories],
    );

    const result = await pool.query<{
      id: number;
      name: string;
      active: boolean;
    }>(
      'SELECT id, name, active FROM ticket_categories ORDER BY active DESC, sort_order, id',
    );

    console.table(result.rows);
    console.log('Categorías registradas correctamente.');
  } finally {
    await pool.end();
  }
}

main().catch((cause: unknown) => {
  console.error(
    cause instanceof Error
      ? cause.message
      : 'Error al registrar categorías.',
  );
  process.exitCode = 1;
});
