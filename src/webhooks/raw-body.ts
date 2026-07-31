import type { FastifyInstance } from "fastify";
import { attempt } from "@/utils/result";

// Capture raw body before JSON parsing for signature validation
export async function registerRawBodyCapture(app: FastifyInstance) {
  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (req, body, done) => {
    req.rawBody = body as Buffer;
    const [error, payload] = attempt(() => JSON.parse(body.toString("utf8")) as unknown);
    if (error) {
      done(error, undefined);
      return;
    }

    done(null, payload);
  });
}
