const REDACTION_PATTERNS: { regex: RegExp; replacement: string }[] = [
  { regex: /-----BEGIN\s+(?:RSA\s+)?PRIVATE\s+KEY-----[\s\S]*?-----END\s+(?:RSA\s+)?PRIVATE\s+KEY-----/g, replacement: "[REDACTED: PRIVATE KEY]" },
  { regex: /ghp_[A-Za-z0-9_]{36,}/g, replacement: "[REDACTED: GITHUB TOKEN]" },
  { regex: /ghs_[A-Za-z0-9_]{36,}/g, replacement: "[REDACTED: GITHUB SECRET]" },
  { regex: /github_pat_[A-Za-z0-9_]{36,}/g, replacement: "[REDACTED: GITHUB PAT]" },
  { regex: /sk-[A-Za-z0-9]{32,}/g, replacement: "[REDACTED: API KEY]" },
  { regex: /Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, replacement: "Bearer [REDACTED]" },
  { regex: /(authorization|auth\S*)\s*[:=]\s*(?!Bearer\b)[^\s,;]+/gi, replacement: "$1: [REDACTED]" },
  { regex: /(x-api-key|x-secret|api[_-]?key|secret[_-]?key)\s*[:=]\s*[^\s,;]+/gi, replacement: "$1: [REDACTED]" },
  { regex: /postgresql:\/\/[^:@\s]+:[^@\s]+@/gi, replacement: "postgresql://[REDACTED]:[REDACTED]@" },
  { regex: /redis:\/\/[^:@\s]+:[^@\s]+@/gi, replacement: "redis://[REDACTED]:[REDACTED]@" },
  { regex: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, replacement: "[REDACTED: JWT]" },
  { regex: /(password|passwd|pwd)\s*[:=]\s*[^\s,;]+/gi, replacement: "$1: [REDACTED]" },
  { regex: /(token|secret)\s*[:=]\s*[^\s,;]{12,}/gi, replacement: "$1: [REDACTED]" },
  { regex: /ssh-[a-z0-9]+\s+[A-Za-z0-9+/=]{20,}/g, replacement: "[REDACTED: SSH KEY]" },
];

export function redactSecrets(value: string): string {
  let result = value;
  for (const pattern of REDACTION_PATTERNS) {
    result = result.replace(pattern.regex, pattern.replacement);
  }
  return result;
}

export function redactRecord(value: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value)) {
    if (typeof val === "string") {
      result[key] = redactSecrets(val);
    } else if (Array.isArray(val)) {
      result[key] = val.map((item) => {
        if (typeof item === "string") return redactSecrets(item);
        if (typeof item === "object" && item !== null && !Array.isArray(item)) {
          return redactRecord(item as Record<string, unknown>);
        }
        return item;
      });
    } else if (typeof val === "object" && val !== null) {
      result[key] = redactRecord(val as Record<string, unknown>);
    } else {
      result[key] = val;
    }
  }
  return result;
}

export function redactJsonStringify(value: unknown): string {
  return redactSecrets(JSON.stringify(value));
}
