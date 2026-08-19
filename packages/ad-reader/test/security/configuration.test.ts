/**
 * Configuration validation and the hardened defaults.
 *
 * Everything asserted here is a security claim made in SECURITY.md, so it needs
 * to be verified rather than documented. In particular: no silent downgrade to
 * an anonymous bind, TLS verification on unless explicitly disabled, and a
 * warning when credentials would cross the network in the clear.
 */

import { describe, expect, it, vi } from 'vitest'

import { DEFAULT_ATTRIBUTES, DEFAULT_PAGE_SIZE, resolveOptions } from '../../src/client/connection.js'
import { ConfigurationError } from '../../src/errors.js'
import type { Logger } from '../../src/types.js'

const base = {
  url: 'ldaps://dc1.example.com',
  baseDN: 'DC=example,DC=com',
  username: 'svc@example.com',
  password: 'secret',
}

/** A logger whose `warn` calls can be asserted on. */
function spyLogger(): { logger: Logger; warn: ReturnType<typeof vi.fn> } {
  const warn = vi.fn()
  return { logger: { warn: warn as (...args: unknown[]) => void }, warn }
}

describe('required options', () => {
  it.each([
    ['missing url', { ...base, url: '' }, /url/i],
    ['missing baseDN', { ...base, baseDN: '' }, /baseDN/i],
    ['malformed url', { ...base, url: 'not a url' }, /valid URL/i],
    ['wrong scheme', { ...base, url: 'https://dc1.example.com' }, /ldap: or ldaps:/i],
  ])('rejects %s', (_label, options, message) => {
    expect(() => resolveOptions(options)).toThrow(ConfigurationError)
    expect(() => resolveOptions(options)).toThrow(message)
  })

  it('rejects a non-object', () => {
    // @ts-expect-error deliberately wrong, this is what a JS caller can do
    expect(() => resolveOptions(undefined)).toThrow(ConfigurationError)
  })
})

describe('anonymous binding must be explicit', () => {
  it('refuses a username with no password', () => {
    // The defect this prevents: `bindCredentials: options.password || ''` turned
    // an unset environment variable into an anonymous session that failed much
    // later with a confusing permissions error.
    expect(() => resolveOptions({ ...base, password: '' })).toThrow(/anonymous: true/)
  })

  it('refuses credentials that are missing entirely', () => {
    expect(() => resolveOptions({ url: base.url, baseDN: base.baseDN })).toThrow(/anonymous: true/)
  })

  it('accepts an explicit anonymous bind', () => {
    const resolved = resolveOptions({ url: base.url, baseDN: base.baseDN, anonymous: true })
    expect(resolved.anonymous).toBe(true)
  })

  it('refuses anonymous mixed with credentials', () => {
    expect(() => resolveOptions({ ...base, anonymous: true })).toThrow(/Choose one/)
  })
})

describe('TLS defaults', () => {
  it('verifies certificates by default', () => {
    expect(resolveOptions(base).tlsOptions.rejectUnauthorized).toBe(true)
  })

  it('sets a modern minimum TLS version', () => {
    expect(resolveOptions(base).tlsOptions.minVersion).toBe('TLSv1.2')
  })

  it('disables verification only when explicitly asked', () => {
    const resolved = resolveOptions({ ...base, insecureSkipTlsVerify: true })
    expect(resolved.tlsOptions.rejectUnauthorized).toBe(false)
  })

  it('warns loudly when verification is disabled', () => {
    const { logger, warn } = spyLogger()
    resolveOptions({ ...base, insecureSkipTlsVerify: true, logger })

    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/man-in-the-middle/i))
  })

  it('lets a caller supply their own CA without losing verification', () => {
    const resolved = resolveOptions({ ...base, tlsOptions: { ca: ['cert'] } })

    expect(resolved.tlsOptions.ca).toEqual(['cert'])
    expect(resolved.tlsOptions.rejectUnauthorized).toBe(true)
  })
})

describe('plaintext credential warning', () => {
  it('warns when a password would cross an ldap:// connection', () => {
    const { logger, warn } = spyLogger()
    resolveOptions({ ...base, url: 'ldap://dc1.example.com', logger })

    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/unencrypted/i))
  })

  it('stays quiet over ldaps://', () => {
    const { logger, warn } = spyLogger()
    resolveOptions({ ...base, logger })

    expect(warn).not.toHaveBeenCalled()
  })

  it('stays quiet when StartTLS will upgrade the connection', () => {
    const { logger, warn } = spyLogger()
    resolveOptions({ ...base, url: 'ldap://dc1.example.com', startTls: true, logger })

    expect(warn).not.toHaveBeenCalled()
  })

  it('stays quiet for an anonymous bind, which sends no password', () => {
    const { logger, warn } = spyLogger()
    resolveOptions({ url: 'ldap://dc1.example.com', baseDN: base.baseDN, anonymous: true, logger })

    expect(warn).not.toHaveBeenCalled()
  })

  it('can be silenced deliberately', () => {
    const { logger, warn } = spyLogger()
    resolveOptions({
      ...base,
      url: 'ldap://dc1.example.com',
      allowPlaintextCredentials: true,
      logger,
    })

    expect(warn).not.toHaveBeenCalled()
  })
})

describe('defaults and isolation', () => {
  it('applies the default page size', () => {
    expect(resolveOptions(base).pageSize).toBe(DEFAULT_PAGE_SIZE)
  })

  it('applies the default attributes', () => {
    const resolved = resolveOptions(base)

    expect(resolved.defaultAttributes.user).toEqual([...DEFAULT_ATTRIBUTES.user])
    expect(resolved.defaultAttributes.group).toEqual([...DEFAULT_ATTRIBUTES.group])
  })

  it('does not chase referrals unless asked', () => {
    expect(resolveOptions(base).followReferrals).toBe(false)
  })

  it('freezes the resolved configuration', () => {
    const resolved = resolveOptions(base)
    expect(Object.isFrozen(resolved)).toBe(true)
  })

  it('does not leak configuration between instances', () => {
    // The defect this prevents: upstream held defaults in module-level `let`
    // bindings exposed as reassignable statics, so one instance reconfiguring
    // itself reconfigured every other instance in the process.
    const first = resolveOptions({ ...base, defaultAttributes: { user: ['cn'] } })
    const second = resolveOptions(base)

    expect(first.defaultAttributes.user).toEqual(['cn'])
    expect(second.defaultAttributes.user).toEqual([...DEFAULT_ATTRIBUTES.user])
    expect(DEFAULT_ATTRIBUTES.user).not.toEqual(['cn'])
  })

  it('treats ldaps and startTls alike as secure', () => {
    expect(resolveOptions(base).isSecure).toBe(true)
    expect(resolveOptions({ ...base, url: 'ldap://dc1.example.com', startTls: true }).isSecure).toBe(
      true,
    )
    expect(
      resolveOptions({ ...base, url: 'ldap://dc1.example.com', allowPlaintextCredentials: true })
        .isSecure,
    ).toBe(false)
  })
})
