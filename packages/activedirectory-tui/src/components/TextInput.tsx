/**
 * A minimal single-line text input.
 *
 * Written here rather than pulled from a package: it is ~60 lines, and this
 * project's whole premise is that a small, auditable dependency tree is worth
 * more than saving them.
 */

import { Text, useInput } from 'ink'
import React, { useState } from 'react'

export interface TextInputProps {
  value: string
  onChange: (value: string) => void
  onSubmit?: (value: string) => void
  placeholder?: string
  /** Renders the value as bullets. Used for password entry. */
  mask?: boolean
  focus?: boolean
}

export function TextInput({
  value,
  onChange,
  onSubmit,
  placeholder = '',
  mask = false,
  focus = true,
}: TextInputProps): React.ReactElement {
  const [cursor, setCursor] = useState(value.length)

  useInput(
    (input, key) => {
      if (key.return) {
        onSubmit?.(value)
        return
      }

      if (key.leftArrow) {
        setCursor((current) => Math.max(0, current - 1))
        return
      }

      if (key.rightArrow) {
        setCursor((current) => Math.min(value.length, current + 1))
        return
      }

      if (key.backspace || key.delete) {
        if (cursor === 0) return
        onChange(value.slice(0, cursor - 1) + value.slice(cursor))
        setCursor((current) => Math.max(0, current - 1))
        return
      }

      // Ignore control sequences; only printable input edits the value.
      if (key.ctrl || key.meta || key.escape || key.tab || key.upArrow || key.downArrow) {
        return
      }

      if (input) {
        onChange(value.slice(0, cursor) + input + value.slice(cursor))
        setCursor((current) => current + input.length)
      }
    },
    { isActive: focus },
  )

  if (value === '') {
    return <Text dimColor>{placeholder}</Text>
  }

  const shown = mask ? '•'.repeat(value.length) : value
  return <Text>{shown}</Text>
}
