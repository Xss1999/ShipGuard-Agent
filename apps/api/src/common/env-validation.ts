/**
 * Validates required and optional environment variables at startup.
 * Throws with clear error message if required vars are missing.
 * Logs warnings for missing optional vars.
 */
export function validateEnvironment(nodeEnv: string): void {
  const errors: string[] = [];
  const warnings: string[] = [];

  // Required in production
  const requiredInProduction = [
    "DATABASE_URL",
    "REDIS_URL",
    "SHIPGUARD_INTERNAL_API_TOKEN",
    "GITHUB_WEBHOOK_SECRET",
    "GITHUB_APP_ID",
    "GITHUB_PRIVATE_KEY",
    "SHIPGUARD_API_CORS_ORIGINS",
  ];

  // Always required (all environments)
  const alwaysRequired = [
    "DATABASE_URL",
    "REDIS_URL",
  ];

  // Optional but recommended
  const optional = [
    { name: "SENTRY_DSN", desc: "Sentry error tracking" },
    { name: "SHIPGUARD_ENCRYPTION_KEY", desc: "API key encryption at rest" },
    { name: "DEEPSEEK_API_KEY", desc: "LLM analysis" },
  ];

  // Check always required
  for (const varName of alwaysRequired) {
    if (!process.env[varName]?.trim()) {
      errors.push(`  - ${varName} (required)`);
    }
  }

  // Check production-only required
  if (nodeEnv === "production") {
    for (const varName of requiredInProduction) {
      if (!process.env[varName]?.trim() && !errors.some(e => e.includes(varName))) {
        errors.push(`  - ${varName} (required in production)`);
      }
    }
    // Warn about SESSION_SECRET in production
    if (!process.env["SESSION_SECRET"]?.trim()) {
      errors.push(`  - SESSION_SECRET (required in production for web auth)`);
    }
  }

  // Check optional
  for (const opt of optional) {
    if (!process.env[opt.name]?.trim()) {
      warnings.push(`  - ${opt.name} (optional: ${opt.desc})`);
    }
  }

  // Report
  if (warnings.length > 0) {
    console.warn(`[ShipGuard] Optional environment variables not set:\n${warnings.join("\n")}`);
  }

  if (errors.length > 0) {
    throw new Error(
      `[ShipGuard] Missing required environment variables:\n${errors.join("\n")}\n` +
      `Please set these variables before starting the service.`
    );
  }
}
