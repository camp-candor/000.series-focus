// Test-runtime stub for the dotenv CJS package, which Miniflare/workerd
// cannot load. Provides the no-op config() surface used by
// packages/100.agent/src/cascade.ts. ASCII only.

export const config = (..._args: unknown[]): Record<string, unknown> => ({})

const dotenvStub = { config }

export default dotenvStub
