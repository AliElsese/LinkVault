import { IsEmail, IsNotEmpty, IsString } from 'class-validator';

export class ForgotPasswordDto {
    @IsNotEmpty()
    @IsString()
    @IsEmail({}, { message: 'Please provide a valid email address.' })
    email: string;
}
