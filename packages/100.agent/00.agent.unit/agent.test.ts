import { describe, it, expect, vi } from 'vitest'
import {
    initAgent,
    resolveAgentSessionPersona,
    resolveAgentSessionTools,
} from './buz/agent.buzz.js'
import { AgentModel } from './agent.model.js'

describe('agent unit buzzers', () => {
    it('should initialize agent worker and resolve agnBit on initAgent', () => {
        const model = new AgentModel()
        const state = {} as any
        const slv = vi.fn()
        const cfModel = { id: '@cf/meta/llama-3.2-3b-instruct', baseUrl: '' }
        const bal = {
            src: 'System prompt',
            dat: { cfModel, coreTools: () => [] },
            slv,
        } as any

        const result = initAgent(model, bal, state)

        expect(result.agent).toBeDefined()
        expect(typeof result.agent.AgentSessionDO).toBe('function')
        expect(typeof result.agent.handler.fetch).toBe('function')
        expect(slv).toHaveBeenCalledWith({
            agnBit: {
                idx: 'init-agent',
                dat: result.agent,
            },
        })
    })

    it('should resolve distinct per-session personas and tool arrays when resolvers are provided', () => {
        const model = new AgentModel()
        const state = {} as any
        const slv = vi.fn()
        const cfModel = { id: '@cf/meta/llama-3.2-3b-instruct', baseUrl: '' }
        const bal = {
            src: 'Fallback prompt',
            dat: {
                cfModel,
                coreTools: () => ['fallback-tool'],
                resolveSessionPersona: (sessionId: string) =>
                    `persona:${sessionId}`,
                resolveSessionTools: (sessionId: string) =>
                    sessionId.endsWith('actor_alpha')
                        ? ['tool-alpha']
                        : ['tool-beta'],
            },
            slv,
        } as any

        const result = initAgent(model, bal, state)

        expect(result.agent).toBeDefined()
        expect(resolveAgentSessionPersona('story_01::actor_alpha')).toBe(
            'persona:story_01::actor_alpha',
        )
        expect(resolveAgentSessionPersona('story_01::actor_beta')).toBe(
            'persona:story_01::actor_beta',
        )
        expect(resolveAgentSessionTools('story_01::actor_alpha')).toEqual([
            'tool-alpha',
        ])
        expect(resolveAgentSessionTools('story_01::actor_beta')).toEqual([
            'tool-beta',
        ])
    })
})
