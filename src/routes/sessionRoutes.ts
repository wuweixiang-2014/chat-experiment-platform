import { Router } from 'express';
import { SessionController } from '../controllers/sessionController';
import { SubmissionController } from '../controllers/submissionController';
import { authMiddleware } from '../middlewares/authMiddleware';
import { adminMiddleware } from '../middlewares/adminMiddleware';

const router = Router();
const sessionController = new SessionController();
const submissionController = new SubmissionController();

// --- Admin-only Session Management ---
// These routes should be protected by both auth and admin middlewares.
router.post(
  '/sessions',
  authMiddleware, adminMiddleware,
  sessionController.createSession.bind(sessionController)
);
router.get(
  '/sessions',
  authMiddleware, adminMiddleware,
  sessionController.getAllSessions.bind(sessionController)
);
router.delete(
  '/sessions/:id',
  authMiddleware, adminMiddleware,
  sessionController.deleteSession.bind(sessionController)
);
router.get(
  '/prolific-studies',
  authMiddleware, adminMiddleware,
  sessionController.getProlificStudies.bind(sessionController)
);
router.post(
  '/prolific-studies/:id/publish',
  authMiddleware, adminMiddleware,
  sessionController.publishStudy.bind(sessionController)
);

// --- User-facing Session & Submission Routes ---
// These routes should be protected by auth middleware after enrollment.
router.post('/sessions/:id/prolific/enroll', sessionController.enrollProlific.bind(sessionController));
router.get('/sessions/:id/status', authMiddleware, sessionController.getSessionStatus.bind(sessionController));
router.post('/sessions/:id/submissions', authMiddleware, submissionController.propose.bind(submissionController));
router.post('/sessions/:id/submissions/:submissionId/confirm', authMiddleware, submissionController.confirm.bind(submissionController));
router.post('/sessions/:id/submissions/:submissionId/reject', authMiddleware, submissionController.reject.bind(submissionController));

export default router;
