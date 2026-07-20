import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { pool } from '../src/config/db.js';

try {
  const sql = await readFile(new URL('../database/seeds/001_reference_data.sql', import.meta.url), 'utf8');
  await pool.query(sql);
  const result = await pool.query(`SELECT (SELECT COUNT(*)::int FROM skills) skills, (SELECT COUNT(*)::int FROM languages) languages`);
  console.log(JSON.stringify(result.rows[0]));
} finally {
  await pool.end();
}
