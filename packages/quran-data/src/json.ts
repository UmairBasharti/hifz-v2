// Narrowing helpers for JSON read from disk

// The value as a plain object, or null
export function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

// The value as a string, or null
export function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

// The value as a finite number, or null
export function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// The value as an array, or an empty array
export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
