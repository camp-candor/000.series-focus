import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config'
import { resolve } from 'path'

export default defineWorkersConfig({
    resolve: {
        alias: {
            'ajv': resolve(
                __dirname,
                '../../node_modules/@funtuantw/pi-agent-cf/stubs/ajv.js',
            ),
            'dotenv': resolve(__dirname, 'test/utils/dotenv.stub.ts'),
            'fs': resolve(__dirname, 'test/utils/fs.stub.ts'),
            '@mariozechner/pi-ai': resolve(
                __dirname,
                'test/utils/pi-ai.stub.ts',
            ),
            'dot': resolve(__dirname, 'test/utils/dot.stub.ts'),
            'child_process': resolve(
                __dirname,
                'test/utils/child-process.stub.ts',
            ),
        },
    },
    test: {
        deps: {
            optimizer: {
                ssr: {
                    enabled: true,
                    include: [
                        '@funtuantw/pi-agent-cf',
                        '@mariozechner/pi-agent-core',
                    ],
                },
            },
        },
        poolOptions: {
            workers: {
                wrangler: { configPath: './wrangler.test.jsonc' },
                singleWorker: true,
                isolatedStorage: false,
                miniflare: {
                    durableObjectsPersist: false,
                    kvPersist: false,
                    r2Persist: false,
                },
            },
        },
        include: ['test/unit/**/*.test.ts'],
    },
})
