import { Test, type TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import {
    BadRequestException,
    HttpException,
    HttpStatus,
    UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { vi } from 'vitest';
import { AuthService } from './auth.service.js';
import { User } from '../schemas/user.schema.js';
import { MailService } from '../../mail/mail.service.js';

describe('AuthService', () => {
    let service: AuthService;
    let userModel: {
        findOne: ReturnType<typeof vi.fn>;
        create: ReturnType<typeof vi.fn>;
        findById: ReturnType<typeof vi.fn>;
    };
    let jwtService: { signAsync: ReturnType<typeof vi.fn> };
    let mailService: {
        sendOtpEmail: ReturnType<typeof vi.fn>;
        sendPasswordResetOtpEmail: ReturnType<typeof vi.fn>;
    };
    let configService: { get: ReturnType<typeof vi.fn> };

    beforeEach(async () => {
        userModel = {
            findOne: vi.fn(),
            create: vi.fn(),
            findById: vi.fn(),
        };
        jwtService = {
            signAsync: vi.fn().mockResolvedValue('mock-jwt-token'),
        };
        mailService = {
            sendOtpEmail: vi.fn().mockResolvedValue(undefined),
            sendPasswordResetOtpEmail: vi.fn().mockResolvedValue(undefined),
        };
        configService = {
            get: vi.fn().mockReturnValue('test-google-client-id'),
        };

        const module: TestingModule = await Test.createTestingModule({
            providers: [
                AuthService,
                { provide: getModelToken(User.name), useValue: userModel },
                { provide: JwtService, useValue: jwtService },
                { provide: MailService, useValue: mailService },
                { provide: ConfigService, useValue: configService },
            ],
        }).compile();

        service = module.get<AuthService>(AuthService);
    });

    describe('signup', () => {
        it('creates an unverified user and sends OTP email', async () => {
            userModel.findOne.mockResolvedValue(null);
            userModel.create.mockResolvedValue({});

            const result = await service.signup({
                name: 'Ahmed',
                email: 'Ahmed@Example.com',
                password: 'Password1!',
                confirmPassword: 'Password1!',
            });

            expect(userModel.create).toHaveBeenCalledTimes(1);
            const createdUser = userModel.create.mock.calls[0][0];
            expect(createdUser.email).toBe('ahmed@example.com');
            expect(createdUser.isVerified).toBe(false);
            expect(createdUser.otpResendCount).toBe(0);
            expect(mailService.sendOtpEmail).toHaveBeenCalledWith(
                'ahmed@example.com',
                expect.stringMatching(/^\d{4}$/),
            );
            expect(result.message).toContain('verification code');
        });

        it('throws if passwords do not match', async () => {
            userModel.findOne.mockResolvedValue(null);

            await expect(
                service.signup({
                    name: 'Ahmed',
                    email: 'ahmed@example.com',
                    password: 'Password1!',
                    confirmPassword: 'Different1!',
                }),
            ).rejects.toThrow(BadRequestException);
        });
    });

    describe('verifyOtp', () => {
        it('verifies user when OTP is valid and clears OTP fields', async () => {
            const hashedOtp = await bcrypt.hash('1234', 10);
            const mockUser = {
                email: 'ahmed@example.com',
                isVerified: false,
                otp: hashedOtp,
                otpExpiresAt: new Date(Date.now() + 5 * 60 * 1000),
                otpResendCount: 2,
                otpResendBlockedUntil: undefined,
                save: vi.fn().mockResolvedValue(undefined),
            };
            userModel.findOne.mockResolvedValue(mockUser);

            const res = await service.verifyOtp({
                email: 'ahmed@example.com',
                otp: '1234',
            });

            expect(mockUser.isVerified).toBe(true);
            expect(mockUser.otp).toBeUndefined();
            expect(mockUser.otpExpiresAt).toBeUndefined();
            expect(mockUser.otpResendCount).toBe(0);
            expect(mockUser.save).toHaveBeenCalled();
            expect(res.message).toContain('verified');
        });
    });

    describe('resendOtp', () => {
        it('allows 5 resends, blocks for 1 hour after the 5th, and reopens after 1 hour', async () => {
            const mockUser: {
                email: string;
                isVerified: boolean;
                otp?: string;
                otpExpiresAt?: Date;
                otpResendCount: number;
                otpResendBlockedUntil?: Date;
                save: ReturnType<typeof vi.fn>;
            } = {
                email: 'ahmed@example.com',
                isVerified: false,
                otpResendCount: 0,
                otpResendBlockedUntil: undefined,
                save: vi.fn().mockResolvedValue(undefined),
            };
            userModel.findOne.mockResolvedValue(mockUser);

            // 5 allowed attempts
            for (let i = 1; i <= 5; i++) {
                const res = await service.resendOtp({ email: 'ahmed@example.com' });
                expect(res.remainingAttempts).toBe(5 - i);
            }
            expect(mockUser.otpResendCount).toBe(5);
            expect(mockUser.otpResendBlockedUntil).toBeInstanceOf(Date);

            // 6th attempt within 1 hour should be blocked with 429
            try {
                await service.resendOtp({ email: 'ahmed@example.com' });
                expect.unreachable('Expected 429 Too Many Requests');
            } catch (err) {
                expect(err).toBeInstanceOf(HttpException);
                expect((err as HttpException).getStatus()).toBe(
                    HttpStatus.TOO_MANY_REQUESTS,
                );
            }

            // Simulate 1 hour passing
            mockUser.otpResendBlockedUntil = new Date(Date.now() - 1000);

            // Should reopen and reset counter
            const reopened = await service.resendOtp({
                email: 'ahmed@example.com',
            });
            expect(reopened.remainingAttempts).toBe(4);
            expect(mockUser.otpResendCount).toBe(1);
            expect(mockUser.otpResendBlockedUntil).toBeUndefined();
        });
    });

    describe('login', () => {
        it('blocks unverified users from logging in', async () => {
            const hashedPassword = await bcrypt.hash('Password1!', 10);
            userModel.findOne.mockResolvedValue({
                _id: '507f1f77bcf86cd799439011',
                name: 'Ahmed',
                email: 'ahmed@example.com',
                password: hashedPassword,
                isVerified: false,
            });

            await expect(
                service.login({
                    email: 'ahmed@example.com',
                    password: 'Password1!',
                }),
            ).rejects.toThrow(UnauthorizedException);
        });

        it('returns JWT access token for verified user', async () => {
            const hashedPassword = await bcrypt.hash('Password1!', 10);
            userModel.findOne.mockResolvedValue({
                _id: '507f1f77bcf86cd799439011',
                name: 'Ahmed',
                email: 'ahmed@example.com',
                password: hashedPassword,
                isVerified: true,
            });

            const res = await service.login({
                email: 'ahmed@example.com',
                password: 'Password1!',
            });

            expect(res.accessToken).toBe('mock-jwt-token');
            expect(res.user.email).toBe('ahmed@example.com');
        });
        it('rejects password login for Google-only accounts', async () => {
            userModel.findOne.mockResolvedValue({
                _id: '507f1f77bcf86cd799439011',
                name: 'Ahmed',
                email: 'ahmed@gmail.com',
                password: undefined,
                authProvider: 'google',
                isVerified: true,
            });

            await expect(
                service.login({
                    email: 'ahmed@gmail.com',
                    password: 'Password1!',
                }),
            ).rejects.toThrow(UnauthorizedException);
        });
    });

    describe('googleAuth', () => {
        it('registers and logs in a new user with a valid Google ID token', async () => {
            const googleClient = (service as unknown as { googleClient: { verifyIdToken: ReturnType<typeof vi.fn> } }).googleClient;
            vi.spyOn(googleClient, 'verifyIdToken').mockResolvedValue({
                getPayload: () => ({
                    sub: 'google-sub-123',
                    email: 'NewUser@Gmail.com',
                    email_verified: true,
                    name: 'New User',
                    picture: 'https://example.com/avatar.png',
                }),
            } as never);

            userModel.findOne.mockResolvedValue(null);
            userModel.create.mockResolvedValue({
                _id: '507f1f77bcf86cd799439012',
                name: 'New User',
                email: 'newuser@gmail.com',
                googleId: 'google-sub-123',
                avatar: 'https://example.com/avatar.png',
                isVerified: true,
            });

            const res = await service.googleAuth({ idToken: 'valid-google-token' });

            expect(res.isNewUser).toBe(true);
            expect(res.accessToken).toBe('mock-jwt-token');
            expect(res.user.email).toBe('newuser@gmail.com');
            expect(res.user.isVerified).toBe(true);
            expect(userModel.create).toHaveBeenCalledWith(
                expect.objectContaining({
                    email: 'newuser@gmail.com',
                    googleId: 'google-sub-123',
                    authProvider: 'google',
                    isVerified: true,
                }),
            );
        });

        it('logs in an existing user and links googleId', async () => {
            const googleClient = (service as unknown as { googleClient: { verifyIdToken: ReturnType<typeof vi.fn> } }).googleClient;
            vi.spyOn(googleClient, 'verifyIdToken').mockResolvedValue({
                getPayload: () => ({
                    sub: 'google-sub-456',
                    email: 'existing@gmail.com',
                    email_verified: true,
                    name: 'Existing User',
                    picture: 'https://example.com/pic.png',
                }),
            } as never);

            const mockUser = {
                _id: '507f1f77bcf86cd799439013',
                name: 'Existing User',
                email: 'existing@gmail.com',
                googleId: undefined as string | undefined,
                avatar: undefined as string | undefined,
                isVerified: false,
                otp: 'hashed-otp' as string | undefined,
                otpExpiresAt: new Date() as Date | undefined,
                otpResendCount: 1,
                otpResendBlockedUntil: undefined,
                save: vi.fn().mockResolvedValue(undefined),
            };
            userModel.findOne.mockResolvedValue(mockUser);

            const res = await service.googleAuth({ idToken: 'valid-google-token' });

            expect(res.isNewUser).toBe(false);
            expect(res.accessToken).toBe('mock-jwt-token');
            expect(mockUser.googleId).toBe('google-sub-456');
            expect(mockUser.isVerified).toBe(true);
            expect(mockUser.otp).toBeUndefined();
            expect(mockUser.save).toHaveBeenCalledTimes(1);
        });

        it('rejects invalid Google ID tokens', async () => {
            const googleClient = (service as unknown as { googleClient: { verifyIdToken: ReturnType<typeof vi.fn> } }).googleClient;
            vi.spyOn(googleClient, 'verifyIdToken').mockRejectedValue(
                new Error('Invalid token'),
            );

            await expect(
                service.googleAuth({ idToken: 'bad-token' }),
            ).rejects.toThrow(UnauthorizedException);
        });
    });

    describe('forgotPassword & resetPassword', () => {
        it('sends reset code and resets password with valid code', async () => {
            const mockUser: {
                email: string;
                password: string;
                resetToken?: string;
                resetTokenExpiresAt?: Date;
                save: ReturnType<typeof vi.fn>;
            } = {
                email: 'ahmed@example.com',
                password: await bcrypt.hash('OldPass1!', 10),
                save: vi.fn().mockResolvedValue(undefined),
            };
            userModel.findOne.mockResolvedValue(mockUser);

            await service.forgotPassword({ email: 'ahmed@example.com' });

            expect(mailService.sendPasswordResetOtpEmail).toHaveBeenCalledTimes(1);
            const sentOtp = mailService.sendPasswordResetOtpEmail.mock.calls[0][1] as string;
            expect(sentOtp).toMatch(/^\d{4}$/);

            const res = await service.resetPassword({
                email: 'ahmed@example.com',
                otp: sentOtp,
                newPassword: 'NewPassword1!',
                confirmNewPassword: 'NewPassword1!',
            });

            expect(res.message).toContain('reset successfully');
            expect(mockUser.resetToken).toBeUndefined();
            expect(
                await bcrypt.compare('NewPassword1!', mockUser.password),
            ).toBe(true);
        });
    });
});
