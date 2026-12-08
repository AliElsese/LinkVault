import {
    BadRequestException,
    HttpException,
    HttpStatus,
    Injectable,
    InternalServerErrorException,
    NotFoundException,
    UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import { Model } from 'mongoose';
import * as bcrypt from 'bcrypt';
import { randomInt } from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { User } from '../schemas/user.schema.js';
import { SignupDto } from '../dtos/signup.dto.js';
import { LoginDto } from '../dtos/login.dto.js';
import { VerifyOtpDto } from '../dtos/verify-otp.dto.js';
import { ResendOtpDto } from '../dtos/resend-otp.dto.js';
import { ForgotPasswordDto } from '../dtos/forgot-password.dto.js';
import { ResetPasswordDto } from '../dtos/reset-password.dto.js';
import { GoogleAuthDto } from '../dtos/google-auth.dto.js';
import type { JwtPayload } from '../decorators/current-user.decorator.js';
import { MailService } from '../../mail/mail.service.js';

const OTP_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
const MAX_OTP_RESENDS = 5;
const OTP_RESEND_BLOCK_MS = 60 * 60 * 1000; // 1 hour

@Injectable()
export class AuthService {
    private readonly googleClient: OAuth2Client;

    constructor(
        @InjectModel(User.name) private readonly userModel: Model<User>,
        private readonly jwtService: JwtService,
        private readonly mailService: MailService,
        private readonly configService: ConfigService,
    ) {
        this.googleClient = new OAuth2Client(
            this.configService.get<string>('google.clientId'),
        );
    }

    private generateOtp(): string {
        return randomInt(1000, 10000).toString();
    }

    private normalizeEmail(email: string): string {
        return email.trim().toLowerCase();
    }

    async signup(signupData: SignupDto) {
        const { name, password, confirmPassword } = signupData;
        const email = this.normalizeEmail(signupData.email);

        const emailExist = await this.userModel.findOne({ email });
        if (emailExist) {
            throw new BadRequestException(
                'An account with this email address already exists.',
            );
        }

        if (password !== confirmPassword) {
            throw new BadRequestException(
                'Password and confirm password not matching.',
            );
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const otp = this.generateOtp();
        const hashedOtp = await bcrypt.hash(otp, 10);
        const otpExpiresAt = new Date(Date.now() + OTP_EXPIRY_MS);

        await this.userModel.create({
            name: name.trim(),
            email,
            password: hashedPassword,
            otp: hashedOtp,
            otpExpiresAt,
            otpResendCount: 0,
            isVerified: false,
        });

        await this.mailService.sendOtpEmail(email, otp);

        return {
            message:
                'Account registered successfully. A verification code has been sent to your email.',
        };
    }

    async verifyOtp(verifyOtpData: VerifyOtpDto) {
        const email = this.normalizeEmail(verifyOtpData.email);
        const { otp } = verifyOtpData;

        const user = await this.userModel.findOne({ email });
        if (!user) {
            throw new BadRequestException('Invalid email or OTP.');
        }

        if (user.isVerified) {
            throw new BadRequestException('Account is already verified.');
        }

        if (
            !user.otp ||
            !user.otpExpiresAt ||
            user.otpExpiresAt.getTime() < Date.now()
        ) {
            throw new BadRequestException(
                'OTP has expired. Please request a new one.',
            );
        }

        const isOtpValid = await bcrypt.compare(otp, user.otp);
        if (!isOtpValid) {
            throw new BadRequestException('Invalid OTP code.');
        }

        user.isVerified = true;
        user.otp = undefined;
        user.otpExpiresAt = undefined;
        user.otpResendCount = 0;
        user.otpResendBlockedUntil = undefined;
        await user.save();

        return {
            message: 'Account verified successfully. You can now log in.',
        };
    }

    async resendOtp(resendOtpData: ResendOtpDto) {
        const email = this.normalizeEmail(resendOtpData.email);

        const user = await this.userModel.findOne({ email });
        if (!user) {
            throw new NotFoundException('Account not found.');
        }

        if (user.isVerified) {
            throw new BadRequestException('Account is already verified.');
        }

        const now = Date.now();

        if (user.otpResendBlockedUntil) {
            if (user.otpResendBlockedUntil.getTime() > now) {
                const remainingMinutes = Math.ceil(
                    (user.otpResendBlockedUntil.getTime() - now) / (60 * 1000),
                );
                throw new HttpException(
                    `Too many OTP resend attempts. Please try again in ${remainingMinutes} minute(s).`,
                    HttpStatus.TOO_MANY_REQUESTS,
                );
            }

            // 1-hour block expired: reset resend counter and reopen resend
            user.otpResendCount = 0;
            user.otpResendBlockedUntil = undefined;
        }

        const otp = this.generateOtp();
        const hashedOtp = await bcrypt.hash(otp, 10);

        user.otp = hashedOtp;
        user.otpExpiresAt = new Date(now + OTP_EXPIRY_MS);
        user.otpResendCount = (user.otpResendCount ?? 0) + 1;

        if (user.otpResendCount >= MAX_OTP_RESENDS) {
            user.otpResendBlockedUntil = new Date(now + OTP_RESEND_BLOCK_MS);
        }

        await user.save();
        await this.mailService.sendOtpEmail(user.email, otp);

        return {
            message: 'A new verification code has been sent to your email.',
            remainingAttempts: Math.max(0, MAX_OTP_RESENDS - user.otpResendCount),
        };
    }

    async login(loginData: LoginDto) {
        const email = this.normalizeEmail(loginData.email);
        const { password } = loginData;

        const user = await this.userModel.findOne({ email });
        if (!user) {
            throw new UnauthorizedException('Invalid email or password.');
        }

        if (!user.password) {
            throw new UnauthorizedException(
                'This account uses Google Sign-In. Please log in with Google or reset your password.',
            );
        }

        const passwordMatch = await bcrypt.compare(password, user.password);
        if (!passwordMatch) {
            throw new UnauthorizedException('Invalid email or password.');
        }

        if (!user.isVerified) {
            throw new UnauthorizedException(
                'Please verify your email address before logging in.',
            );
        }

        const payload: JwtPayload = {
            sub: user._id.toString(),
            email: user.email,
            name: user.name,
        };

        const accessToken = await this.jwtService.signAsync(payload);

        return {
            message: 'Login successful.',
            accessToken,
            user: {
                id: user._id.toString(),
                name: user.name,
                email: user.email,
                isVerified: user.isVerified,
            },
        };
    }

    async googleAuth(googleAuthData: GoogleAuthDto) {
        const clientId = this.configService.get<string>('google.clientId');
        if (!clientId) {
            throw new InternalServerErrorException(
                'Google OAuth is not configured.',
            );
        }

        let payload:
            | {
                  sub?: string;
                  email?: string;
                  email_verified?: boolean;
                  name?: string;
                  picture?: string;
              }
            | undefined;

        try {
            const ticket = await this.googleClient.verifyIdToken({
                idToken: googleAuthData.idToken,
                audience: clientId,
            });
            payload = ticket.getPayload();
        } catch {
            throw new UnauthorizedException('Invalid or expired Google token.');
        }

        if (!payload?.email || !payload.sub) {
            throw new UnauthorizedException(
                'Unable to retrieve Google account information.',
            );
        }

        if (!payload.email_verified) {
            throw new UnauthorizedException(
                'Google account email is not verified.',
            );
        }

        const email = this.normalizeEmail(payload.email);
        let user = await this.userModel.findOne({
            $or: [{ googleId: payload.sub }, { email }],
        });
        let isNewUser = false;

        if (!user) {
            isNewUser = true;
            user = await this.userModel.create({
                name: payload.name?.trim() || email.split('@')[0],
                email,
                googleId: payload.sub,
                avatar: payload.picture,
                authProvider: 'google',
                isVerified: true,
                otpResendCount: 0,
            });
        } else {
            let needsSave = false;

            if (!user.googleId) {
                user.googleId = payload.sub;
                needsSave = true;
            }

            if (!user.isVerified) {
                user.isVerified = true;
                user.otp = undefined;
                user.otpExpiresAt = undefined;
                user.otpResendCount = 0;
                user.otpResendBlockedUntil = undefined;
                needsSave = true;
            }

            if (!user.avatar && payload.picture) {
                user.avatar = payload.picture;
                needsSave = true;
            }

            if (needsSave) {
                await user.save();
            }
        }

        const jwtPayload: JwtPayload = {
            sub: user._id.toString(),
            email: user.email,
            name: user.name,
        };

        const accessToken = await this.jwtService.signAsync(jwtPayload);

        return {
            message: isNewUser
                ? 'Account registered and logged in with Google successfully.'
                : 'Logged in with Google successfully.',
            isNewUser,
            accessToken,
            user: {
                id: user._id.toString(),
                name: user.name,
                email: user.email,
                avatar: user.avatar,
                isVerified: user.isVerified,
            },
        };
    }

    async forgotPassword(forgotPasswordData: ForgotPasswordDto) {
        const email = this.normalizeEmail(forgotPasswordData.email);

        const user = await this.userModel.findOne({ email });
        if (!user) {
            return {
                message:
                    'If an account with this email exists, a password reset code has been sent.',
            };
        }

        const resetCode = this.generateOtp();
        const hashedResetCode = await bcrypt.hash(resetCode, 10);

        user.resetToken = hashedResetCode;
        user.resetTokenExpiresAt = new Date(Date.now() + OTP_EXPIRY_MS);
        await user.save();

        await this.mailService.sendPasswordResetOtpEmail(user.email, resetCode);

        return {
            message:
                'If an account with this email exists, a password reset code has been sent.',
        };
    }

    async resetPassword(resetPasswordData: ResetPasswordDto) {
        const email = this.normalizeEmail(resetPasswordData.email);
        const { otp, newPassword, confirmNewPassword } = resetPasswordData;

        if (newPassword !== confirmNewPassword) {
            throw new BadRequestException(
                'Password and confirm password not matching.',
            );
        }

        const user = await this.userModel.findOne({ email });
        if (!user) {
            throw new BadRequestException('Invalid reset code or email.');
        }

        if (
            !user.resetToken ||
            !user.resetTokenExpiresAt ||
            user.resetTokenExpiresAt.getTime() < Date.now()
        ) {
            throw new BadRequestException(
                'Reset code has expired. Please request a new one.',
            );
        }

        const isCodeValid = await bcrypt.compare(otp, user.resetToken);
        if (!isCodeValid) {
            throw new BadRequestException('Invalid reset code.');
        }

        user.password = await bcrypt.hash(newPassword, 10);
        user.resetToken = undefined;
        user.resetTokenExpiresAt = undefined;
        await user.save();

        return {
            message: 'Password has been reset successfully.',
        };
    }

    async getProfile(userId: string) {
        const user = await this.userModel
            .findById(userId)
            .select(
                '-password -otp -otpExpiresAt -resetToken -resetTokenExpiresAt',
            );

        if (!user) {
            throw new NotFoundException('User not found.');
        }

        return user;
    }
}
