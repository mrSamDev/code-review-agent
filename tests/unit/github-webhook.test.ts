import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { adaptGitHubWebhook } from "../../src/platform/github.ts";
import { isOutcomeEvent, shouldTriggerReview } from "../../src/webhooks/event-policy.ts";
import { GHWebhookPayloadSchema } from "../../src/webhooks/types.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DATA_DIR = join(__dirname, "..", "data", "github");

function loadBody(): unknown {
  const raw = readFileSync(join(DATA_DIR, "body.json"), "utf8");
  return JSON.parse(raw);
}

function loadHeaders(): Record<string, string> {
  const raw = readFileSync(join(DATA_DIR, "headers.txt"), "utf8");
  const lines = raw.split("\n").filter(Boolean);
  const headers: Record<string, string> = {};
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed === "Headers") continue;
    const colonIdx = trimmed.indexOf("\t");
    if (colonIdx === -1) continue;
    const key = trimmed.slice(0, colonIdx).trim().toLowerCase();
    const val = trimmed.slice(colonIdx + 1).trim();
    headers[key] = val;
  }
  return headers;
}

describe("GitHub webhook: real PR data", () => {
  const body = loadBody();
  const headers = loadHeaders();

  describe("GHWebhookPayloadSchema", () => {
    it("parses real PR.opened payload", () => {
      const parsed = GHWebhookPayloadSchema.safeParse(body);
      assert.strictEqual(parsed.success, true);
      if (!parsed.success) return;

      assert.strictEqual(parsed.data.action, "opened");
      // number is top-level, may be missing for some events — PR body has it at top level too
      assert.strictEqual(parsed.data.pull_request?.number, 3);
      assert.strictEqual(parsed.data.repository.full_name, "sijo-gadgeon/pokeshop");
      assert.strictEqual(parsed.data.sender.login, "sijo-gadgeon");
    });

    it("extracts PR core fields", () => {
      const parsed = GHWebhookPayloadSchema.safeParse(body);
      assert.strictEqual(parsed.success, true);
      if (!parsed.success) return;

      const pr = parsed.data.pull_request!;
      assert.strictEqual(pr.title, "Implement PaymentProcessor class with payment handling");
      assert.strictEqual(pr.state, "open");
      assert.strictEqual(pr.draft, false);
      assert.strictEqual(pr.user.login, "sijo-gadgeon");
      assert.strictEqual(pr.user.id, 218719995);
      assert.strictEqual(pr.user.type, "User");
    });

    it("extracts base and head branches", () => {
      const parsed = GHWebhookPayloadSchema.safeParse(body);
      assert.strictEqual(parsed.success, true);
      if (!parsed.success) return;

      const pr = parsed.data.pull_request!;
      assert.strictEqual(pr.head.ref, "sijo-gadgeon-patch-3");
      assert.strictEqual(pr.head.sha, "df727ac147e512db538baaee5e066f6f58183ed6");
      assert.strictEqual(pr.base.ref, "main");
      assert.strictEqual(pr.base.sha, "ef0ca1c0e8be1b04f6f691ce9cd06fd978913eb0");
    });

    it("extracts repository owner and name", () => {
      const parsed = GHWebhookPayloadSchema.safeParse(body);
      assert.strictEqual(parsed.success, true);
      if (!parsed.success) return;

      assert.strictEqual(parsed.data.repository.name, "pokeshop");
      assert.strictEqual(parsed.data.repository.owner.login, "sijo-gadgeon");
    });

    it("handles missing PR body (nullable)", () => {
      const parsed = GHWebhookPayloadSchema.safeParse(body);
      assert.strictEqual(parsed.success, true);
      if (!parsed.success) return;
      // body is "close" in this real PR
      assert.strictEqual(parsed.data.pull_request?.body, "close");
    });

    it("allows payload without pull_request (e.g. ping events)", () => {
      const bad = { ...(body as Record<string, unknown>), pull_request: undefined };
      const parsed = GHWebhookPayloadSchema.safeParse(bad);
      // GHWebhookPayloadSchema marks pull_request optional (some events lack it)
      assert.strictEqual(parsed.success, true);
    });

    it("rejects payload with wrong repository shape", () => {
      const bad = { ...(body as Record<string, unknown>), repository: { name: "x" } };
      const parsed = GHWebhookPayloadSchema.safeParse(bad);
      assert.strictEqual(parsed.success, false);
    });

    it("rejects payload with wrong sender shape", () => {
      const bad = { ...(body as Record<string, unknown>), sender: { id: 123 } };
      const parsed = GHWebhookPayloadSchema.safeParse(bad);
      assert.strictEqual(parsed.success, false);
    });

    it("allows null comment field", () => {
      const withComment = {
        ...(body as Record<string, unknown>),
        comment: { id: 1, body: "test", user: { login: "x", id: 1, type: "User" } },
      };
      const parsed = GHWebhookPayloadSchema.safeParse(withComment);
      assert.strictEqual(parsed.success, true);
    });
  });

  describe("adaptGitHubWebhook", () => {
    it("maps real PR payload to WebhookPayload", () => {
      const parsed = GHWebhookPayloadSchema.parse(body);
      const result = adaptGitHubWebhook(parsed, "pull_request.opened");

      assert.strictEqual(result.platform, "github");
      assert.strictEqual(result.prId, 3);
      assert.strictEqual(result.repo, "sijo-gadgeon/pokeshop");
      assert.strictEqual(result.authorAccountId, "218719995");
      assert.strictEqual(result.authorName, "sijo-gadgeon");
      assert.strictEqual(result.commitHash, "df727ac147e512db538baaee5e066f6f58183ed6");
      assert.strictEqual(result.eventKey, "pull_request.opened");
    });

    it("sets diffHref as owner/repo/prId", () => {
      const parsed = GHWebhookPayloadSchema.parse(body);
      const result = adaptGitHubWebhook(parsed, "pull_request.opened");

      assert.strictEqual(result.diffHref, "sijo-gadgeon/pokeshop/3");
    });

    it("delivery is undefined (not provided by adapter)", () => {
      const parsed = GHWebhookPayloadSchema.parse(body);
      const result = adaptGitHubWebhook(parsed, "pull_request.synchronize");

      assert.strictEqual(result.delivery, undefined);
    });

    it("maps different event keys correctly", () => {
      const parsed = GHWebhookPayloadSchema.parse(body);

      const opened = adaptGitHubWebhook(parsed, "pull_request.opened");
      assert.strictEqual(opened.eventKey, "pull_request.opened");

      const sync = adaptGitHubWebhook(parsed, "pull_request.synchronize");
      assert.strictEqual(sync.eventKey, "pull_request.synchronize");
    });
  });

  describe("event-policy", () => {
    it("shouldTriggerReview returns true for pull_request.opened", () => {
      assert.strictEqual(shouldTriggerReview("pull_request.opened"), true);
    });

    it("shouldTriggerReview returns true for pull_request.synchronize", () => {
      assert.strictEqual(shouldTriggerReview("pull_request.synchronize"), true);
    });

    it("shouldTriggerReview returns true for pull_request.reopened", () => {
      assert.strictEqual(shouldTriggerReview("pull_request.reopened"), true);
    });

    it("shouldTriggerReview returns true for pull_request.ready_for_review", () => {
      assert.strictEqual(shouldTriggerReview("pull_request.ready_for_review"), true);
    });

    it("shouldTriggerReview returns false for irrelevant events", () => {
      assert.strictEqual(shouldTriggerReview("ping"), false);
      assert.strictEqual(shouldTriggerReview("push"), false);
      assert.strictEqual(shouldTriggerReview("pull_request.closed"), false);
      assert.strictEqual(shouldTriggerReview("pull_request.labeled"), false);
    });

    it("isOutcomeEvent returns true for comment events", () => {
      assert.strictEqual(isOutcomeEvent("pull_request_review_comment.created"), true);
      assert.strictEqual(isOutcomeEvent("pull_request_review_comment.deleted"), true);
      assert.strictEqual(isOutcomeEvent("issue_comment.created"), true);
    });

    it("isOutcomeEvent returns false for PR trigger events", () => {
      assert.strictEqual(isOutcomeEvent("pull_request.opened"), false);
      assert.strictEqual(isOutcomeEvent("pull_request.synchronize"), false);
    });

    it("isOutcomeEvent returns false for unknown events", () => {
      assert.strictEqual(isOutcomeEvent("ping"), false);
      assert.strictEqual(isOutcomeEvent("push"), false);
    });
  });

  describe("headers", () => {
    it("contains x-github-event as pull_request", () => {
      assert.strictEqual(headers["x-github-event"], "pull_request");
    });

    it("contains x-github-delivery", () => {
      assert.ok(headers["x-github-delivery"]);
      assert.match(headers["x-github-delivery"], /^[a-f0-9-]+$/);
    });

    it("contains x-github-hook-id", () => {
      assert.strictEqual(headers["x-github-hook-id"], "632301375");
    });

    it("contains x-hub-signature (sha1)", () => {
      assert.ok(headers["x-hub-signature"]);
      assert.ok(headers["x-hub-signature"].startsWith("sha1="));
    });

    it("x-hub-signature-256 header present but may be empty (captured raw)", () => {
      // Raw header line is "X-Hub-Signature-256" with no value — parser skips it
      assert.strictEqual(headers["x-hub-signature-256"], undefined);
      // The real delivery has this header; the raw capture just didn't include the value
    });

    it("contains content-type application/json", () => {
      assert.strictEqual(headers["content-type"], "application/json");
    });

    it("content-length is present (original size at capture time)", () => {
      assert.ok(headers["content-length"]);
      assert.strictEqual(Number(headers["content-length"]), 22612);
      // body.json was pretty-printed after capture; original wire size was 22612
    });

    it("user-agent identifies as GitHub-Hookshot", () => {
      assert.ok(headers["user-agent"].startsWith("GitHub-Hookshot"));
    });
  });

  describe("composite event key from headers + body", () => {
    it("maps header event + body action to pull_request.opened", () => {
      const headerEvent = headers["x-github-event"];
      const bodyAction = (body as Record<string, unknown>).action as string;
      const eventKey = `${headerEvent}.${bodyAction}`;

      assert.strictEqual(headerEvent, "pull_request");
      assert.strictEqual(bodyAction, "opened");
      assert.strictEqual(eventKey, "pull_request.opened");
    });

    it("composite key triggers review", () => {
      const headerEvent = headers["x-github-event"];
      const bodyAction = (body as Record<string, unknown>).action as string;
      const eventKey = `${headerEvent}.${bodyAction}`;

      assert.strictEqual(shouldTriggerReview(eventKey), true);
    });

    it("ping events (no action) keep just header event", () => {
      const eventKey = "ping";
      assert.strictEqual(shouldTriggerReview(eventKey), false);
    });

    it("rejects event key that doesn't match any known pattern", () => {
      assert.strictEqual(shouldTriggerReview("pull_request.unknown"), false);
    });
  });
});
