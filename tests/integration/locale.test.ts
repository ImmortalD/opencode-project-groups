import { required } from '../helpers/required.ts'
import type { Node, MenuItem, MenuSpec } from '../helpers/fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from '../helpers/loader.ts'
import { fixture } from '../helpers/fixture.ts'
import en from '../../gui/locales/en.json' with { type: 'json' }
import zh from '../../gui/locales/zh.json' with { type: 'json' }

test('English and Chinese catalogs agree on keys, placeholders and plural forms', () => {
    assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
    function placeholders(message: string) {
        assert.ok(message.trim())
        assert.doesNotMatch(message.replace(/\{\{\w+\}\}/g, ''), /[{}]/)
        return message.match(/\{\{\w+\}\}/g)?.sort() ?? []
    }
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
        assert.deepEqual(placeholders(zh[key]), placeholders(en[key]), key)
        if (/\.(one|other)$/.test(key)) {
            const base = key.slice(0, key.lastIndexOf('.'))
            assert.ok(`${base}.one` in en && `${base}.other` in en, key)
        }
    }
})

function localized(tag: string) {
    let change: (locale: { id: string; tag: string }) => void
    const app = fixture({
        cacheMemo: true,
        beforeInit: (s) => {
            s.I18n.Locale = () => ({ id: tag.split('-')[0], tag })
            s.I18n.Changed = {
                Connect: (fn: typeof change) => {
                    change = fn
                },
            }
        },
    })
    return {
        ...app,
        switchTo(next: string) {
            tag = next
            change(app.services.I18n.Locale())
        },
    }
}
test('English sidebar and settings respect Desktop language and switch without changing preferences', async () => {
    const a = localized('en-US')
    await a.ready
    const saved = a.prefs()
    const texts = (page?: string) =>
        a
            .render(page)
            .map((n) => n.text)
            .filter(Boolean)
    assert.ok(texts().includes('Projects'))
    assert.ok(texts().includes('Demo'))
    assert.ok(a.render('groups').some((n) => n.items?.some((i: { label: string }) => i.label === 'Project icons')))
    assert.ok(a.render().some((n) => n.label === 'Search session titles'))
    a.switchTo('fr-FR')
    assert.ok(texts().includes('Projects'))
    a.switchTo('zh-Hans')
    assert.ok(texts().includes('项目'))
    assert.deepEqual(a.prefs(), saved)
})
test('English menus and batch selection use singular and plural forms', async () => {
    const a = localized('en')
    await a.ready
    required(a.render().find((n) => n.label === 'Recent · Select multiple')).onPress()
    assert.ok(a.render().some((n) => n.text === 'Recent · 0 sessions selected'))
    let items: MenuItem[] = []
    a.services.Menu = {
        OpenAsync: async (m: MenuSpec) => {
            items = m.items
            return 'all'
        },
    }
    await required(a.render().find((n) => n.key === 'batch-toolbar')).onContextMenu({})
    assert.equal(items[0].title, 'Select all')
    assert.ok(a.render().some((n) => n.text === 'Recent · 1 session selected'))
})
test('English settings, project patterns and navigation contain no Chinese labels', async () => {
    const a = localized('en-GB')
    await a.ready
    const page = () => a.render('groups')
    const press = (key: string) => required(page().find((n) => n.key === key)).onPress()
    function check(nodes: Node[]) {
        for (const node of nodes)
            for (const field of ['text', 'label', 'help', 'placeholder']) {
                if (typeof node[field] === 'string') assert.doesNotMatch(node[field], /[\u4e00-\u9fff]/)
            }
    }
    for (let i = 0; i <= 5; i++) press('section-' + i)
    check(page())
    assert.ok(page().some((n) => n.label === 'Increase 1 day'))
    assert.ok(page().some((n) => n.label === 'Decrease 1 session'))
    required(page().find((n) => n.kind === 'tabs')).onChange({ value: 'icons' })
    check(page())
    required(page().find((n) => n.text === 'Edit icon')).onPress()
    check(a.render('project-icon'))
    required(page().find((n) => n.kind === 'tabs')).onChange({ value: 'nav' })
    check(page())
})
test('Half-width Latin estimates keep English summaries expanded in wide sidebars', () => {
    const { textWidth } = load('./constants/metrics')
    assert.equal(textWidth('项目', 14), 28)
    assert.ok(textWidth('Projects', 14) < 60)
})
