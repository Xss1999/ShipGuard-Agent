const REDACTION_PATTERNS: Array<[RegExp, string]> = [
  // GitHub tokens (personal, OAuth, app, refresh, user-to-server)
  [/(gh[pousr]_[A-Za-z0-9_]+)/g, "[REDACTED]"],
  // OpenAI / DeepSeek / generic API keys
  [/(sk-[A-Za-z0-9_-]{12,})/g, "[REDACTED]"],
  // AWS access keys
  [/(AKIA[A-Z0-9]{16})/g, "[REDACTED]"],
  // AWS secret keys (40-char base64 after known prefix patterns)
  [/((?:aws[_-]?secret[_-]?access[_-]?key|AWS_SECRET_ACCESS_KEY)\s*[=:]\s*)[A-Za-z0-9/+=]{40}/gi, "$1[REDACTED]"],
  // Database URLs
  [/(postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^\s'"]+/gi, "$1://[REDACTED]"],
  // Redis URLs
  [/(redis:\/\/)[^\s'"]+/gi, "$1[REDACTED]"],
  // Generic key=value secrets
  [/((?:api[_-]?key|token|secret|password|auth[_-]?token|access[_-]?key|private[_-]?key)\s*[=:]\s*)[^\s'"]+/gi, "$1[REDACTED]"],
  // PEM private keys
  [/(-----BEGIN [^-]+ PRIVATE KEY-----)[\s\S]*?(-----END [^-]+ PRIVATE KEY-----)/g, "$1\n[REDACTED]\n$2"],
  // JWT tokens (three base64url segments separated by dots)
  [/(eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/g, "[REDACTED]"],
  // ShipGuard internal token
  [/((?:shipguard[_-]?internal[_-]?(?:api[_-]?)?token|SHIPGUARD_INTERNAL_API_TOKEN)\s*[=:]\s*)[^\s'"]+/gi, "$1[REDACTED]"]
];

export function redactSecrets(value: string): string {
  return REDACTION_PATTERNS.reduce(
    (current, [pattern, replacement]) => current.replace(pattern, replacement),
    value
  );
}
