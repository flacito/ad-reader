/**
 * The test directory.
 *
 * The entries, names, and membership graph are ported from
 * `node-activedirectory2`'s `test/mockServer/schema.js` (MIT, © 2014 George
 * Heeres), so the behavioural tests carried across from that project still mean
 * something. The representation differs — a flat entry list rather than a
 * nested tree bound to ldapjs's RDN class — because the tree was plumbing for a
 * server implementation this project does not use.
 *
 * The membership graph is the valuable part, and it is preserved exactly,
 * including the deliberate `grpa` ↔ `grpb` cycle. Any code that walks group
 * membership recursively will hang on that cycle unless it tracks visited
 * nodes, which is precisely why it is here.
 */

export const BASE_DN = 'DC=domain,DC=com'

const GROUP_CATEGORY = 'CN=Group,CN=Schema,CN=Configuration,DC=domain,DC=com'
const PERSON_CATEGORY = 'CN=Person,CN=Schema,CN=Configuration,DC=domain,DC=com'
const OTHER_CATEGORY = 'CN=Other,CN=Schema,CN=Configuration,DC=domain,DC=com'

/** One directory entry: a DN plus its attributes. */
export interface FixtureEntry {
  dn: string
  attributes: Record<string, string | string[]>
}

const GROUP_NAMES = [
  'Account - Department #1',
  'Account - Department #2',
  'Account - Department #3',
  'Account - Department #4',
  'All Directors',
  'Another Group',
  'Authors',
  'Budget Users',
  'Domain Admins',
  'My Group',
  'My Group #1',
  'My Group #2',
  'My Nested Users',
  'My Users',
  'My Nested Nested Users',
  'My Nested Nested Nested Users',
  'Parking Department',
  'Parking Users',
  'Security Users',
  'Security Owners',
  'System Directors',
  'VPN Users',
  'Web Administrator',
  'Yet Another Group',
  'Budget Director',
  'Accounts Receivable Director',
  'Editors',
  'Contributors',
  'Web Editors',
  'Web Users',
  'grpa',
  'grpb',
] as const

const OTHER_OBJECTS = [
  'parking-computer-01',
  'parking-computer-02',
  'security-test-01',
  'security-test-02',
  'security-audit-01',
] as const

export const groupDn = (name: string) => `CN=${name},OU=Domain Groups,${BASE_DN}`
export const userDn = (fullName: string) => `CN=${fullName},OU=Domain Users,${BASE_DN}`
export const ALL_USERS_DL_DN = `CN=All Users,OU=Distribution Lists,${BASE_DN}`

/**
 * Group-to-parent-group edges, as `[child, parent]`.
 *
 * `grpa`/`grpb` reference each other. That is not a mistake in the fixture.
 */
const GROUP_MEMBERSHIP: readonly (readonly [string, string])[] = [
  ['My Nested Users', 'My Users'],
  ['VPN Users', 'My Users'],
  ['Web Users', 'My Users'],
  ['My Nested Nested Users', 'My Nested Users'],
  ['My Nested Nested Nested Users', 'My Nested Nested Users'],
  ['Another Group', 'My Group'],
  ['Yet Another Group', 'My Group'],
  ['Authors', 'My Group'],
  ['Editors', 'Authors'],
  ['Contributors', 'Authors'],
  ['Web Editors', 'Authors'],
  ['Web Users', 'Authors'],
  ['grpa', 'grpb'],
  ['grpb', 'grpa'],
]

interface UserSpec {
  firstName: string
  lastName: string
  initials: string
  username: string
  groups: string[]
}

const USERS: readonly UserSpec[] = [
  {
    firstName: 'First',
    lastName: 'Last Name',
    initials: 'FLN',
    username: 'username',
    groups: ['My Users', 'VPN Users', 'Authors'],
  },
  {
    firstName: 'First',
    lastName: 'Last Name #1',
    initials: 'FLN1',
    username: 'username1',
    groups: ['All Users', 'Budget Users'],
  },
  {
    firstName: 'First',
    lastName: 'Last Name #2',
    initials: 'FLN2',
    username: 'username2',
    groups: ['All Users'],
  },
  {
    firstName: 'First',
    lastName: 'Last Name #3',
    initials: 'FLN3',
    username: 'username3',
    groups: ['All Users'],
  },
  {
    firstName: 'Parking',
    lastName: 'Attendant #1',
    initials: 'PA1',
    username: 'parkingattendant1',
    groups: ['Parking Users', 'Parking Department'],
  },
  {
    firstName: 'Parking',
    lastName: 'Attendant #2',
    initials: 'PA2',
    username: 'parkingattendant2',
    groups: ['Parking Users'],
  },
  {
    firstName: 'Security',
    lastName: 'Guard #1',
    initials: 'SG1',
    username: 'securityguard1',
    groups: ['Security Users'],
  },
  {
    firstName: 'Web',
    lastName: 'Administrator',
    initials: 'WA',
    username: 'webadmin',
    groups: ['Web Administrator', 'Web Users'],
  },
  {
    firstName: 'Budget',
    lastName: 'Director',
    initials: 'BD',
    username: 'budgetdirector',
    groups: ['Budget Director', 'All Directors'],
  },
]

