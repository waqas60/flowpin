import { getFlag } from "../utils/featureFlags";

export function UnusedFeature() {
  if (getFlag("unused_feature")) {
    return "<div>Legacy Experimental Banner</div>";
  }
  return null;
}
