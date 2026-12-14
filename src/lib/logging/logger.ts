/**
 * Structured JSON logger with mandatory redaction. Pure: the output sink and the clock are injected, so it
 * is fully testable and never touches process globals. The server instance is in ../logger.server.ts.
 *
 * Every line is ONE JSON object: { time, level, msg, ...fields }. Fields pass through `redact`, the
 * message through `scrubString`. The reserved keys time/level/msg always win over caller fields.
 */
import { redact, scrubString } from "./redact";

export type LogLevel = "debug" | "info" | "warn" | "error";
export type LogLevelSetting = LogLevel | "silent";
export type LogSink = (level: LogLevel, line: string) => void;
export type LogFields = Readonly<Record<string, unknown>>;

const ORDER: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

export interface Logger {
  debug(msg: string, fields?: LogFields): void;
  info(msg: string, fields?: LogFields): void;
  warn(msg: string, fields?: LogFields): void;
  error(msg: string, fields?: LogFields): void;
  /** A logger that adds `fields` (redacted) to every line. */
  child(fields: LogFields): Logger;
}

export interface LoggerOptions {
  level: LogLevelSetting;
  sink: LogSink;
  now?: () => Date;
  base?: LogFields;
}

export function createLogger(options: LoggerOptions): Logger {
  const { level: setting, sink } = options;
  const now = options.now ?? (() => new Date());
  const base = options.base ?? {};

  const emit = (level: LogLevel, msg: string, fields?: LogFields): void => {
    if (setting === "silent" || ORDER[level] < ORDER[setting]) return;
    const safeFields = redact({ ...base, ...fields }) as Record<string, unknown>;
    const line = JSON.stringify({ ...safeFields, time: now().toISOString(), level, msg: scrubString(String(msg)) });
    sink(level, line);
  };

  return {
    debug: (msg, fields) => emit("debug", msg, fields),
    info: (msg, fields) => emit("info", msg, fields),
    warn: (msg, fields) => emit("warn", msg, fields),
    error: (msg, fields) => emit("error", msg, fields),
    child: (fields) => createLogger({ ...options, base: { ...base, ...fields } }),
  };
}
