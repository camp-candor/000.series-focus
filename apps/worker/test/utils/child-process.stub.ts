// Test-runtime stub for node:child_process, which workerd forbids. The menu
// buzzer only spawns dev processes at runtime, never during arbiter tests.
// ASCII only.

export const spawn = (..._args: unknown[]): never => {
    throw new Error('CHILD_PROCESS_STUBBED_IN_TEST_RUNTIME')
}

const childProcessStub = { spawn }

export default childProcessStub
