import { createHash } from "crypto";

export function generateFindingId(
  reportId: string,
  index: number,
  title: string
): string {
  const raw = `${reportId}:${index}:${title}`;
  const hash = createHash("sha256").update(raw).digest("hex").slice(0, 12);
  return `finding_${hash}`;
}
