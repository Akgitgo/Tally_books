import "server-only";
import { parseServerEnv, type ServerEnv } from "./env/schema";

let cached: ServerEnv | undefined;

/**
 * The validated server environment. Server-only: importing this from a Client Component fails the build.
 * The first call validates `process.env` and throws EnvValidationError (names only, never values) on any
 * problem; the result is memoised. `src/instrumentation.ts` calls it at server start so a bad
 * configuration stops the server before it serves a single request.
 */
export function getServerEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}

/** For tests only: forget the memoised value. */
export function resetServerEnvForTests(): void {
  cached = undefined;
}
