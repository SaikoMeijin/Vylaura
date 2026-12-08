import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import pinoHttp from 'pino-http'
import { env } from './config/env.js'
import { errorSerializer, logger, requestSerializer, responseSerializer } from './lib/logger.js'
import { authenticate } from './middleware/auth.js'
import { verifyBranchScope } from './middleware/branch-scope.js'
import { apiRateLimit, publicRateLimit, sensitiveRateLimit } from './middleware/rate-limit.js'
import { errorHandler, notFoundHandler } from './middleware/error-handler.js'
import { securityMonitor } from './middleware/security-monitor.js'
import { authenticatePlatform } from './middleware/platform-auth.js'
import { platformRoutes } from './modules/platform/platform.routes.js'
import { authRoutes } from './modules/auth/auth.routes.js'
import { legalRoutes } from './modules/legal/legal.routes.js'
import { billingRoutes } from './modules/billing/billing.routes.js'
import { customerRoutes } from './modules/customer/customer.routes.js'
import {
  categoryRoutes, comboRoutes, discountRuleRoutes, serviceRoutes,
} from './modules/catalog/catalog.routes.js'
import { staffRoutes } from './modules/staff/staff.routes.js'
import { attendanceRoutes } from './modules/attendance/attendance.routes.js'
import { inventoryRoutes } from './modules/inventory/inventory.routes.js'
import { dashboardRoutes } from './modules/dashboard/dashboard.routes.js'
import { userRoutes } from './modules/user/user.routes.js'
import { branchRoutes } from './modules/branch/branch.routes.js'
import { membershipRoutes } from './modules/membership/membership.routes.js'
import { whatsappRoutes, whatsappWebhookRoutes } from './modules/whatsapp/whatsapp.routes.js'
import { reviewRoutes } from './modules/reviews/reviews.routes.js'
import { reportRoutes } from './modules/reports/reports.routes.js'

/** Set by the express.json verify hook, for webhook signature checking only. */
export type RawBodyRequest = express.Request & { rawBody?: Buffer }

