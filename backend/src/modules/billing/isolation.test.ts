import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { eq, inArray } from 'drizzle-orm'
import { closeDb, db } from '../../db/client.js'
import {
  appUser, branch, customer, franchise, invoice, invoiceItem, service,
  serviceCategory, staff,
} from '../../db/schema/index.js'
import type { Ctx } from '../../lib/context.js'
import { resolveBranchScope } from '../../lib/context.js'
import { AppError } from '../../lib/errors.js'
import * as repo from './billing.repo.js'
import * as customerRepo from '../customer/customer.repo.js'
import * as dashboardRepo from '../dashboard/dashboard.repo.js'

/**
 * ===========================================================================
 *  THE TENANT ISOLATION TEST.
 *
 *  This is not a nice-to-have. Tenant scoping in this codebase is enforced by
 *  WHERE clauses in the repository layer - Supabase's service_role bypasses
 *  RLS entirely, so the database will not stop a query that forgets its
 *  filter. This test IS the security guarantee.
 *
 *  It has already earned its place: the branch predicate on loadServices and
 *  loadCombos was missing, which let Branch A bill a service that only exists
 *  at Branch B. The ESLint rule could not catch that - it enforces WHERE
 *  queries live, not whether their WHERE clause is complete.
 *
 *  Runs against the dev database and cleans up after itself.
 * ===========================================================================
 */

// Franchise 1 - two branches, the everyday multi-branch case.
const F1 = randomUUID()
const B1 = randomUUID()
const B2 = randomUUID()
const U_SUPER = randomUUID()
const U_OWNER_B1 = randomUUID()
const U_STAFF_B1 = randomUUID()
const U_OWNER_B2 = randomUUID()
const STAFF_B1 = randomUUID()
const SVC_SHARED = randomUUID()
const SVC_B1_ONLY = randomUUID()
const SVC_B2_ONLY = randomUUID()
const CAT_F1 = randomUUID()
const CUST_F1 = randomUUID()
const INV_B1 = randomUUID()
const INV_B2 = randomUUID()

// Franchise 2 - a completely different salon chain on the same database.
const F2 = randomUUID()
const B3 = randomUUID()
const U_OWNER_F2 = randomUUID()
const CAT_F2 = randomUUID()
const SVC_F2 = randomUUID()
const INV_B3 = randomUUID()

const ctx = (over: Partial<Ctx>): Ctx => ({
  userId: U_OWNER_B1,
  franchiseId: F1,
  branchId: B1,
  role: 'owner',
  email: 'owner-b1@test.local',
  staffId: null,
  ...over,
})

const superOwnerF1 = ctx({ userId: U_SUPER, branchId: null, role: 'super_owner' })
const ownerB1 = ctx({})
const ownerB2 = ctx({ userId: U_OWNER_B2, branchId: B2 })
const staffB1 = ctx({ userId: U_STAFF_B1, role: 'staff', staffId: STAFF_B1 })
const ownerF2 = ctx({ userId: U_OWNER_F2, franchiseId: F2, branchId: B3 })

