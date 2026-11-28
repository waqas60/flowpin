function isFeatureEnabled(flagName, defaultValue = false) {
  const overrides = window.__FLAG_OVERRIDES__ || {};

  if (Object.hasOwn(overrides, flagName)) {
    return overrides[flagName];
  }

  return defaultValue;
}

const container = document.getElementById('app');

container.textContent = isFeatureEnabled('new_checkout')
  ? 'New Checkout'
  : 'Old Checkout';
