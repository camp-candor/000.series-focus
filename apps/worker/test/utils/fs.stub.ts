// Test-runtime stub for the node:fs surface used by
// packages/100.agent/src/cascade.ts (existsSync only). Workerd has no
// filesystem, so existence probes always report false. ASCII only.

export const existsSync = (..._args: unknown[]): boolean => false

const fsStub = { existsSync }

export default fsStub
