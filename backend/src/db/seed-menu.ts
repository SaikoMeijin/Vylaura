/**
 * The real Hair Adda menu, as supplied by the client.
 *
 * Kept as data, separate from the seed script that writes it, so the client can
 * correct a price without anyone touching database code.
 *
 * Prices are GST-INCLUSIVE, in rupees, as strings - see lib/money.ts for why
 * money is never a JS number here.
 */

export type SeedService = {
  name: string
  price: string
  gender: 'male' | 'female' | 'unisex'
  /** True for "starting price" items - receptionist enters the real amount. */
  variable?: boolean
}

export type SeedCategory = {
  name: string
  sortOrder: number
  services: SeedService[]
}

export const CATEGORIES: SeedCategory[] = [
  {
    name: 'Haircut & Styling',
    sortOrder: 10,
    services: [
      { name: 'Kids Hair Cut', price: '149.00', gender: 'male' },
      { name: 'Any Hair Cut', price: '169.00', gender: 'male' },
      { name: 'Hair Cut & Trimming', price: '199.00', gender: 'male' },
      { name: 'Hair Straightening', price: '1499.00', gender: 'male', variable: true },
      { name: 'Perming Curly Hair', price: '2499.00', gender: 'male', variable: true },

      { name: 'U Cut', price: '299.00', gender: 'female' },
      { name: 'V Cut', price: '299.00', gender: 'female' },
      { name: 'Straight Cut', price: '299.00', gender: 'female' },
      { name: 'Baby Cut', price: '199.00', gender: 'female' },
      { name: 'Bangs Cut', price: '199.00', gender: 'female' },
      { name: 'Hair Wash', price: '199.00', gender: 'female' },
      { name: 'Basic Blowdry', price: '199.00', gender: 'female' },
      { name: 'Advance Hairset', price: '399.00', gender: 'female' },
      { name: 'Ironing', price: '899.00', gender: 'female' },
      { name: 'Splittans', price: '499.00', gender: 'female' },
      { name: 'Feather Cut', price: '699.00', gender: 'female' },
      { name: 'Bob Cut', price: '699.00', gender: 'female' },
      { name: 'Layer Cut', price: '799.00', gender: 'female' },
      { name: 'Wolf Cut', price: '899.00', gender: 'female' },
      { name: 'Butterfly Cut', price: '999.00', gender: 'female' },
      { name: 'Any Advance Cut', price: '999.00', gender: 'female' },
    ],
  },
  {
    name: 'Beard & Shaving',
    sortOrder: 20,
    services: [
      { name: 'Shaving / Trimming', price: '69.00', gender: 'male' },
      { name: 'Beard Regular Color', price: '99.00', gender: 'male' },
      { name: 'Beard Advance Color', price: '149.00', gender: 'male' },
    ],
  },
  {
    name: 'Hair Colour',
    sortOrder: 30,
    services: [
      { name: 'Natural Black (Gel)', price: '249.00', gender: 'male' },
      { name: 'Streax Natural Black', price: '349.00', gender: 'male' },
      { name: 'Streax Burgundy', price: '449.00', gender: 'male' },
      { name: 'Matrix Natural Black', price: '449.00', gender: 'male' },
      { name: 'Matrix Burgundy', price: '549.00', gender: 'male' },
      { name: 'Loreal Natural Black', price: '549.00', gender: 'male' },
      { name: 'Loreal Burgundy', price: '599.00', gender: 'male' },
      { name: 'Loreal Inoa Natural Black', price: '599.00', gender: 'male' },
      { name: 'Loreal Inoa Burgundy', price: '649.00', gender: 'male' },

      { name: 'Root Touchup', price: '899.00', gender: 'female' },
      { name: 'Loreal Root Touchup (Ammonia Free)', price: '1299.00', gender: 'female' },
      { name: 'Global Hair Colour (Medium Length)', price: '3999.00', gender: 'female' },
      { name: 'Global Hair Colour (Long Length)', price: '4999.00', gender: 'female' },
      { name: 'Per Streak', price: '249.00', gender: 'female' },
      { name: 'Full Highlights (Upto Waist)', price: '2499.00', gender: 'female' },
      { name: 'Full Highlights', price: '2999.00', gender: 'female' },
    ],
  },
  {
    name: 'Hair Spa & Treatment',
    sortOrder: 40,
    services: [
      { name: 'Keratin Hair Spa', price: '799.00', gender: 'female' },
      { name: 'Loreal Hair Spa', price: '1299.00', gender: 'female' },
      { name: 'Smooth Hair Spa', price: '1399.00', gender: 'female' },
      { name: 'Anti Dandruff Hair Spa', price: '1499.00', gender: 'female' },
      { name: 'Anti Hairfall Hair Spa', price: '1699.00', gender: 'female' },
      { name: 'Smoothening (Upto Shoulder)', price: '3999.00', gender: 'female' },
      { name: 'Smoothening (Below Shoulder)', price: '5999.00', gender: 'female' },
      { name: 'Smoothening (Upto Waist)', price: '7499.00', gender: 'female' },
      { name: 'Smoothening (Extra Long Hair)', price: '9499.00', gender: 'female' },
      { name: 'Keratin / Botox (Upto Shoulder)', price: '4999.00', gender: 'female' },
      { name: 'Keratin / Botox (Below Shoulder)', price: '6999.00', gender: 'female' },
      { name: 'Keratin / Botox (Upto Waist)', price: '8999.00', gender: 'female' },
      { name: 'Keratin / Botox (Extra Long Hair)', price: '10999.00', gender: 'female' },
    ],
  },
  {
    name: 'Head & Oil Massage',
    sortOrder: 50,
    services: [
      { name: 'Head Massage - Basic', price: '399.00', gender: 'unisex' },
      { name: 'Head Massage - Advanced (With Hair Wash)', price: '699.00', gender: 'unisex' },
      { name: 'Head Massage - Deep Condition', price: '799.00', gender: 'unisex' },
      { name: 'Head Wash', price: '49.00', gender: 'unisex' },
      { name: 'Head Steam (10 Min)', price: '199.00', gender: 'unisex' },
      { name: 'Coconut Oil Massage', price: '149.00', gender: 'unisex' },
      { name: 'Cool / Warm Oil Massage', price: '199.00', gender: 'unisex' },
      { name: 'Almond Oil Massage', price: '199.00', gender: 'male' },
      { name: 'Almond Oil Massage', price: '499.00', gender: 'female' },
      { name: 'Cool Oil Massage', price: '499.00', gender: 'unisex' },
      { name: 'Warm Oil Massage & Steam', price: '349.00', gender: 'unisex' },
      { name: 'Any Oil Massage (With Steam Hair Wash)', price: '799.00', gender: 'unisex' },
    ],
  },
  {
    name: 'Cleanup',
    sortOrder: 60,
    services: [
      { name: 'Fruit Cleanup', price: '499.00', gender: 'unisex' },
      { name: 'Brightening Cleanup', price: '549.00', gender: 'unisex' },
      { name: 'D-Tan Cleanup', price: '649.00', gender: 'unisex' },
      { name: 'Luxury Glow Cleanup', price: '749.00', gender: 'unisex' },
    ],
  },
  {
    name: 'Facial',
    sortOrder: 70,
    services: [
      { name: 'Face Scrub', price: '199.00', gender: 'unisex' },
      { name: 'Face Scrub With Steam', price: '349.00', gender: 'unisex' },
      { name: 'Fruit Facial', price: '799.00', gender: 'unisex' },
      { name: 'Gold Facial', price: '999.00', gender: 'unisex' },
      { name: 'Diamond Facial', price: '1299.00', gender: 'unisex' },
      { name: 'Anti-Tan Glow Facial', price: '1499.00', gender: 'unisex' },
      { name: 'Whitening Facial', price: '1899.00', gender: 'unisex' },
      { name: 'Wine Glow Facial', price: '1999.00', gender: 'unisex' },
      { name: 'Luxury Glow Facial', price: '2499.00', gender: 'unisex' },
      { name: 'Korean Facial', price: '2899.00', gender: 'unisex' },
      { name: 'O3 Facial', price: '3499.00', gender: 'unisex' },
      { name: 'Hydra Facial', price: '3999.00', gender: 'unisex' },
    ],
  },
  {
    name: 'De-Tan',
    sortOrder: 80,
    services: [
      { name: 'De-Tan Only Face', price: '199.00', gender: 'unisex' },
      { name: 'De-Tan Face & Neck', price: '299.00', gender: 'unisex' },
      { name: 'O3 De-Tan Face', price: '399.00', gender: 'unisex' },
      { name: 'O3 De-Tan Face & Neck', price: '549.00', gender: 'unisex' },
      { name: 'De-Tan Half Hands', price: '499.00', gender: 'unisex' },
      { name: 'De-Tan Full Hands', price: '799.00', gender: 'unisex' },
      { name: 'De-Tan Feet', price: '299.00', gender: 'unisex' },
      { name: 'De-Tan Legs', price: '999.00', gender: 'unisex' },
      { name: 'De-Tan Full Body', price: '1999.00', gender: 'unisex' },
    ],
  },
  {
    name: 'Manicure & Pedicure',
    sortOrder: 90,
    services: [
      { name: 'Classic Manicure', price: '499.00', gender: 'unisex' },
      { name: 'Crystal Glow Manicure', price: '799.00', gender: 'unisex' },
      { name: 'Luxury Spa Manicure', price: '999.00', gender: 'unisex' },
      { name: 'Classic Pedicure', price: '699.00', gender: 'unisex' },
      { name: 'Crystal Glow Pedicure', price: '999.00', gender: 'unisex' },
      { name: 'Luxury Spa Pedicure', price: '1499.00', gender: 'unisex' },
    ],
  },
  {
    name: 'Waxing',
    sortOrder: 100,
    services: [
      { name: 'Honey Wax - Upperlip', price: '49.00', gender: 'female' },
      { name: 'Honey Wax - Chin', price: '49.00', gender: 'female' },
      { name: 'Honey Wax - Full Chin', price: '79.00', gender: 'female' },
      { name: 'Honey Wax - Sides', price: '99.00', gender: 'female' },
      { name: 'Honey Wax - Only Nose', price: '49.00', gender: 'female' },
      { name: 'Honey Wax - Under Arms', price: '99.00', gender: 'female' },
      { name: 'Honey Wax - Half Arms', price: '249.00', gender: 'female' },
      { name: 'Honey Wax - Full Arms', price: '349.00', gender: 'female' },
      { name: 'Honey Wax - Half Legs', price: '299.00', gender: 'female' },
      { name: 'Honey Wax - Full Legs', price: '449.00', gender: 'female' },
      { name: 'Honey Wax - Full Body', price: '1999.00', gender: 'female' },
      { name: 'Rica Wax - Under Arms', price: '199.00', gender: 'female' },
      { name: 'Rica Wax - Half Arms', price: '349.00', gender: 'female' },
      { name: 'Rica Wax - Full Arms', price: '499.00', gender: 'female' },
      { name: 'Rica Wax - Half Legs', price: '399.00', gender: 'female' },
      { name: 'Rica Wax - Full Legs', price: '699.00', gender: 'female' },
      { name: 'Rica Wax - Full Face', price: '299.00', gender: 'female' },
      { name: 'Rica Wax - Full Back', price: '399.00', gender: 'female' },
      { name: 'Rica Wax - Full Body', price: '2799.00', gender: 'female' },
    ],
  },
  {
    name: 'Threading',
    sortOrder: 110,
    services: [
      { name: 'Threading - Eyebrows', price: '39.00', gender: 'female' },
      { name: 'Threading - Upperlip', price: '19.00', gender: 'female' },
      { name: 'Threading - Chin', price: '19.00', gender: 'female' },
      { name: 'Threading - Forehead', price: '19.00', gender: 'female' },
      { name: 'Threading - Side Locks', price: '49.00', gender: 'female' },
      { name: 'Threading - Full Chin', price: '49.00', gender: 'female' },
      { name: 'Threading - Full Face Without Eyebrows', price: '199.00', gender: 'female' },
    ],
  },
  {
    name: 'Bridal & Makeup',
    sortOrder: 120,
    services: [
      { name: 'Saree Draping', price: '999.00', gender: 'female' },
      { name: 'Hair Styling Simple', price: '599.00', gender: 'female' },
      { name: 'Hair Styling Advance', price: '999.00', gender: 'female' },
      { name: 'Simple Makeup Indoor', price: '1499.00', gender: 'female' },
      { name: 'Simple Makeup Outdoor', price: '1999.00', gender: 'female' },
      { name: 'Party Makeup Indoor', price: '2499.00', gender: 'female' },
      { name: 'Party Makeup Outdoor', price: '3999.00', gender: 'female' },
      { name: 'Bridal Makeover Outdoor', price: '14999.00', gender: 'female' },
    ],
  },
]

