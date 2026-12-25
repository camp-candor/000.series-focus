import {
    FORBIDDEN_CREDENTIAL_QUERY_KEYS,
    FORBIDDEN_RAW_MUTATION_KEYS,
    FORBIDDEN_XML_INJECTION_PATTERNS,
    SPOKE3_DEFAULT_SCENE_ID,
    SPOKE3_WIRE_VERSION,
    type Spoke3IngressResult,
    type Spoke3Operation,
} from '../fce/spoke.interface.js'

const VALID_OPERATIONS: ReadonlySet<string> = new Set([
    'HEALTH',
    'ANCHOR',
    'VERIFY_PROVENANCE',
    'SCRIM',
    'QUERY',
    'PREPARE',
    'COMMIT',
])

const VALID_ROLES: ReadonlySet<string> = new Set(['GM_ROOT', 'ACTOR_VIEW'])

const ALLOWED_TOP_LEVEL_KEYS: ReadonlySet<string> = new Set([
    'wireVersion',
    'operation',
    'sceneId',
    'role',
    'observerId',
    'queryString',
    'payload',
])

const SCENE_ID_PATTERN = /^[a-zA-Z0-9._-]{1,64}$/

const RAW_SQL_CLAUSE_PATTERNS: readonly RegExp[] = [
    /\bdrop\s+table\b/i,
    /\bdelete\s+from\b/i,
    /\balter\s+table\b/i,
    /\binsert\s+into\b/i,
    /\bmatch\s*\([^)]*\)\s*(?:detach\s+)?delete\b/i,
]

const FORBIDDEN_CRED_SET: ReadonlySet<string> = new Set(
    FORBIDDEN_CREDENTIAL_QUERY_KEYS.map((k) => k.toLowerCase()),
)

const FORBIDDEN_RAW_MUT_SET: ReadonlySet<string> = new Set(
    FORBIDDEN_RAW_MUTATION_KEYS.map((k) => k.toLowerCase()),
)

export const sanitizeSceneId = (raw?: unknown): string => {
    if (typeof raw !== 'string') return SPOKE3_DEFAULT_SCENE_ID
    const trimmed = raw.trim()
    if (!trimmed || !SCENE_ID_PATTERN.test(trimmed)) {
        return SPOKE3_DEFAULT_SCENE_ID
    }
    return trimmed
}

export const scanQueryStringForCredentials = (
    queryString?: string,
): { ok: true } | { ok: false; key: string } => {
    if (typeof queryString !== 'string' || queryString.trim().length === 0) {
        return { ok: true }
    }
    const clean = queryString.trim().replace(/^\?/, '')
    const parts = clean.split('&')
    for (const part of parts) {
        if (!part) continue
        const eq = part.indexOf('=')
        const rawKey = (eq >= 0 ? part.slice(0, eq) : part).trim().toLowerCase()
        if (FORBIDDEN_CRED_SET.has(rawKey)) {
            return { ok: false, key: rawKey }
        }
    }
    return { ok: true }
}

export const containsXmlRailInjection = (value: string): string | null => {
    const lower = value.toLowerCase()
    for (const pattern of FORBIDDEN_XML_INJECTION_PATTERNS) {
        if (lower.includes(pattern.toLowerCase())) {
            return pattern
        }
    }
    return null
}

export const containsRawMutationCommand = (value: string): boolean => {
    for (const regex of RAW_SQL_CLAUSE_PATTERNS) {
        if (regex.test(value)) return true
    }
    return false
}

