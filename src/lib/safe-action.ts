import { unstable_rethrow } from "next/navigation";

import { logger } from "@/lib/logger";

const GENERIC_ERROR = "Terjadi kesalahan. Silakan coba lagi.";

/**
 * Wraps a `{ ok, error }`-contract server action so an unexpected exception
 * (DB down, network blip) becomes the uniform { ok: false, error } result
 * instead of the opaque digest error page. Expected failures must still be
 * returned inside the action — this is only the catch-all of last resort.
 * Success shapes pass through untouched.
 */
export function safeAction<
  Args extends unknown[],
  Result extends { ok: boolean },
>(
  event: string,
  action: (...args: Args) => Promise<Result>,
): (...args: Args) => Promise<Result | { ok: false; error: string }> {
  return async (...args: Args) => {
    try {
      return await action(...args);
    } catch (error) {
      // redirect()/notFound() are control flow, not failures.
      unstable_rethrow(error);
      logger.error(event, { error });
      return { ok: false, error: GENERIC_ERROR };
    }
  };
}
