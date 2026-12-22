---
"@mark1russell7/stack-setup": patch
---

A `user` step operates on a host with the system `openwrt`. It writes the tables of the users with the tools of BusyBox, and its default shell is `/bin/ash`. The gate refuses the keys of `root` there, because the SSH server reads them from `/etc/dropbear/authorized_keys`.

The rule: PATCH before 1.0.0, because it is a new feature and each layer that passes today gives the same script.