const inspectRecursive = (
    value: unknown,
    path: string,
    seen: WeakSet<object>,
): Spoke3IngressResult | null => {
    if (value === null || value === undefined) return null

    if (typeof value === 'function' || typeof value === 'symbol') {
        return Object.freeze({
            ok: false,
            httpStatus: 400,
            code: 'INVALID_ENVELOPE',
            wireVersion: SPOKE3_WIRE_VERSION,
            operation: null,
            sceneId: SPOKE3_DEFAULT_SCENE_ID,
            detail: `Non-serializable ${typeof value} rejected at ${path}`,
            offendingPath: path,
        })
    }

    if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
            return Object.freeze({
                ok: false,
                httpStatus: 400,
                code: 'INVALID_ENVELOPE',
                wireVersion: SPOKE3_WIRE_VERSION,
                operation: null,
                sceneId: SPOKE3_DEFAULT_SCENE_ID,
                detail: `Non-finite number rejected at ${path}`,
                offendingPath: path,
            })
        }
        return null
    }

    if (typeof value === 'string') {
        const xmlHit = containsXmlRailInjection(value)
        if (xmlHit !== null) {
            return Object.freeze({
                ok: false,
                httpStatus: 422,
                code: 'XML_RAIL_INJECTION_FORBIDDEN',
                wireVersion: SPOKE3_WIRE_VERSION,
                operation: null,
                sceneId: SPOKE3_DEFAULT_SCENE_ID,
                detail: `Unescaped XML rail or prompt injection token '${xmlHit}' rejected at ${path}`,
                offendingPath: path,
            })
        }
        if (containsRawMutationCommand(value)) {
            return Object.freeze({
                ok: false,
                httpStatus: 422,
                code: 'RAW_MUTATION_FORBIDDEN',
                wireVersion: SPOKE3_WIRE_VERSION,
                operation: null,
                sceneId: SPOKE3_DEFAULT_SCENE_ID,
                detail: `Raw database mutation string rejected at ${path}`,
                offendingPath: path,
            })
        }
        return null
    }

    if (typeof value === 'object') {
        if (seen.has(value)) {
            return Object.freeze({
                ok: false,
                httpStatus: 400,
                code: 'INVALID_ENVELOPE',
                wireVersion: SPOKE3_WIRE_VERSION,
                operation: null,
                sceneId: SPOKE3_DEFAULT_SCENE_ID,
                detail: `Circular reference rejected at ${path}`,
                offendingPath: path,
            })
        }
        seen.add(value)

        if (Array.isArray(value)) {
            for (let i = 0; i < value.length; i++) {
                const err = inspectRecursive(value[i], `${path}[${i}]`, seen)
                if (err) return err
            }
            return null
        }

        const record = value as Record<string, unknown>
        for (const key of Object.keys(record)) {
            const lowerKey = key.toLowerCase()
            if (FORBIDDEN_RAW_MUT_SET.has(lowerKey)) {
                return Object.freeze({
                    ok: false,
                    httpStatus: 422,
                    code: 'RAW_MUTATION_FORBIDDEN',
                    wireVersion: SPOKE3_WIRE_VERSION,
                    operation: null,
                    sceneId: SPOKE3_DEFAULT_SCENE_ID,
                    detail: `Forbidden raw mutation key '${key}' rejected at ${path}.${key}`,
                    offendingPath: `${path}.${key}`,
                })
            }
            const err = inspectRecursive(record[key], `${path}.${key}`, seen)
            if (err) return err
        }
    }

    return null
}

/**
 * Fail-closed Spoke 3 ingress envelope validator (additionalProperties: false).
 * Rejects unknown keys, invalid wireVersion, query-string credentials,
 * raw DB mutation commands, circular/non-serializable values, and XML rail injections.
 */
