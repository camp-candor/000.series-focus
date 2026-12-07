import type Voicebox from './fce/voicebox.interface.js'
import type {
    VoiceboxDrainageReceipt,
    VoiceboxSessionDescriptor,
} from './fce/voicebox.interface.js'
import { DEFAULT_LOCAL_BASE_URL } from './buz/voicebox.buzz.js'

export class VoiceboxModel implements Voicebox {
    idx: string = 'vbx00'
    sessions: Record<string, VoiceboxSessionDescriptor> = {}
    revokedTokens: Record<string, boolean> = {}
    drainageReceipts: Record<string, VoiceboxDrainageReceipt> = {}
    defaultBaseUrl: string = DEFAULT_LOCAL_BASE_URL
}
