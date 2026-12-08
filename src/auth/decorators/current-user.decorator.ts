import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export interface JwtPayload {
    sub: string;
    email: string;
    name: string;
}

export interface AuthenticatedRequest extends Request {
    user?: JwtPayload;
}

export const CurrentUser = createParamDecorator(
    (data: keyof JwtPayload | undefined, ctx: ExecutionContext) => {
        const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
        const user = request.user;
        return data ? user?.[data] : user;
    },
);
