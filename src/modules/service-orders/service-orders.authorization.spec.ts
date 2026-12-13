import { randomBytes } from 'crypto';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import {
  PublicServiceOrdersController,
  ServiceOrdersController,
} from './service-orders.controller';
import { JwtStrategy } from '../auth/jwt.strategy';
import { AllExceptionsFilter } from '@/shared/http/error.filter';
import { PrismaService } from '@/infrastructure/prisma/prisma.service';
import { ServiceOrderStatus } from '@/domain/service-orders/service-order-status.enum';
import { CreateServiceOrderUseCase } from '@/application/use-cases/create-service-order.use-case';
import { StartDiagnosisUseCase } from '@/application/use-cases/start-diagnosis.use-case';
import { SendForApprovalUseCase } from '@/application/use-cases/send-for-approval.use-case';
import { ApproveQuoteUseCase } from '@/application/use-cases/approve-quote.use-case';
import { RejectQuoteUseCase } from '@/application/use-cases/reject-quote.use-case';
import { FinalizeServiceOrderUseCase } from '@/application/use-cases/finalize-service-order.use-case';
import { DeliverServiceOrderUseCase } from '@/application/use-cases/deliver-service-order.use-case';
import { ListActiveServiceOrdersUseCase } from '@/application/use-cases/list-active-service-orders.use-case';
import { UpdateStatusExternalUseCase } from '@/application/use-cases/update-status-external.use-case';
import {
  ICustomerRepository,
  IPartRepository,
  IServiceOrderRepository,
  IVehicleRepository,
} from '@/application/ports/tokens';

/**
 * HTTP-level check of who can call what. The controllers, the guard, the
 * JWT strategy, the external-update use case and the error filter are the
 * real ones. Only the repositories and the other use cases are fakes, so
 * no database is needed.
 */
