import pg from 'pg';
const { Pool } = pg;

const connection = process.env.DB_USER
  ? {
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT || 5432),
      database: process.env.DB_NAME || 'psw_connect',
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
    }
  : { connectionString: process.env.DATABASE_URL };

export const pool = new Pool({
  ...connection,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false,
});

pool.on('error', (error) => console.error('Unexpected PostgreSQL error', error));
