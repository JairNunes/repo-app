import { randomBytes } from 'crypto';
import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy.validate', () => {
  const strategy = new JwtStrategy({
    get: () => randomBytes(32).toString('hex'),
  } as unknown as ConfigService);

  it('maps an admin token issued by this API', async () => {
    await expect(
      strategy.validate({
        sub: 'user-1',
        email: 'admin@example.com',
        type: 'admin',
      }),
    ).resolves.toEqual({
      userId: 'user-1',
      email: 'admin@example.com',
      cpf: undefined,
      type: 'admin',
    });
  });

  it('maps a customer token issued by the auth Lambda', async () => {
    await expect(
      strategy.validate({
        sub: 'customer-1',
        cpf: '12345678909',
        type: 'customer',
      }),
    ).resolves.toEqual({
      userId: 'customer-1',
      email: undefined,
      cpf: '12345678909',
      type: 'customer',
    });
  });

  it.each([
    ['no type', { sub: 'user-1' }],
    ['an unknown type', { sub: 'user-1', type: 'root' }],
    ['no subject', { type: 'admin' }],
  ])('rejects a token with %s', async (_label, payload) => {
    await expect(strategy.validate(payload)).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
