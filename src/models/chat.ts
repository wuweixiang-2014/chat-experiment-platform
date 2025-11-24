import { Schema, model, Document } from 'mongoose';

interface IChat extends Document {
    sessionId: string;
    userId: string;
    message: string;
    timestamp: Date;
    isBot: boolean;
}

const chatSchema = new Schema<IChat>({
    sessionId: { type: String, required: true },
    userId: { type: String, required: true },
    message: { type: String, required: true },
    timestamp: { type: Date, default: Date.now },
    isBot: { type: Boolean, required: true }
});

const Chat = model<IChat>('Chat', chatSchema);

export default Chat;