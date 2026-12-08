import {
    Body,
    Controller,
    Get,
    HttpCode,
    HttpStatus,
    Post,
} from '@nestjs/common';
import { AuthService } from '../services/auth.service.js';
import { SignupDto } from '../dtos/signup.dto.js';
import { LoginDto } from '../dtos/login.dto.js';
import { VerifyOtpDto } from '../dtos/verify-otp.dto.js';
import { ResendOtpDto } from '../dtos/resend-otp.dto.js';
import { ForgotPasswordDto } from '../dtos/forgot-password.dto.js';
import { ResetPasswordDto } from '../dtos/reset-password.dto.js';
import { GoogleAuthDto } from '../dtos/google-auth.dto.js';
import { Public } from '../decorators/public.decorator.js';
import { CurrentUser } from '../decorators/current-user.decorator.js';

@Controller('auth')
export class AuthController {
    constructor(private readonly authService: AuthService) {}

    @Public()
    @Post('signup')
    async signup(@Body() signupData: SignupDto) {
        return this.authService.signup(signupData);
    }

    @Public()
    @HttpCode(HttpStatus.OK)
    @Post('verify-otp')
    async verifyOtp(@Body() verifyOtpData: VerifyOtpDto) {
        return this.authService.verifyOtp(verifyOtpData);
    }

    @Public()
    @HttpCode(HttpStatus.OK)
    @Post('resend-otp')
    async resendOtp(@Body() resendOtpData: ResendOtpDto) {
        return this.authService.resendOtp(resendOtpData);
    }

    @Public()
    @HttpCode(HttpStatus.OK)
    @Post('login')
    async login(@Body() loginData: LoginDto) {
        return this.authService.login(loginData);
    }

    @Public()
    @HttpCode(HttpStatus.OK)
    @Post('google')
    async googleAuth(@Body() googleAuthData: GoogleAuthDto) {
        return this.authService.googleAuth(googleAuthData);
    }

    @Public()
    @HttpCode(HttpStatus.OK)
    @Post('forgot-password')
    async forgotPassword(@Body() forgotPasswordData: ForgotPasswordDto) {
        return this.authService.forgotPassword(forgotPasswordData);
    }

    @Public()
    @HttpCode(HttpStatus.OK)
    @Post('reset-password')
    async resetPassword(@Body() resetPasswordData: ResetPasswordDto) {
        return this.authService.resetPassword(resetPasswordData);
    }

    // Private endpoint protected by global AuthGuard
    @Get('profile')
    async getProfile(@CurrentUser('sub') userId: string) {
        return this.authService.getProfile(userId);
    }
}
