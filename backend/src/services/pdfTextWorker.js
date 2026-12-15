import { parentPort, workerData } from 'node:worker_threads'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

const maxPages = 50
const maxTextCharacters = 20000

function workerError(code) {
  const error = new Error(code)
  error.code = code
  return error
}

function safeParserErrorType(error) {
  const type = String(error?.name || error?.code || 'PdfParserError')
  return /^[A-Za-z0-9_.-]{1,64}$/.test(type) ? type : 'PdfParserError'
}

let loadingTask
try {
  loadingTask = getDocument({
    data: new Uint8Array(workerData),
    isEvalSupported: false,
    stopAtErrors: true,
    verbosity: 0,
    useSystemFonts: false,
    disableFontFace: true,
    useWasm: false,
  })
  const document = await loadingTask.promise
  if (document.numPages > maxPages) throw workerError('PAGE_LIMIT')

  const textParts = []
  let characterCount = 0
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber)
    const content = await page.getTextContent()
    const pageText = content.items.map((item) => {
      if (!('str' in item)) return ''
      return `${item.str}${item.hasEOL ? '\n' : ' '}`
    }).join('').replace(/[^\S\n]+/gu, ' ').replace(/ *\n */gu, '\n').trim()
    if (pageText) {
      characterCount += pageText.length + 1
      if (characterCount > maxTextCharacters) throw workerError('TEXT_LIMIT')
      textParts.push(pageText)
    }
    page.cleanup()
  }

  await loadingTask.destroy()
  const text = textParts.join('\n').trim()
  if (!text || !/[\p{L}\p{N}]/u.test(text)) throw workerError('NO_TEXT')
  parentPort.postMessage({ ok: true, text })
} catch (error) {
  await loadingTask?.destroy().catch(() => {})
  const code = error.code === 'PAGE_LIMIT' || error.code === 'TEXT_LIMIT' || error.code === 'NO_TEXT'
    ? error.code
    : error.name === 'PasswordException' ? 'ENCRYPTED' : 'INVALID_PDF'
  const parserErrorType = code === 'INVALID_PDF' || code === 'ENCRYPTED' ? safeParserErrorType(error) : ''
  parentPort.postMessage({ ok: false, code, parserErrorType })
}
