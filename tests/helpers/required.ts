import assert from 'node:assert/strict'

/** Assert presence before interaction. Use find directly when testing absence or visibility. */
export function required<T>(value: T | undefined | null): T {
    assert.ok(value != null, '未找到预期的测试目标')
    return value
}
