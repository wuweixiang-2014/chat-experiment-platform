import { Request, Response, NextFunction } from 'express';
import UserService from '../services/userService';
import { supabaseAdmin } from '../config/supabase';
import * as EmailService from '../services/emailService';

export class AuthController {
    public async signup(req: Request, res: Response, next: NextFunction): Promise<void> {
        const { email, password } = req.body;
        try {
            const user = await UserService.createUser({ email, password });
            // You may prefer Supabase invite emails; keeping custom email hook here
            // await EmailService.sendActivationEmail(email, activationLink)
            res.status(201).json({ message: 'Signup successful! Please check your email to activate your account.' });
        } catch (error) {
            next(error);
        }
    }

    public async activateAccount(req: Request, res: Response, next: NextFunction): Promise<void> {
        const { token } = req.params;
        try {
            // If using Supabase confirmation, this endpoint may be a no-op or verifyOtp
            // await this.userService.activateUser(token);
            res.status(200).json({ message: 'Account activated successfully!' });
        } catch (error) {
            next(error);
        }
    }

    public async login(req: Request, res: Response, next: NextFunction): Promise<void> {
        const { email, password } = req.body;
        try {
            if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
            // Use the admin client to sign in, which bypasses RLS for the login itself
            const { data, error } = await supabaseAdmin.auth.signInWithPassword({ email, password });
            if (error) throw error;

            res.status(200).json({ message: 'Login successful!', ...data });
        } catch (error) {
            next(error);
        }
    }

    public async getMe(req: Request, res: Response, next: NextFunction): Promise<void> {
        // This endpoint assumes an auth middleware has run and attached the user to the request.
        // The user object from the middleware might just contain the ID.
        const authUser = req.user;

        if (!authUser || !authUser.id) {
            res.status(401).json({ message: 'Not authenticated' });
            return;
        }

        try {
            if (!supabaseAdmin) throw new Error('Supabase admin client not configured');
            // Fetch full user profile from the database
            const { data: profile, error } = await supabaseAdmin.from('profiles').select('*').eq('id', authUser.id).single();
            if (error) throw error;
            res.status(200).json(profile);
        } catch (error) {
            next(error);
        }
    }
}
