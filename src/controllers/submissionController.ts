import { Request, Response, NextFunction } from 'express';
import SubmissionService from '../services/submissionService';

export class SubmissionController {
  private service: SubmissionService;
  constructor() {
    this.service = new SubmissionService();
  }

  async propose(req: Request, res: Response, next: NextFunction) {
    try {
      const sessionId = req.params.id;
      const userId = req.user?.id; // Get userId from authenticated user
      const { content } = req.body || {};
      if (!userId) {
        return res.status(401).json({ message: 'User not authenticated' });
      }
      if (!content) return res.status(400).json({ message: 'content is required' });
      const result = await this.service.propose({ sessionId, userId, content });
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  }

  async confirm(req: Request, res: Response, next: NextFunction) {
    try {
      const sessionId = req.params.id;
      const submissionId = req.params.submissionId;
      const userId = req.user?.id; // Get userId from authenticated user

      if (!userId) {
        return res.status(401).json({ message: 'User not authenticated' });
      }
      const result = await this.service.confirm(submissionId, userId);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  async reject(req: Request, res: Response, next: NextFunction) {
    try {
      const submissionId = req.params.submissionId;
      const userId = req.user?.id; // Get userId from authenticated user
      const { reason } = req.body || {};

      if (!userId) {
        return res.status(401).json({ message: 'User not authenticated' });
      }
      const sub = await this.service.reject(submissionId, userId, reason);
      res.status(200).json(sub);
    } catch (error) {
      next(error);
    }
  }
}

export default SubmissionController;
