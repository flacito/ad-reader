/**
 * The application shell: connection lifecycle and screen routing.
 */

import { ActiveDirectory, type Group, type User } from '@flacito/activedirectory'
import { Box, Text, useApp, useInput } from 'ink'
import React, { useCallback, useEffect, useMemo, useState } from 'react'

import { AttributeTable, Header, Menu, StatusBar } from './components/index.js'
import type { ConnectionProfile } from './config.js'
import { Auth } from './screens/Auth.js'
import { Connect } from './screens/Connect.js'
import { Membership } from './screens/Membership.js'
import { SearchScreen } from './screens/Search.js'

type Screen =
  | 'connect'
  | 'menu'
  | 'auth'
  | 'users'
  | 'groups'
  | 'group-members'
  | 'membership'
  | 'root-dse'

const MENU_ITEMS = [
  { key: 'users', label: 'Find users', hint: 'search by name, UPN, or DN' },
  { key: 'groups', label: 'Find groups', hint: 'search by cn or DN' },
  { key: 'group-members', label: 'Group members', hint: 'who belongs to a group' },
  { key: 'membership', label: 'Check membership', hint: 'is a user in a group' },
  { key: 'auth', label: 'Test authentication', hint: 'verify credentials bind' },
  { key: 'root-dse', label: 'Root DSE', hint: 'server capabilities' },
  { key: 'quit', label: 'Quit' },
]

