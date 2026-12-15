const MARKS = /[‘’“”–—]/

export function normalizeRenderText(text: string): string {
  if (!MARKS.test(text)) return text
  return text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
}

const CELL_TEXT = /^[\x20-\x7eÀ-ÖØ-öø-ɏḀ-ỿ]*$/
const ESTABLISHED_CELL_TEXT = /^[\x20-\x7e·À-ÖØ-öø-ɏḀ-ỿ]*$/

export function isCellText(text: string): boolean {
  return CELL_TEXT.test(text)
}

export function isEstablishedCellText(text: string): boolean {
  return ESTABLISHED_CELL_TEXT.test(text)
}

export function fit(text: string, columns: number): string {
  if (columns <= 0) return ''
  return text.length <= columns ? text.padEnd(columns) : `${text.slice(0, columns - 1)}…`
}
