import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AllowUserTypes, CombinedAuthGuard } from './combined-auth.guard';
import { AuthenticatedUser } from './authenticated-user';
import {
  CorrelationStore,
  correlationStorage,
} from '../logging/correlation-id';

class AdminOnlyController {
  handler() {}
}

@AllowUserTypes('customer')
class CustomerController {
  handler() {}

  @AllowUserTypes('admin')
  adminHandler() {}
}

class MixedController {
  @AllowUserTypes('admin', 'customer')
  handler() {}
}

const admin: AuthenticatedUser = { userId: 'user-1', type: 'admin' };
const customer: AuthenticatedUser = {
  userId: 'customer-1',
  type: 'customer',
  cpf: '12345678909',
};

function contextFor(
  controller: new () => object,
  handlerName: string,
  user?: unknown,
): ExecutionContext {
  return {
    getClass: () => controller,
    getHandler: () => controller.prototype[handlerName],
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

describe('CombinedAuthGuard', () => {
  let guard: CombinedAuthGuard;
  let jwtCheck: jest.SpyInstance;

  beforeEach(() => {
    guard = new CombinedAuthGuard(new Reflector());
    // The parent class is the Passport JWT guard. Here it always accepts the
    // token, so the tests cover only the token type rule.
    jwtCheck = jest
      .spyOn(Object.getPrototypeOf(CombinedAuthGuard.prototype), 'canActivate')
      .mockResolvedValue(true);
  });

  afterEach(() => jest.restoreAllMocks());

  it('accepts only admin tokens when the route declares nothing', async () => {
    await expect(
      guard.canActivate(contextFor(AdminOnlyController, 'handler', admin)),
    ).resolves.toBe(true);

    await expect(
      guard.canActivate(contextFor(AdminOnlyController, 'handler', customer)),
    ).rejects.toThrow(ForbiddenException);
  });

  it('accepts the types listed with @AllowUserTypes on the handler', async () => {
    for (const user of [admin, customer]) {
      await expect(
        guard.canActivate(contextFor(MixedController, 'handler', user)),
      ).resolves.toBe(true);
    }
  });

  it('reads @AllowUserTypes from the class', async () => {
    await expect(
      guard.canActivate(contextFor(CustomerController, 'handler', customer)),
    ).resolves.toBe(true);

    await expect(
      guard.canActivate(contextFor(CustomerController, 'handler', admin)),
    ).rejects.toThrow(ForbiddenException);
  });

  it('lets the handler override the class', async () => {
    await expect(
      guard.canActivate(
        contextFor(CustomerController, 'adminHandler', customer),
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      guard.canActivate(contextFor(CustomerController, 'adminHandler', admin)),
    ).resolves.toBe(true);
  });

  it('rejects a request without a user or with an unknown type', async () => {
    await expect(
      guard.canActivate(contextFor(AdminOnlyController, 'handler', undefined)),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      guard.canActivate(
        contextFor(AdminOnlyController, 'handler', { userId: 'x' }),
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('stops when the JWT check fails', async () => {
    jwtCheck.mockResolvedValue(false);

    await expect(
      guard.canActivate(contextFor(AdminOnlyController, 'handler', admin)),
    ).resolves.toBe(false);
  });

  it('records who is calling in the correlation store', async () => {
    const store: CorrelationStore = { correlationId: 'corr-1' };

    await correlationStorage.run(store, () =>
      guard.canActivate(contextFor(MixedController, 'handler', customer)),
    );

    expect(store.userId).toBe('customer-1');
    expect(store.userType).toBe('customer');
  });
});
