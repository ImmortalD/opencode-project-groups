export interface BatchHost {
    current(): string | null
    confirm(action: string, count: number): Promise<boolean>
    apply(key: string, action: string): Promise<boolean>
    recheck?(keys: string[]): string[]
}
async function execute(
    scope: { server: string; keys: string[] },
    selected: Iterable<string>,
    action: string,
    host: BatchHost,
) {
    let keys = Array.from(new Set(selected)).filter((k) => scope.keys.includes(k))
    const result: { succeeded: string[]; failed: string[] } = { succeeded: [], failed: [] }
    if (!keys.length || scope.server !== host.current()) return result
    if ((action === 'delete' || action === 'archive') && !(await host.confirm(action, keys.length))) return result
    if (host.current() !== scope.server) return result
    if (host.recheck) {
        const allowed = host.recheck(keys)
        keys = keys.filter((k) => Array.isArray(allowed) && allowed.includes(k))
    }
    for (const key of keys) {
        try {
            const ok = host.current() === scope.server && (await host.apply(key, action))
            if (ok) result.succeeded.push(key)
            else result.failed.push(key)
        } catch {
            result.failed.push(key)
        }
    }
    return result
}
export { execute }