export const validateSpoke3IngressEnvelope = (
    raw: unknown,
): Spoke3IngressResult => {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
        return Object.freeze({
            ok: false,
            httpStatus: 400,
            code: 'INVALID_ENVELOPE',
            wireVersion: SPOKE3_WIRE_VERSION,
            operation: null,
            sceneId: SPOKE3_DEFAULT_SCENE_ID,
            detail: 'Ingress envelope must be a plain JSON object',
        })
    }

    const env = raw as Record<string, unknown>

    // Strict closed top-level schema (additionalProperties: false)
    for (const key of Object.keys(env)) {
        if (!ALLOWED_TOP_LEVEL_KEYS.has(key)) {
            const isRawMut = FORBIDDEN_RAW_MUT_SET.has(key.toLowerCase())
            return Object.freeze({
                ok: false,
                httpStatus: isRawMut ? 422 : 400,
                code: isRawMut ? 'RAW_MUTATION_FORBIDDEN' : 'SCHEMA_VIOLATION',
                wireVersion: SPOKE3_WIRE_VERSION,
                operation: null,
                sceneId: SPOKE3_DEFAULT_SCENE_ID,
                detail: `Unexpected top-level key '${key}' rejected by closed Spoke 3 schema`,
                offendingPath: key,
            })
        }
    }

    if (
        env.wireVersion !== undefined &&
        env.wireVersion !== SPOKE3_WIRE_VERSION
    ) {
        return Object.freeze({
            ok: false,
            httpStatus: 400,
            code: 'INVALID_ENVELOPE',
            wireVersion: SPOKE3_WIRE_VERSION,
            operation: null,
            sceneId: SPOKE3_DEFAULT_SCENE_ID,
            detail: `Unsupported wireVersion '${String(env.wireVersion)}' (expected ${SPOKE3_WIRE_VERSION})`,
            offendingPath: 'wireVersion',
        })
    }

    if (
        typeof env.operation !== 'string' ||
        !VALID_OPERATIONS.has(env.operation)
    ) {
        return Object.freeze({
            ok: false,
            httpStatus: 422,
            code: 'SCHEMA_VIOLATION',
            wireVersion: SPOKE3_WIRE_VERSION,
            operation: null,
            sceneId: SPOKE3_DEFAULT_SCENE_ID,
            detail: `Invalid or missing operation '${String(env.operation)}'`,
            offendingPath: 'operation',
        })
    }

    const operation = env.operation as Spoke3Operation

    if (env.sceneId !== undefined) {
        if (
            typeof env.sceneId !== 'string' ||
            !SCENE_ID_PATTERN.test(env.sceneId.trim())
        ) {
            return Object.freeze({
                ok: false,
                httpStatus: 422,
                code: 'SCHEMA_VIOLATION',
                wireVersion: SPOKE3_WIRE_VERSION,
                operation,
                sceneId: SPOKE3_DEFAULT_SCENE_ID,
                detail: `Invalid sceneId '${String(env.sceneId)}'`,
                offendingPath: 'sceneId',
            })
        }
    }

    const sceneId = sanitizeSceneId(env.sceneId)

    if (env.role !== undefined) {
        if (typeof env.role !== 'string' || !VALID_ROLES.has(env.role)) {
            return Object.freeze({
                ok: false,
                httpStatus: 422,
                code: 'SCHEMA_VIOLATION',
                wireVersion: SPOKE3_WIRE_VERSION,
                operation,
                sceneId,
                detail: `Invalid clearance role '${String(env.role)}'`,
                offendingPath: 'role',
            })
        }
    }

    if (env.queryString !== undefined) {
        if (typeof env.queryString !== 'string') {
            return Object.freeze({
                ok: false,
                httpStatus: 400,
                code: 'INVALID_ENVELOPE',
                wireVersion: SPOKE3_WIRE_VERSION,
                operation,
                sceneId,
                detail: 'queryString must be a string',
                offendingPath: 'queryString',
            })
        }
        const credScan = scanQueryStringForCredentials(env.queryString)
        if ('key' in credScan) {
            return Object.freeze({
                ok: false,
                httpStatus: 400,
                code: 'CREDENTIAL_IN_QUERY_FORBIDDEN',
                wireVersion: SPOKE3_WIRE_VERSION,
                operation,
                sceneId,
                detail: `Credential key '${credScan.key}' is forbidden in queryString`,
                offendingPath: `queryString.${credScan.key}`,
            })
        }
    }

    if (
        env.payload !== undefined &&
        (env.payload === null ||
            typeof env.payload !== 'object' ||
            Array.isArray(env.payload))
    ) {
        return Object.freeze({
            ok: false,
            httpStatus: 400,
            code: 'INVALID_ENVELOPE',
            wireVersion: SPOKE3_WIRE_VERSION,
            operation,
            sceneId,
            detail: 'payload must be a plain object when supplied',
            offendingPath: 'payload',
        })
    }

    const deepError = inspectRecursive(env, '$', new WeakSet<object>())
    if (deepError) {
        return Object.freeze({
            ...deepError,
            operation,
            sceneId,
        })
    }

    return Object.freeze({
        ok: true,
        httpStatus: 200,
        code: 'OK',
        wireVersion: SPOKE3_WIRE_VERSION,
        operation,
        sceneId,
        detail: 'Spoke 3 ingress envelope verified',
    })
}
