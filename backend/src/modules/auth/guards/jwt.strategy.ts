import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy, type StrategyOptions } from 'passport-jwt';
import type { Request } from 'express';
import { AppConfigService } from '../../../config/app-config.service';
import { PrismaService } from '../../database/prisma.service';
import { loadRequestIdentity } from '../request-identity';
import type { JwtPayload } from '../token.service';
import { ErrorCode } from '@academy/shared';

export function cookieOrBearerExtractor(req: Request): string | null {
  if (req && req.cookies && req.cookies.access_token) {
    return req.cookies.access_token;
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7);
  }
  return null;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    @Inject(AppConfigService) config: AppConfigService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {
    const opts: StrategyOptions = {
      jwtFromRequest: cookieOrBearerExtractor,
      ignoreExpiration: false,
      secretOrKey: config.jwtSecret,
    };
    super(opts);
  }

  async validate(payload: JwtPayload) {
    // JWT identity is verified by Passport; the account itself is read from the database on every request.
    const user = await loadRequestIdentity(this.prisma, payload.sub);

    if (!user) {
      throw new UnauthorizedException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'User no longer exists or session is invalid',
      });
    }

    // K13b: every protected request passes here (all guarded routes use JwtAuthGuard -> this strategy, and the
    // user row is loaded on each request). Tokens issued before the user's last password change/reset, suspension or
    // session revocation carry an older version and are rejected immediately. Pre-K13b tokens have no `sv` (= 0).
    if ((payload.sv ?? 0) !== user.sessionVersion) {
      throw new UnauthorizedException({
        code: ErrorCode.TOKEN_INVALID,
        message: 'Session is no longer valid. Please sign in again.',
      });
    }

    return { ...user, activeTenantId: payload.tenantId };
  }
}
