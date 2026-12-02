// Adopta una base YA migrada a mano (p. ej. Supabase con db/migrar-produccion.ps1) para que `npm run migrate`
// pueda gestionarla: registra como aplicadas las migraciones hasta un número dado, sin ejecutarlas.
// Después, `npm run migrate` aplica solo las posteriores.
//
// Uso (PowerShell, desde apps\api), con DATABASE_URL de la base a adoptar:
//   npm run migrate:baseline -- --hasta 018              # solo muestra lo que haría (no escribe)
//   npm run migrate:baseline -- --hasta 018 --aplicar    # registra
//   npm run migrate                                      # aplica 019 en adelante
//
// IMPORTANTE: la suma de verificación se calcula sobre el archivo tal cual está en disco, igual que migrate.ts.
// Con git autocrlf, Windows (CRLF) y Linux (LF) dan sumas distintas: ejecuta este script y los `npm run migrate`
// posteriores desde la MISMA máquina.
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { env } from '../config/env';

const LOCK_ID = 734920261; // el mismo que migrate.ts: no pueden correr a la vez
const EXCLUDED_FILES = new Set(['005_ticket_business_info.sql']); // migrate.ts nunca la ejecuta

function parseArgs(argv: string[]): { until: number; apply: boolean } {
  const index = argv.indexOf('--hasta');
  const until = index === -1 ? NaN : Number(argv[index + 1]);
  if (!Number.isInteger(until) || until < 1) {
    throw new Error('Indica hasta qué número de migración ya está aplicada, p. ej.: --hasta 018');
  }
  return { until, apply: argv.includes('--aplicar') };
}

const numberOf = (file: string): number => Number(file.match(/^(\d+)/)?.[1] ?? 0);

async function main(): Promise<void> {
  const { until, apply } = parseArgs(process.argv.slice(2));
  if (!env.databaseUrl) throw new Error('Falta DATABASE_URL.');

  const migrationsDir = resolve(__dirname, '../../db/migrations');
  const files = (await readdir(migrationsDir))
    .filter((file) => file.endsWith('.sql') && !EXCLUDED_FILES.has(file))
    .sort((a, b) => numberOf(a) - numberOf(b) || a.localeCompare(b));
  const toMark = files.filter((file) => numberOf(file) <= until);
  const pending = files.filter((file) => numberOf(file) > until);

  const pool = new Pool({ connectionString: env.databaseUrl, max: 1 });
  const client = await pool.connect();
  let locked = false;
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_ID]);
    locked = true;

    // Comprobaciones de seguridad: la base debe estar migrada y aún no adoptada.
    const users = await client.query(`SELECT to_regclass('public.users') IS NOT NULL AS ok`);
    if (!users.rows[0].ok) throw new Error('La base no tiene la tabla users: no parece migrada. Usa `npm run migrate` directamente.');

    const table = await client.query(`SELECT to_regclass('public.omnidesk_schema_migrations') IS NOT NULL AS ok`);
    if (table.rows[0].ok) {
      const count = await client.query('SELECT count(*)::int AS n FROM public.omnidesk_schema_migrations');
      if (count.rows[0].n > 0) {
        throw new Error(`La base ya está adoptada (${count.rows[0].n} migraciones registradas). Usa \`npm run migrate\`.`);
      }
    }

    // 019 agrega tickets.vehicle_vin: si ya existe, no debe quedar como pendiente.
    if (until < 19) {
      const vin = await client.query(
        `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tickets' AND column_name = 'vehicle_vin'`,
      );
      if (vin.rowCount) throw new Error('tickets.vehicle_vin ya existe: la 019 parece aplicada. Revisa el valor de --hasta.');
    }

    console.log(`\nSe registrarán como aplicadas (${toMark.length}), SIN ejecutarlas:`);
    toMark.forEach((file) => console.log(`  ${file}`));
    console.log(`\nQuedarán pendientes para \`npm run migrate\` (${pending.length}):`);
    pending.forEach((file) => console.log(`  ${file}`));

    if (!apply) {
      console.log('\nModo de prueba: no se escribió nada. Repite con --aplicar para registrar.');
      return;
    }

    await client.query('BEGIN');
    await client.query(`
      CREATE TABLE IF NOT EXISTS public.omnidesk_schema_migrations (
        filename TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
    for (const file of toMark) {
      const checksum = createHash('sha256').update(await readFile(resolve(migrationsDir, file), 'utf8')).digest('hex');
      await client.query('INSERT INTO public.omnidesk_schema_migrations (filename, checksum) VALUES ($1, $2)', [file, checksum]);
    }
    await client.query('COMMIT');
    console.log(`\nRegistradas ${toMark.length}. Ahora ejecuta: npm run migrate`);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    if (locked) await client.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => undefined);
    client.release();
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error('\nERROR:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
