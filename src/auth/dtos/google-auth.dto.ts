import { IsNotEmpty, IsString } from 'class-validator';

export class GoogleAuthDto {
    @IsNotEmpty({ message: 'Google ID token is required.' })
    @IsString()
    idToken: string;
}
