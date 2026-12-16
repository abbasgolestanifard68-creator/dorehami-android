export function hasAllRequiredCapabilities(
  available: Iterable<string>,
  required: readonly string[],
): boolean {
  const granted = available instanceof Set ? available : new Set(available);
  return required.every((capability) => granted.has(capability));
}