before(async () => {
  await db.insert(franchise).values([
    { id: F1, name: 'ISO-TEST Franchise One' },
    { id: F2, name: 'ISO-TEST Franchise Two' },
  ])

  await db.insert(branch).values([
    { id: B1, franchiseId: F1, code: 'ISOB1', name: 'Iso Branch One' },
    { id: B2, franchiseId: F1, code: 'ISOB2', name: 'Iso Branch Two' },
    { id: B3, franchiseId: F2, code: 'ISOB3', name: 'Iso Branch Three' },
  ])

  await db.insert(appUser).values([
    { id: U_SUPER, franchiseId: F1, branchId: null, role: 'super_owner', name: 'Iso Super', email: `iso-super-${F1}@test.local` },
    { id: U_OWNER_B1, franchiseId: F1, branchId: B1, role: 'owner', name: 'Iso Owner B1', email: `iso-b1-${F1}@test.local` },
    { id: U_OWNER_B2, franchiseId: F1, branchId: B2, role: 'owner', name: 'Iso Owner B2', email: `iso-b2-${F1}@test.local` },
    { id: U_STAFF_B1, franchiseId: F1, branchId: B1, role: 'staff', name: 'Iso Staff B1', email: `iso-st-${F1}@test.local` },
    { id: U_OWNER_F2, franchiseId: F2, branchId: B3, role: 'owner', name: 'Iso Owner F2', email: `iso-f2-${F2}@test.local` },
  ])

  await db.insert(staff).values([
    { id: STAFF_B1, franchiseId: F1, branchId: B1, name: 'Iso Barber', userId: U_STAFF_B1 },
  ])

  await db.insert(serviceCategory).values([
    { id: CAT_F1, franchiseId: F1, name: 'Iso Category F1' },
    { id: CAT_F2, franchiseId: F2, name: 'Iso Category F2' },
  ])

  await db.insert(service).values([
    // branchId null = available at every branch in franchise 1
    { id: SVC_SHARED, franchiseId: F1, branchId: null, categoryId: CAT_F1, name: 'Iso Shared Cut', price: '400.00' },
    { id: SVC_B1_ONLY, franchiseId: F1, branchId: B1, categoryId: CAT_F1, name: 'Iso B1 Exclusive', price: '500.00' },
    { id: SVC_B2_ONLY, franchiseId: F1, branchId: B2, categoryId: CAT_F1, name: 'Iso B2 Exclusive', price: '600.00' },
    { id: SVC_F2, franchiseId: F2, branchId: null, categoryId: CAT_F2, name: 'Iso F2 Service', price: '700.00' },
  ])

  await db.insert(customer).values([
    { id: CUST_F1, franchiseId: F1, name: 'Iso Customer', phone: '9000000001', gender: 'male' },
  ])

  await db.insert(invoice).values([
    { id: INV_B1, franchiseId: F1, branchId: B1, customerId: CUST_F1, invoiceNumber: 'ISOB1-000001', createdBy: U_STAFF_B1, subtotal: '400.00', totalAmount: '400.00', paymentMethod: 'cash' },
    { id: INV_B2, franchiseId: F1, branchId: B2, customerId: null, invoiceNumber: 'ISOB2-000001', createdBy: U_OWNER_B2, subtotal: '600.00', totalAmount: '600.00', paymentMethod: 'upi' },
    { id: INV_B3, franchiseId: F2, branchId: B3, customerId: null, invoiceNumber: 'ISOB3-000001', createdBy: U_OWNER_F2, subtotal: '700.00', totalAmount: '700.00', paymentMethod: 'cash' },
  ])
})

after(async () => {
  const invoiceIds = [INV_B1, INV_B2, INV_B3]
  await db.delete(invoiceItem).where(inArray(invoiceItem.invoiceId, invoiceIds))
  await db.delete(invoice).where(inArray(invoice.id, invoiceIds))
  await db.delete(staff).where(eq(staff.id, STAFF_B1))
  await db.delete(customer).where(eq(customer.id, CUST_F1))
  await db.delete(service).where(inArray(service.id, [SVC_SHARED, SVC_B1_ONLY, SVC_B2_ONLY, SVC_F2]))
  await db.delete(serviceCategory).where(inArray(serviceCategory.id, [CAT_F1, CAT_F2]))
  await db.delete(appUser).where(inArray(appUser.id, [U_SUPER, U_OWNER_B1, U_OWNER_B2, U_STAFF_B1, U_OWNER_F2]))
  await db.delete(branch).where(inArray(branch.id, [B1, B2, B3]))
  await db.delete(franchise).where(inArray(franchise.id, [F1, F2]))
  // Release the pool, or the test runner never exits.
  await closeDb()
})

