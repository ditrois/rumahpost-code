/**
 * Minimal structured logger: one JSON line per event so platform log
 * drains (Vercel, Datadog, ...) can filter on level/event. No transport,
 * no Sentry — error monitoring is a deploy-time addition (see README).
 */

type Level = "info" | "warn" | "error";

// `object`, not Record<string, unknown>: interface-typed values (which have
// no implicit index signature) must be usable as context too.
export type LogContext = object;

function serializeValue(value: unknown): unknown {
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  return value;
}

function write(level: Level, event: string, context?: LogContext): void {
  const entry: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(context ?? {})) {
    entry[key] = serializeValue(value);
  }
  // Set after the context so reserved fields always win a key collision.
  entry.level = level;
  entry.event = event;
  entry.time = new Date().toISOString();
  // BigInt (e.g. Prisma priceIdr) has no JSON form — stringify it.
  const line = JSON.stringify(entry, (_key, value) =>
    typeof value === "bigint" ? value.toString() : value,
  );
  if (level === "error") console.error(line);
  else console.log(line);
}

export const logger = {
  info: (event: string, context?: LogContext) => write("info", event, context),
  warn: (event: string, context?: LogContext) => write("warn", event, context),
  error: (event: string, context?: LogContext) =>
    write("error", event, context),
};
