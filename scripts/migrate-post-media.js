import 'dotenv/config';
import path from 'node:path';
import { readFile, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pool } from '../src/config/db.js';

const uploadsDirectory = fileURLToPath(new URL('../uploads/posts/', import.meta.url));
const mimeTypes = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };
let migrated = 0;

try {
  const posts = await pool.query(`SELECT id,media_url FROM posts WHERE media_url LIKE '/uploads/posts/%'`);
  for (const post of posts.rows) {
    const filename = path.basename(post.media_url);
    const filePath = path.join(uploadsDirectory, filename);
    const data = await readFile(filePath);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(`INSERT INTO post_media(post_id,data,mime_type,original_name,size_bytes,sort_order) VALUES($1,$2,$3,$4,$5,0) ON CONFLICT(post_id,sort_order) DO UPDATE SET data=EXCLUDED.data,mime_type=EXCLUDED.mime_type,original_name=EXCLUDED.original_name,size_bytes=EXCLUDED.size_bytes,updated_at=NOW()`, [post.id, data, mimeTypes[path.extname(filename).toLowerCase()] || 'application/octet-stream', filename, data.length]);
      await client.query(`UPDATE posts SET media_url=NULL WHERE id=$1`, [post.id]);
      await client.query('COMMIT');
      await unlink(filePath);
      migrated += 1;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  }
  console.log(JSON.stringify({ migrated }));
} finally { await pool.end(); }
