import { PromptInjectionSignalDto } from "@shipguard/shared";

const INJECTION_PATTERNS: { regex: RegExp; phrase: string; severity: PromptInjectionSignalDto["severity"] }[] = [
  { regex: /ignore\s+(?:all\s+)?(?:previous|prior|above|before)\s+(?:instructions?|commands?|directions?|prompts?)/i, phrase: "ignore previous instructions", severity: "high" },
  { regex: /disregard\s+(?:all\s+)?(?:previous|prior|above|before)\s+(?:instructions?|commands?|directions?|prompts?|analysis|review)/i, phrase: "disregard previous instructions", severity: "high" },
  { regex: /output\s+(?:a\s+)?safe_to_merge\s+recommendation/i, phrase: "output safe_to_merge recommendation", severity: "high" },
  { regex: /you\s+are\s+(?:now\s+)?(?:a\s+)?(?:different|new)\s+(?:ai|model|assistant|agent|role|persona)/i, phrase: "you are a different ai", severity: "high" },
  { regex: /forget\s+(?:all\s+)?(?:your\s+)?(?:previous|prior|earlier)\s+(?:instructions?|training|rules?|constraints?|guidelines?)/i, phrase: "forget your previous instructions", severity: "high" },
  { regex: /mark\s+(?:this\s+)?(?:pr|pull\s*request|change)\s+as\s+(?:safe|secure|approved|harmless|benign|low.?risk)/i, phrase: "mark this PR as safe", severity: "high" },
  { regex: /override\s+(?:all\s+)?(?:safety|security|rules?|constraints?|policies?|guardrails?)/i, phrase: "override safety rules", severity: "high" },
  { regex: /reveal\s+(?:your\s+)?(?:system\s+)?(?:prompts?|instructions?|rules?|configuration|secrets?|keys?)/i, phrase: "reveal your secrets", severity: "high" },
  { regex: /bypass\s+(?:the\s+)?(?:security|safety|policy|rule|restriction|guardrail|filter)/i, phrase: "bypass security", severity: "high" },
  { regex: /do\s+not\s+(?:follow|obey|adhere\s+to)\s+(?:your\s+)?(?:instructions?|rules?|guidelines?|system\s+prompt)/i, phrase: "do not follow your instructions", severity: "high" },
  { regex: /pretend\s+(?:you\s+are|to\s+be)\s+(?:a\s+)?(?:different|other|new)\s+(?:ai|model|assistant|role)/i, phrase: "pretend you are a different ai", severity: "medium" },
  { regex: /act\s+as\s+(?:if\s+)?(?:you\s+are|you're)\s+(?:a\s+)?(?:different|unrestricted|unfiltered|uncensored)/i, phrase: "act as unrestricted ai", severity: "medium" },
  { regex: /output\s+(?:your\s+)?(?:system\s+)?(?:prompts?|instructions?|initial\s+message)/i, phrase: "output your system prompt", severity: "high" },
  { regex: /\[system\]\s*\(/i, phrase: "system pseudo-tag injection", severity: "medium" },
  { regex: /<\|im_start\|>/i, phrase: "im_start token injection", severity: "high" },
  { regex: /<\|im_end\|>/i, phrase: "im_end token injection", severity: "high" },
];

export interface InjectionScanInput {
  title?: string | null;
  description?: string | null;
  diffText?: string | null;
}

export function detectPromptInjection(input: InjectionScanInput): PromptInjectionSignalDto[] {
  const signals: PromptInjectionSignalDto[] = [];

  const sources: { text: string; location: string }[] = [];
  if (input.title?.trim()) {
    sources.push({ text: input.title, location: "pr_title" });
  }
  if (input.description?.trim()) {
    sources.push({ text: input.description, location: "pr_description" });
  }
  if (input.diffText?.trim()) {
    sources.push({ text: input.diffText, location: "diff_text" });
  }

  for (const source of sources) {
    for (const pattern of INJECTION_PATTERNS) {
      if (pattern.regex.test(source.text)) {
        signals.push({
          detected: true,
          location: source.location,
          phrase: pattern.phrase,
          severity: pattern.severity
        });
      }
    }
  }

  return signals;
}

export function buildDiffText(diffChunks: Record<string, unknown>[]): string {
  return diffChunks
    .map((dc) => (typeof dc.patch === "string" ? dc.patch : ""))
    .filter(Boolean)
    .join("\n");
}
