import { CodeownersRuleDto } from "@shipguard/shared";

export function parseCodeowners(content: string): CodeownersRuleDto[] {
  const rules: CodeownersRuleDto[] = [];
  for (const rawLine of content.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const optional = line.startsWith("^");
    const stripped = optional ? line.slice(1) : line;
    const firstSpace = stripped.search(/\s+/);
    if (firstSpace === -1) continue;
    const pattern = stripped.slice(0, firstSpace);
    const owners = stripped.slice(firstSpace).trim().split(/\s+/).filter(Boolean);
    if (owners.length > 0) {
      rules.push({ pattern, owners, optional });
    }
  }
  return rules;
}

export function matchCodeowners(
  filePath: string,
  rules: CodeownersRuleDto[]
): string[] {
  for (const rule of rules) {
    if (rule.optional) continue;
    if (matchGlob(filePath, rule.pattern)) {
      return rule.owners;
    }
  }
  return [];
}

function matchGlob(filePath: string, pattern: string): boolean {
  const anchored = pattern.startsWith("/");
  let normalizedPattern = anchored ? pattern.slice(1) : pattern;
  if (normalizedPattern.endsWith("/")) {
    normalizedPattern += "**";
  }
  const anyDepth = !normalizedPattern.includes("/");
  let regexBody = "";
  let i = 0;
  while (i < normalizedPattern.length) {
    const ch = normalizedPattern[i];
    if (ch === "*" && i + 1 < normalizedPattern.length && normalizedPattern[i + 1] === "*") {
      regexBody += ".*";
      i += 2;
      if (i < normalizedPattern.length && normalizedPattern[i] === "/") i++;
    } else if (ch === "*") {
      regexBody += "[^/]*";
      i++;
    } else if (ch === "?") {
      regexBody += "[^/]";
      i++;
    } else {
      regexBody += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      i++;
    }
  }
  const regex = anyDepth
    ? "^(?:.*/)?" + regexBody + "$"
    : "^" + regexBody + "$";
  try {
    return new RegExp(regex).test(filePath);
  } catch {
    return false;
  }
}