/** The credentials the mock directory accepts. */
export const CREDENTIALS = {
  /** Bind identity used by the test suite's client configuration. */
  bindDn: 'auth@domain.com',
  bindPassword: 'password',
  /** A regular user, for authentication tests. */
  userPassword: 'password',
} as const

/** Deterministic SID bytes, so assertions are stable across runs. */
function sidFor(index: number): Buffer {
  const sid = Buffer.alloc(24)
  sid.writeUInt8(1, 0) // revision
  sid.writeUInt8(4, 1) // sub-authority count
  sid.writeUInt16BE(0, 2)
  sid.writeUInt32BE(5, 4) // NT authority
  sid.writeUInt32LE(21, 8)
  sid.writeUInt32LE(1000, 12)
  sid.writeUInt32LE(2000, 16)
  sid.writeUInt32LE(1000 + index, 20)
  return sid
}

/**
 * The root DSE.
 *
 * Served at the empty DN with base scope — the one entry a client can read
 * before it knows anything else about the directory, which is how it discovers
 * naming contexts and supported controls.
 */
export const ROOT_DSE: FixtureEntry = {
  dn: '',
  attributes: {
    objectClass: ['top', 'OpenLDAProotDSE'],
    namingContexts: [BASE_DN],
    defaultNamingContext: BASE_DN,
    rootDomainNamingContext: BASE_DN,
    configurationNamingContext: `CN=Configuration,${BASE_DN}`,
    schemaNamingContext: `CN=Schema,CN=Configuration,${BASE_DN}`,
    dnsHostName: 'dc1.domain.com',
    domainFunctionality: '7',
    forestFunctionality: '7',
    supportedLDAPVersion: ['3'],
    supportedControl: [
      '1.2.840.113556.1.4.319', // paged results
      '1.2.840.113556.1.4.473', // server-side sort
      '1.2.840.113556.1.4.1941', // in-chain matching
    ],
  },
}

/** Builds the complete directory. */
export function buildDirectory(): FixtureEntry[] {
  const entries: FixtureEntry[] = []

  // Naming contexts.
  entries.push({
    dn: BASE_DN,
    attributes: { objectClass: ['top', 'domain'], dc: 'domain' },
  })
  for (const ou of ['Domain Groups', 'Domain Users', 'Distribution Lists', 'Other']) {
    entries.push({
      dn: `OU=${ou},${BASE_DN}`,
      attributes: { objectClass: ['top', 'organizationalUnit'], ou },
    })
  }

  // Groups.
  for (const name of GROUP_NAMES) {
    entries.push({
      dn: groupDn(name),
      attributes: {
        cn: name,
        distinguishedName: groupDn(name),
        description: `${name} group`,
        groupType: '1',
        objectClass: ['group'],
        objectCategory: GROUP_CATEGORY,
        memberOf: [],
        member: [],
      },
    })
  }

  // A group large enough to exceed MaxValRange, so range retrieval is actually
  // exercised. Without one, the range-walking code is dead weight in the test
  // suite and only meets a real 5,000-member group in production.
  entries.push({
    dn: HUGE_GROUP.dn,
    attributes: {
      cn: HUGE_GROUP.cn,
      distinguishedName: HUGE_GROUP.dn,
      description: 'A group with more members than a single response can carry',
      groupType: '1',
      objectClass: ['group'],
      objectCategory: GROUP_CATEGORY,
      memberOf: [],
      member: Array.from(
        { length: HUGE_GROUP.memberCount },
        (_unused, index) => `CN=Bulk Member ${index},OU=Domain Users,${BASE_DN}`,
      ),
    },
  })

  // The distribution list is a group living outside OU=Domain Groups, which
  // catches code that assumes a single container.
  entries.push({
    dn: ALL_USERS_DL_DN,
    attributes: {
      cn: 'All Users',
      distinguishedName: ALL_USERS_DL_DN,
      description: 'All Users distribution list',
      groupType: '1',
      objectClass: ['group'],
      objectCategory: GROUP_CATEGORY,
      memberOf: [],
      member: [],
    },
  })

  // Non-user, non-group objects, so category filters have something to exclude.
  for (const name of OTHER_OBJECTS) {
    entries.push({
      dn: `CN=${name},OU=Other,${BASE_DN}`,
      attributes: {
        cn: name,
        distinguishedName: `CN=${name},OU=Other,${BASE_DN}`,
        description: `Other item ${name}`,
        objectClass: ['other'],
        objectCategory: OTHER_CATEGORY,
      },
    })
  }

  // Users.
  USERS.forEach((spec, index) => {
    const fullName = `${spec.firstName} ${spec.lastName}`
    const dn = userDn(fullName)

    entries.push({
      dn,
      attributes: {
        objectSid: sidFor(index).toString('binary'),
        userPrincipalName: `${spec.username}@domain.com`,
        sAMAccountName: spec.username,
        domainUsername: `DOMAIN\\${spec.username}`,
        mail: `${spec.username}@domain.com`,
        lockoutTime: '0',
        whenCreated: '0',
        pwdLastSet: '0',
        userAccountControl: '0',
        employeeID: '0',
        sn: spec.lastName,
        givenName: spec.firstName,
        initials: spec.initials,
        cn: fullName,
        distinguishedName: dn,
        displayName: fullName,
        comment: 'none',
        description: 'none',
        objectClass: ['top', 'person', 'organizationalPerson', 'user'],
        objectCategory: PERSON_CATEGORY,
        extraAttributeForTesting: '',
        memberOf: [],
        member: [],
      },
    })
  })

  linkMembership(entries)
  return entries
}

