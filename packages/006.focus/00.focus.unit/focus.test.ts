import { describe, it, expect, vi } from 'vitest'
import { initFocus } from './buz/focus.buzz.js'
import { FocusModel } from './focus.model.js'

describe('focus', () => {
    it('should initialize focus', () => {
        const model = new FocusModel()
        const state = {
            hunt: vi.fn().mockResolvedValue({}),
            dispatch: vi.fn(),
        } as any

        const slv = vi.fn()
        const bal = { idx: 'test', slv } as any

        // Check if initFocus is a function and can be called
        expect(typeof initFocus).toBe('function')

        const result = initFocus(model, bal, state)
        expect(result).toBe(model)
        //expect(slv).toHaveBeenCalledWith({ intBit: { idx: 'init-focus' } });
    })

    it('should wake up the focus if url is provided', async () => {
        const model = new FocusModel()
        const state = {} as any
        const slv = vi.fn()
        const bal = { idx: 'test', slv } as any

        const urlfocus = 'https://zero00-focus.onrender.com/api/focus/test'

        const mockResponsefocus = { status: 'focus-awake' }

        const globalFetch = vi
            .spyOn(global, 'fetch')
            .mockImplementation((url) => {
                if (url === urlfocus) {
                    return Promise.resolve({
                        ok: true,
                        json: () => Promise.resolve(mockResponsefocus),
                    } as any)
                }
                return Promise.reject(new Error('Unknown URL'))
            })

        initFocus(model, bal, state)

        // Wait for the promise in initFocus to resolve
        await new Promise((resolve) => setTimeout(resolve, 0))

        expect(globalFetch).toHaveBeenCalledWith(urlfocus)
        expect(slv).toHaveBeenCalledWith({
            intBit: {
                idx: 'init-focus',
                dat: {
                    focus: mockResponsefocus,
                },
            },
        })

        globalFetch.mockRestore()
    })

    it('should handle fetch errors', async () => {
        const model = new FocusModel()
        const state = {} as any
        const slv = vi.fn()
        const bal = { idx: 'test', slv } as any

        const urlfocus = 'https://zero00-focus.onrender.com/api/focus/test'

        const errorMessage = 'Network error'
        const globalFetch = vi
            .spyOn(global, 'fetch')
            .mockImplementation((url) => {
                if (url === urlfocus) {
                    return Promise.reject(new Error(errorMessage))
                }
                return Promise.resolve({
                    ok: true,
                    json: async () => ({}),
                } as any)
            })

        initFocus(model, bal, state)

        // Wait for the promise in initFocus to resolve
        await new Promise((resolve) => setTimeout(resolve, 0))

        expect(globalFetch).toHaveBeenCalledWith(urlfocus)

        expect(slv).toHaveBeenCalledWith({
            intBit: { idx: 'init-focus-err', dat: errorMessage },
        })

        globalFetch.mockRestore()
    })
})
