import { IsEmail, IsNotEmpty, IsString, Matches } from 'class-validator';

export class VerifyOtpDto {
    @IsNotEmpty()
    @IsString()
    @IsEmail({}, { message: 'Please provide a valid email address.' })
    email: string;

    @IsNotEmpty()
    @IsString()
    @Matches(/^\d{4}$/, { message: 'OTP must be a 4-digit numeric code.' })
    otp: string;
}
