// Crea la primera cuenta en una base nueva (por defecto, el administrador). Solo inserta si el correo no existe.
// La configuración llega por config/env.ts (bootstrapAccount y databaseUrl), como el resto del backend.
//
// Uso (PowerShell, desde apps\api), con las variables solo en esa ventana:
//   $env:DATABASE_URL = '<cadena de conexión>'
//   $env:ADMIN_EMAIL = 'tu@correo.com'; $env:ADMIN_NAME = 'Tu Nombre'; $env:ADMIN_PASSWORD = '<contraseña larga>'
//   $env:ADMIN_ROLE = 'Technician'   # opcional; por defecto Administrator
//   npm run create-admin
// Con NODE_ENV=production, env.ts exige además JWT_SECRET. No imprime la contraseña.
import bcrypt from 'bcryptjs';
import { Pool } from 'pg';
import { env } from '../config/env';

async function main(): Promise<void> {
  const { email, name, password, role } = env.bootstrapAccount;

  if (!env.databaseUrl || !email || !name || !password) {
    throw new Error('Faltan variables: DATABASE_URL, ADMIN_EMAIL, ADMIN_NAME y ADMIN_PASSWORD.');
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('ADMIN_EMAIL no parece un correo válido.');
  if (password.length < 12) throw new Error('ADMIN_PASSWORD debe tener al menos 12 caracteres.');

  const pool = new Pool({ connectionString: env.databaseUrl, max: 1 });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const existing = await client.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rowCount) {
      console.log(`Ya existe ${email}. No se cambió nada.`);
      await client.query('ROLLBACK');
      return;
    }

    const roleRow = await client.query<{ id: number }>('SELECT id FROM roles WHERE name = $1', [role]);
    const roleId = roleRow.rows[0]?.id;
    if (!roleId) throw new Error(`No existe el rol ${role}: ¿se aplicaron las migraciones?`);

    const hash = await bcrypt.hash(password, 12);
    const inserted = await client.query<{ id: number }>(
      'INSERT INTO users (name, email, password_hash, active) VALUES ($1, $2, $3, true) RETURNING id',
      [name, email, hash],
    );
    await client.query('INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)', [inserted.rows[0]!.id, roleId]);

    await client.query('COMMIT');
    console.log(`Cuenta creada (${role}): ${email}`);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'No se pudo crear la cuenta.');
  process.exitCode = 1;
});
