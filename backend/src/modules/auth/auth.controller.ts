import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from './auth.service';
import type { RequestIdentity } from './request-identity';
import { EmailCodeService } from './email-code.service';
import { AppConfigService } from '../../config/app-config.service';
import { Public } from './guards/public.decorator';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { CsrfGuard } from './guards/csrf.guard';
import { CurrentUser } from './decorators/auth-user.decorator';
import { AllowWhilePasswordChangeRequired } from './guards/password-change-required.decorator';
import {
  ErrorCode,
  ForgotPasswordRequestSchema,
  LoginRequestSchema,
  RegisterRequestSchema,
  SendEmailCodeRequestSchema,
  VerifyEmailCodeRequestSchema,
  ResetPasswordRequestSchema,
  ChangePasswordRequestSchema,
  UpdateUserProfileRequestSchema,
  type AuthResponse,
  type EmailCodeProofResponse,
  type SendEmailCodeResponse,
  type ForgotPasswordRequest,
  type LoginRequest,
  type RegisterRequest,
  type RegisterResponse,
  type ResetPasswordRequest,
  type ResetPasswordResponse,
  type ChangePasswordRequest,
  type UpdateUserProfileRequest,
} from '@academy/shared';
import { z } from 'zod';

const VerifyEmailSchema = z.object({
  token: z.string().min(1, 'Token is required'),
});

const ResendVerificationSchema = z.object({
  email: z.string().email(),
});

