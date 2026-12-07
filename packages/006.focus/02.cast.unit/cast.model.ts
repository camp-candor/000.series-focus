import type Cast from './fce/cast.interface.js'
import type { ActorDossier } from './fce/dossier.interface.js'
import type {
    BeliefRecord,
    UnresolvedMysteryContract,
} from './fce/belief.interface.js'

export class CastModel implements Cast {
    idx: string = 'cast00'
    actors: Record<string, ActorDossier> = {}
    beliefs: Record<string, Record<string, BeliefRecord>> = {}
    mysteries: Record<string, UnresolvedMysteryContract> = {}
    stateSnapshotHash: string = ''
    snapshotVersion: number = 0
}
