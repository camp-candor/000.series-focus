import type SpokeState from './fce/spoke.interface.js'
import {
    DEFAULT_SPOKE3_LOOPBACK_HOST,
    DEFAULT_SPOKE3_LOOPBACK_PORT,
    SPOKE3_WIRE_VERSION,
    type PreparedSettlementIntent,
    type QuarantineSparkNote,
    type Spoke3CommitReceipt,
} from './fce/spoke.interface.js'

export class SpokeModel implements SpokeState {
    idx: string = '07.spoke'
    spokeEnabled: boolean = true
    wireVersion: string = SPOKE3_WIRE_VERSION
    validatedCount: number = 0
    rejectedCount: number = 0
    healthProbeCount: number = 0
    anchorProbeCount: number = 0
    provenanceAuditCount: number = 0
    scrimProjectionCount: number = 0
    settlementEpoch: number = 0
    preparedIntents: Record<string, PreparedSettlementIntent> = {}
    committedReceipts: Record<string, Spoke3CommitReceipt> = {}
    committedOrder: string[] = []
    quarantinedSparks: QuarantineSparkNote[] = []
    loopbackRunning: boolean = false
    loopbackHost: string = DEFAULT_SPOKE3_LOOPBACK_HOST
    loopbackPort: number = DEFAULT_SPOKE3_LOOPBACK_PORT
}
