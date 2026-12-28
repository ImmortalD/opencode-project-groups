import { GROUP, GROUPS } from '../constants/groups'

// Session IDs are unique within a server. Drafts use tab identity
// until Desktop assigns a session ID on the first send.
const PROJECT_SEPARATOR = ':project:'
export const sessionKey = (server: string | null, id: string) => server + ':' + id
export const draftId = (tab: string) => 'draft-' + tab
export const projectKey = (server: string | null, id?: string | null) => server + PROJECT_SEPARATOR + id

// Project keys already include the server. The extra namespace in
// local:local:project:id is part of the stored order format and
// must survive upgrades.
export const orderKey = (server: string | null, list: string) => server + ':' + list
export const isProjectKey = (key: string) => key.includes(PROJECT_SEPARATOR)
export function orderGroup(id: string) {
    // Top-level project order uses the bare server key. Resetting
    // session order must leave that entry alone.
    if (isProjectKey(id)) return GROUP.PROJECTS
    return GROUPS.find((group) => id.endsWith(':' + group))
}
