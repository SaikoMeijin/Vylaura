import type { NextFunction, Request, Response } from 'express'
import { ZodError, type ZodSchema } from 'zod'
import { AppError } from '../lib/errors.js'

type Source = 'body' | 'query' | 'params'

/**
 * Validates and REPLACES req[source] with the parsed result, so handlers get
 * typed, coerced data rather than raw strings.
 */
export function validate(schema: ZodSchema, source: Source = 'body') {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      const parsed = schema.parse(req[source])
      if (source === 'query') {
        // Express 5 makes req.query a getter - assign through defineProperty.
        Object.defineProperty(req, 'query', { value: parsed, writable: true })
      } else {
        req[source] = parsed
      }
      next()
    } catch (err) {
      if (err instanceof ZodError) {
        throw new AppError(
          'VALIDATION_FAILED',
          'Some fields need fixing.',
          err.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
        )
      }
      throw err
    }
  }
}
