// The caller supplies UI confirmation and server operations.
// Keeping them behind this boundary lets the same executor handle
// native tabs and persisted sessions.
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
    // A session can appear in several groups. Deduplicate before
    // counting targets so the confirmation and the number of writes agree.
    let keys = Array.from(new Set(selected)).filter((k) => scope.keys.includes(k))
    const result: { succeeded: string[]; failed: string[] } = { succeeded: [], failed: [] }
    if (!keys.length || scope.server !== host.current()) return result
    if ((action === 'delete' || action === 'archive') && !(await host.confirm(action, keys.length))) return result
    if (host.current() !== scope.server) return result
    // Revalidation can only narrow the original selection. A session
    // that starts matching while the dialog is open was never approved.
    if (host.recheck) {
        const allowed = host.recheck(keys)
        keys = keys.filter((k) => Array.isArray(allowed) && allowed.includes(k))
    }
    // Requests run in order. Check the server between writes and report
    // failures by key so the caller can keep those rows selected for retry.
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
