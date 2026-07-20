import { Router } from 'express';
import { listJobs } from '../controllers/job.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
const router = Router();
router.get('/', requireAuth, listJobs);
export default router;
