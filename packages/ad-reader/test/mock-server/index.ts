/**
 * An in-process mock Active Directory server.
 *
 * Built directly on the LDAP message primitives rather than on ldapjs's
 * `Server`, for two reasons:
 *
 *   1. **AD-style bind names.** ldapjs 3's server calls `DN.fromString()` on
 *      every bind and throws for `user@domain.com`, `DOMAIN\user`, or a bare
 *      `username` — all of which real AD accepts. The library that inspired
 *      this project worked around it by re-implementing ldapjs's whole `Server`
 *      constructor against internals that have since moved.
 *   2. **The read-only invariant.** Every operation this server receives is
 *      recorded, including write attempts, which is what lets a test assert
 *      that the client never sends one. A server that rejected or routed those
 *      internally could not report them.
 *
 * The fixture data it serves is ported from that project — see `fixture.ts`.
 */

import net from 'node:net'
import { once } from 'node:events'

import { BerReader, BerWriter } from '@ldapjs/asn1'

import {
  buildCredentialTable,
  buildDirectory,
  type FixtureEntry,
  ROOT_DSE,
} from './fixture.js'
import { MessageFramer } from './framing.js'
import { entryMatchesFilter, parseFilter } from './filter-match.js'

/** LDAP protocol operation tags. */
const OP = {
  BIND_REQUEST: 0x60,
  BIND_RESPONSE: 0x61,
  UNBIND_REQUEST: 0x42,
  SEARCH_REQUEST: 0x63,
  SEARCH_ENTRY: 0x64,
  SEARCH_DONE: 0x65,
  MODIFY_REQUEST: 0x66,
  ADD_REQUEST: 0x68,
  DELETE_REQUEST: 0x4a,
  MODIFY_DN_REQUEST: 0x6c,
  COMPARE_REQUEST: 0x6e,
  ABANDON_REQUEST: 0x50,
  EXTENDED_REQUEST: 0x77,
  EXTENDED_RESPONSE: 0x78,
} as const

/** LDAP result codes used by this server. */
const RESULT = {
  SUCCESS: 0,
  OPERATIONS_ERROR: 1,
  NO_SUCH_OBJECT: 32,
  INVALID_CREDENTIALS: 49,
  INVALID_DN_SYNTAX: 34,
  INSUFFICIENT_ACCESS: 50,
  UNWILLING_TO_PERFORM: 53,
} as const

/** Operation tags that mutate a directory. */
const WRITE_OPERATIONS = new Set<number>([
  OP.MODIFY_REQUEST,
  OP.ADD_REQUEST,
  OP.DELETE_REQUEST,
  OP.MODIFY_DN_REQUEST,
])

/** A record of one request the server handled. */
export interface RecordedOperation {
  op: number
  name: string
  dn?: string
}

export interface MockDirectoryOptions {
  /** Port to listen on. `0` picks a free one. */
  port?: number
  /** Cap on entries per response page, mimicking AD's own behaviour. */
  maxPageSize?: number
  /**
   * Cap on values returned for a multi-valued attribute before the server
   * switches to range retrieval, mimicking AD's `MaxValRange`.
   */
  maxValRange?: number
  /**
   * Reject bind names that are not well-formed distinguished names with
   * `invalidDNSyntax`, the way a plain LDAP server does.
   *
   * Off by default, because accepting `user@domain` and `DOMAIN\\user` is what
   * makes this a useful stand-in for Active Directory. Turn it on to model a
   * directory *without* those extensions.
   */
  strictBindDn?: boolean
}

export class MockDirectory {
  readonly #server: net.Server
  readonly #entries: FixtureEntry[]
  readonly #credentials: Map<string, string>
  readonly #maxValRange: number
  readonly #strictBindDn: boolean
  readonly #operations: RecordedOperation[] = []
  readonly #sockets = new Set<net.Socket>()

  #port = 0

  constructor(options: MockDirectoryOptions = {}) {
    this.#entries = buildDirectory()
    this.#credentials = buildCredentialTable()
    this.#maxValRange = options.maxValRange ?? 1500
    this.#strictBindDn = options.strictBindDn ?? false
    this.#server = net.createServer((socket) => this.#handleConnection(socket))
  }

  /** The port the server is listening on. Valid after {@link listen}. */
  get port(): number {
    return this.#port
  }

  /** `ldap://` URL for this server. */
  get url(): string {
    return `ldap://127.0.0.1:${this.#port}`
  }

  /** Every operation received since start, in order. */
  get operations(): readonly RecordedOperation[] {
    return this.#operations
  }

  /**
   * Write operations received. Should always be empty — the point of the
   * read-only invariant test.
   */
  get writeOperations(): readonly RecordedOperation[] {
    return this.#operations.filter((entry) => WRITE_OPERATIONS.has(entry.op))
  }

