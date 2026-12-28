import { Worker } from 'node:worker_threads'

const extractionTimeoutMs = 8000
const ocrTimeoutMs = 90000
let activeExtractions = 0
const maxPdfBytes = 10 * 1024 * 1024

export class PdfUploadError extends Error {
  constructor(code, stage = 'text_extraction', parserErrorType = '') {
    super(code)
    this.code = code
    this.stage = stage
    this.parserErrorType = parserErrorType
  }
}

const messages = {
  EMPTY: 'Choose a PDF file to upload.',
  TOO_LARGE: 'PDF files must be 10 MB or smaller.',
  INVALID_TYPE: 'Choose a file with a .pdf extension and application/pdf type.',
  INVALID_PDF: 'This file is not a valid readable PDF.',
  ENCRYPTED: 'This PDF is encrypted or password-protected. Upload an unlocked PDF.',
  PAGE_LIMIT: 'PDFs can contain at most 50 pages.',
  TIMEOUT: 'PDF text extraction took too long. Try a smaller or simpler PDF.',
  TEXT_LIMIT: 'Extracted PDF text must be 20,000 characters or fewer.',
  NO_TEXT: 'No readable text found. Try a clearer scan or paste the text manually.',
  OCR_FAILED: 'Unable to read a scanned page. Try a clearer PDF or paste the text manually.',
  BUSY: 'Other PDFs are being processed. Please retry in a moment.',
}

export function pdfUploadMessage(code) {
  return messages[code] || messages.INVALID_PDF
}

function safeErrorType(error) {
  const type = String(error?.code || error?.name || 'WorkerError')
  return /^[A-Za-z0-9_.-]{1,64}$/.test(type) ? type : 'WorkerError'
}

export async function extractPdfText(buffer, fileName, contentType) {
  return (await extractPdf(buffer, fileName, contentType)).text
}

export async function extractPdf(buffer, fileName, contentType, forceOcr = false) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new PdfUploadError('EMPTY', 'pdf_header_validation')
  if (buffer.length > maxPdfBytes) throw new PdfUploadError('TOO_LARGE', 'pdf_header_validation')
  if (typeof fileName !== 'string' || !/\.pdf$/i.test(fileName)
    || typeof contentType !== 'string' || contentType.split(';', 1)[0].trim().toLowerCase() !== 'application/pdf') {
    throw new PdfUploadError('INVALID_TYPE', 'pdf_header_validation')
  }
  const signatureWindow = buffer.subarray(0, Math.min(buffer.length, 1024))
  if (!signatureWindow.includes(Buffer.from('%PDF-'))) throw new PdfUploadError('INVALID_PDF', 'pdf_header_validation')

  if (activeExtractions >= 2) throw new PdfUploadError('BUSY')
  activeExtractions += 1
  try {
    return await runWorker(new Uint8Array(buffer), forceOcr)
  } finally {
    activeExtractions -= 1
  }
}

function runWorker(bytes, forceOcr) {
  return new Promise((resolve, reject) => {
    let settled = false
    const worker = new Worker(new URL('./pdfTextWorker.js', import.meta.url), {
      workerData: { bytes, forceOcr },
      transferList: [bytes.buffer],
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 192, stackSizeMb: 4 },
    })
    const finish = (callback, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      callback(value)
    }
    const timeout = () => {
      worker.terminate()
      finish(reject, new PdfUploadError('TIMEOUT'))
    }
    let timer = setTimeout(timeout, extractionTimeoutMs)
    worker.on('message', (result) => {
      if (result?.stage === 'ocr') {
        clearTimeout(timer)
        timer = setTimeout(timeout, ocrTimeoutMs)
        return
      }
      // Node's --watch runtime can send worker-control messages before the
      // parser result. Only this worker's { ok, text/code } protocol is final.
      if (!result || typeof result !== 'object' || typeof result.ok !== 'boolean') return
      if (result?.ok && typeof result.text === 'string') finish(resolve, { text: result.text, extraction: result.extraction })
      else finish(reject, new PdfUploadError(result?.code || 'INVALID_PDF', 'text_extraction', result?.parserErrorType || ''))
    })
    worker.once('error', (error) => {
      finish(reject, new PdfUploadError('INVALID_PDF', 'text_extraction', safeErrorType(error)))
    })
    worker.once('exit', (code) => {
      finish(reject, new PdfUploadError('INVALID_PDF', 'text_extraction', `WorkerExit${code}`))
    })
  })
}
