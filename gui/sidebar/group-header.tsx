import ui from '@opencode/ui'
import { badge } from '../components/icons'
import { inlineSummary, type SummaryItem } from '../components/display'
import { HEADER_HEIGHT, textWidth } from '../constants/metrics'
import type { Preferences, ProjectRow } from '../types/types'

// Group and project headers share the same layout contract. The
// parent supplies already scoped actions and drag state for the
// current interaction mode.
interface HeaderProps {
  key: string
  name: string
  project?: ProjectRow
  preferences: Preferences
  closed: boolean
  width: number
  items: SummaryItem[]
  actions: UiNode[]
  fold: () => void
  drag: UiBoxProps
  lifted: boolean
  insertion: UiNode | null
  preview: UiNode | null
}

// The sidebar owns folding, ordering and session creation. The
// header distributes width among the supplied controls and summary items.
export function groupHeader(props: HeaderProps) {
  const { key, name, project, closed, width, actions, items } = props
  const gap = 5
  const buttonWidth = 22
  const paddingRight = 2
  // Reserve action space even for hover-only buttons. Otherwise the
  // summary would change width as the pointer crosses the row.
  const buttons = actions.length * (buttonWidth + gap) + paddingRight
  // Allow a badge and a minimum readable project name, or the
  // estimated full width of a regular group label. Desktop handles
  // clipping until a measurement arrives.
  const available = width - buttons - (project ? 100 : 34 + textWidth(name, 14))
  return (
    <row
      key={key}
      w="full"
      h={HEADER_HEIGHT}
      align="center"
      gap={gap}
      pl={project ? 8 : 0}
      pr={paddingRight}
      radius={6}
      hoverGroup={true}
      hover="surface-hover"
      focusable={true}
      onPress={props.fold}
      help={project?.directory ?? undefined}
      fill={props.lifted ? 'surface-selected' : undefined}
      {...props.drag}
    >
      <text size={11} color="text-weak" w={12} shrink={false}>
        {closed ? '›' : '⌄'}
      </text>
      {project ? badge(ui, props.preferences, project) : null}
      <text
        truncate={true}
        shrink={!!project}
        minW={project ? 38 : 0}
        weight="semibold"
        color={project ? undefined : 'text-strong'}
      >
        {name}
      </text>
      {available > 0
        ? inlineSummary(
            items,
            { shrink: !Number.isFinite(available), minW: 0 },
            available,
            props.preferences.animateRunning,
          )
        : null}
      <box grow={1} />
      {actions}
      {props.insertion}
      {props.preview}
    </row>
  )
}
