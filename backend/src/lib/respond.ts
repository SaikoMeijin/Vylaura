import type { Response } from 'express'

/** Success envelope. See docs/api-contracts.md section 1. */
export function ok<T>(res: Response, data: T, status = 200) {
  res.status(status).json({ data })
}

export function created<T>(res: Response, data: T) {
  res.status(201).json({ data })
}

export function paginated<T>(
  res: Response,
  data: T[],
  meta: { page: number; pageSize: number; total: number },
) {
  res.status(200).json({ data, meta })
}
