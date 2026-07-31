import type { PlatformClient } from "@/platform/types";

export async function handleNoReviewableFiles(
  platform: PlatformClient,
  repo: string,
  prId: number
): Promise<void> {
  await platform.createComment(
    repo,
    prId,
    "## AI Review Complete\n\nNo code changes detected that require review. ✅"
  );
}
