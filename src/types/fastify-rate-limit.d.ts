declare module "@fastify/rate-limit" {
  import type { FastifyPluginAsync, FastifyRequest } from "fastify";

  const rateLimit: FastifyPluginAsync<{
    max?: number;
    timeWindow?: string | number;
    keyGenerator?: (req: FastifyRequest) => string;
    errorResponseBuilder?: () => Record<string, unknown>;
  }>;
  export default rateLimit;
}
