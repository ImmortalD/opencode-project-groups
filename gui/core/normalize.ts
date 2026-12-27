import { GROUP, GROUPS } from '../constants/groups'
import { ICON_RULE, LIMITS, NAV_GAP, NAV_LENGTH, PREVIEW, integer, option } from '../constants/options'
import type { Preferences, IconStyle } from '../types/types'
import { patterns } from '../icons/art'
import { valid } from './color'
import { defaults } from './defaults'
import { orderGroup } from './keys'
import { directoryPath } from './groups'
import { DEFAULTS_VERSION } from './migrations'
import { isObject, plainObject, uniqueStrings, validGroups, type Raw } from './values'

function records(value: unknown) {
    return Object.entries(plainObject(value)).filter((entry): entry is [string, Raw] => isObject(entry[1]))
}

function iconStyle(raw: Raw): Partial<IconStyle> {
    const icon: Partial<IconStyle> = { ...raw }
    if (!valid(icon.color)) delete icon.color
    if (typeof icon.shape !== 'number' || !Number.isInteger(icon.shape) || !patterns[icon.shape]) delete icon.shape
    if (typeof icon.rule !== 'number' || !Object.values(ICON_RULE).includes(icon.rule)) delete icon.rule
    return icon
}

export function normalize(raw: unknown): Preferences {
    const p = plainObject(raw)
    const config = {} as Preferences['config']
    const saved = plainObject(p.config)
    const version =
        typeof p.defaultsVersion === 'number' && Number.isInteger(p.defaultsVersion) && p.defaultsVersion >= 1
            ? p.defaultsVersion
            : 1
    for (const group of GROUPS) config[group] = defaults(group, plainObject(saved[group]), version)
    const orders = Object.fromEntries(
        Object.entries(plainObject(p.orders)).flatMap(([key, list]) =>
            Array.isArray(list) ? [[key, uniqueStrings(list)]] : [],
        ),
    )
    if (!p.orderVersion)
        for (const id of Object.keys(orders)) {
            const key = orderGroup(id)
            if (key && Number(plainObject(saved[key]).sort) > 0) delete orders[id]
        }
    const nav = plainObject(p.nav)
    return {
        ...p,
        defaultsVersion: Math.max(DEFAULTS_VERSION, version),
        config,
        undo: null,
        orderVersion: 1,
        hideNativeSessions: p.hideNativeSessions !== false,
        animateRunning: p.animateRunning === undefined || p.animateRunning === true,
        order: Array.from(new Set([...validGroups(p.order), ...GROUPS])),
        hidden: validGroups(p.hidden).filter((group) => group !== GROUP.PROJECTS),
        folded: uniqueStrings(p.folded),
        icons: Object.fromEntries(records(p.icons).map(([key, value]) => [key, iconStyle(value)])),
        orders,
        flags: Object.fromEntries(records(p.flags)),
        closedProjects: uniqueStrings(p.closedProjects),
        initials: p.initials !== false,
        hiddenDirectories: uniqueStrings(p.hiddenDirectories).map(directoryPath).filter(Boolean),
        nav: {
            ...nav,
            show: nav.show !== false,
            length: option(NAV_LENGTH, nav.length, NAV_LENGTH.STANDARD),
            gap: option(NAV_GAP, nav.gap, NAV_GAP.STANDARD),
            preview: option(PREVIEW, nav.preview, PREVIEW.ANSWER),
            distance: integer(nav.distance, LIMITS.distance),
        },
    }
}
