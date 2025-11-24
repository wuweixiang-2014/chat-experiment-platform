import { Router } from 'express';
import { AuthController } from '../controllers/authController';
import { authMiddleware } from '../middlewares/authMiddleware';

const router = Router();
const authController = new AuthController();

// Public routes - no auth middleware needed
router.post('/auth/signup', authController.signup);
router.post('/auth/login', authController.login.bind(authController));
router.get('/auth/verify-email/:token', authController.activateAccount);

// Protected route - requires a valid token
router.get('/auth/me', authMiddleware, authController.getMe.bind(authController));

export default router;
