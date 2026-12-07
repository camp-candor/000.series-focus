import type { ActorDossier } from './dossier.interface.js'
import type {
    BeliefRecord,
    UnresolvedMysteryContract,
} from './belief.interface.js'

export default interface Cast {
    idx: string
    actors: Record<string, ActorDossier>
    /** Nested map keyed by holderId -> topicId -> BeliefRecord. */
    beliefs: Record<string, Record<string, BeliefRecord>>
    mysteries: Record<string, UnresolvedMysteryContract>
    stateSnapshotHash: string
    snapshotVersion: number
}
