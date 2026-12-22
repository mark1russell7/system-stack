---
"@mark1russell7/stack-setup": minor
---

Templates with parameters. A template is a profile with parameters, and an instance gives the values and the hosts. Thus two machines of one kind need no copy of the steps, and a third machine needs one record. `expandSetup` gives the plain profiles. The gate has the new codes `setup-template`, `setup-template-twice`, `setup-instance-twice`, `setup-parameter` and `setup-parameter-unused`. `joinSetup` joins the templates and the instances of the fragments.

MINOR: the fields `templates` and `instances` of a layer are optional, and a layer with no template gives the same script. The union `SetupCode` has new members.
