const MARKS = /[‘’“”–—]/

export function normalizeRenderText(text: string): string {
  if (!MARKS.test(text)) return text
  return text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
}
