import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { Document } from "mongoose";

@Schema({ timestamps: true })
export class User extends Document {
    @Prop({ required: true })
    name: string;

    @Prop({ required: true, unique: true, lowercase: true, trim: true })
    email: string;

    @Prop()
    password?: string;

    @Prop({ unique: true, sparse: true })
    googleId?: string;

    @Prop()
    avatar?: string;

    @Prop({ default: 'local', enum: ['local', 'google'] })
    authProvider: 'local' | 'google';

    @Prop()
    otp?: string;

    @Prop()
    otpExpiresAt?: Date;

    @Prop({ default: 0 })
    otpResendCount: number;

    @Prop()
    otpResendBlockedUntil?: Date;

    @Prop({ default: false })
    isVerified: boolean;

    @Prop()
    resetToken?: string;

    @Prop()
    resetTokenExpiresAt?: Date;
}

export const UserSchema = SchemaFactory.createForClass(User);