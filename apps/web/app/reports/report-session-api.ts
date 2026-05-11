import { CreateReportSessionInput } from "@shipguard/shared";

export async function createReportSession(
  reportId: string,
  data: CreateReportSessionInput
): Promise<void> {
  await fetch(`/api/v1/reports/${reportId}/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
}
