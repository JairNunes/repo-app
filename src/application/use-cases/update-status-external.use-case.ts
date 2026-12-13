import { Injectable, Inject } from '@nestjs/common';
import { IServiceOrderRepository } from '../ports/service-order.repository.interface';
import { IPartRepository } from '../ports/part.repository.interface';
import {
  IServiceOrderRepository as IServiceOrderToken,
  IPartRepository as IPartToken,
} from '../ports/tokens';
import { ServiceOrder } from '@/domain/service-orders/service-order.entity';
import {
  NotFoundError,
  BusinessRuleViolationError,
  ForbiddenError,
} from '@/shared/errors/domain.error';
import { ServiceOrderStatus } from '@/domain/service-orders/service-order-status.enum';
import { PrismaService } from '@/infrastructure/prisma/prisma.service';

export type ExternalAction =
  | 'approve'
  | 'reject'
  | 'start-diagnosis'
  | 'finalize'
  | 'deliver';

/** Who is asking for the change, taken from the JWT by the controller. */
export type ExternalActor =
  | { type: 'admin' }
  | { type: 'customer'; customerId: string };

/** A customer decides on the quote. Everything else is the shop's job. */
export const CUSTOMER_ACTIONS: readonly ExternalAction[] = [
  'approve',
  'reject',
];

export interface UpdateStatusExternalInput {
  serviceOrderId: string;
  action: ExternalAction;
  source: string;
  actor: ExternalActor;
}

@Injectable()
export class UpdateStatusExternalUseCase {
  constructor(
    @Inject(IServiceOrderToken)
    private readonly serviceOrderRepository: IServiceOrderRepository,
    @Inject(IPartToken) private readonly partRepository: IPartRepository,
    private readonly prisma: PrismaService,
  ) {}

  async execute(input: UpdateStatusExternalInput) {
    const { actor } = input;

    if (actor.type === 'customer' && !CUSTOMER_ACTIONS.includes(input.action)) {
      throw new ForbiddenError('Customers can only approve or reject a quote');
    }

    const data = await this.serviceOrderRepository.findById(
      input.serviceOrderId,
    );
    // An order that belongs to someone else is reported as missing, so the
    // response does not confirm that the ID exists.
    if (
      !data ||
      (actor.type === 'customer' && data.customerId !== actor.customerId)
    ) {
      throw new NotFoundError('Service order not found');
    }

    const serviceOrder = new ServiceOrder(data);

    switch (input.action) {
      case 'start-diagnosis':
        serviceOrder.startDiagnosis();
        return this.serviceOrderRepository.updateStatus(
          input.serviceOrderId,
          ServiceOrderStatus.InDiagnosis,
          { diagnosisStartedAt: serviceOrder.diagnosisStartedAt },
        );

      case 'approve':
        serviceOrder.approve();
        return this.prisma.$transaction(async () => {
          for (const part of data.parts) {
            await this.partRepository.decrementStock(
              part.partId,
              part.quantity,
            );
          }
          return this.serviceOrderRepository.updateStatus(
            input.serviceOrderId,
            ServiceOrderStatus.InExecution,
            { executionStartedAt: serviceOrder.executionStartedAt },
          );
        });

      case 'reject':
        serviceOrder.reject();
        return this.serviceOrderRepository.updateStatus(
          input.serviceOrderId,
          ServiceOrderStatus.InDiagnosis,
        );

      case 'finalize':
        serviceOrder.finalize();
        return this.serviceOrderRepository.updateStatus(
          input.serviceOrderId,
          ServiceOrderStatus.Finalized,
          { finalizedAt: serviceOrder.finalizedAt },
        );

      case 'deliver':
        serviceOrder.deliver();
        return this.serviceOrderRepository.updateStatus(
          input.serviceOrderId,
          ServiceOrderStatus.Delivered,
          { deliveredAt: serviceOrder.deliveredAt },
        );

      default:
        throw new BusinessRuleViolationError(`Unknown action: ${input.action}`);
    }
  }
}
