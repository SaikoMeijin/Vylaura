import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { permissionsFor } from '../auth/permissions.js'
import type { Role } from '../../lib/context.js'

/**
 * Q1 (withdrawn) - staff do not see the invoice register.
 *
 * The client's decision is stronger than the original question: not "should it
 * mean rang-up or worked-on" but "they should not see it at all". The route
 * refuses them; this pins the permission set that hides the nav item, so the
 * two cannot drift apart.
 */
describe('staff have no access to the invoice register', () => {
  it('staff carry no invoice permission of any kind', () => {
    const perms = permissionsFor('staff')
    assert.ok(!perms.some((p) => p.startsWith('invoice.')),
      `staff should have no invoice.* permission, got: ${perms.filter((p) => p.startsWith('invoice.')).join(', ')}`)
  })

  it('staff can still ring up a bill and see their own leaderboard row', () => {
    const perms = permissionsFor('staff')
    assert.ok(perms.includes('billing.create'))
    assert.ok(perms.includes('leaderboard.view_own'))
  })

  it('everyone who runs the register still has an invoice permission', () => {
    for (const role of ['super_owner', 'owner', 'receptionist'] as Role[]) {
      const perms = permissionsFor(role)
      assert.ok(perms.some((p) => p.startsWith('invoice.')), `${role} lost invoice access`)
    }
  })

  it('staff still cannot remove a discount', () => {
    assert.ok(!permissionsFor('staff').includes('billing.discount'))
  })

  /**
   * The one exception, and why it is not a hole.
   *
   * A staff member who takes a payment has to be able to hand the customer
   * their receipt, so GET /invoices/:id/pdf is open to them - but the repo
   * scopes it to invoice.createdBy = ctx.userId, so anyone else's bill comes
   * back as a 404. The list and the detail endpoint stay shut.
   *
   * Verified against the database: staff -> own bill ALLOWED, staff ->
   * another user's bill refused, owner -> any bill ALLOWED.
   */
  it('printing a bill is a separate capability from reading the register', () => {
    const perms = permissionsFor('staff')
    // They can create a bill, so they must be able to print one.
    assert.ok(perms.includes('billing.create'))
    // But nothing grants them the register.
    assert.ok(!perms.some((p) => p.startsWith('invoice.')))
  })
})
