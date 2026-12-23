import { required } from '../helpers/required.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from '../helpers/fixture.ts'
test('选择目录后添加，重载后仍隐藏，移除恢复且不写会话', async () => {
    const a = fixture({
        beforeInit: (s) => {
            s.Workspace = { PickDirectoryAsync: async () => 'D:\\demo' }
        },
    })
    await a.ready
    const page = () => a.render('groups')
    assert.ok(page().some((x) => x.text === '不显示的项目'))
    required(page().find((x) => x.text === '选择目录')).onPress()
    await a.flush()
    assert.equal(required(page().find((x) => x.key === 'hidden-path')).editor.Text(), 'D:\\demo')
    required(page().find((x) => x.text === '添加')).onPress()
    assert.deepEqual(a.prefs().hiddenDirectories, ['D:\\demo'])
    const b = fixture({ seed: a.prefs() })
    await b.ready
    const visible = () => b.render().some((x) => x.text === 'Demo')
    assert.equal(visible(), false)
    required(b.render('groups').find((x) => x.text === '移除')).onPress()
    assert.equal(visible(), true)
    assert.deepEqual([...a.writes, ...b.writes], [])
})

test('手动回车添加时拒绝相对路径、重复路径及已覆盖子目录', async () => {
    const a = fixture()
    await a.ready
    const field = a.render('groups').find((x) => x.key === 'hidden-path')
    assert.ok(field)
    for (const path of ['demo', 'D:/Work/multica', 'd:/work/MULTICA/', 'D:/Work/multica/sub']) {
        field.editor.SetText(path)
        field.onSubmit()
    }
    assert.deepEqual(a.prefs().hiddenDirectories, ['D:\\Work\\multica'])
})
