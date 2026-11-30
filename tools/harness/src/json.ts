// Returns the value as a plain JSON object, or null when it is anything else
export function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

// Returns the value when it is a string, else null
export function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

// Returns the value when it is a finite number, else null
export function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// Returns the value when it is an array, else an empty array
export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
