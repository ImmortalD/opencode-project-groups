import test from 'node:test'
import assert from 'node:assert/strict'
import { load } from '../helpers/loader.ts'
const { normalize, update, reorder, ordered, preferences } = load('./core/preferences')
test('Older settings preserve hidden directories and manual order when new fields are absent', () => {
    const seed = {
        hiddenDirectories: ['D:\\work'],
        orders: { 'local:recent': ['local:b', 'local:a'] },
        orderVersion: 1,
    }
    const p = normalize(seed)
    assert.deepEqual(p.hiddenDirectories, seed.hiddenDirectories)
    assert.deepEqual(p.orders, seed.orders)
    assert.equal(p.config.projects.showEmptyProjects, false)
})
test('Legacy unread badges retain order, colors and visibility in headers and project rows', () => {
    const p = normalize({
        config: {
            projects: {
                headerSummary: ['running', 'pending', 'error', 'projects', 'sessions'],
                unread: ['number', 'icon'],
                unreadColor: '#123456',
                itemUnread: [],
                itemUnreadZero: true,
            },
        },
    })
    const c = p.config.projects
    assert.deepEqual(c.headerSummary, ['running', 'unread', 'pending', 'error', 'input', 'projects', 'sessions'])
    assert.deepEqual(c.headerSummaryParts.unread, ['number', 'dot'])
    assert.equal(c.headerSummaryDotColors.unread, '#123456')
    assert.deepEqual(c.projectSummaryParts.unread, [])
    assert.deepEqual(p.config.recent.headerSummaryParts.unread, ['dot', 'number', 'text'])
    assert.deepEqual(normalize(p).config, p.config)
})
test('Typing indicators are enabled by default and on upgrade, but stay off when explicitly disabled', () => {
    const fresh = normalize({}).config
    for (const key of ['unread', 'projects', 'recent', 'chats']) {
        assert.ok(fresh[key].sessionStatuses.includes('input'), key)
        assert.equal(fresh[key].headerSummaryShown.input, true, key)
        assert.equal(fresh[key].headerSummaryDotColors.input, key === 'projects' ? '#941aff' : '#a855f7', key)
        assert.deepEqual(fresh[key].headerSummaryParts.input, ['dot', 'number', 'text'], key)
    }
    assert.ok(!fresh.running.sessionStatuses.includes('input'))
    assert.ok(!fresh.running.headerSummary.includes('input'))
    assert.ok(fresh.projects.projectSummary.includes('input'))
    assert.equal(fresh.projects.projectSummaryShown.input, true)
    assert.deepEqual(fresh.projects.projectSummaryParts.input, ['dot', 'number', 'text'])

    const old = normalize({
        config: {
            unread: {
                sessionStatuses: ['unread', 'pending', 'error'],
                headerSummary: ['unread', 'pending', 'error', 'projects'],
                headerSummaryShown: { unread: true, pending: true, error: true, projects: true },
            },
            projects: {
                sessionStatuses: ['running', 'unread', 'pending', 'error'],
                headerSummary: ['running', 'unread', 'pending', 'error', 'projects', 'sessions'],
                projectSummary: ['running', 'unread', 'pending', 'error', 'sessions'],
                projectSummaryShown: { running: true, unread: true, pending: true, error: true, sessions: true },
            },
        },
    }).config
    assert.ok(old.unread.sessionStatuses.includes('input'))
    assert.ok(old.unread.headerSummary.includes('input'))
    assert.equal(old.unread.headerSummaryShown.input, true)
    assert.ok(old.projects.sessionStatuses.includes('input'))
    assert.deepEqual(old.projects.headerSummary, [
        'running',
        'unread',
        'pending',
        'error',
        'input',
        'projects',
        'sessions',
    ])
    assert.deepEqual(old.projects.projectSummary, ['running', 'unread', 'pending', 'error', 'input', 'sessions'])
    assert.equal(old.projects.projectSummaryShown.input, true)

    const off = normalize({
        config: {
            recent: {
                sessionStatuses: ['running', 'unread'],
                headerSummary: ['running', 'unread', 'pending', 'error', 'input', 'projects', 'sessions'],
                headerSummaryShown: { input: false },
            },
        },
    }).config.recent
    assert.ok(!off.sessionStatuses.includes('input'))
    assert.equal(off.headerSummaryShown.input, false)
    assert.equal(off.headerSummary.includes('input'), true)
})
test('Empty Store notifications preserve local preferences', () => {
    let saved: object = {},
        listener!: (value: unknown) => void
    const store = {
        Get: () => saved,
        Set: (value: object) => {
            saved = value
        },
        Changed: {
            Connect: (f: typeof listener) => {
                listener = f
            },
        },
    }
    const p = preferences({ GetService: () => ({ Value: () => store }) }, { Fire() {} })
    p.set({ folded: ['local:project:p'] })
    listener(null)
    assert.deepEqual(p.get().folded, ['local:project:p'])
    listener(undefined)
    assert.deepEqual(p.get().folded, ['local:project:p'])
})
const { palette, valid, patterns } = load('./components/icons')
test('Legacy settings gain missing groups without duplicates and keep Projects visible', () => {
    const p = normalize({ order: ['projects', 'projects', 'lost'], hidden: ['projects'] })
    assert.deepEqual(p.order, ['projects', 'running', 'unread', 'recent', 'chats'])
    assert.deepEqual(p.hidden, [])
    assert.equal(p.hideNativeSessions, true)
    assert.equal(p.config.recent.maxRows, 5)
    assert.equal(p.config.chats.sort, 4)
})
test('Group edits, reset and undo remain independent with legacy orders and empty parts', () => {
    let p = normalize({
        targets: ['recent', 'chats'],
        config: { recent: { maxRows: 0, sort: 0 }, chats: { maxRows: 17, headerSummaryParts: { pending: [] } } },
    })
    assert.equal(p.config.recent.maxRows, 5)
    assert.equal(p.config.recent.sort, 4)
    assert.deepEqual(p.config.chats.headerSummaryParts.pending, [])
    p = update(p, { only: 'recent', patch: { sort: 1 } })
    p = update(p, { only: 'chats', reset: true })
    assert.equal(p.config.chats.maxRows, 5)
    assert.equal(p.config.recent.sort, 1)
    p = update(p, { undo: true })
    assert.equal(p.config.chats.maxRows, 17)
    assert.equal(p.config.recent.sort, 1)
})
test('Dragging and stale order entries preserve new projects', () => {
    assert.deepEqual(reorder(['a', 'b'], 'a', 'b', 'after'), ['b', 'a'])
    assert.deepEqual(
        ordered([{ key: 'a' }, { key: 'b' }], ['gone', 'b']).map((x: { key: string }) => x.key),
        ['b', 'a'],
    )
})
test('Malformed orders and settings fall back safely', () => {
    const p = normalize({
        orders: { local: { old: 1 }, 'local:r': ['local:b', 'bad', 2, 'local:b'], bad: 'x' },
        icons: null,
        flags: [],
    })
    assert.deepEqual(p.orders, { 'local:r': ['local:b', 'bad'] })
    assert.deepEqual(
        ordered([{ key: 'local:b' }, { key: 'local:a' }], p.orders['local:r']).map((x: { key: string }) => x.key),
        ['local:b', 'local:a'],
    )
    assert.deepEqual(
        ordered([{ key: 'a' }], { old: 1 }).map((x: { key: string }) => x.key),
        ['a'],
    )
    assert.deepEqual(p.icons, {})
    assert.deepEqual(p.flags, {})
})
test('Rail distance defaults to 6 px and accepts only integers from -500 to 999', () => {
    assert.equal(normalize({}).nav.distance, 6)
    assert.equal(normalize({ nav: { distance: 64 } }).nav.distance, 64)
    assert.equal(normalize({ nav: { distance: 0 } }).nav.distance, 0)
    assert.equal(normalize({ nav: { distance: 999 } }).nav.distance, 999)
    assert.equal(normalize({ nav: { distance: -500 } }).nav.distance, -500)
    for (const distance of [-501, 1000, 12.5, '64', null, undefined, NaN])
        assert.equal(normalize({ nav: { distance } }).nav.distance, 6)
})
test('Priority accepts typing, drops invalid entries and stays empty for status groups', () => {
    const p = normalize({
        config: {
            recent: { priority: ['input', 'bad', 'running', 'input', 'unread'] },
            running: { priority: ['input'] },
            unread: { priority: ['unread'] },
            chats: { priority: ['input'] },
        },
    })
    assert.deepEqual(p.config.recent.priority, ['input', 'running', 'unread'])
    assert.deepEqual(p.config.running.priority, [])
    assert.deepEqual(p.config.unread.priority, [])
    assert.deepEqual(p.config.chats.priority, ['input'])
    assert.deepEqual(normalize({}).config.recent.priority, ['running', 'unread', 'input'])
    assert.deepEqual(normalize({}).config.projects.headerSummaryParts.unread, ['dot', 'number', 'text'])
    assert.deepEqual(normalize({}).config.projects.projectSummaryParts.unread, ['dot', 'number', 'text'])
})
test('Legacy priority and unread labels migrate once and respect later opt-outs', () => {
    const migrated = normalize({
        config: {
            projects: {
                priority: [],
                headerSummaryParts: { unread: ['dot', 'number'] },
                projectSummaryParts: { unread: ['number', 'dot'] },
            },
            recent: { priority: [], headerSummaryParts: { unread: ['dot', 'number'] } },
            chats: { priority: [] },
        },
    })
    assert.equal(migrated.defaultsVersion, 8)
    assert.deepEqual(migrated.config.projects.priority, ['running', 'unread', 'input'])
    assert.deepEqual(migrated.config.projects.headerSummaryParts.unread, ['dot', 'number', 'text'])
    assert.deepEqual(migrated.config.projects.projectSummaryParts.unread, ['number', 'dot', 'text'])
    assert.deepEqual(migrated.config.recent.priority, ['running', 'unread', 'input'])
    assert.deepEqual(migrated.config.recent.headerSummaryParts.unread, ['dot', 'number', 'text'])
    assert.deepEqual(migrated.config.chats.priority, ['running', 'unread', 'input'])

    const custom = normalize({
        defaultsVersion: 2,
        config: {
            recent: { priority: [], headerSummaryParts: { unread: ['dot', 'number'] } },
            chats: { priority: ['unread'] },
        },
    })
    assert.deepEqual(custom.config.recent.priority, [])
    assert.deepEqual(custom.config.recent.headerSummaryParts.unread, ['dot', 'number'])
    assert.deepEqual(custom.config.chats.priority, ['unread'])

    const partial = normalize({ config: { recent: { priority: ['unread'] } } })
    assert.deepEqual(partial.config.recent.priority, ['unread'])
})
test('Version 3 migrates group defaults while preserving custom colors and project badges', () => {
    const old = { running: '#06B6D4', unread: '#347fea', pending: '#f97316', error: '#ef4444', input: '#8b5cf6' }
    const icons = { a: { color: '#347fea', shape: 2 } }
    const p = normalize({
        defaultsVersion: 2, icons,
        config: {
            projects: { headerSummaryDotColors: old, projectSummaryDotColors: { ...old, error: '#abcdef' } },
            recent: { headerSummaryDotColors: { ...old, unread: '#f59e0b' } },
            unread: { headerSummaryDotColors: { unread: '#f59e0b' } },
        },
    })
    const fresh = normalize({}).config
    assert.equal(p.defaultsVersion, 8)
    assert.deepEqual(p.icons, icons)
    assert.deepEqual(p.config.projects.headerSummaryDotColors, fresh.projects.headerSummaryDotColors)
    assert.deepEqual(p.config.projects.projectSummaryDotColors, { ...fresh.projects.projectSummaryDotColors, error: '#abcdef' })
    assert.equal(p.config.recent.headerSummaryDotColors.unread, '#f59e0b')
    assert.equal(p.config.unread.headerSummaryDotColors.unread, '#218732')
    p.config.recent.headerSummaryDotColors.input = '#8b5cf6'
    assert.deepEqual(normalize(p).config, p.config)
})
test('Version 3 and 4 upgrades replace only default running colors', () => {
    const p = normalize({
        defaultsVersion: 3,
        config: {
            projects: { headerSummaryDotColors: { running: '#00ad76' }, projectSummaryDotColors: { running: '#123456' } },
            recent: { headerSummaryDotColors: { running: '#10B981' } },
        },
    })
    assert.equal(p.config.projects.headerSummaryDotColors.running, '#34c759')
    assert.equal(p.config.projects.projectSummaryDotColors.running, '#123456')
    assert.equal(p.config.recent.headerSummaryDotColors.running, '#34c759')
    const v4 = normalize({ defaultsVersion: 4, config: { projects: { projectSummaryDotColors: { running: '#009537' } } } })
    assert.equal(v4.config.projects.projectSummaryDotColors.running, '#34c759')
    p.config.recent.headerSummaryDotColors.running = '#10b981'
    assert.deepEqual(normalize(p).config, p.config)
})
test('Version 5 upgrades the default running color to green and preserves custom and later choices', () => {
    const old = { running: '#009F90' }
    const p = normalize({ defaultsVersion: 5, config: {
        projects: { headerSummaryDotColors: old, projectSummaryDotColors: old },
        recent: { headerSummaryDotColors: { running: '#123456' } },
    } })
    assert.equal(p.config.projects.headerSummaryDotColors.running, '#34c759')
    assert.equal(p.config.projects.projectSummaryDotColors.running, '#34c759')
    assert.equal(p.config.recent.headerSummaryDotColors.running, '#123456')
    p.config.projects.headerSummaryDotColors.running = '#009f90'
    assert.deepEqual(normalize(p).config, p.config)
})
test('Count icons migrate only for default part order and preserve custom order, visibility and unread options', () => {
    const p = normalize({ defaultsVersion: 6, config: { projects: {
        headerSummaryParts: { projects: ['number', 'text'], sessions: ['text', 'number'], unread: ['number'] },
        projectSummaryParts: { sessions: [] },
    } } })
    const c = p.config.projects
    assert.deepEqual(c.headerSummaryParts.projects, ['dot', 'number', 'text'])
    assert.deepEqual(c.headerSummaryParts.sessions, ['text', 'number'])
    assert.deepEqual(c.headerSummaryParts.unread, ['number'])
    assert.deepEqual(c.projectSummaryParts.sessions, [])
    c.headerSummaryParts.projects = ['number', 'text']
    assert.deepEqual(normalize(p).config, p.config)
})
test('Version 8 updates only group defaults for unread, project and session icons', () => {
    const p = normalize({ defaultsVersion: 7, config: {
        projects: {
            headerSummaryDotColors: { unread: '#1664FF', projects: '#737984', sessions: '#123456' },
            projectSummaryDotColors: { unread: '#3b82f6', sessions: '#737984' },
        },
        recent: { headerSummaryDotColors: { unread: '#3B82F6', projects: '#654321' } },
    } })
    const c = p.config.projects
    assert.equal(c.headerSummaryDotColors.unread, '#218732')
    assert.equal(c.headerSummaryDotColors.projects, '#009c99')
    assert.equal(c.headerSummaryDotColors.sessions, '#123456')
    assert.equal(c.projectSummaryDotColors.unread, '#3b82f6')
    assert.equal(c.projectSummaryDotColors.sessions, '#3067eb')
    assert.equal(p.config.recent.headerSummaryDotColors.unread, '#218732')
    assert.equal(p.config.recent.headerSummaryDotColors.projects, '#654321')
    c.headerSummaryDotColors.projects = '#737984'
    assert.deepEqual(normalize(p).config, p.config)
})
test('Icon editing validates colors and supports cancellation', () => {
    assert.equal(palette.length, 100)
    assert.equal(new Set(palette).size, 100)
    assert.deepEqual(palette.slice(0, 7), ['#29b765', '#f47c30', '#3059df', '#edb536', '#08a4be', '#7344e0', '#e6469c'])
    assert.equal(patterns.length, 36)
    assert.ok(valid('#00aacc'))
    assert.ok(!valid('#12'))
    const p = normalize({})
    const next = update(p, { icon: 'local:p', value: { color: '#ffffff' } })
    assert.equal(p.icons['local:p'], undefined)
    assert.equal(next.icons['local:p'].color, '#ffffff')
})
test('Summaries retain only valid items, parts, colors and counts', () => {
    const c = normalize({
        config: {
            chats: {
                headerSummary: ['error', 'projects', 'error'],
                headerSummaryDotColors: { pending: 'bad' },
                maxRows: -2,
            },
        },
    }).config.chats
    assert.deepEqual(c.headerSummary, ['error', 'running', 'unread', 'pending', 'input', 'sessions'])
    assert.equal(c.headerSummaryShown.unread, false)
    assert.equal(c.headerSummaryShown.input, true)
    assert.equal(c.headerSummaryDotColors.pending, '#f59e0b')
    assert.equal(c.headerSummaryDotColors.input, '#a855f7')
    assert.equal(c.maxRows, 5)
})
