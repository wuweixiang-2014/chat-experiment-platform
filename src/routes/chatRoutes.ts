import { Router } from 'express';
import { ChatController } from '../controllers/chatController';

const router = Router();
const chatController = new ChatController();

router.post('/start', chatController.startChat.bind(chatController));
router.post('/send', chatController.sendMessage.bind(chatController));
router.get('/history/:sessionId', chatController.getChatHistory.bind(chatController));

export default router;
