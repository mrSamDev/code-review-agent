import { getConfig } from "@/config";
import { createChildLogger } from "@/observability/logger";
import type { PlatformClient, ReviewRequest } from "@/platform/types";
import { type DiffChunk, type DiffHunk, parseDiff } from "@/review/diff-parser";

export type { ReviewRequest };

const logger = createChildLogger({ component: "review" });

const SKIP_EXTENSIONS = ["json", "other"];
export async function fetchAndParseDiff(
  platform: PlatformClient,
  diffHref: string
): Promise<DiffChunk[]> {
  if (!diffHref) throw new Error("diffHref missing");
  const rawDiff = await platform.fetchDiff(diffHref);

  const cfg = getConfig();
  if (rawDiff.length > cfg.MAX_DIFF_SIZE_BYTES) {
    throw new Error(
      `Diff too large: ${rawDiff.length} bytes exceeds max ${cfg.MAX_DIFF_SIZE_BYTES}`
    );
  }

  logger.info({ bytes: rawDiff.length }, "Fetched diff");

  const chunks = parseDiff(rawDiff);
  logger.info({ count: chunks.length }, "Parsed diff chunks");

  if (chunks.length > cfg.MAX_FILES_PER_REVIEW) {
    throw new Error(
      `Too many changed files: ${chunks.length} exceeds max ${cfg.MAX_FILES_PER_REVIEW}`
    );
  }

  if (chunks.length > 0) {
    logger.debug({ files: chunks.map((c) => c.filePath).join(", ") }, "Files in diff");
  }

  const splitChunks = splitLargeChunks(chunks, cfg.MAX_CHUNK_SIZE);
  if (splitChunks.length !== chunks.length) {
    logger.info({ original: chunks.length, split: splitChunks.length }, "Split large chunks");
  }

  return splitChunks;
}

function splitLargeChunks(chunks: DiffChunk[], maxChars: number): DiffChunk[] {
  const result: DiffChunk[] = [];

  for (const chunk of chunks) {
    if (chunk.raw.length <= maxChars) {
      result.push(chunk);
      continue;
    }

    const hunkGroups: DiffHunk[][] = [];
    let currentGroup: DiffHunk[] = [];
    let currentGroupSize = 0;

    for (const hunk of chunk.hunks) {
      const hunkSize =
        hunk.lines.reduce((acc, line) => acc + line.content.length, 0) + hunk.header.length;

      if (currentGroupSize + hunkSize > maxChars && currentGroup.length > 0) {
        hunkGroups.push(currentGroup);
        currentGroup = [];
        currentGroupSize = 0;
      }

      currentGroup.push(hunk);
      currentGroupSize += hunkSize;
    }

    if (currentGroup.length > 0) {
      hunkGroups.push(currentGroup);
    }

    for (let i = 0; i < hunkGroups.length; i++) {
      const group = hunkGroups[i];
      const raw =
        `diff --git a/${chunk.filePath} b/${chunk.filePath}\n` +
        group
          .map(
            (h) =>
              h.header +
              "\n" +
              h.lines
                .map((l: { type: string; content: string }) => {
                  if (l.type === "add") return `+${l.content}`;
                  if (l.type === "remove") return `-${l.content}`;
                  return ` ${l.content}`;
                })
                .join("\n")
          )
          .join("\n");

      result.push({
        filePath: chunk.filePath,
        fileType: chunk.fileType,
        isNew: chunk.isNew,
        isDeleted: chunk.isDeleted,
        hunks: group,
        raw,
      });
    }
  }

  return result;
}

export function filterReviewableChunks(chunks: DiffChunk[]): {
  reviewable: DiffChunk[];
  skipped: string[];
} {
  const reviewable = chunks.filter((c) => !SKIP_EXTENSIONS.includes(c.fileType));
  const skipped = chunks.filter((c) => SKIP_EXTENSIONS.includes(c.fileType)).map((c) => c.filePath);

  if (skipped.length > 0) {
    logger.info({ skipped: skipped.join(", ") }, "Skipped non-reviewable files");
  }

  if (reviewable.length === 0) {
    logger.info("No reviewable files found");
  }

  return { reviewable, skipped };
}
