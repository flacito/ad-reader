// @ts-check
import js from '@eslint/js'
import tseslint from 'typescript-eslint'

/**
 * LDAP operations that mutate the directory. This library is read-only by
 * design, so none of these may ever appear on a client object. See
 * `src/client/ReadOnlyClient.ts` — the type system already makes them
 * unreachable; this rule stops a future contributor from widening that type
 * and reintroducing a write path by hand.
 */
const WRITE_OPERATIONS = ['add', 'del', 'delete', 'modify', 'modifyDN', 'compare', 'exop']

/**
 * Matches identifiers likely to hold an LDAP client, so the write-operation ban
 * does not fire on unrelated `.add()` calls (Set, Map, arrays).
 */
const CLIENT_IDENTIFIER = '/^(_?client|ldap|ldapClient|conn|connection)$/'

const noWriteOperations = {
  selector: `CallExpression[callee.object.name=${CLIENT_IDENTIFIER}][callee.property.name=/^(${WRITE_OPERATIONS.join('|')})$/]`,
  message:
    'This library is read-only. LDAP write operations (add/del/modify/modifyDN/compare/exop) are forbidden. If you believe you need one, that is a design change to discuss, not a lint rule to silence.',
}

const noWriteOnThisClient = {
  selector: `CallExpression[callee.object.property.name=${CLIENT_IDENTIFIER}][callee.property.name=/^(${WRITE_OPERATIONS.join('|')})$/]`,
  message:
    'This library is read-only. LDAP write operations are forbidden on `this.client` as well.',
}

/**
 * LDAP filter injection was the headline vulnerability in the library this one
 * replaces: usernames were interpolated straight into a filter string, so a
 * username of `*` matched the entire directory. Filters must be built with
 * ldapts' `escapeFilter` tagged template or the Filter classes, never by
 * concatenation or bare interpolation.
 */
const noConcatenatedFilters = [
  {
    selector: "Property[key.name='filter'] > TemplateLiteral[expressions.length>0]",
    message:
      'Never interpolate into an LDAP filter. Use the `escapeFilter` tagged template from ldapts, or the helpers in src/filters/build.ts.',
  },
  {
    selector: "Property[key.name='filter'] > BinaryExpression[operator='+']",
    message:
      'Never concatenate an LDAP filter. Use the `escapeFilter` tagged template from ldapts, or the helpers in src/filters/build.ts.',
  },
]

export default tseslint.config(
  {
    // eslint.config.js is excluded: linting the type-aware config with the
    // type-aware rules it defines is a bootstrap problem for no benefit.
    ignores: ['**/dist/**', '**/node_modules/**', '**/coverage/**', 'eslint.config.js'],
  },



  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,

  {
    languageOptions: {
      parserOptions: {
        projectService: {
          // Config files live outside the packages' tsconfig `include`, so give
          // the type-aware rules a default project rather than failing to parse.
          allowDefaultProject: ['*.js', '*.mjs', '*.config.ts'],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      'no-restricted-syntax': [
        'error',
        noWriteOperations,
        noWriteOnThisClient,
        ...noConcatenatedFilters,
      ],
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-console': 'error',
    },
  },

  // Inside the filter-building module itself, ban *all* bare interpolation.
  // This is the one place where a stray template literal is most likely to
  // become a filter, so the rule is deliberately stricter than elsewhere.
  {
    files: ['packages/activedirectory/src/filters/**/*.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        noWriteOperations,
        noWriteOnThisClient,
        ...noConcatenatedFilters,
        {
          selector: ':not(TaggedTemplateExpression) > TemplateLiteral[expressions.length>0]',
          message:
            'In src/filters/, every interpolating template literal must be tagged (use `escapeFilter`). An untagged one is almost certainly an injection.',
        },
      ],
    },
  },

  // The TUI is a console application; it is allowed to write to stdout.
  // The mock server and tests exercise shapes the strict rules would reject.
  {
    files: ['packages/activedirectory-tui/**/*.{ts,tsx}'],
    rules: { 'no-console': 'off' },
  },
  {
    files: ['**/test/**/*.ts', '**/*.test.ts'],
    rules: {
      'no-console': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
)
