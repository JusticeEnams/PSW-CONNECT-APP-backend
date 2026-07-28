import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { pool } from '../src/config/db.js';

try {
  const migrationUrl = new URL('../database/migrations/006_add_nurse_role.sql', import.meta.url);
  const sql = await readFile(migrationUrl, 'utf8');
  await pool.query(sql);
  console.log(JSON.stringify({ migration: '006_add_nurse_role', status: 'applied' }));
} finally {
  await pool.end();
}
