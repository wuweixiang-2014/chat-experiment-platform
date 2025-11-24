import nodemailer from 'nodemailer';

const transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port: Number(process.env.EMAIL_PORT),
    secure: process.env.EMAIL_SECURE === 'true',
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
    },
});

export const sendActivationEmail = async (to: string, activationLink: string) => {
    const mailOptions = {
        from: process.env.EMAIL_FROM,
        to,
        subject: 'Activate your account',
        text: `Please activate your account by clicking the following link: ${activationLink}`,
        html: `<p>Please activate your account by clicking the following link: <a href="${activationLink}">Activate</a></p>`,
    };

    await transporter.sendMail(mailOptions);
};

export const sendReminderEmail = async (to: string, sessionDetails: string) => {
    const mailOptions = {
        from: process.env.EMAIL_FROM,
        to,
        subject: 'Reminder for your upcoming session',
        text: `This is a reminder for your upcoming session: ${sessionDetails}`,
        html: `<p>This is a reminder for your upcoming session: ${sessionDetails}</p>`,
    };

    await transporter.sendMail(mailOptions);
};