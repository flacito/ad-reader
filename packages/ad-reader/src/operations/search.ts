/**
 * The search primitive every other operation is built on.
 *
 * Handles the two things that make querying Active Directory different from
 * querying a generic LDAP server: paged results for large result sets, and
 * range retrieval for large multi-valued attributes.
 */

import type { Entry, Filter } from 'ldapts'

import type { LdapSearchOptions, ReadOnlyClient } from '../client/ReadOnlyClient.js'
import type { ResolvedOptions } from '../client/connection.js'
import { RangeAttribute } from '../range/RangeAttribute.js'
import type { SearchOptions } from '../types.js'

export interface SearchRequest extends SearchOptions {
  filter: Filter
}

/**
 * Runs a paged search and resolves any range-limited attributes.
 *
 * @returns every matching entry, with range-limited attributes reassembled into
 * ordinary ones.
 */
export async function search(
  client: ReadOnlyClient,
  config: ResolvedOptions,
  request: SearchRequest,
): Promise<Entry[]> {
  const baseDN = request.baseDN ?? config.baseDN
  const options = toLdapOptions(config, request)

  const entries: Entry[] = []
  for await (const page of client.searchPaginated(baseDN, options, request.controls)) {
    entries.push(...page.searchEntries)
  }

  if (request.resolveRanges === false) {
    return entries
  }

  return Promise.all(entries.map((entry) => resolveRanges(client, config, entry)))
}

/**
 * Reassembles attributes the directory returned in windows.
 *
 * AD caps the values it will return for a multi-valued attribute and signals
 * the truncation by renaming it — `member` arrives as `member;range=0-1499`.
 * Code that does not handle this silently reads a group of 5,000 as a group of
 * 1,500, and the missing members are simply invisible.
 */
async function resolveRanges(
  client: ReadOnlyClient,
  config: ResolvedOptions,
  entry: Entry,
): Promise<Entry> {
  const ranges = RangeAttribute.getRangeAttributes(entry)
  if (ranges.length === 0) {
    return entry
  }

  const resolved: Entry = { ...entry }

  for (const initial of ranges) {
    const rangedKey = initial.toString()
    const collected = toArray(resolved[rangedKey])
    delete resolved[rangedKey]

    let current: RangeAttribute | null = initial

    while (current !== null && !current.isComplete()) {
      const next: RangeAttribute | null = current.next()
      if (next === null) break

      // Ask for the next window of just this attribute, scoped to this entry.
      const [page] = await collectPages(
        client,
        entry.dn,
        {
          scope: 'base',
          filter: '(objectClass=*)',
          attributes: [`${next.attributeName};range=${next.low}-*`],
          ...(config.timeout !== undefined ? { timeLimit: config.timeout } : {}),
        },
      )

      const returned = page?.[0]
      if (!returned) break

      // The server tells us which window it actually returned, which may not be
      // the one we asked for. Its answer is authoritative.
      const echoed: RangeAttribute | undefined = RangeAttribute.getRangeAttributes(
        returned as Record<string, unknown>,
      ).find(
        (candidate) => candidate.attributeName.toLowerCase() === next.attributeName.toLowerCase(),
      )

      if (echoed) {
        collected.push(...toArray(returned[echoed.toString()]))
        current = echoed
        continue
      }

      // No range marker means the remainder came back whole.
      collected.push(...toArray(returned[next.attributeName]))
      current = null
    }

    resolved[initial.attributeName] = collected
  }

  return resolved
}

/** Runs a search and returns its pages' entries. */
async function collectPages(
  client: ReadOnlyClient,
  baseDN: string,
  options: LdapSearchOptions,
): Promise<Entry[][]> {
  const pages: Entry[][] = []
  for await (const page of client.searchPaginated(baseDN, options)) {
    pages.push(page.searchEntries)
  }
  return pages
}

/** Maps this library's search options onto ldapts'. */
function toLdapOptions(config: ResolvedOptions, request: SearchRequest): LdapSearchOptions {
  const attributes = request.attributes

  return {
    filter: request.filter,
    scope: request.scope ?? 'sub',
    paged: { pageSize: request.pageSize ?? config.pageSize },
    ...(attributes !== undefined ? { attributes } : {}),
    ...(request.sizeLimit !== undefined ? { sizeLimit: request.sizeLimit } : {}),
    ...(request.timeLimit !== undefined ? { timeLimit: request.timeLimit } : {}),
  }
}

function toArray(value: unknown): string[] {
  if (value === undefined || value === null) return []
  if (Buffer.isBuffer(value)) return [value.toString('utf8')]
  if (Array.isArray(value)) return value.map(stringify)
  return [stringify(value)]
}

/** Renders an attribute value without producing "[object Object]". */
function stringify(value: unknown): string {
  if (typeof value === 'string') return value
  if (Buffer.isBuffer(value)) return value.toString('utf8')
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return JSON.stringify(value) ?? ''
}
