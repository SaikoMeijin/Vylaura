import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { POLL_SECONDS } from './queue.js'

/**
 * THE QUEUE MUST NOT POLL THE DATABASE EVERY TWO SECONDS.
 *
 * pg-boss defaults `pollingIntervalSeconds` to 2 and takes it PER WORKER, not
 * on the constructor. With eleven workers that is ~475,000 queries a day and
 * ~166 MB of Supabase egress, to run a handful of jobs - and it is invisible,
 * because an idle queue looks exactly like a busy one from the outside. One
 * salon was spending ~200 MB a day almost entirely on this.
 *
 * These assertions are deliberately over the SOURCE. The failure being guarded
 * against is somebody adding a twelfth `boss.work()` and forgetting the
 * options argument, which no runtime test would catch - the queue would work
 * perfectly and merely cost thirty times more.
 */

const INDEX = readFileSync(new URL('./index.ts', import.meta.url), 'utf8')
const QUEUE_SRC = readFileSync(new URL('./queue.ts', import.meta.url), 'utf8')

describe('job queue polling', () => {
  it('polls no faster than once a minute', () => {
    assert.ok(
      POLL_SECONDS >= 60,
      `polling every ${POLL_SECONDS}s is the egress problem this exists to prevent`,
    )
  })

  it('passes the interval to EVERY worker', () => {
    const workCalls = INDEX.match(/boss\.work\(/g) ?? []
    const withOptions = INDEX.match(/boss\.work\([^,]+, WORK_OPTIONS,/g) ?? []

    assert.ok(workCalls.length > 0, 'there should be workers to check')
    assert.equal(
      withOptions.length,
      workCalls.length,
      'a worker registered without WORK_OPTIONS silently falls back to every 2 seconds',
    )
  })

  it('slows pg-boss\'s own housekeeping timers', () => {
    // supervise and monitor default to 60s, the cron worker to FIVE. All three
    // hit the database regardless of whether any job exists.
    for (const option of [
      'superviseIntervalSeconds',
      'monitorIntervalSeconds',
      'cronWorkerIntervalSeconds',
      'cronMonitorIntervalSeconds',
    ]) {
      assert.ok(
        QUEUE_SRC.includes(option),
        `${option} left at its default keeps polling regardless of the worker interval`,
      )
    }
  })

  it('caps the connection pool below the session pooler limit', () => {
    // Supabase allows 15 session-mode clients in total. An unbounded pg-boss
    // pool is what made `drizzle-kit migrate` fail silently mid-deploy.
    assert.match(QUEUE_SRC, /max:\s*\d/)
  })

  it('registers integration workers only when they are configured', () => {
    // A worker that cannot act is pure cost: it polls all day to discover
    // there are no credentials.
    assert.match(INDEX, /if \(whatsapp\) \{/)
    assert.match(INDEX, /if \(google\) \{/)
    assert.ok(
      INDEX.includes('boss.unschedule(QUEUE.POLL_GOOGLE_REVIEWS)'),
      'a schedule left behind keeps creating jobs nobody works, forever',
    )
  })
})
