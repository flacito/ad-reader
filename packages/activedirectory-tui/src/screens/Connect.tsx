/**
 * Connection screen.
 *
 * The password field is prompted here and held only in component state for the
 * lifetime of the process. It is never written to the config file.
 */

import { Box, Text, useInput } from 'ink'
import React, { useState } from 'react'

import { Field, Header, StatusBar, TextInput } from '../components/index.js'
import type { ConnectionProfile } from '../config.js'

const FIELDS = ['url', 'baseDN', 'username', 'password'] as const
type FieldName = (typeof FIELDS)[number]

export function Connect({
  initial,
  onConnect,
  error,
  busy,
}: {
  initial: Partial<ConnectionProfile>
  onConnect: (profile: ConnectionProfile) => void
  error?: string
  busy?: boolean
}): React.ReactElement {
  const [url, setUrl] = useState(initial.url ?? '')
  const [baseDN, setBaseDN] = useState(initial.baseDN ?? '')
  const [username, setUsername] = useState(initial.username ?? '')
  const [password, setPassword] = useState(initial.password ?? '')
  const [anonymous, setAnonymous] = useState(initial.anonymous ?? false)
  const [focus, setFocus] = useState<FieldName>('url')

  const submit = (): void => {
    onConnect({
      url,
      baseDN,
      ...(anonymous ? { anonymous: true } : { username, password }),
      ...(initial.insecureSkipTlsVerify ? { insecureSkipTlsVerify: true } : {}),
      ...(initial.startTls ? { startTls: true } : {}),
    })
  }

  useInput((input, key) => {
    if (key.tab || (key.return && focus !== 'password')) {
      const order: readonly FieldName[] = anonymous ? ["url", "baseDN"] : FIELDS
      const index = order.indexOf(focus)
      const next = order[(index + 1) % order.length]
      if (next) setFocus(next)
      return
    }

    if (input === 'a' && key.ctrl) {
      setAnonymous((current) => !current)
      return
    }

    if (key.return) submit()
  })

  const isPlaintext = url.startsWith('ldap://')

  return (
    <Box flexDirection="column">
      <Header title="Connect" subtitle="Tab moves between fields · Ctrl+A toggles anonymous · Enter connects" />

      <Box flexDirection="column" gap={0}>
        <Field label="URL" focused={focus === 'url'}>
          <TextInput
            value={url}
            onChange={setUrl}
            focus={focus === 'url'}
            placeholder="ldaps://dc1.example.com"
          />
        </Field>

        <Field label="Base DN" focused={focus === 'baseDN'}>
          <TextInput
            value={baseDN}
            onChange={setBaseDN}
            focus={focus === 'baseDN'}
            placeholder="DC=example,DC=com"
          />
        </Field>

        {anonymous ? (
          <Box marginTop={1}>
            <Text color="yellow">Binding anonymously (Ctrl+A to use credentials)</Text>
          </Box>
        ) : (
          <>
            <Field label="Username" focused={focus === 'username'}>
              <TextInput
                value={username}
                onChange={setUsername}
                focus={focus === 'username'}
                placeholder="user@example.com"
              />
            </Field>

            <Field label="Password" focused={focus === 'password'}>
              <TextInput
                value={password}
                onChange={setPassword}
                onSubmit={submit}
                focus={focus === 'password'}
                mask
                placeholder="(prompted, never saved)"
              />
            </Field>
          </>
        )}
      </Box>

      {isPlaintext && !anonymous && password ? (
        <Box marginTop={1}>
          <Text color="yellow">
            ⚠ ldap:// sends the password unencrypted. Prefer ldaps:// or StartTLS.
          </Text>
        </Box>
      ) : null}

      <StatusBar busy={busy} {...(error !== undefined ? { error } : {})} hint="Enter to connect" />
    </Box>
  )
}
