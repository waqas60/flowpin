/**
 * Fixture helper module for FlowPin self-testing.
 * Note: commented references and plain strings below are intentionally ignored by the scanner.
 */

// flagsmith.hasFeature("commented_out_flag")
export const APP_TITLE = "new_dashboard";

export const flagsmith = {
  hasFeature(flagName: string): boolean {
    return flagName.length > 0;
  },
  getValue(flagName: string): string | null {
    return flagName ? "default" : null;
  },
};

export function hasFeature(flagName: string): boolean {
  return flagsmith.hasFeature(flagName);
}

export function isFeatureEnabled(flagName: string): boolean {
  return flagsmith.hasFeature(flagName);
}

export function checkFeature(flagName: string): boolean {
  return flagsmith.hasFeature(flagName);
}

export function getFeatureValue(flagName: string): string | null {
  return flagsmith.getValue(flagName);
}

export function getFlag(flagName: string): boolean {
  return flagsmith.hasFeature(flagName);
}

export function useFlags(flagNames: string[]): Record<string, { enabled: boolean }> {
  const result: Record<string, { enabled: boolean }> = {};
  for (const name of flagNames) {
    result[name] = { enabled: flagsmith.hasFeature(name) };
  }
  return result;
}