describe('isolation - invoices between branches', () => {
  it('Owner of B1 sees only B1 invoices', async () => {
    const { rows } = await repo.listInvoices(ownerB1, { branchId: B1, page: 1, pageSize: 50 })
    const ids = rows.map((r) => r.id)
    assert.ok(ids.includes(INV_B1), 'should see its own invoice')
    assert.ok(!ids.includes(INV_B2), 'LEAK: saw branch B2 invoice')
    assert.ok(!ids.includes(INV_B3), 'LEAK: saw another franchise invoice')
  })

  it('Owner of B1 cannot fetch a B2 invoice by id', async () => {
    assert.equal(await repo.getInvoice(ownerB1, INV_B2), null)
  })

  it('Owner of B2 cannot fetch a B1 invoice by id', async () => {
    assert.equal(await repo.getInvoice(ownerB2, INV_B1), null)
  })

  it('Owner of B1 cannot void a B2 invoice', async () => {
    await assert.rejects(
      () => repo.voidInvoice(ownerB1, INV_B2, 'should not be allowed'),
      (err: unknown) => err instanceof AppError && err.code === 'WRONG_BRANCH',
    )
  })
})

describe('isolation - between franchises', () => {
  it('Super Owner of F1 sees both its branches but never F2', async () => {
    const { rows } = await repo.listInvoices(superOwnerF1, { branchId: null, page: 1, pageSize: 50 })
    const ids = rows.map((r) => r.id)
    assert.ok(ids.includes(INV_B1) && ids.includes(INV_B2), 'super owner should span its franchise')
    assert.ok(!ids.includes(INV_B3), 'LEAK: super owner saw another franchise')
  })

  it('Super Owner of F1 cannot fetch an F2 invoice', async () => {
    assert.equal(await repo.getInvoice(superOwnerF1, INV_B3), null)
  })

  it('Owner of F2 cannot fetch an F1 invoice', async () => {
    assert.equal(await repo.getInvoice(ownerF2, INV_B1), null)
  })

  it('Owner of F2 cannot load an F1 service', async () => {
    const found = await repo.loadServices(ownerF2, B3, [SVC_SHARED, SVC_B1_ONLY])
    assert.equal(found.length, 0, 'LEAK: loaded another franchise price list')
  })
})

/**
 * THE REGRESSION TEST for the bug this file found. Services may be exclusive
 * to one branch; without the branch predicate, Branch A could bill Branch B's
 * exclusive service.
 */
describe('isolation - branch-exclusive catalogue', () => {
  it('B1 can load its own exclusive service and the shared one', async () => {
    const found = await repo.loadServices(ownerB1, B1, [SVC_SHARED, SVC_B1_ONLY])
    assert.deepEqual(found.map((s) => s.id).sort(), [SVC_SHARED, SVC_B1_ONLY].sort())
  })

  it('B1 CANNOT load a service exclusive to B2', async () => {
    const found = await repo.loadServices(ownerB1, B1, [SVC_B2_ONLY])
    assert.equal(found.length, 0, 'LEAK: billed a service belonging to another branch')
  })

  it('B1 asking for everything still only gets what it may sell', async () => {
    const found = await repo.loadServices(ownerB1, B1, [SVC_SHARED, SVC_B1_ONLY, SVC_B2_ONLY, SVC_F2])
    assert.deepEqual(found.map((s) => s.id).sort(), [SVC_SHARED, SVC_B1_ONLY].sort())
  })
})

/**
 * Customers are FRANCHISE-level, not branch-level: the same phone is the same
 * person at every branch of one chain. But two different franchises may each
 * have a customer on the same number, and neither may see the other's.
 */
