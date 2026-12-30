import { parentPort, workerData } from 'node:worker_threads'
import { fileURLToPath } from 'node:url'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

const maxPages = 50
const maxTextCharacters = 20000
// PDF.js requires a trailing forward slash, including for Windows paths.
const pdfRoot = fileURLToPath(new URL('.', import.meta.resolve('pdfjs-dist/package.json'))).replaceAll('\\', '/')
const readable = /[\p{L}\p{N}]/u

function workerError(code) {
  const error = new Error(code)
  error.code = code
  return error
}

function safeParserErrorType(error) {
  const type = String(error?.name || error?.code || 'PdfParserError')
  return /^[A-Za-z0-9_.-]{1,64}$/.test(type) ? type : 'PdfParserError'
}

// A menu can draw the whole name column before drawing the price column.
// Rebuild horizontal rows in page order, keeping adjacent font fragments together.
function selectableText(items) {
  const runs = items.filter(item => item.str?.trim())
  if (runs.some(item => item.dir !== 'ltr' || item.transform[1] || item.transform[2])) {
    return items.map(item => (item.str || '') + (item.hasEOL ? '\n' : '')).join('')
  }
  runs.sort((a, b) => b.transform[5] - a.transform[5])
  const rows = []
  for (const run of runs) {
    const last = rows.at(-1)
    if (!last || last[0].transform[5] - run.transform[5] > Math.max(1, run.height * 0.25)) {
      rows.push([run])
    } else last.push(run)
  }
  return rows.map(row => {
    row.sort((a, b) => a.transform[4] - b.transform[4])
    let right = -Infinity
    let line = ''
    for (const run of row) {
      const gap = run.transform[4] - right
      // Keep wide column boundaries for the table parser. A normal word
      // space or a change of font within a word isn't a new column.
      if (line && gap > run.height * 0.1) {
        const price = /^(?:₹|inr\b|rs\.?)/i.test(run.str.trim())
        line += gap > run.height * 1.75 && (!price || line.includes(' | ')) ? ' | ' : ' '
      }
      line += run.str
      right = run.transform[4] + run.width
    }
    return line
  }).join('\n')
}

function cleanPage(text) {
  return text.replace(/\u00ad/g, '').replace(/[^\S\n]+/gu, ' ').replace(/ *\n */g, '\n')
    .replace(/(\p{L})-\n(?=\p{Ll})/gu, '$1')
    .replace(/([\p{L},])\n(?=\p{Ll}[^|\n₹]*$)/gmu, '$1 ')
    .trim()
}

let ocr
async function readScan(page) {
  if (!ocr) {
    parentPort.postMessage({ stage: 'ocr' })
    const { createWorker } = await import('tesseract.js')
    const { default: english } = await import('@tesseract.js-data/eng')
    // The language pack ships with the backend. No external service or disk cache.
    ocr = await createWorker('eng', 1, {
      langPath: english.langPath, gzip: english.gzip, cacheMethod: 'none',
    })
  }
  const { createCanvas } = await import('@napi-rs/canvas')
  const { width, height } = page.getViewport({ scale: 1 })
  const scale = Math.min(3, 3000 / Math.max(width, height), Math.sqrt(3600000 / (width * height)))
  const viewport = page.getViewport({ scale })
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
  try {
    await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise
    const { data } = await ocr.recognize(canvas.toBuffer('image/png'))
    return cleanPage(data.text)
  } finally {
    canvas.width = canvas.height = 1
  }
}

let loadingTask
let result
try {
  loadingTask = getDocument({
    data: workerData.bytes,
    isEvalSupported: false,
    stopAtErrors: true,
    verbosity: 0,
    useSystemFonts: false,
    disableFontFace: true,
    useWasm: false,
    standardFontDataUrl: pdfRoot + 'standard_fonts/',
    cMapUrl: pdfRoot + 'cmaps/',
    cMapPacked: true,
    maxImageSize: 25000000,
  })
  const document = await loadingTask.promise
  if (document.numPages > maxPages) throw workerError('PAGE_LIMIT')

  const textParts = []
  const ocrPages = []
  const emptyPages = []
  let characterCount = 0
  for (let number = 1; number <= document.numPages; number += 1) {
    const page = await document.getPage(number)
    try {
      let text = ''
      if (!workerData.forceOcr) {
        const content = await page.getTextContent()
        text = cleanPage(selectableText(content.items))
      }
      if (!readable.test(text)) {
        try {
          text = await readScan(page)
        } catch {
          throw workerError('OCR_FAILED')
        }
        if (readable.test(text)) ocrPages.push(number)
      }
      if (!readable.test(text)) {
        emptyPages.push(number)
        continue
      }
      characterCount += text.length + (textParts.length ? 1 : 0)
      if (characterCount > maxTextCharacters) throw workerError('TEXT_LIMIT')
      textParts.push(text)
    } finally {
      page.cleanup()
    }
  }

  if (!textParts.length) throw workerError('NO_TEXT')
  result = {
    ok: true, text: textParts.join('\n'),
    extraction: { pages: document.numPages, ocrPages, emptyPages },
  }
} catch (error) {
  const code = ['PAGE_LIMIT', 'TEXT_LIMIT', 'NO_TEXT', 'OCR_FAILED'].includes(error.code)
    ? error.code
    : error.name === 'PasswordException' ? 'ENCRYPTED' : 'INVALID_PDF'
  const parserErrorType = code === 'INVALID_PDF' || code === 'ENCRYPTED' ? safeParserErrorType(error) : ''
  result = { ok: false, code, parserErrorType }
} finally {
  await ocr?.terminate()
  await loadingTask?.destroy().catch(() => {})
}
parentPort.postMessage(result)
