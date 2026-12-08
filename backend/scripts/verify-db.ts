import 'dotenv/config'
import postgres from 'postgres'

const sql = postgres(process.env.DIRECT_URL!, { max: 1 })

const tables = await sql`select count(*)::int n from information_schema.tables where table_schema='public'`
const rls = await sql`select count(*)::int n from pg_tables where schemaname='public' and rowsecurity`
const cons = await sql`select conname, pg_get_constraintdef(oid) def from pg_constraint
                       where conname in ('customer_phone_format','invoice_item_one_ref',
                                         'invoice_item_product_no_commission','invoice_void_fields')
                       order by conname`
const fn = await sql`select proname from pg_proc where proname='next_invoice_number'`
const mig = await sql`select id, hash from drizzle.__drizzle_migrations order by created_at`

console.log('tables      :', tables[0]!.n)
console.log('rls enabled :', rls[0]!.n)
console.log('function    :', fn.length ? 'next_invoice_number OK' : 'MISSING')
console.log('migrations  :', mig.length, 'applied')
console.log('constraints :')
for (const c of cons) console.log('  -', c.conname)
const oneRef = cons.find((c) => c.conname === 'invoice_item_one_ref')
console.log('\ninvoice_item_one_ref def:\n ', oneRef?.def ?? 'MISSING')
await sql.end()
