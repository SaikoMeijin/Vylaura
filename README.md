# Vylaura

Salon management and billing software, first built for **Hair Adda** and now used by other salons in the neighbourhood.

**Live website:** https://vylaura.vercel.app

## What it does

- **Billing** for services, products and combos, with cash, UPI, card or a split payment on one bill. Missed bills can be entered with their original date.
- **Staff commission** worked out automatically on every bill (5% after discounts), with a monthly leaderboard per branch.
- **Memberships** (Silver, Gold, Royal) with service allowances that apply automatically when a member is billed.
- **Inventory** that goes down on every sale and comes back if a bill is voided, with low stock alerts.
- **Daily attendance** for every staff member, including leave and absence.
- **Customers** with visit history and new or regular status.
- **Reports** on revenue, payment methods, services and footfall, exportable to Excel or PDF.
- **Multiple branches** with a franchise view and a revenue goal for each branch.
- **Roles**: Super Owner, Owner, Receptionist and Staff. Sign in with Google, invite only.

## Repository layout

| Folder | What is inside |
|---|---|
| `frontend/` | Next.js 15, React 19, TypeScript, Tailwind CSS 4. Deployed on Vercel. |
| `backend/` | Node.js, Express 5, TypeScript, Drizzle ORM, PostgreSQL (Supabase), pg-boss jobs. |

## Running locally

```bash
# backend
cd backend
cp .env.example .env   # fill in your own values
npm install
npm run db:migrate
npm run dev

# frontend (in a second terminal)
cd frontend
npm install
npm run dev
```

The frontend runs on http://localhost:3000 and the API on http://localhost:4000.