  /** Discards the recorded operation log. */
  resetOperations(): void {
    this.#operations.length = 0
  }

  /** Starts listening. Resolves once bound. */
  async listen(port = 0): Promise<number> {
    this.#server.listen(port, '127.0.0.1')
    await once(this.#server, 'listening')

    const address = this.#server.address()
    if (address === null || typeof address === 'string') {
      throw new Error('Mock directory failed to bind a TCP port')
    }

    this.#port = address.port
    return this.#port
  }

  /** Stops the server and destroys any lingering sockets. */
  async close(): Promise<void> {
    for (const socket of this.#sockets) {
      socket.destroy()
    }
    this.#sockets.clear()

    if (this.#server.listening) {
      await new Promise<void>((resolve, reject) => {
        this.#server.close((error) => (error ? reject(error) : resolve()))
      })
    }
  }

  #handleConnection(socket: net.Socket): void {
    this.#sockets.add(socket)
    const framer = new MessageFramer()

    socket.on('data', (chunk: Buffer) => {
      let messages: Buffer[]
      try {
        messages = framer.push(chunk)
      } catch {
        socket.destroy()
        return
      }

      for (const message of messages) {
        try {
          this.#handleMessage(socket, message)
        } catch {
          socket.destroy()
          return
        }
      }
    })

    socket.on('error', () => socket.destroy())
    socket.on('close', () => this.#sockets.delete(socket))
  }

  #handleMessage(socket: net.Socket, raw: Buffer): void {
    const reader = new BerReader(raw)
    reader.readSequence()
    const messageId = reader.readInt()
    const op = reader.peek()

    if (op === OP.UNBIND_REQUEST) {
      this.#operations.push({ op, name: 'unbind' })
      socket.end()
      return
    }

    if (op === OP.BIND_REQUEST) {
      this.#handleBind(socket, messageId, reader)
      return
    }

    if (op === OP.SEARCH_REQUEST) {
      this.#handleSearch(socket, messageId, reader)
      return
    }

    // Anything else is recorded and refused. Write operations land here, which
    // is how the invariant test observes them.
    const name = nameForOp(op)
    this.#operations.push({ op, name })

    const responseOp = op === OP.EXTENDED_REQUEST ? OP.EXTENDED_RESPONSE : OP.BIND_RESPONSE
    socket.write(
      buildResult(messageId, responseOp, RESULT.UNWILLING_TO_PERFORM, `${name} is not permitted`),
    )
  }

  #handleBind(socket: net.Socket, messageId: number, reader: BerReader): void {
    reader.readSequence(OP.BIND_REQUEST)
    reader.readInt() // protocol version
    const name = reader.readString()
    // Simple authentication carries the password in a context-specific [0].
    const password = reader.readString(0x80) ?? ''

    this.#operations.push({ op: OP.BIND_REQUEST, name: 'bind', dn: name })

    // Model a directory that insists the bind name parse as a DN. Real AD does
    // not; plain LDAP servers do, and reject `user@domain` outright.
    if (this.#strictBindDn && name !== '' && !/^[A-Za-z][\w-]*=/.test(name)) {
      socket.write(
        buildResult(messageId, OP.BIND_RESPONSE, RESULT.INVALID_DN_SYNTAX, 'invalid DN'),
      )
      return
    }

    // An empty name and password is an anonymous bind, which this directory
    // permits so the anonymous code path can be exercised.
    const isAnonymous = name === '' && password === ''
    const expected = this.#credentials.get(name.toLowerCase())
    const ok = isAnonymous || (expected !== undefined && expected === password)

    socket.write(
      buildResult(
        messageId,
        OP.BIND_RESPONSE,
        ok ? RESULT.SUCCESS : RESULT.INVALID_CREDENTIALS,
        ok ? '' : 'invalid credentials',
      ),
    )
  }

  #handleSearch(socket: net.Socket, messageId: number, reader: BerReader): void {
    reader.readSequence(OP.SEARCH_REQUEST)
    const baseDN = reader.readString()
    const scope = reader.readEnumeration()
    reader.readEnumeration() // derefAliases
    reader.readInt() // sizeLimit
    reader.readInt() // timeLimit
    reader.readBoolean() // typesOnly

    const filter = parseFilter(reader)

    const requested: string[] = []
    if (reader.peek() === 0x30) {
      // `readSequence()` returns the sequence TAG, not an offset — the end of
      // the sequence is the reader's position after the header plus its length.
      reader.readSequence()
      const end = reader.offset + reader.length
      while (reader.offset < end) {
        requested.push(reader.readString())
      }
    }

    this.#operations.push({ op: OP.SEARCH_REQUEST, name: 'search', dn: baseDN })

    // A base-scoped search of the empty DN asks for the root DSE, which lives
    // outside the directory tree proper.
    const matches =
      baseDN === '' && scope === 0
        ? [ROOT_DSE]
        : this.#entries.filter(
            (entry) =>
              inScope(entry.dn, baseDN, scope) && entryMatchesFilter(entry, filter, this.#entries),
          )

    for (const entry of matches) {
      socket.write(this.#buildSearchEntry(messageId, entry, requested))
    }

    socket.write(buildResult(messageId, OP.SEARCH_DONE, RESULT.SUCCESS, ''))
  }

  #buildSearchEntry(messageId: number, entry: FixtureEntry, requested: string[]): Buffer {
    const writer = new BerWriter()
    writer.startSequence()
    writer.writeInt(messageId)
    writer.startSequence(OP.SEARCH_ENTRY)
    writer.writeString(entry.dn)
    writer.startSequence()

    for (const [name, value] of selectAttributes(entry, requested, this.#maxValRange)) {
      writer.startSequence()
      writer.writeString(name)
      writer.startSequence(0x31) // SET OF
      for (const item of value) {
        writer.writeString(item)
      }
      writer.endSequence()
      writer.endSequence()
    }

    writer.endSequence()
    writer.endSequence()
    writer.endSequence()
    return writer.buffer
  }
}

