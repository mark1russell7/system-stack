// The usual planting and harvesting dates of the field crops of USDA NASS, as data (M2-grow).
// The source is the text file of the handbook "Field Crops Usual Planting and Harvesting Dates" (October 2010).
// Each state has a table. Each row gives a crop, its harvested acres of 2009, and two windows: planting and harvest.
// Each window has a begin date (approximately 5 % done), a most active span (15 % to 85 % done) and an end date (approximately 95 % done).

/** A day of the year as `MM-DD`, with the form of `MonthDay` of `@mark1russell7/stack-endurance`. */
export type MonthDay = string;

/** A window of the usual dates: planting or harvest. A field that the source gives as (NA) is not in the record. */
export interface UsualWindow {
  /** The date when approximately 5 % of the work is done. */
  readonly begin?: MonthDay | undefined;
  /** The most active span: from approximately 15 % to approximately 85 % of the work. */
  readonly active?: { readonly from: MonthDay; readonly to: MonthDay } | undefined;
  /** The date when approximately 95 % of the work is done. */
  readonly end?: MonthDay | undefined;
}

/** One row of a handbook: a crop in a state, and in the vegetable handbook also a season. */
export interface UsualRow {
  /** The state by its name, for example `North Dakota`. The vegetable handbook gives a postal code, and the parser gives its name. */
  readonly state: string;
  /** The crop, as the row or the table names it, for example `Potatoes, fall` or `Cabbage for Fresh Market`. */
  readonly crop: string;
  /** The season of the row in the vegetable handbook, for example `Summer`. The field crop handbook has no season. */
  readonly season?: string | undefined;
  /** The harvested acres of 2009, in thousands of acres. The source gives (NA) for some rows. */
  readonly acres?: number | undefined;
  readonly planting: UsualWindow;
  readonly harvest: UsualWindow;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const TITLE = /^Usual Planting and Harvesting Dates/;
const STATE_TITLE = /^Usual Planting and Harvesting Dates by Crop - (.+?)\s*$/;
// The acres are a number, (NA), (D) or a footnote mark such as `1/`.
const ROW = /^(\S.*?)\s*\.*:\s+(\(NA\)|\(D\)|\d+\/|[\d,]+(?:\.\d+)?)\s+(.*)$/;
// The source writes September as `Sep` and, in some rows, as `Sept`.
const TOKEN = /\(NA\)|[A-Z][a-z]{2}t? \d{1,2}|-/g;

/** This function gives the day `MM-DD` of a date of the source, for example `Apr 28`, or undefined for (NA). */
function monthDay(token: string | undefined): MonthDay | undefined {
  if (token === undefined || token === "(NA)") return undefined;
  const [name, day] = token.split(" ");
  const month = MONTHS.indexOf((name ?? "").slice(0, 3));
  if (month < 0) throw new RangeError(`The date "${token}" has no month of the source.`);
  return `${String(month + 1).padStart(2, "0")}-${(day ?? "").padStart(2, "0")}`;
}

/** This function reads the dates of the two windows of a row: begin, most active (one (NA) or two dates) and end. */
function windows(text: string): { planting: UsualWindow; harvest: UsualWindow } | undefined {
  const tokens = text.match(TOKEN) ?? [];
  let at = 0;
  const half = (): UsualWindow | undefined => {
    const begin = tokens[at++];
    const from = tokens[at++];
    let to = from;
    if (tokens[at] === "-") {
      at += 1;
      to = tokens[at++];
    }
    const end = tokens[at++];
    if (begin === undefined || from === undefined || end === undefined || begin === "-" || from === "-" || end === "-") return undefined;
    const first = monthDay(from);
    const last = monthDay(to);
    return {
      ...(monthDay(begin) === undefined ? {} : { begin: monthDay(begin) }),
      ...(first === undefined || last === undefined ? {} : { active: { from: first, to: last } }),
      ...(monthDay(end) === undefined ? {} : { end: monthDay(end) }),
    };
  };
  const planting = half();
  const harvest = half();
  if (planting === undefined || harvest === undefined || at !== tokens.length) return undefined;
  return { planting, harvest };
}

/**
 * This function reads the rows of the text file of the handbook "Field Crops Usual Planting and Harvesting Dates" of
 * USDA NASS (October 2010). It gives each row of each state table, in the order of the file.
 *
 * @param text - The text of the file
 * @param crops - When given, the function gives only the rows of these crops, as the rows name them
 * @throws RangeError when a row has a date with no month of the source
 */
export function parseUsualDates(text: string, crops?: readonly string[]): UsualRow[] {
  const rows: UsualRow[] = [];
  let state: string | undefined;
  for (const line of text.split(/\r?\n/)) {
    // Only the title of a table by state names a state. A title with no state starts rows with no state, which the parser skips.
    if (TITLE.test(line)) {
      state = STATE_TITLE.exec(line)?.[1];
      continue;
    }
    const row = ROW.exec(line);
    if (row === null || state === undefined) continue;
    const crop = (row[1] ?? "").trim();
    if (crops !== undefined && !crops.includes(crop)) continue;
    const dates = windows(row[3] ?? "");
    if (dates === undefined) continue;
    const acres = row[2] === "(NA)" || row[2] === "(D)" || (row[2] ?? "").endsWith("/") ? undefined : Number((row[2] ?? "").replaceAll(",", ""));
    rows.push({ state, crop, ...(acres === undefined ? {} : { acres }), ...dates });
  }
  return rows;
}

/** The name of each state and of the District of Columbia by its USPS postal code. */
export const STATE_NAMES: Readonly<Record<string, string>> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware",
  DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
  KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
  PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

const TABLE_TITLE = /^\s{10,}([^:\s][^:]*?)\s*$/;
const RULE = /^-{20,}/;
const SEASON = /^(\S[^:]*?)\s*:\s*$/;
const VEGETABLE_ROW = /^\s{1,3}([A-Z]{2})\b[^:]*:\s+(.*)$/;

/**
 * This function reads the date tables of the text file of the handbook "Vegetables: Usual Planting and Harvesting
 * Dates" (Agricultural Handbook 507) of USDA NASS (May 2007). It gives each row of each date table, in the order of the
 * file. The crop of a row is the title of its table, for example `Cabbage for Fresh Market`. The planting window of
 * this handbook has a begin date and an end date only.
 *
 * @param text - The text of the file
 * @param crops - When given, the function gives only the rows of these tables, as their titles name them
 * @throws RangeError when a row has a date with no month of the source, or a postal code that is not a state
 */
export function parseVegetableDates(text: string, crops?: readonly string[]): UsualRow[] {
  const rows: UsualRow[] = [];
  const lines = text.split(/\r?\n/);
  let crop: string | undefined;
  let dates = false;
  let season: string | undefined;
  for (const [index, line] of lines.entries()) {
    const title = TABLE_TITLE.exec(line);
    if (title !== null && RULE.test(lines[index + 1] ?? "")) {
      crop = (title[1] ?? "").replace(/ \(continued\)$/, "");
      dates = false;
      season = undefined;
      continue;
    }
    if (/Usual Planting Dates/.test(line)) {
      dates = true;
      continue;
    }
    const named = SEASON.exec(line);
    if (named !== null) {
      season = named[1];
      continue;
    }
    const row = VEGETABLE_ROW.exec(line);
    if (row === null || !dates || crop === undefined) continue;
    if (crops !== undefined && !crops.includes(crop)) continue;
    const tokens = (row[2] ?? "").match(TOKEN) ?? [];
    // The seven tokens are: planting begin and end, then harvest begin, the most active span (from - to) and end.
    if (tokens.length !== 7 || tokens[4] !== "-") continue;
    const code = row[1] ?? "";
    const state = STATE_NAMES[code];
    if (state === undefined) throw new RangeError(`The postal code "${code}" is not a state.`);
    const [plantBegin, plantEnd, begin, from, , to, end] = tokens.map((token) => (token === "-" ? undefined : monthDay(token)));
    const window = (first?: MonthDay, last?: MonthDay): UsualWindow["active"] => (first === undefined || last === undefined ? undefined : { from: first, to: last });
    const active = window(from, to);
    rows.push({
      state,
      crop,
      ...(season === undefined ? {} : { season }),
      planting: { ...(plantBegin === undefined ? {} : { begin: plantBegin }), ...(plantEnd === undefined ? {} : { end: plantEnd }) },
      harvest: { ...(begin === undefined ? {} : { begin }), ...(active === undefined ? {} : { active }), ...(end === undefined ? {} : { end }) },
    });
  }
  return rows;
}
