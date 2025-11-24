import { Request, Response, NextFunction } from 'express';
import { SessionService } from '../services/sessionService';
import EnrollmentService from '../services/enrollmentService';

export class SessionController {
    private sessionService: SessionService;
    private enrollmentService: EnrollmentService;

    constructor() {
        this.sessionService = new SessionService();
        this.enrollmentService = new EnrollmentService();
    }

    public async createSession(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            // The body is now expected to match the `CreateStudyInput` type from `sessionService`
            const sessionData = req.body;
            const session = await this.sessionService.createSession(sessionData);
            res.status(201).json(session);
        } catch (error) {
            next(error);
        }
    }

    public async deleteSession(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const sessionId = req.params.id;
            await this.sessionService.deleteSession(sessionId);
            res.status(204).send();
        } catch (error) {
            next(error);
        }
    }

    public async getProlificStudies(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const result = await this.sessionService.getProlificStudies();
            res.status(200).json(result);
        } catch (error) {
            next(error);
        }
    }

    public async publishStudy(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const draftId = req.params.id;
            if (!draftId) {
                res.status(400).json({ message: 'Prolific draft ID is required' });
                return;
            }

            const session = await this.sessionService.publishStudy(draftId);
            res.status(200).json(session);
        } catch (error) {
            next(error);
        }
    }

    public async startSession(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const sessionId = req.params.id;
            const session = await this.sessionService.startSession(sessionId);
            res.status(200).json(session);
        } catch (error) {
            next(error);
        }
    }

    public async endSession(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const sessionId = req.params.id;
            await this.sessionService.endSession(sessionId);
            res.status(204).send();
        } catch (error) {
            next(error);
        }
    }

    public async getSession(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const sessionId = req.params.id;
            const session = await this.sessionService.getSession(sessionId);
            res.status(200).json(session);
        } catch (error) {
            next(error);
        }
    }

    public async getAllSessions(_req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const sessions = await this.sessionService.getAllSessions();
            res.status(200).json(sessions);
        } catch (error) {
            next(error);
        }
    }

    public async debug(_req: Request, res: Response): Promise<void> {
        const hasUrl = !!process.env.SUPABASE_URL;
        const hasAnon = !!process.env.SUPABASE_ANON_KEY;
        const hasService = !!process.env.SUPABASE_SERVICE_ROLE_KEY;
        res.status(200).json({
            time: new Date().toISOString(),
            env: { hasUrl, hasAnon, hasService }
        });
    }

    public async getSessionStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const sessionId = req.params.id;
            const userId = (req as any).user?.id; // Assumes auth middleware attaches user

            if (!userId) {
                res.status(401).json({ message: 'User not authenticated' });
                return;
            }

            const status = await this.sessionService.getSessionStatusForUser(sessionId, userId);
            res.status(200).json(status);
        } catch (error: any) {
            next(error);
        }
    }

    public async getOpenSessions(_req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const sessions = await this.sessionService.getOpenSessionsWithRemaining();
            res.status(200).json(sessions);
        } catch (error) {
            next(error);
        }
    }

    public async enroll(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const sessionId = req.params.id;
            const { email, display_name } = req.body || {};
            if (!email) return void res.status(400).json({ message: 'email is required' });
            const enrollment = await this.enrollmentService.enroll(sessionId, String(email), String(display_name || ''));
            res.status(201).json({ message: 'Enrollment created (pending verification)', enrollment });
        } catch (error: any) {
            next(error);
        }
    }

    public async enrollProlific(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const normalizeString = (value: any): string | undefined => {
                if (typeof value === 'string') {
                  const trimmed = value.trim();
                  return trimmed.length ? trimmed : undefined;
                }
                return undefined;
            };

            const sessionId = req.params.id;
            const body = req.body || {};
            const prolificPid = normalizeString(body.prolific_pid ?? body.PROLIFIC_PID);
            const submissionId = normalizeString(body.prolific_submission_id ?? body.prolific_session_id ?? body.SUBMISSION_ID ?? body.SESSION_ID);
            const studyId = normalizeString(body.prolific_study_id ?? body.STUDY_ID);
            const displayName = normalizeString(body.display_name ?? body.participant_name);

            if (!prolificPid) {
                res.status(400).json({ message: 'prolific_pid is required' });
                return;
            }

            const result = await this.enrollmentService.enrollViaProlific(sessionId, {
                prolific_pid: prolificPid,
                prolific_submission_id: submissionId,
                prolific_study_id: studyId,
                display_name: displayName,
            });

            // The result now contains both enrollment and session (JWT)
            res.status(201).json(result);
        } catch (error: any) {
            next(error);
        }
    }
}
