---
"@mark1russell7/stack-risk": patch
---

A risk layer can have the paths of a message (`paths`), each with its needs, its cost, its capacity, its delay and its time-out. `deliveryOrder` gives the order of the tries: the first path has the largest chance of delivery, and each next path has the largest chance when the paths before it failed. The gate has four new faults for the records of the paths.
