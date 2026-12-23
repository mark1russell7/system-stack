# @mark1russell7/system-stack

## 0.1.25

### Patch Changes

- 776c58c: The package comes from a build with newer versions of the build tools. Its API does not change.

## 0.1.24

### Patch Changes

- 8a522ae: One catalog of the layers of a network. The entry `/catalog` has `NETWORK_LAYERS`: the link, the Wi-Fi, the addresses, the routes, the path, the DNS, TCP, TLS and HTTP, each with the kinds of the parts that a fault can be in. The ids are the layers of the facts and the faults of `@mark1russell7/netdiag`. `layerParts(stack, part, layer)` gives the parts of a stack that a fault of a layer can be in.
  
  PATCH: two new exports before 1.0.0. No export changes.
