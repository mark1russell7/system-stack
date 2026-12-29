import type { FaultLevel } from "@mark1russell7/system-stack";
import { app, axes, each, let_, lit, parent, rec, ref, space, v, type Axis, type Expr, type Space } from "@mark1russell7/vex";
import type { Service, SpendLayer } from "../src/layer.ts";
import type { UseOptions, UseRead, UseSource } from "../src/reads.ts";
import { evaluateService, firstServices, LAYER_KEY, serviceKey } from "../src/states.ts";
import type { UseCode, UseFault } from "../src/use-check.ts";
import type { UseForecast } from "../src/use-forecast.ts";
import { monthOf, usePlan } from "../src/use-plan.ts";
import type { UseState } from "../src/use.ts";
import { booleanOf, numberOf } from "../src/values.ts";

// The rules of the used amounts as they were before a limit could have a first day. This is a frozen copy: do not repair it.
// A test compares the rules of today with it, so a layer with no first day keeps its findings.

/** This function gives the smallest amount of the hard limits of a service, or `undefined`. */
function hardLimit(service: Service): number | undefined {
  const amounts = (service.limits ?? []).filter((limit) => limit.kind === "provider" || limit.kind === "code" || (limit.kind === "prepaid" && limit.recharge !== true)).map((limit) => limit.amount);
  return amounts.length === 0 ? undefined : Math.min(...amounts);
}

const IN_MONTH: Expr = app("eq", ref("month"), ref("month", [parent, parent]));

const MONTH_READS: Axis = axes.where(axes.children, IN_MONTH);

function amountsOf(source: UseSource): Expr {
  return each(axes.where(MONTH_READS, app("eq", ref("source"), lit(source))), ref("amount"));
}

const COUNT_USED: Expr = app("max", amountsOf("count"));

const PROVIDER_USED: Expr = app("max", amountsOf("provider"));

const USED: Expr = app("max", each(MONTH_READS, ref("amount")));

const USE_SHARE: Expr = app("divide", USED, ref("limit"));

const USE_OVER: Expr = app("gt", USED, ref("limit"));

const LEVEL_TOLERANCE = 1e-9;

const USE_LEVEL: Expr = let_(
  { share: app("add", USE_SHARE, lit(LEVEL_TOLERANCE)) },
  app("max", each(axes.list(ref("levels", [parent])), app("if", app("lte", v("level"), v("share")), v("level"), lit(0)), undefined, ["level"])),
);

const READ_AGE: Expr = app("min", each(MONTH_READS, ref("age")));

function useSpaceBefore(layer: SpendLayer, reads: readonly UseRead[], options: UseOptions): Space {
  const plan = usePlan(layer, reads, options);
  const limits = new Map(firstServices(layer).map((service) => [service.part, hardLimit(service)] as const));
  const records: Record<string, Readonly<Record<string, unknown>>> = { [LAYER_KEY]: { kind: "layer", month: plan.month, levels: [...plan.levels], days: plan.monthDays, rateDays: plan.rateDays } };
  const parents: Record<string, string | null> = { [LAYER_KEY]: null };
  for (const service of firstServices(layer)) {
    const key = serviceKey(service.part);
    const limit = limits.get(service.part);
    records[key] = { kind: "service", billing: service.billing, allowance: service.allowance ?? 0, ...(limit === undefined ? {} : { limit }) };
    parents[key] = LAYER_KEY;
  }
  reads.forEach((read, index) => {
    if (plan.codes[index] !== undefined) return;
    const key = `read:${String(index)}`;
    records[key] = { kind: "read", source: read.source, amount: read.amount, month: monthOf(read.date), age: plan.ages[index], day: plan.days[index], ...(read.gross === undefined ? {} : { gross: read.gross }) };
    parents[key] = serviceKey(read.part);
  });
  return space.tree(records, parents);
}

function known<Fields extends Record<string, unknown>>(fields: Fields): Partial<Fields> {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Partial<Fields>;
}

export function useStatesBefore(layer: SpendLayer, reads: readonly UseRead[], options: UseOptions): UseState[] {
  const tree = useSpaceBefore(layer, reads, options);
  return firstServices(layer).map((service) => {
    const number = (program: Expr): number | undefined => numberOf(evaluateService(program, tree, service.part));
    const level = number(USE_LEVEL);
    return {
      part: service.part,
      billing: service.billing,
      ...known({
        count: number(COUNT_USED),
        provider: number(PROVIDER_USED),
        used: number(USED),
        limit: number(ref("limit")),
        share: number(USE_SHARE),
        level: level === 0 ? undefined : level,
        over: booleanOf(evaluateService(USE_OVER, tree, service.part)),
        age: number(READ_AGE),
      }),
    };
  });
}

const READ_ALLOWANCE: Expr = ref("allowance", [parent]);

const READ_GROSS: Expr = app(
  "ifError",
  ref("gross"),
  app("if", app("or", app("gt", ref("amount"), lit(0)), app("eq", READ_ALLOWANCE, lit(0))), app("add", ref("amount"), READ_ALLOWANCE), ref("gross")),
);

const RATE_READS: Axis = axes.where(MONTH_READS, app("ifError", app("gte", READ_GROSS, lit(0)), lit(false)));

const OLD: Expr = app("lte", ref("day"), app("subtract", v("last"), ref("rateDays", [parent, parent])));

