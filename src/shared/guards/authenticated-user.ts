import { createParamDecorator, ExecutionContext } from '@nestjs/common';

export type UserType = 'admin' | 'customer';

export const USER_TYPES: readonly UserType[] = ['admin', 'customer'];

/** What `JwtStrategy.validate` puts on `request.user`. */
export interface AuthenticatedUser {
  userId: string;
  type: UserType;
  email?: string;
  cpf?: string;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser =>
    context.switchToHttp().getRequest().user,
);
