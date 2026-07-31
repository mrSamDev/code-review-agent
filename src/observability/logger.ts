import pino, { type Logger } from "pino";
import type { Config } from "@/config";

let ROOT_LOGGER: Logger | null = null;

const IS_DEV = process.env.NODE_ENV === "development" || process.env.LOG_PRETTY === "true";

function makePinoOpts(level: string) {
  const opts: pino.LoggerOptions = {
    level,
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: ["req.headers.authorization", "password", "token", "apiKey"],
  };
  if (IS_DEV) {
    opts.transport = {
      target: "pino-pretty",
      options: {
        colorize: true,
        translateTime: "HH:MM:ss.l",
        ignore: "pid,hostname",
        errorLikeObjectKeys: ["err", "error"],
        messageFormat: "{msg} {if err}({err.message}){end}",
      },
    };
  }
  return opts;
}

export function initLogger(config: Config): void {
  ROOT_LOGGER = pino(makePinoOpts(config.LOG_LEVEL));
}

export function createLogger(level: string): Logger {
  return pino(makePinoOpts(level));
}

export function createChildLogger(logger: Logger, bindings: Record<string, unknown>): Logger;
export function createChildLogger(bindings: Record<string, unknown>): Logger;
export function createChildLogger(
  loggerOrBindings: Logger | Record<string, unknown>,
  bindings?: Record<string, unknown>
): Logger {
  if (loggerOrBindings && typeof loggerOrBindings === "object" && "level" in loggerOrBindings) {
    return (loggerOrBindings as Logger).child(bindings ?? {});
  }
  return getLogger().child(loggerOrBindings as Record<string, unknown>);
}

export function getLogger(): Logger {
  if (!ROOT_LOGGER) {
    ROOT_LOGGER = pino(makePinoOpts(process.env.LOG_LEVEL ?? "info"));
  }
  return ROOT_LOGGER;
}
