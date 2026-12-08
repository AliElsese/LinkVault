import { type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { vi } from 'vitest';
import { AuthGuard } from './auth.guard.js';

describe('AuthGuard', () => {
    let guard: AuthGuard;
    let jwtService: { verifyAsync: ReturnType<typeof vi.fn> };
    let reflector: { getAllAndOverride: ReturnType<typeof vi.fn> };
    let configService: { get: ReturnType<typeof vi.fn> };

    const createContext = (authHeader?: string) => {
        const request: { headers: Record<string, string | undefined>; user?: unknown } = {
            headers: { authorization: authHeader },
        };
        const context = {
            getHandler: vi.fn(),
            getClass: vi.fn(),
            switchToHttp: () => ({
                getRequest: () => request,
            }),
        } as unknown as ExecutionContext;
        return { context, request };
    };

    beforeEach(() => {
        jwtService = { verifyAsync: vi.fn() };
        reflector = { getAllAndOverride: vi.fn() };
        configService = { get: vi.fn().mockReturnValue('test-secret') };
        guard = new AuthGuard(
            jwtService as unknown as JwtService,
            reflector as unknown as Reflector,
            configService as unknown as ConfigService,
        );
    });

    it('allows access to routes marked with @Public()', async () => {
        reflector.getAllAndOverride.mockReturnValue(true);
        const { context } = createContext();

        await expect(guard.canActivate(context)).resolves.toBe(true);
        expect(jwtService.verifyAsync).not.toHaveBeenCalled();
    });

    it('rejects private routes without Bearer token', async () => {
        reflector.getAllAndOverride.mockReturnValue(false);
        const { context } = createContext();

        await expect(guard.canActivate(context)).rejects.toThrow(
            UnauthorizedException,
        );
    });

    it('allows private routes with valid Bearer token and attaches user', async () => {
        reflector.getAllAndOverride.mockReturnValue(false);
        const payload = { sub: '123', email: 'a@b.com', name: 'Ahmed' };
        jwtService.verifyAsync.mockResolvedValue(payload);
        const { context, request } = createContext('Bearer valid-token');

        await expect(guard.canActivate(context)).resolves.toBe(true);
        expect(request.user).toEqual(payload);
    });

    it('rejects private routes with invalid Bearer token', async () => {
        reflector.getAllAndOverride.mockReturnValue(false);
        jwtService.verifyAsync.mockRejectedValue(new Error('invalid'));
        const { context } = createContext('Bearer bad-token');

        await expect(guard.canActivate(context)).rejects.toThrow(
            UnauthorizedException,
        );
    });
});