/** Marks a session the user asked to remember; read on refresh to keep the refresh cookie persistent. */
const REMEMBER_ME_COOKIE = 'remember_me';

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly authService: AuthService,
    @Inject(EmailCodeService) private readonly emailCodeService: EmailCodeService,
    @Inject(AppConfigService) private readonly config: AppConfigService,
  ) {}

  private setAuthCookies(
    res: Response,
    tokens: { accessToken: string; refreshToken: string },
    rememberMe = false,
  ) {
    const isProduction = this.config.cookieSecure;

    res.cookie('access_token', tokens.accessToken, {
      httpOnly: true,
      secure: isProduction,
      sameSite: 'lax',
      path: '/',
      maxAge: 15 * 60 * 1000, // 15 mins
    });

    if (rememberMe) {
      const maxAge = this.config.refreshTokenExpiresDays * 24 * 60 * 60 * 1000;
      res.cookie('refresh_token', tokens.refreshToken, {
        httpOnly: true,
        secure: isProduction,
        sameSite: 'lax',
        path: '/v1/auth',
        maxAge,
      });
      // Remembers the choice for later rotations: without it the first refresh (every 15 minutes) turned the
      // persistent session into a browser-session cookie and "remember me" stopped working.
      res.cookie(REMEMBER_ME_COOKIE, '1', {
        httpOnly: true,
        secure: isProduction,
        sameSite: 'lax',
        path: '/v1/auth',
        maxAge,
      });
    } else {
      res.clearCookie(REMEMBER_ME_COOKIE, {
        httpOnly: true,
        secure: isProduction,
        sameSite: 'lax',
        path: '/v1/auth',
      });
      res.cookie('refresh_token', tokens.refreshToken, {
        httpOnly: true,
        secure: isProduction,
        sameSite: 'lax',
        path: '/v1/auth',
      });
    }
  }

  private clearAuthCookies(res: Response) {
    const isProduction = this.config.cookieSecure;

    res.clearCookie('access_token', {
      httpOnly: true,
      secure: isProduction,
      sameSite: 'lax',
      path: '/',
    });

    res.clearCookie('refresh_token', {
      httpOnly: true,
      secure: isProduction,
      sameSite: 'lax',
      path: '/v1/auth',
    });
    res.clearCookie(REMEMBER_ME_COOKIE, {
      httpOnly: true,
      secure: isProduction,
      sameSite: 'lax',
      path: '/v1/auth',
    });
  }

  /**
   * Step 1 of confirming an applicant's e-mail before an account is created: sends a 6-digit code.
   * 400 EMAIL_DOMAIN_INVALID, 409 EMAIL_ALREADY_EXISTS, 429 while a recent code is still fresh, 503 when sending failed.
   */
  @Public()
  @UseGuards(CsrfGuard)
  @Post('email-code')
  @HttpCode(HttpStatus.OK)
  async sendEmailCode(@Body() body: unknown, @Req() req: Request): Promise<SendEmailCodeResponse> {
    const dto = SendEmailCodeRequestSchema.parse(body);
    return this.emailCodeService.sendCode(dto.email, req.clientIp);
  }

  /** Step 2: checks the code and returns the proof that the registration / join form sends as `emailProof`. */
  @Public()
  @UseGuards(CsrfGuard)
  @Post('email-code/verify')
  @HttpCode(HttpStatus.OK)
  async verifyEmailCode(@Body() body: unknown): Promise<EmailCodeProofResponse> {
    const dto = VerifyEmailCodeRequestSchema.parse(body);
    return this.emailCodeService.verifyCode(dto.email, dto.code);
  }

  @Public()
  @UseGuards(CsrfGuard)
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async register(@Body() body: unknown, @Req() req: Request): Promise<RegisterResponse> {
    const dto: RegisterRequest = RegisterRequestSchema.parse(body);
    const ipAddress = req.clientIp;
    const userAgent = req.headers['user-agent'];

    const { response } = await this.authService.register(dto, ipAddress, userAgent);
    return response;
  }

  @Public()
  @UseGuards(CsrfGuard)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const dto: LoginRequest = LoginRequestSchema.parse(body);
    const ipAddress = req.clientIp;
    const userAgent = req.headers['user-agent'];
    const activeTenantId = (req.headers['x-tenant-id'] as string) || req.cookies?.tenant_id;

    const { response, rawTokens } = await this.authService.login(
      dto,
      ipAddress,
      userAgent,
      activeTenantId,
    );
    this.setAuthCookies(res, rawTokens, Boolean(dto.rememberMe));

    return response;
  }

  @Public()
  @UseGuards(CsrfGuard)
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body() body: { refreshToken?: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const token = req.cookies?.refresh_token || body?.refreshToken;
    const ipAddress = req.clientIp;
    const userAgent = req.headers['user-agent'];
    const activeTenantId = (req.headers['x-tenant-id'] as string) || req.cookies?.tenant_id;

    if (!token) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_FAILED,
        message: 'Refresh token is required',
      });
    }

    const { response, rawTokens } = await this.authService.refresh(
      token,
      ipAddress,
      userAgent,
      activeTenantId,
    );
    // Keep the session as persistent as the user chose at sign-in.
    this.setAuthCookies(res, rawTokens, req.cookies?.[REMEMBER_ME_COOKIE] === '1');

    return response;
  }

  @Public()
  @UseGuards(CsrfGuard)
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Body() body: { refreshToken?: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ message: string }> {
    const token = req.cookies?.refresh_token || body?.refreshToken;
    const userId = (req as Request & { user?: { id: string } }).user?.id;

    await this.authService.logout(token, userId);
    this.clearAuthCookies(res);

    return { message: 'Logged out successfully' };
  }

  @Public()
  @UseGuards(CsrfGuard)
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  async forgotPassword(@Body() body: unknown, @Req() req: Request): Promise<{ message: string }> {
    const dto: ForgotPasswordRequest = ForgotPasswordRequestSchema.parse(body);
    const ipAddress = req.clientIp;
    const userAgent = req.headers['user-agent'];

    return this.authService.forgotPassword(dto, ipAddress, userAgent);
  }

  @Public()
  @UseGuards(CsrfGuard)
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  async resetPassword(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ResetPasswordResponse> {
    const dto: ResetPasswordRequest = ResetPasswordRequestSchema.parse(body);
    const ipAddress = req.clientIp;
    const userAgent = req.headers['user-agent'];

    const { message, session } = await this.authService.resetPassword(dto, ipAddress, userAgent);
    if (!session) return { message };
    // Activation link: this device is signed in (a session, not "remember me").
    this.setAuthCookies(res, session.rawTokens, false);
    return { message, signedIn: true };
  }

  @Public()
  @UseGuards(CsrfGuard)
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  async verifyEmail(@Body() body: unknown, @Req() req: Request): Promise<{ message: string }> {
    const dto = VerifyEmailSchema.parse(body);
    const ipAddress = req.clientIp;
    const userAgent = req.headers['user-agent'];

    return this.authService.verifyEmail(dto.token, ipAddress, userAgent);
  }

  @Public()
  @UseGuards(CsrfGuard)
  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  async resendVerification(
    @Body() body: unknown,
    @Req() req: Request,
  ): Promise<{ message: string }> {
    const dto = ResendVerificationSchema.parse(body);
    const ipAddress = req.clientIp;
    const userAgent = req.headers['user-agent'];

    return this.authService.resendVerificationEmail(dto.email, ipAddress, userAgent);
  }

  @UseGuards(JwtAuthGuard)
  @AllowWhilePasswordChangeRequired()
  @Get('me')
  async getMe(@CurrentUser() identity: RequestIdentity, @Req() req: Request) {
    const activeTenantId = (req.headers['x-tenant-id'] as string) || req.cookies?.tenant_id;
    return this.authService.getMe(identity, activeTenantId);
  }

  @UseGuards(JwtAuthGuard, CsrfGuard)
  @AllowWhilePasswordChangeRequired()
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @CurrentUser('id') userId: string,
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ message: string }> {
    const dto: ChangePasswordRequest = ChangePasswordRequestSchema.parse(body);
    const ipAddress = req.clientIp;
    const userAgent = req.headers['user-agent'];

    // K13: every other session is invalidated; this device keeps working with freshly issued tokens.
    const { message, rawTokens } = await this.authService.changePassword(
      userId,
      dto,
      ipAddress,
      userAgent,
    );
    // Keep the session as persistent as the user chose at sign-in.
    this.setAuthCookies(res, rawTokens, req.cookies?.[REMEMBER_ME_COOKIE] === '1');
    return { message };
  }

  @UseGuards(JwtAuthGuard, CsrfGuard)
  @Patch('profile')
  @HttpCode(HttpStatus.OK)
  async updateProfile(
    @CurrentUser('id') userId: string,
    @Body() body: unknown,
  ): Promise<{ message: string; name?: string; phone?: string | null }> {
    const dto: UpdateUserProfileRequest = UpdateUserProfileRequestSchema.parse(body);
    return this.authService.updateUserProfile(userId, dto);
  }
}
