import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import type { Ctx, Role } from '../../lib/context.js'
import { AppError } from '../../lib/errors.js'
import {
  assertMayCreateRole, assertMayManage, assertNotSelf, resolveTargetBranch,
} from './user.policy.js'

const B1 = '11111111-1111-1111-1111-111111111111'
const B2 = '22222222-2222-2222-2222-222222222222'

const ctxFor = (role: Role, branchId: string | null = B1, userId = 'me'): Ctx => ({
  userId, franchiseId: 'f1', branchId, role, email: 'x@test', staffId: null,
})

const superOwner = ctxFor('super_owner', null)
const owner = ctxFor('owner', B1)
const receptionist = ctxFor('receptionist', B1)
const staffMember = ctxFor('staff', B1)

const throwsWith = (code: string) =>
  (err: unknown) => err instanceof AppError && err.code === code

/**
 * The most security-sensitive rules in the product. If any of these stop
 * holding, someone escalates their own privileges or reaches into another
 * branch.
 */
describe('who may create whom', () => {
  it('Super Owner can create owners, receptionists and staff', () => {
    for (const role of ['owner', 'receptionist', 'staff'] as const) {
      assert.doesNotThrow(() => assertMayCreateRole(superOwner, role))
    }
  })

  it('Owner can create receptionists and staff, but NOT another owner', () => {
    assert.doesNotThrow(() => assertMayCreateRole(owner, 'receptionist'))
    assert.doesNotThrow(() => assertMayCreateRole(owner, 'staff'))
    assert.throws(() => assertMayCreateRole(owner, 'owner'), throwsWith('FORBIDDEN'))
  })

  it('receptionists and staff can create nobody', () => {
    for (const ctx of [receptionist, staffMember]) {
      for (const role of ['owner', 'receptionist', 'staff'] as const) {
        assert.throws(() => assertMayCreateRole(ctx, role), throwsWith('FORBIDDEN'))
      }
    }
  })

  it('NOBODY can mint a Super Owner through the API', () => {
    for (const ctx of [superOwner, owner, receptionist, staffMember]) {
      assert.throws(() => assertMayCreateRole(ctx, 'super_owner'), throwsWith('FORBIDDEN'))
    }
  })
})

describe('which branch a new account lands in', () => {
  it('Super Owner must name a branch', () => {
    assert.equal(resolveTargetBranch(superOwner, 'receptionist', B2), B2)
    assert.throws(
      () => resolveTargetBranch(superOwner, 'receptionist', null),
      throwsWith('VALIDATION_FAILED'),
    )
  })

  it('Owner is pinned to their own branch', () => {
    assert.equal(resolveTargetBranch(owner, 'receptionist', undefined), B1)
    assert.equal(resolveTargetBranch(owner, 'receptionist', B1), B1)
  })

  it('an Owner CANNOT plant a user in another branch', () => {
    assert.throws(
      () => resolveTargetBranch(owner, 'receptionist', B2),
      throwsWith('WRONG_BRANCH'),
    )
  })
})

describe('managing an existing account', () => {
  const targetAtB1 = { id: 'u2', role: 'receptionist' as Role, branchId: B1 }
  const targetAtB2 = { id: 'u3', role: 'receptionist' as Role, branchId: B2 }
  const ownerAtB1 = { id: 'u4', role: 'owner' as Role, branchId: B1 }

  it('Super Owner may manage anyone below them', () => {
    for (const t of [targetAtB1, targetAtB2, ownerAtB1]) {
      assert.doesNotThrow(() => assertMayManage(superOwner, t))
    }
  })

  it('Owner may manage their own branch staff', () => {
    assert.doesNotThrow(() => assertMayManage(owner, targetAtB1))
  })

  it('Owner may NOT reach into another branch', () => {
    assert.throws(() => assertMayManage(owner, targetAtB2), throwsWith('WRONG_BRANCH'))
  })

  it('Owner may NOT manage another Owner', () => {
    assert.throws(() => assertMayManage(owner, ownerAtB1), throwsWith('FORBIDDEN'))
  })

  it('nobody manages the Super Owner account here', () => {
    const su = { id: 'u9', role: 'super_owner' as Role, branchId: null }
    assert.throws(() => assertMayManage(superOwner, su), throwsWith('FORBIDDEN'))
  })
})

describe('self-edit is blocked', () => {
  it('stops an Owner promoting or locking out themselves', () => {
    // Without this an Owner could set their own role, or deactivate their own
    // account and have no way back in.
    assert.throws(() => assertNotSelf(owner, 'me'), throwsWith('FORBIDDEN'))
    assert.doesNotThrow(() => assertNotSelf(owner, 'someone-else'))
  })
})
