/**
 * Validates required environment variables at Agent Runner startup.
 * Throws with clear error message if required vars are missing.
 * Agent Runner only requires DATABASE_URL and REDIS_URL.
 */
export function validateAgentRunnerEnvironment(): void {
  const errors: string[] = [];

  const required = ["DATABASE_URL", "REDIS_URL"];

  for (const varName of required) {
    if (!process.env[varName]?.trim()) {
      errors.push(`  - ${varName} (required)`);
    }
  }

  if (errors.length > 0) {
    throw new Error(
      `[ShipGuard Agent Runner] Missing required environment variables:\n${errors.join("\n")}\n` +
      `Please set these variables before starting the service.`
    );
  }
}
