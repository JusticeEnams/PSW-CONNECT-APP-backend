import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { pool } from '../config/db.js';
import { sendVerificationEmail } from '../services/email.service.js';

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  firstName: z.string().min(1).max(80),
  lastName: z.string().min(1).max(80),
  role: z.enum(['psw', 'nurse', 'employer']),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const emailSchema = z.object({ email: z.string().email() });
const tokenSchema = z.object({ token: z.string().min(32).max(256) });

function createVerificationToken() {
  const token = crypto.randomBytes(32).toString('hex');
  return { token, tokenHash: crypto.createHash('sha256').update(token).digest('hex') };
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    firstName: user.first_name,
    lastName: user.last_name,
    role: user.primary_role,
  };
}

export async function register(req, res, next) {
  const client = await pool.connect();
  try {
    const data = registerSchema.parse(req.body);
    const passwordHash = await bcrypt.hash(data.password, 12);
    const { token, tokenHash } = createVerificationToken();
    await client.query('BEGIN');
    const result = await client.query(
      `INSERT INTO users (email, password_hash, first_name, last_name, primary_role)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, email, first_name, last_name, primary_role, created_at`,
      [data.email.toLowerCase(), passwordHash, data.firstName, data.lastName, data.role],
    );
    const user = result.rows[0];
    await client.query(
      `INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '24 hours')`,
      [user.id, tokenHash],
    );
    await sendVerificationEmail({ email: user.email, firstName: user.first_name, token });
    await client.query('COMMIT');
    res.status(201).json({ message: 'Check your email to finish creating your account', user: publicUser(user) });
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') return res.status(409).json({ message: 'An account with this email already exists' });
    next(error);
  } finally { client.release(); }
}

export async function login(req, res, next) {
  try {
    const { email, password } = loginSchema.parse(req.body);
    const result = await pool.query('SELECT * FROM users WHERE email = $1 AND deleted_at IS NULL', [email.toLowerCase()]);
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) return res.status(401).json({ message: 'Invalid email or password' });
    if (!user.email_verified_at) return res.status(403).json({ code: 'EMAIL_NOT_VERIFIED', message: 'Verify your email before signing in' });
    if (user.status !== 'active') return res.status(403).json({ message: 'This account is not active' });
    await pool.query('UPDATE users SET last_login_at = NOW() WHERE id = $1', [user.id]);
    const accessToken = jwt.sign({ sub: user.id, role: user.primary_role }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '15m' });
    res.json({ accessToken, user: publicUser(user) });
  } catch (error) { next(error); }
}

export async function verifyEmail(req, res, next) {
  const client = await pool.connect();
  try {
    const { token } = tokenSchema.parse(req.body);
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT evt.id, evt.user_id
       FROM email_verification_tokens evt
       WHERE evt.token_hash = $1 AND evt.expires_at > NOW()
       FOR UPDATE`,
      [tokenHash],
    );
    if (!result.rows[0]) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'This verification link is invalid or has expired' });
    }
    await client.query(
      `UPDATE users SET email_verified_at = NOW(), status = 'active', updated_at = NOW()
       WHERE id = $1`,
      [result.rows[0].user_id],
    );
    await client.query('DELETE FROM email_verification_tokens WHERE id = $1', [result.rows[0].id]);
    await client.query('COMMIT');
    res.json({ message: 'Email verified successfully' });
  } catch (error) {
    await client.query('ROLLBACK');
    next(error);
  } finally { client.release(); }
}

export async function resendVerificationEmail(req, res, next) {
  try {
    const { email } = emailSchema.parse(req.body);
    const result = await pool.query(
      `SELECT u.id, u.email, u.first_name, u.email_verified_at, evt.created_at
       FROM users u LEFT JOIN email_verification_tokens evt ON evt.user_id = u.id
       WHERE u.email = $1 AND u.deleted_at IS NULL`,
      [email.toLowerCase()],
    );
    const user = result.rows[0];
    const genericResponse = { message: 'If that pending account exists, a verification email has been sent' };
    if (!user || user.email_verified_at) return res.json(genericResponse);
    if (user.created_at && Date.now() - new Date(user.created_at).getTime() < 60_000) return res.status(429).json({ message: 'Please wait before requesting another email' });

    const { token, tokenHash } = createVerificationToken();
    await pool.query(
      `INSERT INTO email_verification_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, NOW() + INTERVAL '24 hours')
       ON CONFLICT (user_id) DO UPDATE
       SET token_hash = EXCLUDED.token_hash, expires_at = EXCLUDED.expires_at, created_at = NOW()`,
      [user.id, tokenHash],
    );
    await sendVerificationEmail({ email: user.email, firstName: user.first_name, token });
    res.json(genericResponse);
  } catch (error) { next(error); }
}

export async function getCurrentUser(req, res, next) {
  try {
    const result = await pool.query(
      'SELECT id, email, first_name, last_name, primary_role FROM users WHERE id = $1 AND deleted_at IS NULL',
      [req.user.sub],
    );
    if (!result.rows[0]) return res.status(404).json({ message: 'User not found' });
    res.json({ user: publicUser(result.rows[0]) });
  } catch (error) { next(error); }
}
