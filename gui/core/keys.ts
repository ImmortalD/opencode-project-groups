import { GROUP, GROUPS } from '../constants/groups'

const PROJECT_SEPARATOR = ':project:'
export const sessionKey = (server: string | null, id: string) => server + ':' + id
export const projectKey = (server: string | null, id?: string | null) => server + PROJECT_SEPARATOR + id
// 项目行的 key 本身带服务器前缀。会话列表排序再加一层服务器命名空间，
// 因而项目内排序形如 local:local:project:id。改动此格式会丢失已有手动排序。
export const orderKey = (server: string | null, list: string) => server + ':' + list
export const isProjectKey = (key: string) => key.includes(PROJECT_SEPARATOR)
export function orderGroup(id: string) {
    // 顶层项目排列仅以服务器为键，重置分组时要保留它。
    if (isProjectKey(id)) return GROUP.PROJECTS
    return GROUPS.find((group) => id.endsWith(':' + group))
}