/**
 * Combos, by the service names they bundle.
 *
 * The menu writes several as "A + B + C (or) D". The schema has no notion of
 * "or", so each alternative becomes its own combo at the same price - the
 * receptionist picks the one that matches. Two rows instead of one branching
 * rule, and nothing in billing has to understand a choice.
 *
 * "Any Combo Head Wash Free" is modelled by including Head Wash as a member
 * service. It takes its proportional share of the combo price, which means the
 * person who performed it still earns commission on it.
 */
export const COMBOS: { name: string; price: string; gender: 'male' | 'female' | 'unisex'; services: string[] }[] = [
  { name: 'Haircut + Beard + D-Tan', price: '349.00', gender: 'male',
    services: ['Any Hair Cut', 'Shaving / Trimming', 'De-Tan Only Face', 'Head Wash'] },
  { name: 'Haircut + Beard + Head Massage', price: '349.00', gender: 'male',
    services: ['Any Hair Cut', 'Shaving / Trimming', 'Head Massage - Basic', 'Head Wash'] },
  { name: 'Haircut + Beard + D-Tan + Head Massage', price: '449.00', gender: 'male',
    services: ['Any Hair Cut', 'Shaving / Trimming', 'De-Tan Only Face', 'Head Massage - Basic', 'Head Wash'] },
  { name: 'Haircut + Beard + Gel Color + D-Tan', price: '499.00', gender: 'male',
    services: ['Any Hair Cut', 'Shaving / Trimming', 'Natural Black (Gel)', 'De-Tan Only Face', 'Head Wash'] },
  { name: 'Haircut + Beard + Face Scrub with Steam', price: '549.00', gender: 'male',
    services: ['Any Hair Cut', 'Shaving / Trimming', 'Face Scrub With Steam', 'Head Wash'] },
  { name: 'Haircut + Beard + O3 D-Tan', price: '549.00', gender: 'male',
    services: ['Any Hair Cut', 'Shaving / Trimming', 'O3 De-Tan Face', 'Head Wash'] },
  { name: 'Haircut + Beard + O3 D-Tan + Head Massage', price: '699.00', gender: 'male',
    services: ['Any Hair Cut', 'Shaving / Trimming', 'O3 De-Tan Face', 'Head Massage - Basic', 'Head Wash'] },
  { name: 'Haircut + Beard + Streax Black + D-Tan', price: '699.00', gender: 'male',
    services: ['Any Hair Cut', 'Shaving / Trimming', 'Streax Natural Black', 'De-Tan Only Face', 'Head Wash'] },
  { name: 'Haircut + Beard + Loreal Black + D-Tan', price: '849.00', gender: 'male',
    services: ['Any Hair Cut', 'Shaving / Trimming', 'Loreal Natural Black', 'De-Tan Only Face', 'Head Wash'] },
  { name: 'Haircut + Beard + Fruit Facial + D-Tan', price: '999.00', gender: 'male',
    services: ['Any Hair Cut', 'Shaving / Trimming', 'Fruit Facial', 'De-Tan Only Face', 'Head Wash'] },
  { name: 'Haircut + Beard + Hair Spa + D-Tan', price: '999.00', gender: 'male',
    services: ['Any Hair Cut', 'Shaving / Trimming', 'Keratin Hair Spa', 'De-Tan Only Face', 'Head Wash'] },
  { name: 'Haircut + Beard + Crystal Pedicure + D-Tan', price: '1299.00', gender: 'male',
    services: ['Any Hair Cut', 'Shaving / Trimming', 'Crystal Glow Pedicure', 'De-Tan Only Face', 'Head Wash'] },
  { name: 'Haircut + Beard + Loreal Hair Spa + D-Tan', price: '1499.00', gender: 'male',
    services: ['Any Hair Cut', 'Shaving / Trimming', 'Loreal Hair Spa', 'De-Tan Only Face', 'Head Wash'] },
  { name: 'Haircut + Beard + Whitening Facial', price: '1849.00', gender: 'male',
    services: ['Any Hair Cut', 'Shaving / Trimming', 'Whitening Facial', 'Head Wash'] },
]

