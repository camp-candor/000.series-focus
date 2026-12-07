/* eslint-disable */
import type State from '../../99.core/state.js'

export const UPDATE_GRID = '[Grid action] Update Grid'
export const WRITE_CONSOLE = '[Write action] Write Console'
export const UPDATE_CONSOLE = '[Console action] Update Console'
export const OPEN_CHOICE = '[Open action] Open Choice'
export const OPEN_INPUT = '[Open action] Open Input'
export const CLOSE_TERMINAL = '[Close action] Close Terminal'
export const PRINT_MENU = '[Render action] Print Menu'

export const LEFT_PANE_GRID = { x: 0, y: 4, xSpan: 4, ySpan: 8 }
export const RIGHT_CONSOLE_GRID = { x: 4, y: 0, xSpan: 8, ySpan: 12 }

export const getLibrary = (): any => (globalThis as any).LIBRARY

/**
 * Strips any non-7-bit-ASCII character so Blessed curses frames never tear.
 */
export const toAscii7 = (raw: string): string =>
    String(raw ?? '').replace(/[^\x20-\x7E]/g, '?')

export const logConsole = async (line: string): Promise<void> => {
    const lib = getLibrary()
    if (!lib?.hunt) return
    await lib.hunt(UPDATE_CONSOLE, {
        idx: 'cns00',
        src: toAscii7(line),
    })
}

export const logLines = async (lines: string[]): Promise<void> => {
    for (const line of lines) {
        await logConsole(line)
    }
}

export const openChoicePanel = async (
    lst: string[],
    colors: { clr0?: string; clr1?: string } = {
        clr0: 'black',
        clr1: 'yellow',
    },
): Promise<string> => {
    const lib = getLibrary()
    if (!lib?.hunt) return ''
    // The library hunt attaches its resolver to the bale object itself, so
    // every call must pass a FRESH grid bale. Reusing a shared const would
    // poison it after the first call and hang every later panel.
    const grd = await lib.hunt(UPDATE_GRID, { ...LEFT_PANE_GRID })
    const chc = await lib.hunt(OPEN_CHOICE, {
        dat: { clr0: colors.clr0 || 'black', clr1: colors.clr1 || 'yellow' },
        src: 'vertical',
        lst: lst.map(toAscii7),
        net: grd?.grdBit?.dat,
    })
    return chc?.chcBit?.src ?? ''
}

export const openInputPanel = async (
    promptLabel: string,
    defaultValue: string = '',
): Promise<{ cancelled: boolean; value: string }> => {
    const lib = getLibrary()
    if (!lib?.hunt) return { cancelled: true, value: defaultValue }
    await logConsole(
        `:: [INPUT] ${promptLabel} (default: ${defaultValue || 'none'})`,
    )
    // Fresh grid bale per call (see openChoicePanel note): the library hunt
    // attaches its resolver to the bale, so shared consts must not be reused.
    const grd = await lib.hunt(UPDATE_GRID, { ...LEFT_PANE_GRID })
    const res = await lib.hunt(OPEN_INPUT, {
        dat: { clr0: 'black', clr1: 'yellow', label: toAscii7(promptLabel) },
        src: toAscii7(defaultValue),
        net: grd?.grdBit?.dat,
    })
    // The immutable 84.input.unit contract emits:
    //   ENTER submit -> { src: <typed>, val: 0 }
    //   ESCAPE       -> { src: '', val: -1 }
    //   headless     -> { src: <default>, val: 0 }
    // Cancel only on the explicit escape signal so keyboard-entered or
    // default-valued submissions always proceed.
    if (
        res?.putBit?.val === -1 ||
        res?.putBit?.src === null ||
        res?.putBit?.src === undefined
    ) {
        return { cancelled: true, value: defaultValue }
    }
    const raw = String(res.putBit.src).trim()
    return {
        cancelled: false,
        value: raw.length > 0 ? raw : defaultValue,
    }
}

export const safeUnitHunt = async (
    ste: State | undefined,
    actionType: string,
    bale: Record<string, any> = {},
): Promise<any> => {
    if (!ste?.hunt) {
        await logConsole(`[FAIL] State bus unavailable for ${actionType}`)
        return null
    }
    try {
        return await ste.hunt(actionType, bale)
    } catch (err: any) {
        await logConsole(
            `[FAIL] ${actionType}: ${toAscii7(err?.message || 'unknown error')}`,
        )
        return null
    }
}
