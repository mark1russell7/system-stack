// The input of the bench: a stack of 300 parts and a setup layer of 6 hosts. The numbers of the parts give the needs, so each run has the same input.
import { STACK_SCHEMA, type Part, type Stack } from "@mark1russell7/system-stack";
import type { SetupLayer } from "../src/index.ts";

/** The count of the hosts. */
export const BENCH_HOSTS = 6;

/** The count of the profiles of each host. */
export const BENCH_PROFILES = 20;

/** The count of the parts of each host with a profile or with none: each profile has a part, and other parts are between them. */
const HOST_PARTS = 49;

const hostId = (host: number): string => `host-${String(host)}`;
const partId = (host: number, part: number): string => `part-${String(host)}-${String(part)}`;

/** This function gives the stack: each part of a host needs its host and two parts with a lower number. */
export function benchStack(): Stack {
  const parts: Part[] = [];
  for (let host = 0; host < BENCH_HOSTS; host += 1) {
    parts.push({ id: hostId(host), kind: "host" });
    for (let part = 0; part < HOST_PARTS; part += 1) {
      const lower = part === 0 ? [] : [partId(host, part - 1), partId(host, Math.floor(part / 2))];
      parts.push({ id: partId(host, part), kind: "service", needs: [hostId(host), ...lower] });
    }
  }
  return { schema: STACK_SCHEMA, parts };
}

/** This function gives the setup layer: the profiles of a host are in the opposite order of the needs, so the order has work to do. */
export function benchLayer(): SetupLayer {
  return {
    schema: "setup/1",
    profiles: Array.from({ length: BENCH_HOSTS }, (_, host) =>
      Array.from({ length: BENCH_PROFILES }, (__, at) => {
        const part = (BENCH_PROFILES - 1 - at) * 2;
        return {
          name: `profile-${String(host)}-${String(part)}`,
          part: partId(host, part),
          hosts: [hostId(host)],
          steps: [{ kind: "file" as const, id: "file", path: `/srv/app/${String(part)}`, text: `The file of the part ${String(part)}.\n` }],
        };
      }),
    ).flat(),
  };
}
