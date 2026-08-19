/**
 * Generic search screen, shared by the user and group explorers.
 *
 * Type a term, hit Enter, arrow through results, Enter again to inspect the
 * full attribute set.
 */

import { Box, Text, useInput } from 'ink'
import React, { useState } from 'react'

import { AttributeTable, Header, ResultList, StatusBar, TextInput } from '../components/index.js'

export interface SearchScreenProps<T extends { dn: string }> {
  title: string
  subtitle?: string
  placeholder: string
  /** Runs the query. Errors are surfaced rather than thrown. */
  onSearch: (term: string) => Promise<T[]>
  /** How each result is summarised in the list. */
  renderItem: (item: T) => string
  connection: string
  onBack: () => void
  /** Extra actions offered when an item is selected. */
  detailActions?: { key: string; label: string; run: (item: T) => void }[]
}

export function SearchScreen<T extends { dn: string }>({
  title,
  subtitle,
  placeholder,
  onSearch,
  renderItem,
  connection,
  onBack,
  detailActions = [],
}: SearchScreenProps<T>): React.ReactElement {
  const [term, setTerm] = useState('')
  const [results, setResults] = useState<T[]>([])
  const [selected, setSelected] = useState<T | undefined>()
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const [searched, setSearched] = useState(false)

  const mode = selected ? 'detail' : results.length > 0 ? 'results' : 'input'

  const run = (value: string): void => {
    if (value.trim() === '') return
    setBusy(true)
    setError(undefined)

    onSearch(value).then(
      (found) => {
        setResults(found)
        setSearched(true)
        setBusy(false)
      },
      (cause: unknown) => {
        setError(cause instanceof Error ? cause.message : String(cause))
        setResults([])
        setSearched(true)
        setBusy(false)
      },
    )
  }

  useInput((input, key) => {
    if (key.escape) {
      if (selected) setSelected(undefined)
      else if (results.length > 0) setResults([])
      else onBack()
      return
    }

    if (mode === 'detail' && selected) {
      const action = detailActions.find((candidate) => candidate.key === input)
      if (action) action.run(selected)
    }
  })

  return (
    <Box flexDirection="column">
      <Header title={title} {...(subtitle !== undefined ? { subtitle } : {})} />

      {mode === 'input' ? (
        <>
          <Box>
            <Text color="cyan">Search: </Text>
            <TextInput value={term} onChange={setTerm} onSubmit={run} placeholder={placeholder} />
          </Box>
          {searched && !busy && !error ? (
            <Box marginTop={1}>
              <Text dimColor>No results.</Text>
            </Box>
          ) : null}
        </>
      ) : null}

      {mode === 'results' ? (
        <Box flexDirection="column">
          <Text dimColor>
            {results.length} result{results.length === 1 ? '' : 's'} for “{term}”
          </Text>
          <Box marginTop={1}>
            <ResultList items={results} render={renderItem} onSelect={setSelected} />
          </Box>
        </Box>
      ) : null}

      {mode === 'detail' && selected ? (
        <Box flexDirection="column">
          <Text bold>{selected.dn}</Text>
          <Box marginTop={1}>
            <AttributeTable entry={selected} />
          </Box>
          {detailActions.length > 0 ? (
            <Box marginTop={1}>
              <Text dimColor>
                {detailActions.map((action) => `[${action.key}] ${action.label}`).join('  ')}
              </Text>
            </Box>
          ) : null}
        </Box>
      ) : null}

      <StatusBar
        connection={connection}
        busy={busy}
        {...(error !== undefined ? { error } : {})}
        hint={
          mode === 'input'
            ? 'Enter to search · Esc to go back'
            : mode === 'results'
              ? '↑↓ to move · Enter to inspect · Esc to search again'
              : 'Esc to return to results'
        }
      />
    </Box>
  )
}
