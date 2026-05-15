/**
 * Validates required environment variables at Worker startup.
 * Throws with clear error message if required vars are missing.
 * Worker only requires DATABASE_URL and REDIS_URL.
 */
export function validateWorkerEnvironment(): void {
  const errors: string[] = [];

  const required = ["DATABASE_URL", "REDIS_URL"];

  for (const varName of required) {
    if (!process.env[varName]?.trim()) {
      errors.push(`  - ${varName} (required)`);
    }
  }

  if (errors.length > 0) {
    throw new Error(
      `[ShipGuard Worker] Missing required environment variables:\n${errors.join("\n")}\n` +
      `Please set these variables before starting the service.`
    );
  }
}
