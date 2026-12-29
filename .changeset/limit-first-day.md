---
"@mark1russell7/stack-spend": minor
---

A limit can have a first day in `from`, and it then counts only the use from that day. The limits of one kind are a law over time, and `useStates`, `checkUse`, `useForecasts` and `checkSpend` use the limit in force on `today`. `serviceStates`, `monthTotal` and `spendSpace` have a new option `today`. `SPEND_CODES` has two new codes, `limit-date` and `limit-duplicate`, so a list of all the codes needs them.
