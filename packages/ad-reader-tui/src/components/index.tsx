/** Shared presentational pieces. */

import { Box, Text, useInput } from 'ink'
import React, { useState } from 'react'

export { TextInput } from './TextInput.js'

/** A labelled field with a focus indicator. */
export function Field({
  label,
  focused,
  children,
}: {
  label: string
  focused?: boolean | undefined
  children: React.ReactNode
}): React.ReactElement {
  return (
    <Box>
      <Box width={16}>
        <Text {...(focused ? { color: "cyan" as const, bold: true } : {})}>
          {focused ? '❯ ' : '  '}
          {label}
        </Text>
      </Box>
      <Box flexGrow={1}>{children}</Box>
    </Box>
  )
}

export interface MenuItem {
  key: string
  label: string
  hint?: string
}

/** A vertical menu driven by the arrow keys. */
export function Menu({
  items,
  onSelect,
  isActive = true,
}: {
  items: MenuItem[]
  onSelect: (key: string) => void
  isActive?: boolean
}): React.ReactElement {
  const [index, setIndex] = useState(0)

  useInput(
    (_input, key) => {
      if (key.upArrow) setIndex((current) => (current === 0 ? items.length - 1 : current - 1))
      if (key.downArrow) setIndex((current) => (current + 1) % items.length)
      if (key.return) {
        const item = items[index]
        if (item) onSelect(item.key)
      }
    },
    { isActive },
  )

  return (
    <Box flexDirection="column">
      {items.map((item, position) => (
        <Box key={item.key}>
          <Text {...(position === index ? { color: "cyan" as const, bold: true } : {})}>
            {position === index ? '❯ ' : '  '}
            {item.label}
          </Text>
          {item.hint ? <Text dimColor> — {item.hint}</Text> : null}
        </Box>
      ))}
    </Box>
  )
}

/** Renders an entry's attributes as an aligned table. */
export function AttributeTable({
  entry,
  maxValueLength = 90,
}: {
  entry: Record<string, unknown>
  maxValueLength?: number
}): React.ReactElement {
  const rows = Object.entries(entry)
    .filter(([, value]) => value !== undefined && value !== '')
    .sort(([a], [b]) => a.localeCompare(b))

  const width = Math.min(28, Math.max(...rows.map(([name]) => name.length), 4) + 2)

  return (
    <Box flexDirection="column">
      {rows.map(([name, value]) => (
        <Box key={name}>
          <Box width={width}>
            <Text color="cyan">{name}</Text>
          </Box>
          <Box flexGrow={1}>
            <Text wrap="truncate-end">{formatValue(value, maxValueLength)}</Text>
          </Box>
        </Box>
      ))}
    </Box>
  )
}

function formatValue(value: unknown, maxLength: number): string {
  const rendered = Array.isArray(value)
    ? `[${value.length}] ${value.map(String).join(', ')}`
    : Buffer.isBuffer(value)
      ? `<${value.length} bytes>`
      : String(value)

  return rendered.length > maxLength ? `${rendered.slice(0, maxLength - 1)}…` : rendered
}

/** A scrollable, selectable list of results. */
export function ResultList<T>({
  items,
  render,
  onSelect,
  isActive = true,
  height = 12,
  emptyMessage = 'No results.',
}: {
  items: T[]
  render: (item: T) => string
  onSelect?: (item: T) => void
  isActive?: boolean
  height?: number
  emptyMessage?: string
}): React.ReactElement {
  const [index, setIndex] = useState(0)

  useInput(
    (_input, key) => {
      if (items.length === 0) return
      if (key.upArrow) setIndex((current) => Math.max(0, current - 1))
      if (key.downArrow) setIndex((current) => Math.min(items.length - 1, current + 1))
      if (key.return) {
        const item = items[index]
        if (item !== undefined) onSelect?.(item)
      }
    },
    { isActive },
  )

  if (items.length === 0) {
    return <Text dimColor>{emptyMessage}</Text>
  }

  // Keep the selection inside the visible window.
  const start = Math.max(0, Math.min(index - Math.floor(height / 2), items.length - height))
  const visible = items.slice(Math.max(0, start), Math.max(0, start) + height)

  return (
    <Box flexDirection="column">
      {visible.map((item, position) => {
        const absolute = Math.max(0, start) + position
        return (
          <Box key={absolute}>
            <Text {...(absolute === index ? { color: "cyan" as const, bold: true } : {})}>
              {absolute === index ? '❯ ' : '  '}
              {render(item)}
            </Text>
          </Box>
        )
      })}
      {items.length > height ? (
        <Text dimColor>
          {'  '}
          {index + 1} of {items.length}
        </Text>
      ) : null}
    </Box>
  )
}

/** Status line shown at the bottom of every screen. */
export function StatusBar({
  connection,
  hint,
  error,
  busy,
}: {
  connection?: string | undefined
  hint?: string | undefined
  error?: string | undefined
  busy?: boolean | undefined
}): React.ReactElement {
  return (
    <Box flexDirection="column" marginTop={1}>
      {error ? (
        <Box>
          <Text color="red">✗ {error}</Text>
        </Box>
      ) : null}
      <Box>
        <Text dimColor>
          {busy ? '… working  ' : ''}
          {connection ? `${connection}  ` : ''}
          <Text color="green">read-only</Text>
          {hint ? `  ${hint}` : ''}
        </Text>
      </Box>
    </Box>
  )
}

/** Screen heading. */
export function Header({ title, subtitle }: { title: string; subtitle?: string | undefined }): React.ReactElement {
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Text bold color="cyan">
        {title}
      </Text>
      {subtitle ? <Text dimColor>{subtitle}</Text> : null}
    </Box>
  )
}