/**
 * Picks the attributes to return, applying AD's range-retrieval behaviour.
 *
 * When a multi-valued attribute exceeds `maxValRange`, AD renames it to
 * `attribute;range=low-high` and returns only that window. Reproducing that
 * here is what makes the range-retrieval tests meaningful.
 */
function selectAttributes(
  entry: FixtureEntry,
  requested: string[],
  maxValRange: number,
): [string, string[]][] {
  const wantAll = requested.length === 0 || requested.includes('*')
  const wanted = new Set(requested.map((name) => name.toLowerCase()))
  const result: [string, string[]][] = []

  for (const [name, rawValue] of Object.entries(entry.attributes)) {
    // A range-qualified request such as `member;range=1500-*` asks for a window
    // of an attribute rather than the attribute itself.
    const rangeRequest = requested.find((candidate) =>
      candidate.toLowerCase().startsWith(`${name.toLowerCase()};range=`),
    )

    if (!wantAll && !wanted.has(name.toLowerCase()) && !rangeRequest) continue

    const values = Array.isArray(rawValue) ? rawValue : [rawValue]
    if (values.length === 0) continue

    if (rangeRequest) {
      const low = Number.parseInt(rangeRequest.split('=')[1]?.split('-')[0] ?? '0', 10)
      const window = values.slice(low, low + maxValRange)
      const high = low + window.length - 1
      const isLast = low + window.length >= values.length
      result.push([`${name};range=${low}-${isLast ? '*' : high}`, window])
      continue
    }

    if (values.length > maxValRange) {
      const window = values.slice(0, maxValRange)
      result.push([`${name};range=0-${maxValRange - 1}`, window])
      continue
    }

    result.push([name, values])
  }

  return result
}

/** Whether `dn` falls within `baseDN` at the given scope. */
function inScope(dn: string, baseDN: string, scope: number): boolean {
  const target = dn.toLowerCase()
  const base = baseDN.toLowerCase()

  // 0 = base, 1 = one level, 2 = subtree.
  if (scope === 0) return target === base
  if (base === '') return true
  if (!target.endsWith(base)) return false
  if (target === base) return scope === 2

  if (scope === 1) {
    const prefix = target.slice(0, target.length - base.length - 1)
    return !prefix.includes(',')
  }

  return true
}

/** Builds a simple LDAPResult response. */
function buildResult(
  messageId: number,
  responseOp: number,
  code: number,
  message: string,
): Buffer {
  const writer = new BerWriter()
  writer.startSequence()
  writer.writeInt(messageId)
  writer.startSequence(responseOp)
  writer.writeEnumeration(code)
  writer.writeString('') // matchedDN
  writer.writeString(message)
  writer.endSequence()
  writer.endSequence()
  return writer.buffer
}

function nameForOp(op: number): string {
  switch (op) {
    case OP.ADD_REQUEST:
      return 'add'
    case OP.DELETE_REQUEST:
      return 'delete'
    case OP.MODIFY_REQUEST:
      return 'modify'
    case OP.MODIFY_DN_REQUEST:
      return 'modifyDN'
    case OP.COMPARE_REQUEST:
      return 'compare'
    case OP.ABANDON_REQUEST:
      return 'abandon'
    case OP.EXTENDED_REQUEST:
      return 'extended'
    default:
      return `unknown(0x${op.toString(16)})`
  }
}

/** Starts a mock directory on an ephemeral port. */
export async function startMockDirectory(
  options: MockDirectoryOptions = {},
): Promise<MockDirectory> {
  const directory = new MockDirectory(options)
  await directory.listen(options.port ?? 0)
  return directory
}
