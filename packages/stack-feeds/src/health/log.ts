// The parser of a kernel log. It is pure: a program reads the log and gives the lines.

/** The classes of the lines that tell about a hardware fault. */
export type KernelFault = "segfault" | "machine-check" | "edac";

/** The counts of the lines of a kernel log. */
export interface KernelLogCounts {
  readonly lines: number;
  readonly segfaults: number;
  readonly machineChecks: number;
  readonly edac: number;
}

// Example: "perl[812]: segfault at 10 ip 00007f sp 00007f error 4 in perl[55d000+1b8000]"
const SEGFAULT = /\bsegfault at [0-9a-f]+\b/i;
// A memory error of an EDAC driver has a count of corrected (CE) or uncorrected (UE) errors, or the text "MEMORY ERROR".
// The start messages of a driver have neither, for example "EDAC MC: Ver: 3.0.0".
const EDAC = /\bEDAC\b.*(?:\b\d+ [CU]E\b|\bmemory (?:read |write |scrubbing )?error\b)/i;
// The kernel puts "[Hardware Error]" before each line of a machine check event and of a firmware error record.
// The start messages have no such mark, for example "MCE: In-kernel MCE decoding enabled."
const MACHINE_CHECK = /\[Hardware Error\]|\bmachine check\b(?! injector)/i;

/** This function gives the class of a line of a kernel log, or `undefined` for a line with no hardware fault. */
export function kernelFault(line: string): KernelFault | undefined {
  if (EDAC.test(line)) return "edac";
  if (MACHINE_CHECK.test(line)) return "machine-check";
  return SEGFAULT.test(line) ? "segfault" : undefined;
}

/**
 * This function counts the lines of a kernel log by their class. Each line has one class or none.
 * It does not count an empty line, or a line that `journalctl` adds, for example `-- No entries --`.
 */
export function countKernelLog(log: string): KernelLogCounts {
  const lines = log.split(/\r?\n/).filter((line) => line.trim() !== "" && !/^-- .* --$/.test(line));
  const count = { segfault: 0, "machine-check": 0, edac: 0 };
  for (const line of lines) {
    const fault = kernelFault(line);
    if (fault !== undefined) count[fault] += 1;
  }
  return { lines: lines.length, segfaults: count.segfault, machineChecks: count["machine-check"], edac: count.edac };
}
