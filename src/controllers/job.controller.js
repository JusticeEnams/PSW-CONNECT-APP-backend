import { pool } from '../config/db.js';

export async function listJobs(req, res, next) {
  try {
    const { search = '', city = '', limit = 20, offset = 0 } = req.query;
    const result = await pool.query(
      `SELECT j.*, o.name AS organization_name,
        EXISTS(SELECT 1 FROM saved_jobs s WHERE s.job_id=j.id AND s.user_id=$5) AS saved,
        EXISTS(SELECT 1 FROM job_applications a WHERE a.job_id=j.id AND a.applicant_id=$5) AS applied
       FROM jobs j JOIN organizations o ON o.id = j.organization_id
       WHERE j.status = 'published'
         AND ($1 = '' OR j.title ILIKE '%' || $1 || '%' OR j.description ILIKE '%' || $1 || '%')
         AND ($2 = '' OR j.city ILIKE '%' || $2 || '%')
       ORDER BY j.published_at DESC NULLS LAST
       LIMIT $3 OFFSET $4`,
      [search, city, Math.min(Number(limit)||20, 100), Math.max(Number(offset)||0, 0), req.user.sub],
    );
    res.json({ jobs: result.rows });
  } catch (error) { next(error); }
}
