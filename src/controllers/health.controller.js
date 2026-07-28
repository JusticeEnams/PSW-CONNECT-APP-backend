import { pool } from '../config/db.js';

export function getHealth(req, res) {
  res.json({ status: 'ok', message: 'Healthy Support API is online' });
}

export async function getDatabaseHealth(req, res, next) {
  try {
    const result = await pool.query('SELECT NOW() AS database_time');
    res.json({ status: 'ok', message: 'PostgreSQL is connected', databaseTime: result.rows[0].database_time });
  } catch (error) { next(error); }
}
