import { Router } from 'express';
import AdminController from '../controllers/adminController';
import { AdminSubmissionController } from '../controllers/adminSubmissionController';
import { authMiddleware } from '../middlewares/authMiddleware';
import { adminMiddleware } from '../middlewares/adminMiddleware';

const router = Router();
const adminSubmissionController = new AdminSubmissionController();

// It's highly recommended to protect all admin routes with authentication and role checks.
router.use(authMiddleware);
router.use(adminMiddleware);

// --- Submission Management ---
router.get('/submissions/pending', adminSubmissionController.listPending.bind(adminSubmissionController));
router.post('/submissions/bulk-approve', adminSubmissionController.bulkApprove.bind(adminSubmissionController));
router.post('/submissions/:id/approve', adminSubmissionController.approve.bind(adminSubmissionController));
router.post('/submissions/:id/reject', adminSubmissionController.reject.bind(adminSubmissionController));

// --- Testing & Simulation ---
router.post(
  '/simulations/create-test-study',
  AdminController.createTestStudy.bind(AdminController)
);
router.post(
  '/submissions/wipe-testing-data',
  adminSubmissionController.wipeTestingData.bind(adminSubmissionController)
);

export default router;