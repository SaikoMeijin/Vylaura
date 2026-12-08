import 'dotenv/config'
import { eq } from 'drizzle-orm'
import { closeDb, db } from './client.js'
import {
  appUser, branch, discountRule, franchise, inventoryItem, inventoryTransaction,
  membershipPlan, product, service, serviceCategory, serviceCombo,
  serviceComboItem, staff,
} from './schema/index.js'
import { CATEGORIES, COMBOS, DISCOUNT_RULES, MEMBERSHIP_PLANS, PRODUCTS } from './seed-menu.js'

/**
 * Seeds one franchise, one branch, a Super Owner, staff, and the client's real
 * Hair Adda menu.
 *
 * Idempotent by franchise name - running it twice will not duplicate anything.
 * Run against DEV only:  npm run db:seed
 *
 * Set SEED_SUPER_OWNER_EMAIL in .env to the Google account you added as a Test
 * user. That row is the invite gate; without it your own login gets a 403.
 */
const FRANCHISE_NAME = 'Hair Adda'
const SUPER_OWNER_EMAIL = process.env.SEED_SUPER_OWNER_EMAIL
const SUPER_OWNER_NAME = process.env.SEED_SUPER_OWNER_NAME ?? 'Super Owner'

async function main() {
  if (!SUPER_OWNER_EMAIL) {
    throw new Error('Set SEED_SUPER_OWNER_EMAIL in .env before seeding')
  }

  const existing = await db
    .select().from(franchise).where(eq(franchise.name, FRANCHISE_NAME)).limit(1)

  if (existing[0]) {
    console.log(`"${FRANCHISE_NAME}" already seeded (${existing[0].id}). Nothing to do.`)
    return
  }

  await db.transaction(async (tx) => {
    const [f] = await tx.insert(franchise).values({ name: FRANCHISE_NAME }).returning()

    const [b] = await tx.insert(branch).values({
      franchiseId: f!.id,
      code: 'MUM01',
      name: 'Main Branch',
      settings: {
        monthlyRevenueGoal: 600000,
        lowStockThresholdDefault: 5,
        whatsappMonthlyMarketingCap: 300,
        operatingHours: { open: '10:00', close: '21:00' },
      },
    }).returning()

    // Super Owner spans the franchise, so no branchId.
    await tx.insert(appUser).values({
      franchiseId: f!.id,
      branchId: null,
      role: 'super_owner',
      name: SUPER_OWNER_NAME,
      email: SUPER_OWNER_EMAIL!.toLowerCase(),
    })

    // Barbers with no login at all - the case a single user table could not
    // represent, and the reason `staff` is its own table.
    await tx.insert(staff).values([
      { franchiseId: f!.id, branchId: b!.id, name: 'Ramesh' },
      { franchiseId: f!.id, branchId: b!.id, name: 'Imran' },
      { franchiseId: f!.id, branchId: b!.id, name: 'Priya' },
    ])

    // --- the menu -------------------------------------------------------
    const serviceIdByName = new Map<string, string>()
    let serviceCount = 0

    for (const cat of CATEGORIES) {
      const [category] = await tx.insert(serviceCategory).values({
        franchiseId: f!.id,
        name: cat.name,
        sortOrder: cat.sortOrder,
      }).returning()

      const rows = await tx.insert(service).values(
        cat.services.map((s) => ({
          franchiseId: f!.id,
          branchId: null,          // franchise-wide
          categoryId: category!.id,
          name: s.name,
          gender: s.gender,
          price: s.price,
          isPriceVariable: s.variable ?? false,
        })),
      ).returning({ id: service.id, name: service.name })

      for (const r of rows) serviceIdByName.set(r.name, r.id)
      serviceCount += rows.length
    }

    // --- combos ---------------------------------------------------------
    for (const c of COMBOS) {
      const memberIds = c.services.map((name) => {
        const id = serviceIdByName.get(name)
        if (!id) throw new Error(`Combo "${c.name}" references unknown service "${name}"`)
        return id
      })

      const [combo] = await tx.insert(serviceCombo).values({
        franchiseId: f!.id,
        branchId: null,
        name: c.name,
        gender: c.gender,
        comboPrice: c.price,
      }).returning()

      await tx.insert(serviceComboItem).values(
        memberIds.map((serviceId) => ({ comboId: combo!.id, serviceId, quantity: 1 })),
      )
    }

    // --- placeholder retail stock -------------------------------------
    const superOwner = await tx.select({ id: appUser.id }).from(appUser)
      .where(eq(appUser.franchiseId, f!.id)).limit(1)

    for (const p of PRODUCTS) {
      const [prod] = await tx.insert(product).values({
        franchiseId: f!.id,
        name: p.name, brand: p.brand, category: p.category, sku: p.sku,
        costPrice: p.costPrice, sellingPrice: p.sellingPrice, mrp: p.mrp,
      }).returning()

      const [item] = await tx.insert(inventoryItem).values({
        branchId: b!.id,
        productId: prod!.id,
        currentStock: p.openingStock,
        minStockLevel: 5,
      }).returning()

      // Opening stock is a real purchase, so the ledger and the counter agree
      // from the very first day.
      await tx.insert(inventoryTransaction).values({
        inventoryItemId: item!.id,
        type: 'purchase',
        quantity: p.openingStock,
        unitCost: p.costPrice,
        performedBy: superOwner[0]!.id,
        notes: 'Opening stock',
      })
    }

    await tx.insert(discountRule).values(
      DISCOUNT_RULES.map((r) => ({
        franchiseId: f!.id,
        branchId: null,
        type: r.type,
        name: r.name,
        percentOff: r.percentOff,
      })),
    )

    await tx.insert(membershipPlan).values(
      MEMBERSHIP_PLANS.map((p) => ({
        franchiseId: f!.id,
        tier: p.tier,
        name: p.name,
        price: p.price,
        durationDays: p.durationDays,
        freeHaircuts: p.freeHaircuts,
        standardPicks: p.standardPicks,
        premiumPicks: p.premiumPicks,
        billDiscountAmount: p.billDiscountAmount,
        billDiscountMinTotal: p.billDiscountMinTotal,
        isMostPopular: p.isMostPopular,
      })),
    )

    console.log(`Seeded "${FRANCHISE_NAME}"`)
    console.log(`  franchise    ${f!.id}`)
    console.log(`  branch       ${b!.code}`)
    console.log(`  categories   ${CATEGORIES.length}`)
    console.log(`  services     ${serviceCount}`)
    console.log(`  combos       ${COMBOS.length}`)
    console.log(`  products     ${PRODUCTS.length} (placeholder)`)
    console.log(`  super owner  ${SUPER_OWNER_EMAIL}`)
  })
}

main()
  .then(() => closeDb())
  .then(() => process.exit(0))
  .catch(async (err) => {
    console.error(err)
    await closeDb().catch(() => {})
    process.exit(1)
  })
