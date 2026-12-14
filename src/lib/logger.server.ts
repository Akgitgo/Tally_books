import "server-only";
import { getServerEnv } from "./env.server";
import { createLogger, type Logger } from "./logging";

/**
 * The application logger (server-only). JSON lines on stdout (debug/info) and stderr (warn/error), level from
 * the validated LOG_LEVEL, every field and message redacted. Never log secrets, request bodies or financial
 * payloads: redaction is a safety net, not a licence.
 *
 * LAZY on purpose: the environment is validated on FIRST USE, not when this module is imported. `next build`
 * imports server modules to collect page data; if importing the logger validated the environment, a build would
 * need the runtime database URL and Auth URL (found by a Linux build without `.env.local`). Boot-time validation
 * is the job of `src/instrumentation.ts`, which runs when a server starts, never during a build.
 */
let instance: Logger | undefined;

function get(): Logger {
  instance ??= createLogger({
    level: getServerEnv().LOG_LEVEL,
    sink: (level, line) => {
      if (level === "error" || level === "warn") console.error(line);
      else console.log(line);
    },
  });
  return instance;
}

function make(fields: Parameters<Logger["child"]>[0] | undefined): Logger {
  const resolve = (): Logger => (fields === undefined ? get() : get().child(fields));
  return {
    debug: (msg, f) => resolve().debug(msg, f),
    info: (msg, f) => resolve().info(msg, f),
    warn: (msg, f) => resolve().warn(msg, f),
    error: (msg, f) => resolve().error(msg, f),
    child: (f) => make({ ...fields, ...f }),
  };
}

export const logger: Logger = make(undefined);

/** For tests: forget the cached logger so the next call re-reads the environment. */
export function resetLoggerForTests(): void {
  instance = undefined;
}
