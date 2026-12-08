import type { NextFunction, Request, Response } from 'express'
import { AppError } from '../lib/errors.js'
import { isProd } from '../config/env.js'
import { logger } from '../lib/logger.js'

export function notFoundHandler(_req: Request, res: Response) {
  res.status(404).json({
    error: { code: 'NOT_FOUND', message: 'That endpoint does not exist.' },
  })
}

/**
 * The single place an error becomes a response. Express 5 forwards rejected
 * promises here automatically, so route handlers can be plain async functions
 * with no try/catch wrapper.
 */
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
) {
  if (err instanceof AppError) {
    /*
     * Expected failures are not incidents - log at info, not error.
     *
     * The MESSAGE stays out of production logs. It is written for the person
     * at the screen, who receives it in full, and some messages name a
     * customer or an email address ("Priya already uses that number"). The
     * code, status and path say what kind of refusal it was; a developer
     * running locally still gets the words.
     */
    logger.info(
      { code: err.code, status: err.status, path: req.path },
      isProd ? 'request refused' : err.message,
    )
    res.status(err.status).json({
      error: { code: err.code, message: err.message, details: err.details },
    })
    return
  }

  logger.error({ err, path: req.path, ctx: req.ctx?.userId }, 'Unhandled error')

  res.status(500).json({
    error: {
      code: 'INTERNAL',
      message: 'Something went wrong on our side. Please try again.',
      // Never leak stack traces or driver messages to a client in production.
      details: isProd ? undefined : String(err),
    },
  })
}