describe('isolation - customers are franchise-scoped', () => {
  it('F1 finds its own customer by phone', async () => {
    const found = await customerRepo.findByPhone(ownerB1, '9000000001')
    assert.equal(found?.id, CUST_F1)
  })

  it('a branch in F1 sees the franchise customer even though the visit was at another branch', async () => {
    const found = await customerRepo.findByPhone(ownerB2, '9000000001')
    assert.equal(found?.id, CUST_F1, 'customers must be shared across branches of one franchise')
  })

  it('F2 CANNOT find F1 customer by phone', async () => {
    const found = await customerRepo.findByPhone(ownerF2, '9000000001')
    assert.equal(found, null, 'LEAK: read another franchise customer')
  })

  it('F2 CANNOT fetch an F1 customer by id', async () => {
    assert.equal(await customerRepo.findById(ownerF2, CUST_F1), null)
  })

  it('customer list never crosses a franchise boundary', async () => {
    const f1 = await customerRepo.list(ownerB1, { page: 1, pageSize: 50 })
    const f2 = await customerRepo.list(ownerF2, { page: 1, pageSize: 50 })
    assert.ok(f1.rows.some((c) => c.id === CUST_F1))
    assert.ok(!f2.rows.some((c) => c.id === CUST_F1), 'LEAK: customer appeared in another franchise list')
  })

  it('visit history stays inside the franchise', async () => {
    const own = await customerRepo.visitHistory(ownerB1, CUST_F1)
    assert.ok(own.some((v) => v.invoiceId === INV_B1))

    const foreign = await customerRepo.visitHistory(ownerF2, CUST_F1)
    assert.equal(foreign.length, 0, 'LEAK: read another franchise visit history')
  })
})

describe('isolation - dashboard aggregates', () => {
  const WIDE_FROM = new Date('2000-01-01T00:00:00Z')
  const WIDE_TO = new Date('2100-01-01T00:00:00Z')

  it('branch revenue never includes another branch', async () => {
    const b1 = await dashboardRepo.revenueBetween(ownerB1, B1, WIDE_FROM, WIDE_TO)
    assert.equal(b1.bills, 1, 'should see only its own bill')
  })

  it('franchise totals never include another franchise', async () => {
    const f1 = await dashboardRepo.revenueBetween(superOwnerF1, null, WIDE_FROM, WIDE_TO)
    const f2 = await dashboardRepo.revenueBetween(ownerF2, null, WIDE_FROM, WIDE_TO)
    assert.equal(f1.bills, 2, 'super owner spans both its branches')
    assert.equal(f2.bills, 1, 'LEAK: other franchise counted foreign bills')
  })

  it('revenueByBranch is keyed only to this franchise', async () => {
    const map = await dashboardRepo.revenueByBranch(superOwnerF1, WIDE_FROM, WIDE_TO)
    assert.ok(map.has(B1) && map.has(B2))
    assert.ok(!map.has(B3), 'LEAK: another franchise branch appeared')
  })

  it('branch list stops at the franchise boundary', async () => {
    const mine = await dashboardRepo.branchesWithGoals(superOwnerF1)
    const codes = mine.map((b) => b.code)
    assert.ok(codes.includes('ISOB1') && codes.includes('ISOB2'))
    assert.ok(!codes.includes('ISOB3'), 'LEAK: saw another franchise branch')
  })

  it('customer counts do not cross franchises', async () => {
    const f1 = await dashboardRepo.customerTotals(superOwnerF1)
    const f2 = await dashboardRepo.customerTotals(ownerF2)
    assert.ok(f1 >= 1)
    assert.equal(f2, 0, 'LEAK: counted another franchise customers')
  })
})

describe('isolation - role scoping', () => {
  it('Staff sees only invoices they rang up', async () => {
    const { rows } = await repo.listInvoices(staffB1, { branchId: B1, page: 1, pageSize: 50 })
    assert.ok(rows.every((r) => r.id === INV_B1))
  })

  it('resolveBranchScope pins a non-super-owner to their own branch', () => {
    assert.equal(resolveBranchScope(ownerB1, undefined), B1)
    assert.equal(resolveBranchScope(ownerB1, B1), B1)
  })

  it('resolveBranchScope rejects an owner asking for another branch', () => {
    assert.throws(
      () => resolveBranchScope(ownerB1, B2),
      (err: unknown) => err instanceof AppError && err.code === 'WRONG_BRANCH',
    )
  })

  it('resolveBranchScope lets a Super Owner span or narrow', () => {
    assert.equal(resolveBranchScope(superOwnerF1, undefined), null)
    assert.equal(resolveBranchScope(superOwnerF1, B2), B2)
  })
})
