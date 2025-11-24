import { Request, Response } from 'express';
import logger from '../utils/logger';
import { ChatService } from '../services/chatbotService';
import { supabaseAdmin } from '../config/supabase';

export class ChatController {
    private chatService: ChatService;

    constructor() {
        this.chatService = new ChatService();
    }

    public async startChat(req: Request, res: Response): Promise<void> {
        const { userId, sessionId } = req.body;
        try {
            const chatSession = await this.chatService.initializeChat(userId, sessionId);
            res.status(200).json({ success: true, chatSession });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            logger.error('[ChatController.startChat] failed', { body: req.body, message });
            res.status(500).json({ success: false, message });
        }
    }

    public async sendMessage(req: Request, res: Response): Promise<void> {
        const { sessionId, message, userId } = req.body;
        try {
            const response = await this.chatService.processMessage(sessionId, message, userId);
            res.status(200).json({ success: true, response });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            logger.error('[ChatController.sendMessage] failed', { body: req.body, message });
            res.status(500).json({ success: false, message });
        }
    }

    public async endChat(req: Request, res: Response): Promise<void> {
        const { sessionId } = req.body;
        try {
            await this.chatService.terminateChat(sessionId);
            res.status(200).json({ success: true, message: 'Chat ended successfully.' });
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            logger.error('[ChatController.endChat] failed', { body: req.body, message });
            res.status(500).json({ success: false, message });
        }
    }

    public async getChatHistory(req: Request, res: Response): Promise<void> {
        const { sessionId } = req.params as { sessionId: string };
        try {
            if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
            const { data, error } = await supabaseAdmin
                .from('chat_messages')
                .select('*')
                .eq('session_id', sessionId)
                .order('created_at', { ascending: true });
            if (error) throw error;
            res.status(200).json({ success: true, messages: data });
        } catch (error: any) {
            const message = error instanceof Error ? error.message : String(error);
            logger.error('[ChatController.getChatHistory] failed', { params: req.params, message });
            res.status(500).json({ success: false, message });
        }
    }
}
