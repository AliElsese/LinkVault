import { IsEmail, IsNotEmpty, IsString, Matches, MinLength } from 'class-validator';

export class ResetPasswordDto {
    @IsNotEmpty()
    @IsString()
    @IsEmail({}, { message: 'Please provide a valid email address.' })
    email: string;

    @IsNotEmpty()
    @IsString()
    @Matches(/^\d{4}$/, { message: 'Reset code must be a 4-digit numeric code.' })
    otp: string;

    @IsNotEmpty()
    @IsString()
    @MinLength(8)
    @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/, {
        message: 'minimum 8 characters, at least one uppercase letter, one lowercase letter, one number, and one special character',
    })
    newPassword: string;

    @IsNotEmpty()
    @IsString()
    @MinLength(8)
    @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/, {
        message: 'minimum 8 characters, at least one uppercase letter, one lowercase letter, one number, and one special character',
    })
    confirmNewPassword: string;
}