/** "FLAT 10% OFF ON ALL SERVICES" - a seasonal rule with no end date set yet. */
export const DISCOUNT_RULES = [
  { name: 'Flat 10% Off All Services', type: 'seasonal' as const, percentOff: '10.00' },
]

/** Hair Adda Membership: 15% off, valid at all branches, 1 year. */
/**
 * The three membership tiers, exactly as specified by the client.
 *
 * Prices, durations and benefit counts are locked - the profitability lever is
 * the ALLOWANCE columns, which cap what one redemption covers. Migration 0013
 * seeds these for franchises that already exist; this is the same set, for a
 * franchise created fresh by the seeder.
 */
export const MEMBERSHIP_PLANS = [
  {
    tier: 'silver' as const, name: 'Silver', price: '349.00', durationDays: 60,
    freeHaircuts: 1, standardPicks: 1, premiumPicks: 0,
    billDiscountAmount: '0', billDiscountMinTotal: '0', isMostPopular: false,
  },
  {
    tier: 'gold' as const, name: 'Gold', price: '549.00', durationDays: 60,
    freeHaircuts: 2, standardPicks: 2, premiumPicks: 0,
    billDiscountAmount: '0', billDiscountMinTotal: '0',
    // The intended volume seller, flagged MOST POPULAR on the tier cards.
    isMostPopular: true,
  },
  {
    tier: 'royal' as const, name: 'Royal', price: '899.00', durationDays: 60,
    freeHaircuts: 2, standardPicks: 0, premiumPicks: 2,
    // Rs 300 off one bill of Rs 749+, once per membership.
    billDiscountAmount: '300.00', billDiscountMinTotal: '749.00',
    isMostPopular: false,
  },
]

