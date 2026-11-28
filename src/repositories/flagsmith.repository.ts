import type { Environment, FeatureFlag, PrismaClient } from "@prisma/client";
import { getPrismaClient } from "../config/database.js";
import type { FlagsmithEnvironmentDto, FlagsmithFeatureDto } from "../types/flagsmith.js";

export interface FlagsmithRepository {
  syncEnvironments(
    projectId: number,
    environments: FlagsmithEnvironmentDto[]
  ): Promise<Environment[]>;
  findEnvironmentByFlagsmithId(flagsmithEnvId: number): Promise<Environment | null>;
  syncFeatures(projectId: number, features: FlagsmithFeatureDto[]): Promise<FeatureFlag[]>;
  upsertFeature(projectId: number, feature: FlagsmithFeatureDto): Promise<FeatureFlag>;
  findFeaturesByProject(projectId: number): Promise<FeatureFlag[]>;
}

export function createFlagsmithRepository(
  prisma: PrismaClient = getPrismaClient()
): FlagsmithRepository {
  return {
    async syncEnvironments(projectId, environments) {
      const results: Environment[] = [];
      for (const env of environments) {
        const record = await prisma.environment.upsert({
          where: { flagsmithEnvId: env.id },
          update: {
            flagsmithProjectId: env.project ?? projectId,
            name: env.name,
            description: env.description,
          },
          create: {
            flagsmithEnvId: env.id,
            flagsmithProjectId: env.project ?? projectId,
            name: env.name,
            description: env.description,
          },
        });
        results.push(record);
      }
      return results;
    },

    async findEnvironmentByFlagsmithId(flagsmithEnvId) {
      return prisma.environment.findUnique({ where: { flagsmithEnvId } });
    },

    async syncFeatures(projectId, features) {
      const results: FeatureFlag[] = [];
      for (const feature of features) {
        const record = await this.upsertFeature(projectId, feature);
        results.push(record);
      }
      return results;
    },

    async upsertFeature(projectId, feature) {
      const initialVal =
        feature.initialValue === null || feature.initialValue === undefined
          ? null
          : String(feature.initialValue);

      return prisma.featureFlag.upsert({
        where: { flagsmithFeatureId: feature.id },
        update: {
          flagsmithProjectId: feature.project ?? projectId,
          name: feature.name,
          description: feature.description,
          type: feature.type ?? "STANDARD",
          defaultEnabled: Boolean(feature.defaultEnabled),
          initialValue: initialVal,
          isArchived: Boolean(feature.isArchived),
        },
        create: {
          flagsmithFeatureId: feature.id,
          flagsmithProjectId: feature.project ?? projectId,
          name: feature.name,
          description: feature.description,
          type: feature.type ?? "STANDARD",
          defaultEnabled: Boolean(feature.defaultEnabled),
          initialValue: initialVal,
          isArchived: Boolean(feature.isArchived),
        },
      });
    },

    async findFeaturesByProject(projectId) {
      return prisma.featureFlag.findMany({
        where: { flagsmithProjectId: projectId },
        orderBy: { name: "asc" },
      });
    },
  };
}
