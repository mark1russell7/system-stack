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
const TITLE = "Usual Planting and Harvesting Dates";
const STATE_TITLE = "Usual Planting and Harvesting Dates by Crop - ";
// The acres are a number, (NA), (D) or a footnote mark such as `1/`.
const ACRES = /^(?:\(NA\)|\(D\)|\d+\/|[\d,]+(?:\.\d+)?)$/;

// The parsers use string steps, and no regular expression with two ways to read one run of characters. Thus the time
// of each line is linear in its length.

/** This function gives the count of the spaces at the start of a line. */
function leadingSpaces(line: string): number {
  let count = 0;
  while (line[count] === " ") count += 1;
  return count;
}

/** This function removes the dots and the spaces at the end of a text, for example the leader dots of a row name. */
function trimLeaders(text: string): string {
  let end = text.length;
  while (end > 0 && (text[end - 1] === "." || text[end - 1] === " ")) end -= 1;
  return text.slice(0, end);
}

/** This function gives the first word of a text and the text after it, or undefined for a text with no word. */
function firstWord(text: string): { word: string; rest: string } | undefined {
  const start = leadingSpaces(text);
  if (start === text.length) return undefined;
  let end = start;
  while (end < text.length && text[end] !== " ") end += 1;
  return { word: text.slice(start, end), rest: text.slice(end) };
}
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
    if (line.startsWith(TITLE)) {
      state = line.startsWith(STATE_TITLE) ? line.slice(STATE_TITLE.length).trim() || undefined : undefined;
      continue;
    }
    const colon = line.indexOf(":");
    if (state === undefined || colon < 1 || line[0] === " ") continue;
    const crop = trimLeaders(line.slice(0, colon)).trim();
    const first = firstWord(line.slice(colon + 1));
    if (crop === "" || first === undefined || !ACRES.test(first.word)) continue;
    if (crops !== undefined && !crops.includes(crop)) continue;
    const dates = windows(first.rest);
    if (dates === undefined) continue;
    const acres = first.word === "(NA)" || first.word === "(D)" || first.word.endsWith("/") ? undefined : Number(first.word.replaceAll(",", ""));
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

const RULE = "-".repeat(20);
const CONTINUED = " (continued)";

/** This function gives the title of a table: a line with 10 spaces or more at its start and no colon. */
function tableTitle(line: string): string | undefined {
  const title = line.trim();
  return leadingSpaces(line) >= 10 && title !== "" && !title.includes(":") ? title : undefined;
}

/** This function gives the season of a season line, for example `Summer    :`: a name at the start and one colon at the end. */
function seasonName(line: string): string | undefined {
  const text = line.trimEnd();
  if (line[0] === undefined || line[0] === " " || !text.endsWith(":") || text.indexOf(":") !== text.length - 1) return undefined;
  const name = text.slice(0, -1).trimEnd();
  return name === "" ? undefined : name;
}

/** This function gives the postal code and the dates of a row, for example `  NC  :  Mar 20 ...`: 1 to 3 spaces, then the code. */
function vegetableRow(line: string): { code: string; dates: string } | undefined {
  const indent = leadingSpaces(line);
  const code = line.slice(indent, indent + 2);
  const next = line[indent + 2];
  const colon = line.indexOf(":");
  if (indent < 1 || indent > 3 || !/^[A-Z]{2}$/.test(code) || (next !== undefined && /\w/.test(next)) || colon < indent + 2) return undefined;
  return { code, dates: line.slice(colon + 1) };
}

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
    const title = tableTitle(line);
    if (title !== undefined && (lines[index + 1] ?? "").startsWith(RULE)) {
      crop = title.endsWith(CONTINUED) ? title.slice(0, -CONTINUED.length) : title;
      dates = false;
      season = undefined;
      continue;
    }
    if (line.includes("Usual Planting Dates")) {
      dates = true;
      continue;
    }
    const named = seasonName(line);
    if (named !== undefined) {
      season = named;
      continue;
    }
    const row = vegetableRow(line);
    if (row === undefined || !dates || crop === undefined) continue;
    if (crops !== undefined && !crops.includes(crop)) continue;
    const tokens = row.dates.match(TOKEN) ?? [];
    // The seven tokens are: planting begin and end, then harvest begin, the most active span (from - to) and end.
    if (tokens.length !== 7 || tokens[4] !== "-") continue;
    const { code } = row;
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
