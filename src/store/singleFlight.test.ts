import { expect, it } from 'vitest'
import { latestOnly } from './singleFlight'

it('never overlaps runs and always finishes with the newest value', async () => {
  const seen: number[] = []
  let running = 0
  let overlapped = false
  const run = latestOnly(async (value: number) => {
    running++
    if (running > 1) overlapped = true
    await new Promise((r) => setTimeout(r, 5))
    seen.push(value)
    running--
  })
  await Promise.all([run(1), run(2), run(3)])
  expect(overlapped).toBe(false)
  expect(seen).toEqual([1, 3])
})

it('keeps working after a failed run', async () => {
  let calls = 0
  const run = latestOnly(async () => {
    calls++
    if (calls === 1) throw new Error('boom')
  })
  await expect(run()).rejects.toThrow('boom')
  await run()
  expect(calls).toBe(2)
})
