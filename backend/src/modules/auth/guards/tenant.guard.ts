import {
  BadRequestException,
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import {
  ErrorCode,
  isBranchScopedRole,
  PLATFORM_STAFF_ACADEMY_PERMISSIONS,
  ROLE_PERMISSIONS,
  type TenantContext,
  type TenantRole,
} from '@academy/shared';
import { PrismaService } from '../../database/prisma.service';
import { isPlatformStaff, platformViewMembership } from '../../tenancy/platform-view';

const UUID_PATTERN = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;

@Injectable()
export class TenantGuard implements CanActivate {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException({
        code: ErrorCode.UNAUTHORIZED,
        message: 'Authentication required before tenant resolution',
      });
    }

    // Resolve tenant ID from header, cookies, query, or activeTenantId in payload
    const tenantIdHeader =
      request.headers['x-tenant-id'] ||
      (request.cookies && request.cookies.tenant_id) ||
      request.query?.tenantId ||
      request.params?.tenantId ||
      user.activeTenantId;

    if (!tenantIdHeader || typeof tenantIdHeader !== 'string') {
      throw new BadRequestException({
        code: ErrorCode.TENANT_REQUIRED,
        message: 'Header x-tenant-id or active tenant context is required',
      });
    }

    const tenantId = tenantIdHeader.trim();

    if (!UUID_PATTERN.test(tenantId)) {
      throw new BadRequestException({
        code: ErrorCode.TENANT_REQUIRED,
        message: 'Invalid tenant ID format',
      });
    }

    // The user's ACTIVE memberships were read from the database a moment ago, for this same request (JwtStrategy), so
    // a member needs no second lookup: it cost every academy request another transaction (four database round trips).
    // Anyone else is looked up, to tell a revoked or suspended membership from no membership; without the academy,
    // which RLS hides from them (including it failed the lookup with a 500).
    const membership =
      user.memberships?.find(
        (m: { tenantId: string; status: string; tenant?: unknown }) =>
          m.tenantId === tenantId && m.status === 'ACTIVE' && m.tenant,
      ) ??
      (await this.prisma.withAuthLookupTransaction({ actorUserId: user.id }, (tx) =>
        tx.tenantMembership.findUnique({
          where: {
            tenantId_userId: {
              tenantId,
              userId: user.id,
            },
          },
        }),
      ));

    // Platform owner / admins open any academy from the platform (owner decision 2026-11-28). A real membership in
    // that academy keeps its own role; otherwise they act with the platform-staff permissions (never attendance).
    if ((!membership || membership.status !== 'ACTIVE') && isPlatformStaff(user)) {
      const view = await platformViewMembership(this.prisma, user, tenantId);
      if (!view) {
        throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Academy not found' });
      }
      const requestedBranch = (request.headers['x-branch-id'] as string) || undefined;
      request.tenantContext = {
        tenantId,
        branchId:
          requestedBranch && UUID_PATTERN.test(requestedBranch) ? requestedBranch : undefined,
        actorUserId: user.id,
        locale: request.headers['accept-language']?.startsWith('en') ? 'en' : 'ar',
        role: view.role,
        permissions: [...PLATFORM_STAFF_ACADEMY_PERMISSIONS],
        platformView: true,
      } satisfies TenantContext;
      request.tenantMembership = {
        tenantId,
        userId: user.id,
        role: view.role,
        status: 'ACTIVE',
        branchId: null,
        canReviewApplications: false,
        canCorrectAttendance: false,
        platformView: true,
      };
      return true;
    }

    if (!membership) {
      throw new ForbiddenException({
        code: ErrorCode.FORBIDDEN,
        message: 'You are not a member of this academy',
      });
    }

    if (membership.status === 'REVOKED') {
      throw new ForbiddenException({
        code: ErrorCode.MEMBERSHIP_REVOKED,
        message: 'Your membership in this academy has been revoked',
      });
    }

    if (membership.status === 'SUSPENDED') {
      throw new ForbiddenException({
        code: ErrorCode.MEMBERSHIP_REQUIRED,
        message: 'Your membership in this academy is suspended',
      });
    }

    if (membership.status !== 'ACTIVE') {
      throw new ForbiddenException({
        code: ErrorCode.MEMBERSHIP_REQUIRED,
        message: `Your membership is currently ${membership.status}`,
      });
    }

    // K3 (owner decision 2026-11-16): a suspended academy is closed for every member at once. This check runs on every
    // academy request, so suspension takes effect immediately without waiting for tokens to expire.
    if (membership.tenant?.status !== 'ACTIVE') {
      throw new ForbiddenException({
        code: 'ACADEMY_SUSPENDED',
        message: 'This academy is currently suspended by the platform',
      });
    }

    // Branch scoping validation
    const requestedBranchId = (request.headers['x-branch-id'] as string) || undefined;
    let effectiveBranchId = requestedBranchId;

    if (isBranchScopedRole(membership.role as TenantRole)) {
      if (!membership.branchId) {
        throw new ForbiddenException({
          code: ErrorCode.BRANCH_REQUIRED,
          message: 'This role must be assigned to a specific branch',
        });
      }

      if (requestedBranchId && requestedBranchId !== membership.branchId) {
        throw new ForbiddenException({
          code: ErrorCode.FORBIDDEN,
          message: 'Access restricted to your assigned branch',
        });
      }

      effectiveBranchId = membership.branchId;
    }

    const tenantContext: TenantContext = {
      tenantId,
      branchId: effectiveBranchId,
      actorUserId: user.id,
      locale: request.headers['accept-language']?.startsWith('en') ? 'en' : 'ar',
      role: membership.role as TenantRole,
      permissions: [...(ROLE_PERMISSIONS[membership.role as TenantRole] ?? [])],
    };

    request.tenantContext = tenantContext;
    request.tenantMembership = membership;

    return true;
  }
}