describe('Service orders: authentication and authorization over HTTP', () => {
  const SECRET = randomBytes(32).toString('hex');
  const jwt = new JwtService({ secret: SECRET });
  const sign = (payload: object, options: object = { expiresIn: '5m' }) =>
    jwt.sign(payload, options);

  const adminToken = sign({ sub: 'user-1', email: 'a@b.co', type: 'admin' });
  const ownerToken = sign({
    sub: 'customer-1',
    cpf: '12345678909',
    type: 'customer',
  });
  const strangerToken = sign({
    sub: 'customer-2',
    cpf: '98765432100',
    type: 'customer',
  });

  const order = {
    id: 'order-1',
    customerId: 'customer-1',
    vehicleId: 'vehicle-1',
    status: ServiceOrderStatus.AwaitingApproval,
    totalCentsSnapshot: 10000,
    services: [
      { serviceId: 'svc-1', quantity: 1, unitPriceCentsSnapshot: 5000 },
    ],
    parts: [{ partId: 'part-1', quantity: 2, unitPriceCentsSnapshot: 2500 }],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const serviceOrders = {
    findById: jest.fn(),
    findAll: jest.fn(),
    updateStatus: jest.fn(),
  };
  const customers = { findById: jest.fn() };
  const vehicles = { findById: jest.fn() };
  const parts = { decrementStock: jest.fn() };
  const listActive = { execute: jest.fn() };
  const unused = { execute: jest.fn() };

  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PassportModule],
      controllers: [ServiceOrdersController, PublicServiceOrdersController],
      providers: [
        JwtStrategy,
        UpdateStatusExternalUseCase,
        { provide: ConfigService, useValue: { get: () => SECRET } },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
        {
          provide: PrismaService,
          useValue: { $transaction: (run: () => unknown) => run() },
        },
        { provide: IServiceOrderRepository, useValue: serviceOrders },
        { provide: ICustomerRepository, useValue: customers },
        { provide: IVehicleRepository, useValue: vehicles },
        { provide: IPartRepository, useValue: parts },
        { provide: ListActiveServiceOrdersUseCase, useValue: listActive },
        { provide: CreateServiceOrderUseCase, useValue: unused },
        { provide: StartDiagnosisUseCase, useValue: unused },
        { provide: SendForApprovalUseCase, useValue: unused },
        { provide: ApproveQuoteUseCase, useValue: unused },
        { provide: RejectQuoteUseCase, useValue: unused },
        { provide: FinalizeServiceOrderUseCase, useValue: unused },
        { provide: DeliverServiceOrderUseCase, useValue: unused },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterAll(() => app.close());

  beforeEach(() => {
    jest.clearAllMocks();
    listActive.execute.mockResolvedValue([]);
    serviceOrders.findById.mockResolvedValue({ ...order });
    serviceOrders.updateStatus.mockImplementation(async (id, status) => ({
      ...order,
      id,
      status,
    }));
    customers.findById.mockResolvedValue({
      id: 'customer-1',
      name: 'John Doe',
      document: '12345678909',
    });
    vehicles.findById.mockResolvedValue({ id: 'vehicle-1', plate: 'ABC1D23' });
  });

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  describe('GET /admin/service-orders', () => {
    it('answers an admin token', async () => {
      await http()
        .get('/admin/service-orders')
        .set(bearer(adminToken))
        .expect(200);
      expect(listActive.execute).toHaveBeenCalledTimes(1);
    });

    it('rejects a customer token with 403', async () => {
      await http()
        .get('/admin/service-orders')
        .set(bearer(ownerToken))
        .expect(403);
      expect(listActive.execute).not.toHaveBeenCalled();
    });

    it.each([
      ['no token', undefined],
      [
        'a token signed with another secret',
        new JwtService({ secret: 'x'.repeat(32) }).sign({
          sub: 'user-1',
          type: 'admin',
        }),
      ],
      [
        'an expired token',
        sign({ sub: 'user-1', type: 'admin' }, { expiresIn: '-1m' }),
      ],
      ['a token without a type', sign({ sub: 'user-1', email: 'a@b.co' })],
      ['a token with an unknown type', sign({ sub: 'user-1', type: 'root' })],
    ])('rejects %s with 401', async (_label, token) => {
      const call = http().get('/admin/service-orders');
      if (token) call.set(bearer(token));

      await call.expect(401);
      expect(listActive.execute).not.toHaveBeenCalled();
    });
  });

  describe('POST /service-orders/:id/external-update', () => {
    const approve = { action: 'approve', source: 'email' };
    const update = (token?: string, body: object = approve) => {
      const call = http().post('/service-orders/order-1/external-update');
      if (token) call.set(bearer(token));
      return call.send(body);
    };

    it('rejects a request without a token with 401 and changes nothing', async () => {
      await update().expect(401);

      expect(serviceOrders.findById).not.toHaveBeenCalled();
      expect(serviceOrders.updateStatus).not.toHaveBeenCalled();
    });

    it('lets the customer who owns the order approve the quote', async () => {
      const response = await update(ownerToken).expect(201);

      expect(response.body.status).toBe(ServiceOrderStatus.InExecution);
      expect(parts.decrementStock).toHaveBeenCalledWith('part-1', 2);
    });

    it('answers 404 to another customer and changes nothing', async () => {
      await update(strangerToken).expect(404);

      expect(parts.decrementStock).not.toHaveBeenCalled();
      expect(serviceOrders.updateStatus).not.toHaveBeenCalled();
    });

    it('answers 403 when a customer tries an action of the shop', async () => {
      await update(ownerToken, { action: 'finalize', source: 'email' }).expect(
        403,
      );

      expect(serviceOrders.updateStatus).not.toHaveBeenCalled();
    });

    it('lets an admin run an action of the shop', async () => {
      serviceOrders.findById.mockResolvedValue({
        ...order,
        status: ServiceOrderStatus.InExecution,
      });

      const response = await update(adminToken, {
        action: 'finalize',
        source: 'webhook',
      }).expect(201);

      expect(response.body.status).toBe(ServiceOrderStatus.Finalized);
    });

    it('still validates the body', async () => {
      await update(ownerToken, { action: 'delete', source: 'email' }).expect(
        400,
      );
    });
  });

  describe('GET /service-orders/:id/status', () => {
    it('stays public: the customer document is the proof of ownership', async () => {
      const response = await http()
        .get('/service-orders/order-1/status')
        .query({ customerDocument: '123.456.789-09' })
        .expect(200);

      expect(response.body).toMatchObject({
        id: 'order-1',
        vehiclePlate: 'ABC1D23',
      });
    });

    it('answers 404 when the document does not match', async () => {
      await http()
        .get('/service-orders/order-1/status')
        .query({ customerDocument: '98765432100' })
        .expect(404);
    });
  });
});
