import { Request, Response, NextFunction } from 'express';
import SubmissionService from '../services/submissionService';

export class AdminSubmissionController {
  private service: SubmissionService;
  constructor() {
    this.service = new SubmissionService();
  }

  async listPending(_req: Request, res: Response, next: NextFunction) {
    try {
      const pendingSubmissions = await this.service.listPending();
      res.status(200).json(pendingSubmissions);
    } catch (error) {
      next(error);
    }
  }

  async approve(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id;
      const approver = req.user?.id;
      const result = await this.service.adminApprove(id, approver);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  async reject(req: Request, res: Response, next: NextFunction) {
    try {
      const id = req.params.id;
      const reason = (req.body?.reason || 'Rejected by admin') as string;
      const approver = req.user?.id;
      const result = await this.service.adminReject(id, reason, approver);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  async bulkApprove(req: Request, res: Response, next: NextFunction) {
    try {
      const { submissionIds } = req.body;
      if (!Array.isArray(submissionIds) || submissionIds.length === 0) {
        res.status(400).json({ message: 'submissionIds must be a non-empty array' });
        return;
      }

      const approver = req.user?.id;
      const results = await this.service.adminBulkApprove(submissionIds, approver);

      const hasFailures = results.some(r => r.status === 'rejected');
      res.status(hasFailures ? 207 : 200).json({
        message: hasFailures ? 'Bulk approval completed with some failures.' : 'Bulk approval successful.',
        results,
      });
    } catch (error) {
      next(error);
    }
  }

  async wipeTestingData(_req: Request, res: Response, next: NextFunction) {
    try {
      // Logic for wiping data can be moved to a service
      await this.service.wipeTestingData();
      res.status(200).json({ message: 'Testing data wiped' });
    } catch (error) {
      next(error);
    }
  }
}

export default AdminSubmissionController;
