import { Schema, model, Document } from 'mongoose';

interface ISession extends Document {
    userId: string;
    startTime: Date;
    endTime: Date;
    status: 'pending' | 'active' | 'completed';
    chatId: string;
}

const sessionSchema = new Schema<ISession>({
    userId: { type: String, required: true },
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true },
    status: { type: String, enum: ['pending', 'active', 'completed'], default: 'pending' },
    chatId: { type: String, required: true }
});

const Session = model<ISession>('Session', sessionSchema);

export { Session, ISession };