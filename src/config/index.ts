import dotenv from 'dotenv';

dotenv.config();

const config = {
    PORT: process.env.PORT || 3000,
    DB_URL: process.env.DB_URL || 'postgres://user:password@localhost:5432/chat_experiment',
    EMAIL_SERVICE: {
        SERVICE: process.env.EMAIL_SERVICE || 'gmail',
        USER: process.env.EMAIL_USER || 'your-email@gmail.com',
        PASS: process.env.EMAIL_PASS || 'your-email-password',
    },
    CHATBOT_AVATARS: {
        DEFAULT: process.env.DEFAULT_AVATAR || 'default-avatar.png',
        AVATAR_LIST: process.env.AVATAR_LIST ? process.env.AVATAR_LIST.split(',') : [],
    },
    SESSION_TIMEOUT: parseInt(String(process.env.SESSION_TIMEOUT || '30')) || 30, // in minutes
};

export default config;
