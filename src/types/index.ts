export interface User {
    id: string;
    email: string;
    passwordHash: string;
    createdAt: Date;
    updatedAt: Date;
}

export interface Session {
    id: string;
    userId: string;
    startTime: Date;
    endTime: Date;
    status: 'pending' | 'active' | 'completed';
}

export interface Chat {
    id: string;
    sessionId: string;
    senderId: string;
    message: string;
    timestamp: Date;
}

export interface BotAvatar {
    id: string;
    name: string;
    responseSpeed: number; // in milliseconds
    tone: 'friendly' | 'formal' | 'casual';
}

export interface ExperimentConfig {
    startTime: Date;
    endTime: Date;
    reminderEmailTime: number; // in minutes before the session starts
}

export interface MatchResult {
    userId: string;
    matchedWith: string; // could be another user ID or 'chatbot'
}