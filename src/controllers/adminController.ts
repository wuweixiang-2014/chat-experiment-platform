import { Request, Response, NextFunction } from 'express';
import UserService from '../services/userService';
import SimulationService from '../services/simulationService';
import { supabaseAdmin } from '../config/supabase';

const simulationService = new SimulationService(); // This will be a new instance
class AdminController {
  async createUser(req: Request, res: Response, next: NextFunction) {
    try {
      const userData = req.body;
      const newUser = await UserService.createUser(userData);
      res.status(201).json(newUser);
    } catch (error) {
      next(error);
    }
  }

  async deleteUser(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = req.params.id;
      await UserService.deleteUser(userId);
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }

  async getChatLogs(req: Request, res: Response, next: NextFunction) {
    try {
      const { sessionId, userId, isBot } = req.query as any;
      const chatLogs = await UserService.getChatLogs(sessionId, userId, isBot);
      res.status(200).json(chatLogs);
    } catch (error) {
      next(error);
    }
  }

  async createTestStudy(req: Request, res: Response, next: NextFunction) {
    try {
      const { title, participantCount, aiPercentage, rewardCents } = req.body;
      if (!participantCount || participantCount < 1) {
        return res.status(400).json({ message: 'participantCount (>= 1) is required' });
      }

      const result = await simulationService.createTestStudyWithParticipants({
        title,
        participantCount: Number(participantCount),
        aiPercentage: Number(aiPercentage || 0),
        rewardCents: Number(rewardCents || 100),
      });
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  }

  // List users (Auth)
  async listUsers(_req: Request, res: Response, next: NextFunction) {
    try {
      const users = await UserService.getAllUsers();
      res.status(200).json(users);
    } catch (error) {
      next(error);
    }
  }
}

export default new AdminController();