function named(body: Expr): Expr {
  const newest = { gross: app("max", each(RATE_READS, READ_GROSS)), last: app("max", each(RATE_READS, ref("day"))) };
  const base = {
    baseDay: app("max", each(RATE_READS, app("if", OLD, ref("day"), lit(0)))),
    baseGross: app("max", each(RATE_READS, app("if", OLD, READ_GROSS, lit(0)))),
  };
  const rate = { rate: app("divide", app("subtract", v("gross"), v("baseGross")), app("subtract", v("last"), v("baseDay"))) };
  const toLimit = app("divide", app("subtract", app("add", ref("limit"), ref("allowance")), v("gross")), v("rate"));
  const limitDay = { limitDay: app("ceil", app("subtract", app("add", v("last"), toLimit), lit(LEVEL_TOLERANCE))) };
  return let_(newest, let_(base, let_(rate, let_(limitDay, body))));
}

const END: Expr = app(
  "max",
  lit(0),
  app("subtract", app("add", v("gross"), app("multiply", v("rate"), app("subtract", ref("days", [parent]), v("last")))), ref("allowance")),
);

const LIMIT_REACHED: Expr = app("and", app("gt", v("limitDay"), v("last")), app("lte", v("limitDay"), ref("days", [parent])));

function knownOr(value: Expr): Expr {
  return app("ifError", value, lit(false));
}

const FORECAST: Expr = named(
  rec({
    gross: knownOr(v("gross")),
    from: knownOr(v("baseDay")),
    to: knownOr(v("last")),
    rate: knownOr(v("rate")),
    end: knownOr(END),
    limitDay: knownOr(app("if", LIMIT_REACHED, v("limitDay"), lit(false))),
  }),
);

export function useForecastsBefore(layer: SpendLayer, reads: readonly UseRead[], options: UseOptions): UseForecast[] {
  const plan = usePlan(layer, reads, options);
  const tree = useSpaceBefore(layer, reads, options);
  return firstServices(layer).map((service) => {
    const result = evaluateService(FORECAST, tree, service.part);
    const number = (field: string): number | undefined => {
      const value: unknown = result.ok && typeof result.value === "object" && result.value !== null ? Reflect.get(result.value, field) : undefined;
      return typeof value === "number" ? value : undefined;
    };
    const day = number("limitDay");
    const fields = {
      gross: number("gross"),
      from: number("from"),
      to: number("to"),
      rate: number("rate"),
      end: number("end"),
      limitDate: day === undefined ? undefined : `${plan.month}-${String(day).padStart(2, "0")}`,
    };
    return { part: service.part, ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) };
  });
}

function percent(share: number): string {
  return String(Number((share * 100).toFixed(6)));
}

function short(rate: number): number {
  return Number(rate.toPrecision(3));
}

export function checkUseBefore(layer: SpendLayer, reads: readonly UseRead[], options: UseOptions): UseFault[] {
  const plan = usePlan(layer, reads, options);
  const forecasts = new Map(useForecastsBefore(layer, reads, options).map((forecast) => [forecast.part, forecast] as const));
  const faults: UseFault[] = [];
  const add = (level: FaultLevel, code: UseCode, at: string, message: string): void => {
    faults.push({ level, code, at, message });
  };
  const money = (amount: number): string => `${String(amount)} ${layer.currency}`;
  reads.forEach((read, index) => {
    const code = plan.codes[index];
    if (code === "read-part") add("error", code, read.part, `A read names "${read.part}", which has no cost record.`);
    if (code === "read-amount") {
      const gross = read.gross === undefined ? "" : ` Or its gross amount ${String(read.gross)} is less than its amount or not finite.`;
      add("error", code, read.part, `The amount ${String(read.amount)} of a read of "${read.part}" is less than 0 or not finite.${gross}`);
    }
    if (code === "read-date") add("error", code, read.part, `The date "${read.date}" of a read of "${read.part}" is not a date of the form YYYY-MM-DD, or it is after the date of the check, ${options.today}.`);
  });
  for (const state of useStatesBefore(layer, reads, options)) {
    const at = state.part;
    if (state.billing !== "metered") {
      if (state.used !== undefined && state.used > 0) {
        add("error", "use-billing", at, `The service "${at}" has the billing "${state.billing}", and a read shows a cost of ${money(state.used)} for its use in the month ${plan.month}.`);
      }
      continue;
    }
    if (state.used === undefined) {
      add("warning", "use-none", at, `No read gives the used amount of "${at}" in the month ${plan.month}.`);
      continue;
    }
    if (state.over === true && state.limit !== undefined) {
      add("error", "use-over", at, `The used amount of "${at}" in the month ${plan.month} is ${money(state.used)}. Its hard limit is ${money(state.limit)}, so the limit did not hold.`);
    } else if (state.level !== undefined && state.limit !== undefined) {
      add("warning", "use-level", at, `The used amount of "${at}" in the month ${plan.month} is ${money(state.used)}: ${percent(state.level)} percent of its hard limit of ${money(state.limit)}, or more.`);
    }
    const forecast = forecasts.get(at);
    if (forecast?.limitDate !== undefined && forecast.rate !== undefined && state.limit !== undefined) {
      const end = forecast.limitDate < options.today ? `reached the hard limit of ${money(state.limit)} on ${forecast.limitDate}, before the date of the check. Make a new read.` : `reaches the hard limit of ${money(state.limit)} on ${forecast.limitDate}, and the service stops.`;
      add("warning", "use-forecast", at, `The reads of "${at}" show a use of ${money(short(forecast.rate))} for each day. At that rate, the cost ${end}`);
    }
    if (state.count !== undefined && state.provider !== undefined && state.provider > state.count) {
      add("warning", "use-count", at, `The provider shows ${money(state.provider)} for "${at}" in the month ${plan.month}, and the stack counted ${money(state.count)}. The count does not have all the use.`);
    }
    if (plan.readDays !== undefined && state.age !== undefined && state.age > plan.readDays) {
      add("warning", "use-old", at, `The age of the newest read of "${at}" is ${String(state.age)}, in days. The largest age is ${String(plan.readDays)}.`);
    }
  }
  return faults;
}
