// Test-runtime stub for @mariozechner/pi-ai. The real package pulls every
// LLM provider (including @aws-sdk/client-bedrock-runtime), whose deep CJS
// subpaths Miniflare cannot resolve in the test runtime. SceneArbiterDO tests
// never invoke model paths, so these stubs are never reached. ASCII only.

export const getModel = (..._args: unknown[]): never => {
    throw new Error('PI_AI_STUBBED_IN_TEST_RUNTIME')
}

export const getProviders = (..._args: unknown[]): string[] => []

export const streamSimple = (..._args: unknown[]): never => {
    throw new Error('PI_AI_STUBBED_IN_TEST_RUNTIME')
}

export const validateToolArguments = (
    ..._args: unknown[]
): Record<string, unknown> => ({ ok: true })

export const parseStreamingJson = (..._args: unknown[]): never => {
    throw new Error('PI_AI_STUBBED_IN_TEST_RUNTIME')
}

export class EventStream {
    constructor(..._args: unknown[]) {}
}
