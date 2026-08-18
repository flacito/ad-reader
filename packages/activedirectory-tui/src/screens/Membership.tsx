/**
 * Membership check: "is this person in that group?"
 *
 * Shows the resolved chain rather than only a yes/no, because the useful
 * follow-up question is always *why*.
 */

import { Box, Text, useInput } from 'ink'
import React, { useState } from 'react'

import { Field, Header, ResultList, StatusBar, TextInput } from '../components/index.js'

export interface MembershipResult {
  isMember: boolean
  groups: { dn: string; cn?: string | undefined }[]
}

export function Membership({
  onCheck,
  connection,
  onBack,
}: {
  onCheck: (username: string, groupName: string, recursive: boolean) => Promise<MembershipResult>
  connection: string
  onBack: () => void
}): React.ReactElement {
  const [username, setUsername] = useState('')
  const [groupName, setGroupName] = useState('')
  const [recursive, setRecursive] = useState(true)
  const [focus, setFocus] = useState<'username' | 'group'>('username')
  const [result, setResult] = useState<MembershipResult | undefined>()
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)

  const run = (): void => {
    if (username.trim() === '' || groupName.trim() === '') {
      setError('Both a username and a group are required.')
      return
    }

    setBusy(true)
    setError(undefined)

    onCheck(username, groupName, recursive).then(
      (found) => {
        setResult(found)
        setBusy(false)
      },
      (cause: unknown) => {
        setError(cause instanceof Error ? cause.message : String(cause))
        setResult(undefined)
        setBusy(false)
      },
    )
  }

  useInput((input, key) => {
    if (key.escape) {
      onBack()
      return
    }
    if (key.tab) {
      setFocus((current) => (current === 'username' ? 'group' : 'username'))
      return
    }
    if (input === 'r' && key.ctrl) {
      setRecursive((current) => !current)
      return
    }
    if (key.return && focus === 'username') setFocus('group')
  })

  return (
    <Box flexDirection="column">
      <Header
        title="Check group membership"
        subtitle="Ctrl+R toggles nested-group resolution"
      />

      <Field label="Username" focused={focus === 'username'}>
        <TextInput
          value={username}
          onChange={setUsername}
          focus={focus === 'username'}
          placeholder="sAMAccountName, UPN, or DN"
        />
      </Field>

      <Field label="Group" focused={focus === 'group'}>
        <TextInput
          value={groupName}
          onChange={setGroupName}
          onSubmit={run}
          focus={focus === 'group'}
          placeholder="Group cn or DN"
        />
      </Field>

      <Box marginTop={1}>
        <Text dimColor>
          Nested groups: <Text color={recursive ? 'green' : 'yellow'}>{recursive ? 'resolved' : 'direct only'}</Text>
        </Text>
      </Box>

      {result ? (
        <Box flexDirection="column" marginTop={1}>
          {result.isMember ? (
            <Text color="green">✓ {username} is a member of {groupName}</Text>
          ) : (
            <Text color="red">✗ {username} is not a member of {groupName}</Text>
          )}

          <Box marginTop={1} flexDirection="column">
            <Text dimColor>
              All groups for this user ({result.groups.length}):
            </Text>
            <ResultList
              items={result.groups}
              render={(group) => group.cn ?? group.dn}
              isActive={false}
              height={8}
              emptyMessage="None."
            />
          </Box>
        </Box>
      ) : null}

      <StatusBar
        connection={connection}
        busy={busy}
        {...(error !== undefined ? { error } : {})}
        hint="Tab to switch fields · Enter to check · Esc to go back"
      />
    </Box>
  )
}
