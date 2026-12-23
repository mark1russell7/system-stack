import { reportError } from "@mark1russell7/otel-ts/error";
import { metrics, SpanKind, trace, type Attributes } from "@opentelemetry/api";
import { HostRefusedError } from "./gate.ts";

// The telemetry of the procedures `stack.host.*`, with the API of OpenTelemetry. The program registers the providers.
// With no provider, the API does nothing. No signal has a line of a kernel log. The error record of a probe that failed has the
// text of the standard error of the command, and that text can have the address of the host.

/** The name of the tracer and the meter of the procedures `stack.host.*`. */
export const HEALTH_SCOPE = "@mark1russell7/stack-feeds/health";

/** The name of the histogram of the duration of each call, in seconds. Its count gives the rate and the errors. */
export const HEALTH_DURATION = "stack.host.duration";

/** The names of the attributes. `rpc.method` and `error.type` are names of the semantic conventions. */
export const HEALTH_ATTRIBUTES = {
  /** The name of the procedure, for example `stack.host.probe`. */
  method: "rpc.method",
  /** The class of the failure: the code or the class of the error. */
  errorType: "error.type",
  /** The outcome of a call: `ok`, `refused` or `error`. */
  outcome: "stack.host.outcome",
  /** The `id` of the host. Only the span and the log record have it. */
  host: "stack.host.id",
  /** The use of the host: `copy` or `work`. */
  use: "stack.host.use",
  /** The codes of the faults of a refused host. Only the span has them. */
  codes: "stack.host.fault.codes",
  /** The counts of a probe. Only the span has them. */
  lines: "stack.host.log.lines",
  segfaults: "stack.host.log.segfaults",
  machineChecks: "stack.host.log.machine_checks",
  edac: "stack.host.log.edac",
} as const;

/** The bucket boundaries of the histogram, in seconds. A read of a kernel log over SSH can take some seconds. */
const BUCKETS = [0.001, 0.005, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

/** This function gives the time in milliseconds from the clock of the program. The package has no types of Node or of a browser. */
const now = (): number => (globalThis as unknown as { readonly performance: { now(): number } }).performance.now();

/** This function gives the `error.type` of an error: its text code, else the name of its class, else `_OTHER`. */
function errorTypeOf(error: unknown): string {
  const code = (error as { readonly code?: unknown } | null | undefined)?.code;
  if (typeof code === "string" && code !== "") return code;
  return error instanceof Error && error.name !== "" ? error.name : "_OTHER";
}

/** One call of a procedure: the attributes of its point and of its span, and the span attributes of its result. */
export interface HealthCall<T> {
  readonly method: string;
  /** The attributes of the point and the span. Each value comes from a small set. */
  readonly attributes?: Attributes | undefined;
  /** The attributes that only the span has. */
  readonly spanAttributes?: Attributes | undefined;
  readonly done?: ((value: T) => Attributes) | undefined;
}

/**
 * This function starts a call in an active span, and records its duration.
 * An error gives an error record with the trace link, and it goes to the caller.
 */
export async function observedHealth<T>(call: HealthCall<T>, run: () => T | Promise<T>): Promise<T> {
  const started = now();
  const base: Attributes = { [HEALTH_ATTRIBUTES.method]: call.method, ...call.attributes };
  return trace.getTracer(HEALTH_SCOPE).startActiveSpan(call.method, { kind: SpanKind.INTERNAL, attributes: { ...base, ...call.spanAttributes } }, async (span) => {
    let point: Attributes = { ...base, [HEALTH_ATTRIBUTES.outcome]: "ok" };
    try {
      const value = await run();
      span.setAttributes({ ...point, ...call.done?.(value) });
      return value;
    } catch (error) {
      const refused = error instanceof HostRefusedError;
      const type = errorTypeOf(error);
      point = { ...base, [HEALTH_ATTRIBUTES.outcome]: refused ? "refused" : "error", [HEALTH_ATTRIBUTES.errorType]: type };
      const host = call.spanAttributes?.[HEALTH_ATTRIBUTES.host];
      reportError(error, { procedure: { name: call.method }, attributes: { [HEALTH_ATTRIBUTES.errorType]: type, ...(typeof host === "string" ? { [HEALTH_ATTRIBUTES.host]: host } : {}) } });
      // From otel-ts 0.20, `reportError` sets `error.type` of the span to the name of the class. The code of the error
      // is more exact, so the attributes of the call come after it.
      span.setAttributes({ ...point, ...(refused ? { [HEALTH_ATTRIBUTES.codes]: error.faults.map((fault) => fault.code) } : {}) });
      throw error;
    } finally {
      span.end();
      metrics
        .getMeter(HEALTH_SCOPE)
        .createHistogram(HEALTH_DURATION, { unit: "s", description: "The duration of each call of a procedure stack.host.*.", advice: { explicitBucketBoundaries: BUCKETS } })
        .record((now() - started) / 1000, point);
    }
  });
}
