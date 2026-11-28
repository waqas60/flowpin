import type { Prisma, PrismaClient, WebhookDelivery } from "@prisma/client";
import { getPrismaClient } from "../config/database.js";

export interface CreateWebhookDeliveryInput {
  deliveryId: string;
  event: string;
  action?: string | null;
  repositoryId?: number | null;
  repositoryFullName?: string | null;
  status: "processed" | "ignored";
  summary: string;
  payload: Record<string, unknown>;
}

export interface WebhookDeliveryDto {
  id: number;
  deliveryId: string;
  event: string;
  action: string | null;
  repositoryFullName: string | null;
  status: string;
  summary: string | null;
  receivedAt: string;
}

export interface WebhookRepository {
  findByDeliveryId(deliveryId: string): Promise<WebhookDelivery | null>;
  createDelivery(data: CreateWebhookDeliveryInput): Promise<WebhookDelivery>;
  listRecentDeliveries(limit?: number): Promise<WebhookDeliveryDto[]>;
}

export function createWebhookRepository(
  prisma: PrismaClient = getPrismaClient()
): WebhookRepository {
  return {
    async findByDeliveryId(deliveryId) {
      return prisma.webhookDelivery.findUnique({ where: { deliveryId } });
    },

    async createDelivery(data) {
      return prisma.webhookDelivery.create({
        data: {
          deliveryId: data.deliveryId,
          event: data.event,
          action: data.action ?? null,
          repositoryId: data.repositoryId ?? null,
          repositoryFullName: data.repositoryFullName ?? null,
          status: data.status,
          summary: data.summary,
          payload: data.payload as Prisma.InputJsonValue,
        },
      });
    },

    async listRecentDeliveries(limit = 25) {
      const records = await prisma.webhookDelivery.findMany({
        orderBy: { receivedAt: "desc" },
        take: limit,
      });

      return records.map((record) => ({
        id: record.id,
        deliveryId: record.deliveryId,
        event: record.event,
        action: record.action,
        repositoryFullName: record.repositoryFullName,
        status: record.status,
        summary: record.summary,
        receivedAt: record.receivedAt.toISOString(),
      }));
    },
  };
}
