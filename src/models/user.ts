import { Schema, model, Document } from 'mongoose';

interface IUser extends Document {
    email: string;
    password: string;
    sessionId: string;
    isActive: boolean;
    createdAt: Date;
    updatedAt: Date;
}

const userSchema = new Schema<IUser>({
    email: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    sessionId: { type: String, default: null },
    isActive: { type: Boolean, default: true },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now }
});

userSchema.pre<IUser>('save', function(next) {
    this.updatedAt = new Date();
    next();
});

const User = model<IUser>('User', userSchema);

export default User;