export function App({ initialProfile }: { initialProfile?: ConnectionProfile }): React.ReactElement {
  const { exit } = useApp()

  const [screen, setScreen] = useState<Screen>('connect')
  const [ad, setAd] = useState<ActiveDirectory | undefined>()
  const [profile, setProfile] = useState<ConnectionProfile | undefined>(initialProfile)
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const [rootDSE, setRootDSE] = useState<Record<string, unknown> | undefined>()

  const connectionLabel = useMemo(
    () => (profile ? `${profile.url} · ${profile.baseDN}` : ''),
    [profile],
  )

  const connect = useCallback((candidate: ConnectionProfile) => {
    setBusy(true)
    setError(undefined)

    const client = new ActiveDirectory({
      url: candidate.url,
      baseDN: candidate.baseDN,
      ...(candidate.anonymous
        ? { anonymous: true }
        : { username: candidate.username ?? '', password: candidate.password ?? '' }),
      ...(candidate.insecureSkipTlsVerify ? { insecureSkipTlsVerify: true } : {}),
      ...(candidate.startTls ? { startTls: true } : {}),
      allowPlaintextCredentials: true,
    })

    // Prove the connection works before showing a menu that implies it does.
    client.getRootDSE().then(
      () => {
        setAd(client)
        setProfile(candidate)
        setScreen('menu')
        setBusy(false)
      },
      (cause: unknown) => {
        setError(cause instanceof Error ? cause.message : String(cause))
        setBusy(false)
      },
    )
  }, [])

  // Connect straight away when the configuration is already complete.
  useEffect(() => {
    if (initialProfile?.url && initialProfile.baseDN && (initialProfile.password ?? initialProfile.anonymous)) {
      connect(initialProfile)
    }
  }, [initialProfile, connect])

  const quit = useCallback(() => {
    void ad?.dispose()
    exit()
  }, [ad, exit])

  useInput((input, key) => {
    if (input === 'q' && screen === 'menu') quit()
    if (key.escape && screen === 'menu') quit()
  })

  if (screen === 'connect') {
    return (
      <Connect
        initial={profile ?? {}}
        onConnect={connect}
        busy={busy}
        {...(error !== undefined ? { error } : {})}
      />
    )
  }

  if (!ad) {
    return <Text color="red">Not connected.</Text>
  }

  switch (screen) {
    case 'menu':
      return (
        <Box flexDirection="column">
          <Header title="Active Directory Explorer" subtitle={connectionLabel} />
          <Menu items={MENU_ITEMS} onSelect={(key) => (key === 'quit' ? quit() : setScreen(key as Screen))} />
          <StatusBar hint="↑↓ to move · Enter to select · q to quit" />
        </Box>
      )

    case 'users':
      return (
        <SearchScreen<User>
          title="Find users"
          subtitle="Matches sAMAccountName, userPrincipalName, or a distinguished name"
          placeholder="jdoe, jdoe@example.com, or CN=…"
          connection={connectionLabel}
          onBack={() => setScreen('menu')}
          onSearch={async (term) => {
            const user = await ad.findUser(term, { attributes: ['*'] })
            return user ? [user] : []
          }}
          renderItem={(user) => `${String(user.displayName ?? user.cn ?? user.dn)}  ${String(user.mail ?? '')}`}
        />
      )

    case 'groups':
      return (
        <SearchScreen<Group>
          title="Find groups"
          subtitle="Matches cn or a distinguished name"
          placeholder="Domain Admins, or CN=…"
          connection={connectionLabel}
          onBack={() => setScreen('menu')}
          onSearch={async (term) => {
            const group = await ad.findGroup(term, { attributes: ['*'] })
            return group ? [group] : []
          }}
          renderItem={(group) => `${String(group.cn ?? group.dn)}  ${String(group.description ?? '')}`}
        />
      )

    case 'group-members':
      return (
        <SearchScreen<User>
          title="Group members"
          subtitle="Lists the users belonging to a group, resolving nested groups"
          placeholder="Group cn or DN"
          connection={connectionLabel}
          onBack={() => setScreen('menu')}
          onSearch={(term) => ad.getUsersForGroup(term, { recursive: true })}
          renderItem={(user) =>
            `${String(user.displayName ?? user.cn ?? user.dn)}  ${String(user.sAMAccountName ?? '')}`
          }
        />
      )

    case 'membership':
      return (
        <Membership
          connection={connectionLabel}
          onBack={() => setScreen('menu')}
          onCheck={async (username, groupName, recursive) => {
            const groups = await ad.getGroupMembershipForUser(username, { recursive })
            const isMember = await ad.isUserMemberOf(username, groupName, { recursive })
            return { isMember, groups }
          }}
        />
      )

    case 'auth':
      return (
        <Auth
          connection={connectionLabel}
          onBack={() => setScreen('menu')}
          onTest={(username, password) => ad.authenticate(username, password)}
        />
      )

    case 'root-dse':
      return <RootDSEScreen ad={ad} connection={connectionLabel} onBack={() => setScreen('menu')} cache={[rootDSE, setRootDSE]} />

    default:
      return <Text>Unknown screen.</Text>
  }
}

function RootDSEScreen({
  ad,
  connection,
  onBack,
  cache,
}: {
  ad: ActiveDirectory
  connection: string
  onBack: () => void
  cache: [
    Record<string, unknown> | undefined,
    React.Dispatch<React.SetStateAction<Record<string, unknown> | undefined>>,
  ]
}): React.ReactElement {
  const [rootDSE, setRootDSE] = cache
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (rootDSE) return
    setBusy(true)
    ad.getRootDSE().then(
      (entry) => {
        setRootDSE(entry)
        setBusy(false)
      },
      (cause: unknown) => {
        setError(cause instanceof Error ? cause.message : String(cause))
        setBusy(false)
      },
    )
  }, [ad, rootDSE, setRootDSE])

  useInput((_input, key) => {
    if (key.escape) onBack()
  })

  return (
    <Box flexDirection="column">
      <Header title="Root DSE" subtitle="Naming contexts and supported controls" />
      {rootDSE ? <AttributeTable entry={rootDSE} /> : <Text dimColor>Loading…</Text>}
      <StatusBar
        connection={connection}
        busy={busy}
        {...(error !== undefined ? { error } : {})}
        hint="Esc to go back"
      />
    </Box>
  )
}