/**
 * PLACEHOLDER retail products. The client has not decided what they will
 * stock, so these exist purely so the Inventory screens and the "most sold /
 * never sold" report have something real to render. Replace wholesale once the
 * actual product list arrives - nothing depends on these names.
 *
 * `openingStock` seeds a purchase so shelves are not empty on first load.
 */
export const PRODUCTS = [
  { name: 'Anti-Dandruff Shampoo 200ml', brand: 'Head & Shoulders', category: 'Hair Care', sku: 'HS-SH-200', costPrice: '180.00', sellingPrice: '260.00', mrp: '299.00', openingStock: 24 },
  { name: 'Smooth & Silky Conditioner 180ml', brand: 'Dove', category: 'Hair Care', sku: 'DV-CN-180', costPrice: '210.00', sellingPrice: '310.00', mrp: '350.00', openingStock: 18 },
  { name: 'Argan Hair Serum 100ml', brand: 'Streax', category: 'Hair Care', sku: 'ST-SR-100', costPrice: '240.00', sellingPrice: '360.00', mrp: '399.00', openingStock: 12 },
  { name: 'Matte Hair Wax 100g', brand: 'Set Wet', category: 'Styling', sku: 'SW-WX-100', costPrice: '120.00', sellingPrice: '199.00', mrp: '225.00', openingStock: 30 },
  { name: 'Beard Oil 50ml', brand: 'Beardo', category: 'Grooming', sku: 'BD-OL-050', costPrice: '260.00', sellingPrice: '399.00', mrp: '449.00', openingStock: 15 },
  { name: 'Charcoal Face Wash 100ml', brand: 'Mcaffeine', category: 'Skin Care', sku: 'MC-FW-100', costPrice: '190.00', sellingPrice: '299.00', mrp: '349.00', openingStock: 20 },
  { name: 'Hair Colour Shield Spray', brand: 'Loreal', category: 'Hair Care', sku: 'LO-CS-150', costPrice: '420.00', sellingPrice: '650.00', mrp: '699.00', openingStock: 4 },
  { name: 'Nail Cuticle Oil 15ml', brand: 'Colorbar', category: 'Nail Care', sku: 'CB-CO-015', costPrice: '150.00', sellingPrice: '249.00', mrp: '275.00', openingStock: 3 },
]
