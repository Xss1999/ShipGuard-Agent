export function stableId(prefix: string, value: string | number | bigint): string {
  const normalized = String(value)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return `${prefix}_${normalized || "unknown"}`;
}

export function joinStableId(prefix: string, parts: Array<string | number | bigint>): string {
  return stableId(prefix, parts.join("_"));
}

