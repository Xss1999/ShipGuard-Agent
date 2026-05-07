const REDACTION_PATTERNS: Array<[RegExp, string]> = [
  [/(gh[pousr]_[A-Za-z0-9_]+)/g, "[REDACTED]"],
  [/(sk-[A-Za-z0-9_-]{12,})/g, "[REDACTED]"],
  [/(postgres(?:ql)?:\/\/)[^\s'"]+/gi, "$1[REDACTED]"],
  [/(redis:\/\/)[^\s'"]+/gi, "$1[REDACTED]"],
  [/((?:api[_-]?key|token|secret|password)\s*[=:]\s*)[^\s'"]+/gi, "$1[REDACTED]"],
  [/(-----BEGIN [^-]+ PRIVATE KEY-----)[\s\S]*?(-----END [^-]+ PRIVATE KEY-----)/g, "$1\n[REDACTED]\n$2"]
];

export function redactSecrets(value: string): string {
  return REDACTION_PATTERNS.reduce(
    (current, [pattern, replacement]) => current.replace(pattern, replacement),
    value
  );
}
