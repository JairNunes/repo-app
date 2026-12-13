import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Reflector } from '@nestjs/core';
import { correlationStorage } from '../logging/correlation-id';
import { AuthenticatedUser, UserType } from './authenticated-user';

export const ALLOW_USER_TYPES_KEY = 'allowUserTypes';

/**
 * Token types a route accepts. Without it a route guarded by
 * `CombinedAuthGuard` accepts admin tokens only.
 */
export const AllowUserTypes = (...types: UserType[]) =>
  SetMetadata(ALLOW_USER_TYPES_KEY, types);

/**
 * Authentication and authorization in one guard: the JWT must be valid
 * (401 otherwise) and its `type` must be one the route accepts (403 otherwise).
 */
@Injectable()
export class CombinedAuthGuard extends AuthGuard('jwt') implements CanActivate {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const valid = (await super.canActivate(context)) as boolean;
    if (!valid) return false;

    const req = context.switchToHttp().getRequest();
    const user = req.user as AuthenticatedUser | undefined;
    const allowed = this.reflector.getAllAndOverride<UserType[]>(
      ALLOW_USER_TYPES_KEY,
      [context.getHandler(), context.getClass()],
    ) ?? ['admin'];

    if (!user || !allowed.includes(user.type)) {
      throw new ForbiddenException(
        'This route does not accept this type of token',
      );
    }

    const store = correlationStorage.getStore();
    if (store) {
      store.userId = user.userId;
      store.userType = user.type;
    }

    return true;
  }
}
