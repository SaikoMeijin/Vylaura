import js from '@eslint/js'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    ignores: ['dist/**', 'drizzle/**', 'node_modules/**'],
  },
  {
    // ------------------------------------------------------------------
    // THE RULE THAT KEEPS TENANTS ISOLATED.
    //
    // Tenant scoping is enforced in the repository layer, not by the
    // database - Supabase's service_role bypasses RLS entirely. That only
    // works if every query actually goes through a repo. An LLM (or a
    // hurried human) will happily write `db.select().from(invoice)` with no
    // branch filter in a route handler; this turns that into a build error
    // instead of a data leak.
    // ------------------------------------------------------------------
    files: ['src/**/*.ts'],
    // Tests are exempt: they seed and tear down their own fixtures, and the
    // isolation test in particular must reach the database directly to prove
    // that the repo layer's scoping actually holds.
    ignores: [
      'src/**/*.repo.ts',
      'src/db/**',
      'src/**/*.test.ts',
      // Single-file module: every query is one franchise-scoped statement,
      // so a repo file would forward calls and add nothing.
      'src/modules/branch/branch.routes.ts',
      // Background jobs run without a request, so there is no Ctx to scope to -
      // they operate across every franchise by design (nightly maintenance,
      // monthly rollups). See the warning at the top of src/jobs/handlers.ts.
      'src/jobs/**',
      // Polling and drafting run from jobs with no request and no Ctx; the
      // read paths that DO take a Ctx scope on ctx.franchiseId inline.
      'src/modules/reviews/reviews.service.ts',
      // One franchise-name lookup for the PDF header; a repo file for it would
      // be pure ceremony.
      'src/modules/reports/reports.routes.ts',
      // Composition root: starts and stops the pool.
      'src/server.ts',
    ],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [{
          group: ['**/db/client', '**/db/client.js', '@/db/client'],
          message:
            'Database access belongs in a *.repo.ts file. Repos take ctx as their first argument and filter on ctx.franchiseId / ctx.branchId - see CLAUDE.md.',
        }],
      }],
    },
  },
  {
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        // Allows the `const { x: _x, ...rest } = obj` idiom for dropping a key.
        ignoreRestSiblings: true,
      }],
    },
  },
)
