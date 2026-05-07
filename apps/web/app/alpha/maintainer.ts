export function parseAlphaMaintainers(value: string | undefined): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((login) => login.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function configuredAlphaMaintainers(): Set<string> {
  return parseAlphaMaintainers(process.env.ALPHA_MAINTAINER_LOGINS);
}

export function isAlphaMaintainer(
  githubLogin: string,
  maintainers = configuredAlphaMaintainers(),
  nodeEnv = process.env.NODE_ENV
): boolean {
  if (maintainers.size === 0) {
    return nodeEnv !== "production";
  }
  return maintainers.has(githubLogin.trim().toLowerCase());
}