export function createApp() {
  const app = express()

  /*
   * Helmet's defaults, plus two that matter for an API specifically.
   *
   * This service returns JSON and streams PDFs; it never renders HTML, so the
   * strictest possible CSP is correct and costs nothing. frameguard stops a
   * streamed invoice being framed by another site.
   */
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
      },
    },
    // Browsers should never guess at the type of anything we stream.
    noSniff: true,
    referrerPolicy: { policy: 'no-referrer' },
    crossOriginResourcePolicy: { policy: 'same-site' },
  }))

  /*
   * Railway terminates TLS in front of this process, so req.ip is the proxy
   * unless Express is told to read the forwarded header. The rate limiter
   * buckets unauthenticated callers by IP, and without this every one of them
   * would share a single bucket.
   *
   * Exactly one hop is trusted. Trusting the whole chain would let a client
   * forge X-Forwarded-For and pick its own bucket.
   */
  app.set('trust proxy', 1)
  app.use(cors({
    /* Split, so CORS_ORIGIN can name more than one origin. Blank entries and
       stray spaces around the commas are dropped rather than becoming an
       origin that matches nothing. */
    origin: env.CORS_ORIGIN.split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    credentials: true,
    // Invoice PDFs and report exports are streamed behind auth, so the client
    // must fetch them as a blob rather than following a link - and CORS hides
    // Content-Disposition from JavaScript unless it is named here. Without it
    // an export saves under a generated name instead of its real one.
    exposedHeaders: ['Content-Disposition'],
  }))
  /*
   * A bill is a few dozen lines of JSON. 1mb is already generous; anything
   * approaching it is a mistake or an attempt at one.
   *
   * The verify hook keeps the RAW bytes for webhook paths only. Meta signs the
   * exact body it sent, and JSON.parse followed by re-serialising will not
   * reproduce it byte for byte - so the signature can only be checked against
   * what actually arrived. Kept to webhook paths so no other request pays the
   * memory.
   */
  /*
   * 4mb rather than 1mb, only because a branch logo is posted as a base64 data
   * URL through this same parser. The image itself is capped at 2mb of decoded
   * bytes in modules/branch/logo.ts, and base64 adds about a third; the rest is
   * headroom. A bill remains a few dozen lines of JSON, and the per-route Zod
   * schemas are what actually bound every other payload.
   */
  app.use(express.json({
    limit: '4mb',
    verify: (req, _res, buf) => {
      if (req.url?.startsWith('/api/v1/webhooks/')) {
        (req as RawBodyRequest).rawBody = Buffer.from(buf)
      }
    },
  }))
  /*
   * Our own serializers, unwrapped, so they see the raw request, response and
   * error. What they keep and why is explained in lib/logger.ts: in short, no
   * query string values, no headers but the user agent, no query parameters
   * inside a database error.
   */
  app.use(pinoHttp({
    logger,
    wrapSerializers: false,
    serializers: {
      req: requestSerializer,
      res: responseSerializer,
      err: (err: unknown) => errorSerializer(err),
    },
  }))

  /*
   * DETECTION, mounted before anything that can reject a request.
   *
   * It has to sit above `authenticate` to see the 401s that never reach a
   * route, and above the rate limiter to see the 429s. It only listens on the
   * response, so it adds nothing to the request path and cannot refuse
   * anything. See middleware/security-monitor.ts.
   */
  app.use(securityMonitor)

  // Unauthenticated. Railway's health check hits this.
  app.get('/api/v1/health', publicRateLimit, (_req, res) => {
    res.json({ data: { status: 'ok' } })
  })

  // Meta's delivery webhook, deliberately OUTSIDE the authenticated router -
  // Meta cannot present a Supabase token. It is protected instead by the
  // verify token in the handshake and by carrying no readable data.
  app.use('/api/v1/webhooks/whatsapp', publicRateLimit, whatsappWebhookRoutes)

  // Everything below requires a verified token AND an app_user row.
  const api = express.Router()

  /*
   * THE ORDER HERE IS THE SECURITY MODEL.
   *
   *   securityMonitor    (mounted above, on the app) counts what gets refused
   *   authenticate       who is this, and are they still invited
   *   apiRateLimit       buckets by user id, so it has to follow authenticate
   *   verifyBranchScope  any branchId they passed is one of THEIR branches
   *   <per-route RBAC>   what this role may do
   *   <repo scoping>     every query filtered by franchise and branch
   */
  api.use(authenticate)
  api.use(apiRateLimit)
  api.use(verifyBranchScope)

  api.use('/auth', authRoutes)
  /*
   * Acceptance status is read by the shell before it renders anything, so it
   * sits with /auth rather than behind a heavier ceiling. The status route is
   * open to any signed-in user by design - see legal.routes.ts.
   */
  api.use('/legal', legalRoutes)
  // Billing writes money, reports are expensive to build, and campaigns spend
  // real rupees at Meta. All three get the tighter ceiling.
  api.use('/billing', sensitiveRateLimit, billingRoutes)
  api.use('/customers', customerRoutes)
  api.use('/services', serviceRoutes)
  api.use('/combos', comboRoutes)
  api.use('/service-categories', categoryRoutes)
  api.use('/discount-rules', discountRuleRoutes)
  api.use('/staff', staffRoutes)
  // Its own mount, NOT under /staff. `/staff/:id/services` already claims a
  // wildcard segment there, so `/staff/attendance` would be matched as a staff
  // id and answer 404 for a route that exists.
  api.use('/attendance', attendanceRoutes)
  api.use('/inventory', inventoryRoutes)
  api.use('/dashboard', dashboardRoutes)
  api.use('/users', userRoutes)
  api.use('/branches', branchRoutes)
  api.use('/memberships', membershipRoutes)
  api.use('/whatsapp', sensitiveRateLimit, whatsappRoutes)
  api.use('/reviews', reviewRoutes)
  api.use('/reports', sensitiveRateLimit, reportRoutes)

  /*
   * VYLAURA'S OWN ADMINISTRATION, mounted as a SEPARATE router.
   *
   * Not a fifth role threaded through the tenant router above. That router
   * builds a franchise-scoped context which every repository function relies
   * on; a platform administrator has no franchise, so folding them in would
   * mean a null franchise id flowing into queries built on the assumption that
   * it is always there. One missed check would be a cross-tenant leak.
   *
   * Kept apart, the two cannot meet: `authenticatePlatform` never sets
   * `req.ctx`, so a platform token reaching a tenant route is refused there for
   * having no context, and a salon token reaching here is refused for not being
   * in `platform_admin`. Holding both kinds of access requires an explicit row
   * in both tables.
   *
   * MOUNTED BEFORE THE TENANT ROUTER, AND THAT IS LOAD-BEARING. Express matches
   * mounts in order and `/api/v1` is a prefix of `/api/v1/platform`, so mounted
   * second this router was unreachable: every platform request ran the tenant
   * `authenticate` first and was refused there for having no salon account.
   *
   * It looked like it worked only because the one administrator also happened to
   * hold an active `app_user` row. `authenticate` passed, no tenant route
   * matched, and the request fell through to here. Revoking that row broke the
   * whole platform area, which is precisely the coupling this separation exists
   * to prevent.
   */
  const platform = express.Router()
  platform.use(authenticatePlatform)
  platform.use(sensitiveRateLimit)
  platform.use(platformRoutes)
  app.use('/api/v1/platform', platform)

  app.use('/api/v1', api)


  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
