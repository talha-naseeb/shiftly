import { Injectable } from '@nestjs/common';
import { IntegrationOutboxEvent, IntegrationProvider } from '@prisma/client';

/**
 * A provider's outbound delivery step. Implementations perform the side effect
 * only: the queue owns the row status, the attempt counter and the retry clock.
 */
export abstract class OutboxDeliveryHandler {
  abstract readonly providers: IntegrationProvider[];

  /** Resolve with the upstream message id, or throw to schedule a retry. */
  abstract deliver(event: IntegrationOutboxEvent): Promise<string | null>;
}

/**
 * Handlers register themselves from their own module, which keeps QueueModule out
 * of the import cycle those modules would otherwise create by importing it.
 */
@Injectable()
export class OutboxHandlerRegistry {
  private readonly handlers = new Map<IntegrationProvider, OutboxDeliveryHandler>();

  register(handler: OutboxDeliveryHandler): void {
    for (const provider of handler.providers) {
      this.handlers.set(provider, handler);
    }
  }

  get(provider: IntegrationProvider): OutboxDeliveryHandler | null {
    return this.handlers.get(provider) ?? null;
  }

  providers(): IntegrationProvider[] {
    return Array.from(this.handlers.keys());
  }
}
