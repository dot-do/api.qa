// PoC sample: a vitest-style suite in the `api.qa/vitest@1` dialect
// (document form — describe/it/test/expect/vi are ambient globals, exactly
// vitest's `globals: true` posture; `import {...} from 'vitest'` resolves to
// the same harness). `suite:env` carries the run context.
import { origin, seed } from 'suite:env'

describe('poc: dynamic vitest-compatible execution', () => {
  it('runs plain assertions', () => {
    expect(1 + 1).toBe(2)
    expect({ a: 1, b: [2, 3] }).toEqual({ a: 1, b: [2, 3] })
    expect([1, 2, 3]).toContain(2)
    expect('worker loader').toMatch(/loader/)
  })

  it('sees the injected run context', () => {
    expect(origin).toBeDefined()
    expect(typeof seed).toBe('number')
  })

  it('randomness is seeded (deterministic per seed)', () => {
    const a = Math.random()
    const b = Math.random()
    expect(a).toBeGreaterThanOrEqual(0)
    expect(a).toBeLessThan(1)
    expect(a).not.toBe(b)
  })

  it('supports async + resolves/rejects chains', async () => {
    await expect(Promise.resolve(41 + 1)).resolves.toBe(42)
    await expect(Promise.reject(new Error('nope'))).rejects.toThrow('nope')
  })

  describe('nested describe blocks', () => {
    it('nests', () => {
      expect(true).toBeTruthy()
    })
  })
})
