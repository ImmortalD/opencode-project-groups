import assert from 'node:assert/strict'

/** 对需要继续交互的目标先断言存在；测试缺失、隐藏状态时仍直接使用 find。 */
export function required<T>(value: T | undefined | null): T {
    assert.ok(value != null, '未找到预期的测试目标')
    return value
}
