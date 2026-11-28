export interface RawFlagsmithProject {
  id: number;
  name: string;
  uuid?: string | null;
  organisation?: number | null;
  hide_disabled_flags?: boolean | null;
}

export interface RawFlagsmithEnvironment {
  id: number;
  name: string;
  api_key?: string;
  description?: string | null;
  project?: number | null;
}

export interface RawFlagsmithFeature {
  id: number;
  name: string;
  description?: string | null;
  type?: string | null;
  default_enabled?: boolean | null;
  initial_value?: string | number | boolean | null;
  created_date?: string | null;
  project?: number | null;
  is_archived?: boolean | null;
  tags?: number[];
}

export interface RawFlagsmithFeatureState {
  id: number;
  feature: number;
  environment?: number | null;
  enabled: boolean;
  feature_state_value?: string | number | boolean | null;
  feature_segment?: number | null;
  identity?: number | null;
}

export interface FlagsmithProjectDto {
  id: number;
  name: string;
  uuid: string | null;
  organisation: number | null;
  hideDisabledFlags: boolean | null;
}

export interface FlagsmithEnvironmentDto {
  id: number;
  name: string;
  description: string | null;
  project: number | null;
}

export interface FlagsmithFeatureDto {
  id: number;
  name: string;
  description: string | null;
  type: string | null;
  defaultEnabled: boolean | null;
  initialValue: string | number | boolean | null;
  createdDate: string | null;
  project: number | null;
  isArchived: boolean | null;
  tags: number[];
}

export interface FlagsmithFeatureStateDto {
  id: number;
  feature: number;
  environment: number | null;
  enabled: boolean;
  featureStateValue: string | number | boolean | null;
  featureSegment: number | null;
  identity: number | null;
}

export interface FlagsmithOverviewDto {
  project: FlagsmithProjectDto;
  environments: FlagsmithEnvironmentDto[];
  features: FlagsmithFeatureDto[];
}

export interface CreateFeatureInput {
  name: string;
  description?: string | null;
  type?: "STANDARD" | "MULTIVARIATE";
  defaultEnabled?: boolean;
  initialValue?: string | number | boolean | null;
}

export interface UpdateFeatureInput {
  name?: string;
  description?: string | null;
  defaultEnabled?: boolean;
  initialValue?: string | number | boolean | null;
  isArchived?: boolean;
}

export interface UpdateFeatureStateInput {
  enabled?: boolean;
  featureStateValue?: string | number | boolean | null;
}
