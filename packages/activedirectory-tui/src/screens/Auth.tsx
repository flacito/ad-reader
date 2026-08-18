/**
 * Authentication tester.
 *
 * The "is my AD config right, and can this person actually log in" screen.
 * Credentials entered here are used for one bind and then discarded.
 */

import { Box, Text, useInput } from 'ink'
import React, { useState } from 'react'

import { Field, Header, StatusBar, TextInput } from '../components/index.js'

export function Auth({
  onTest,
  connection,
  onBack,
}: {
  onTest: (username: string, password: string) => Promise<boolean>
  connection: string
  onBack: () => void
}): React.ReactElement {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [focus, setFocus] = useState<'username' | 'password'>('username')
  const [result, setResult] = useState<boolean | undefined>()
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)

  const run = (): void => {
    if (username === '' || password === '') {
      setError('Both a username and a password are required.')
      return
    }

    setBusy(true)
    setError(undefined)
    setResult(undefined)

    onTest(username, password).then(
      (ok) => {
        setResult(ok)
        setBusy(false)
        // Discard the password as soon as the bind resolves — there is no
        // reason for it to stay in memory once the answer is known.
        setPassword('')
      },
      (cause: unknown) => {
        setError(cause instanceof Error ? cause.message : String(cause))
        setBusy(false)
        setPassword('')
      },
    )
  }

  useInput((_input, key) => {
    if (key.escape) {
      onBack()
      return
    }
    if (key.tab) {
      setFocus((current) => (current === 'username' ? 'password' : 'username'))
      return
    }
    if (key.return && focus === 'username') setFocus('password')
  })

  return (
    <Box flexDirection="column">
      <Header
        title="Test authentication"
        subtitle="Performs a single bind. Nothing is written, and the password is discarded afterwards."
      />

      <Field label="Username" focused={focus === 'username'}>
        <TextInput
          value={username}
          onChange={setUsername}
          focus={focus === 'username'}
          placeholder="user@example.com, DOMAIN\\user, or a full DN"
        />
      </Field>

      <Field label="Password" focused={focus === 'password'}>
        <TextInput
          value={password}
          onChange={setPassword}
          onSubmit={run}
          focus={focus === 'password'}
          mask
          placeholder="(not saved)"
        />
      </Field>

      {result !== undefined ? (
        <Box marginTop={1}>
          {result ? (
            <Text color="green">✓ Authentication succeeded</Text>
          ) : (
            <Text color="red">✗ Authentication failed — credentials rejected</Text>
          )}
        </Box>
      ) : null}

      <StatusBar
        connection={connection}
        busy={busy}
        {...(error !== undefined ? { error } : {})}
        hint="Tab to switch fields · Enter to test · Esc to go back"
      />
    </Box>
  )
}
