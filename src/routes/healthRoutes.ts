import { Router } from 'express';
import HealthController from '../controllers/healthController';

const router = Router();

router.get('/db', HealthController.db.bind(HealthController));

export default router;

