import { Router } from 'express';
import { listJobs } from '../controllers/job.controller.js';
import { allowRoles, requireAuth } from '../middleware/auth.middleware.js';
const router = Router();
router.get('/', requireAuth, allowRoles('psw', 'nurse'), listJobs);
export default router;
