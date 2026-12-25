---
"@mark1russell7/stack-setup": patch
---

A router network can name its hosts (`hosts` of `RouterNetwork`, the type `RouterHost`). A host with MAC addresses gets a fixed DHCP lease and a DNS name. A host with none gets only a DNS name. `routerFaults` refuses a name, an address or a MAC address that is wrong or that comes two times.