/**
 * Populates `member` and `memberOf` on both ends of every edge.
 *
 * Real AD maintains both directions, and code that queries only one works
 * against a fixture that populates only that one — then fails in production.
 */
function linkMembership(entries: FixtureEntry[]): void {
  const byDn = new Map(entries.map((entry) => [entry.dn.toLowerCase(), entry]))

  const link = (childDn: string, parentDn: string): void => {
    const child = byDn.get(childDn.toLowerCase())
    const parent = byDn.get(parentDn.toLowerCase())
    if (!child || !parent) return

    ;(child.attributes.memberOf as string[]).push(parent.dn)
    ;(parent.attributes.member as string[]).push(child.dn)
  }

  for (const [child, parent] of GROUP_MEMBERSHIP) {
    link(groupDn(child), groupDn(parent))
  }

  for (const spec of USERS) {
    const dn = userDn(`${spec.firstName} ${spec.lastName}`)
    for (const group of spec.groups) {
      link(dn, group === 'All Users' ? ALL_USERS_DL_DN : groupDn(group))
    }
  }
}

/** Passwords the directory accepts, keyed by every alias a user can bind with. */
export function buildCredentialTable(): Map<string, string> {
  const table = new Map<string, string>()
  table.set(CREDENTIALS.bindDn.toLowerCase(), CREDENTIALS.bindPassword)

  for (const spec of USERS) {
    const fullName = `${spec.firstName} ${spec.lastName}`
    // Active Directory accepts all of these forms for a simple bind, which is
    // exactly why a server that insists on parsing the bind name as a DN is
    // useless for testing an AD client.
    for (const alias of [
      userDn(fullName),
      `${spec.username}@domain.com`,
      `DOMAIN\\${spec.username}`,
      spec.username,
    ]) {
      table.set(alias.toLowerCase(), CREDENTIALS.userPassword)
    }
  }

  return table
}

/** A user known to exist, for tests that need a valid subject. */
export const KNOWN_USER = {
  username: 'username',
  userPrincipalName: 'username@domain.com',
  domainUsername: 'DOMAIN\\username',
  dn: userDn('First Last Name'),
  displayName: 'First Last Name',
  password: CREDENTIALS.userPassword,
} as const

/** A group known to exist, with nested children. */
export const KNOWN_GROUP = {
  cn: 'My Users',
  dn: groupDn('My Users'),
} as const

/**
 * A group whose membership exceeds what one LDAP response can carry.
 *
 * 3,500 members against a 1,500 `MaxValRange` means the directory returns
 * `member;range=0-1499` and the client must walk three windows to see them all.
 * A client that ignores range retrieval reads this group as having 1,500
 * members and never knows it lost 2,000.
 */
export const HUGE_GROUP = {
  cn: 'Huge Group',
  dn: groupDn('Huge Group'),
  memberCount: 3500,
} as const
