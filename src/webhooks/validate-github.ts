import { createHmac, timingSafeEqual } from "node:crypto";
import type { FastifyReply, FastifyRequest } from "fastify";
import { getConfig } from "@/config";
import { attempt } from "@/utils/result";
import { storeEvent } from "@/webhooks/event-store";

function getWebhookSecret(): string {
  const s = getConfig().GITHUB_WEBHOOK_SECRET;
  if (!s) throw new Error("GITHUB_WEBHOOK_SECRET not configured");
  return s;
}

export async function validateGitHubSignature(req: FastifyRequest, reply: FastifyReply) {
  const signatureHeader = req.headers["x-hub-signature-256"];

  if (!signatureHeader || typeof signatureHeader !== "string") {
    req.log.warn("Missing x-hub-signature-256 header");
    storeEvent({
      eventKey: (req.headers["x-github-event"] as string) || "unknown",
      payload: { error: "Missing signature header" },
      validated: false,
      processed: false,
    });
    return reply.status(401).send({ error: "Missing signature" });
  }

  if (!signatureHeader.startsWith("sha256=")) {
    req.log.warn("Malformed x-hub-signature-256 header");
    storeEvent({
      eventKey: (req.headers["x-github-event"] as string) || "unknown",
      payload: { error: "Malformed signature header" },
      validated: false,
      processed: false,
    });
    return reply.status(401).send({ error: "Malformed signature" });
  }

  const rawBody = req.rawBody;
  if (!rawBody) {
    req.log.error("Raw body not captured");
    return reply.status(500).send({ error: "Internal error" });
  }

  const receivedHex = signatureHeader.slice("sha256=".length);
  const expected = createHmac("sha256", getWebhookSecret()).update(rawBody).digest();

  const [encodingError, received] = attempt(() => Buffer.from(receivedHex, "hex"));
  if (encodingError) {
    storeEvent({
      eventKey: (req.headers["x-github-event"] as string) || "unknown",
      payload: { error: "Invalid signature encoding" },
      validated: false,
      processed: false,
    });
    return reply.status(401).send({ error: "Invalid signature" });
  }

  if (received.length !== expected.length) {
    req.log.warn({ ip: req.ip }, "Signature length mismatch");
    storeEvent({
      eventKey: (req.headers["x-github-event"] as string) || "unknown",
      payload: { error: "Signature length mismatch" },
      validated: false,
      processed: false,
    });
    return reply.status(401).send({ error: "Invalid signature" });
  }

  if (!timingSafeEqual(expected, received)) {
    req.log.warn({ ip: req.ip }, "Signature mismatch");
    storeEvent({
      eventKey: (req.headers["x-github-event"] as string) || "unknown",
      payload: { error: "Signature mismatch" },
      validated: false,
      processed: false,
    });
    return reply.status(401).send({ error: "Invalid signature" });
  }
}
