import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { eq, sql } from "drizzle-orm";
import { authors, findingOutcomes, findings, retrievalLog } from "../../src/memory/schema.ts";
import { getTestDb, startTestContainers, stopTestContainers } from "./test-helpers.ts";

function messageHash(message: string): string {
  return createHash("sha256").update(message.trim().replace(/\s+/g, " ")).digest("hex");
}

describe("Findings storage and outcomes", () => {
  before(async () => {
    await startTestContainers();
  });

  after(async () => {
    await stopTestContainers();
  });

  describe("S1-T01: Postgres-backed findings storage", () => {
    it("insertFinding writes to Postgres and returns finding with UUID", async () => {
      const db = getTestDb();
      const input = {
        repo: "test/repo",
        prId: "123",
        commitSha: "abc123",
        filePath: "src/index.ts",
        lineRangeStart: 10,
        lineRangeEnd: 15,
        category: "bug",
        severity: "high",
        message: "Null check missing",
        messageHash: messageHash("Null check missing"),
      };

      const result = await db.insert(findings).values(input).returning();

      assert.strictEqual(result.length, 1);
      assert.ok(result[0].id);
      assert.strictEqual(result[0].repo, "test/repo");
      assert.strictEqual(result[0].prId, "123");
      assert.strictEqual(result[0].commitSha, "abc123");
    });

    it("findings table enforces unique constraint on (repo, pr_id, commit_sha, file_path, line_range_start, line_range_end, message)", async () => {
      const db = getTestDb();
      const base = {
        repo: "test/repo",
        prId: "unique-test",
        commitSha: "abc123",
        filePath: "src/index.ts",
        lineRangeStart: 10,
        lineRangeEnd: 15,
        category: "bug",
        severity: "high",
        message: "Duplicate test",
        messageHash: messageHash("Duplicate test"),
      };

      await db.insert(findings).values(base).returning();

      try {
        await db.insert(findings).values(base).returning();
        assert.fail("Should have thrown a unique constraint violation");
      } catch (err: unknown) {
        const e = err as { code?: string; cause?: { code?: string } };
        assert.ok(
          e.code === "23505" || e.cause?.code === "23505" || String(e).includes("duplicate"),
          `Expected unique violation, got: ${e}`
        );
      }
    });

    it("findings can store and retrieve embedding vectors", async () => {
      const db = getTestDb();
      const embedding = Array.from({ length: 768 }, (_, i) => i / 768);

      const result = await db
        .insert(findings)
        .values({
          repo: "test/repo",
          prId: "emb-test",
          commitSha: "def456",
          filePath: "src/foo.ts",
          lineRangeStart: 1,
          lineRangeEnd: 5,
          category: "security",
          severity: "critical",
          message: "SQL injection risk",
          messageHash: messageHash("SQL injection risk"),
          messageEmbedding: embedding,
        })
        .returning();

      assert.strictEqual(result.length, 1);
      assert.ok(result[0].id);
    });
  });

  describe("S1-T02: findings retrieval by PR", () => {
    it("findings queryable by repo and pr_id", async () => {
      const db = getTestDb();
      const prId = "retrieval-test";

      await db.insert(findings).values([
        {
          repo: "test/repo",
          prId,
          commitSha: "abc",
          filePath: "src/a.ts",
          category: "bug",
          severity: "low",
          message: "Test A",
          messageHash: messageHash("Test A"),
        },
        {
          repo: "test/repo",
          prId,
          commitSha: "abc",
          filePath: "src/b.ts",
          category: "style",
          severity: "info",
          message: "Test B",
          messageHash: messageHash("Test B"),
        },
      ]);

      const rows = await db
        .select()
        .from(findings)
        .where(sql`${findings.repo} = 'test/repo' AND ${findings.prId} = ${prId}`);

      assert.strictEqual(rows.length, 2);
    });
  });

  describe("S1-T03: Postgres-backed finding outcomes", () => {
    it("findingOutcomes stores transitions and timestamps", async () => {
      const db = getTestDb();

      const finding = await db
        .insert(findings)
        .values({
          repo: "test/outcome",
          prId: "1",
          commitSha: "abc",
          filePath: "src/x.ts",
          category: "bug",
          severity: "high",
          message: "Outcome test",
          messageHash: messageHash("Outcome test"),
        })
        .returning();

      const outcome = await db
        .insert(findingOutcomes)
        .values({
          findingId: finding[0].id,
          status: "pending",
          resolvedAt: null,
          resolverUser: null,
          replyCount: 0,
          pollCount: 0,
          lastPolledAt: null,
        })
        .returning();

      assert.ok(outcome[0].id);
      assert.strictEqual(outcome[0].status, "pending");
      assert.strictEqual(outcome[0].findingId, finding[0].id);
    });
  });

  describe("S1-T04: Authors table", () => {
    it("authors can be created and queried", async () => {
      const db = getTestDb();
      const result = await db
        .insert(authors)
        .values({
          bitbucketUsername: "testuser",
          displayName: "Test User",
          isBot: false,
        })
        .returning();

      assert.ok(result[0].id);
      assert.strictEqual(result[0].bitbucketUsername, "testuser");

      const found = await db
        .select()
        .from(authors)
        .where(eq(authors.bitbucketUsername, "testuser"));
      assert.strictEqual(found.length, 1);
    });

    it("authors has unique constraint on bitbucket_username", async () => {
      const db = getTestDb();
      await db.insert(authors).values({
        bitbucketUsername: "unique-user",
        displayName: "First",
      });

      try {
        await db.insert(authors).values({
          bitbucketUsername: "unique-user",
          displayName: "Second",
        });
        assert.fail("Should have thrown unique constraint violation");
      } catch (err: unknown) {
        const e = err as { code?: string; cause?: { code?: string } };
        assert.ok(
          e.code === "23505" || e.cause?.code === "23505" || String(e).includes("duplicate")
        );
      }
    });
  });

  describe("S1-T05: Retrieval log", () => {
    it("retrievalLog stores query metadata", async () => {
      const db = getTestDb();
      const result = await db
        .insert(retrievalLog)
        .values({
          prId: "log-test-1",
          repo: "test/repo",
          activeAtomIds: ["atom-1", "atom-2"],
          shadowAtomIds: [],
          rejectedItems: [],
          contextTokenCount: 500,
        })
        .returning();

      assert.ok(result[0].id);
      assert.strictEqual(result[0].prId, "log-test-1");
      assert.strictEqual(result[0].contextTokenCount, 500);
    });
  });
});
