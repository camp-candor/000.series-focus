// Test-runtime stub for the dot (doT.js) template engine. The real package
// evaluates new Function() at module load, which workerd forbids. Collect
// buzzers only call doT.template() at runtime, never during arbiter tests.
// ASCII only.

export const template = (tmpl: unknown) => {
    const src = String(tmpl ?? '')
    const render = (_data: unknown): string => src
    return render
}

const dotStub = { template }

export default dotStub
