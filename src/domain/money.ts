const MAX_PAISE = 1_000_000_000_000

export function parseRupees(text: string): number | null {
  const clean = text.trim().replace(/,/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null
  const paise = Math.round(Number.parseFloat(clean) * 100)
  return paise > 0 && paise <= MAX_PAISE ? paise : null
}

export const formatInr = (paise: number) =>
  '₹' + (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })

export const isZeroText = (text: string) => /^0*\.?0*$/.test(text.trim())
