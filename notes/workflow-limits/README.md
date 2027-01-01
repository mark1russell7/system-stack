# Two patches for the workflow files

`@mark1russell7/conventions` 0.75.7 has new rules for workflow files. These patches repair each break of a rule that has a start day. Each patch applies alone, and the sequence is free.

```sh
git apply notes/workflow-limits/gate-rules.patch notes/workflow-limits/time-limits.patch
git rm -r notes/workflow-limits
pnpm check:conventions
```

## `gate-rules.patch`: before 2027-01-11

The command `conventions fix` wrote this patch. Without it, `pnpm check:conventions` fails on these days:

| Rule | Breaks | First day of the failure | Repair |
| --- | --- | --- | --- |
| `lock-in-gate-paths` | 3 | 2027-01-11 | The paths of three gates contain `pnpm-lock.yaml`. |
| `dispatch-check-name` | 2 | 2027-01-11 | A run by hand with no boot gives the check `Debian image part` or `Install image part`. |
| `main-runs-finish` | 2 | 2027-01-21 | The pushes of `main` share one group in `ci.yml` and `security.yml`. |

## `time-limits.patch`: a limit for each network command

The rule `network-step-limit` finds 24 commands with no time limit in four workflow files. A server with no answer then holds the job until the time limit of the job. After the patch, the count is 0.

- Three steps use the shared action `apt-install` of the template. It has a limit for each command and a count of tries. The commit is the pin of the other actions on 2027-01-01. If that pin moved, write the new pin into the three steps.
- Each `curl` has `--max-time`. The limit is for one try, so `--retry` continues to work.
- The commands in a container, and `docker pull`, start with `timeout`. They have one try.
- The key download with `gpg` also starts with `timeout`. The rule does not read `gpg`, so the count of 24 does not contain it.
- `package.json` gets the baseline 0. Apply it together with the workflow files.

The count 24 is the baseline of the rule for this repository. Thus the rule only warns after 2027-01-18 if the patch does not land. With the patch, a new command with no limit fails the check from that day.

| Command | Longest step in CI | Limit |
| --- | --- | --- |
| The Debian ISO | 11 s | 120 s |
| The Proxmox ISO | 53 s | 240 s |
| QEMU with `apt-get` | 194 s | 600 s for each command, two tries |
| The other commands | 10 s | 120 s, or 240 s in the shared action |

The times are from the runs of 2026-12-29. A pull request that changes `debian-image.yml` and `install-image.yml` starts their gates, so its checks prove the new steps. `oe417-read.yml` starts only by hand.
