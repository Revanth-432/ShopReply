import assert from 'node:assert/strict'
import { test } from 'node:test'
import { extractPdfText, PdfUploadError } from '../src/services/extractPdfText.js'
import { makePdf } from './pdfFixture.js'

test('extracts selectable Unicode text from a valid PDF', async () => {
  const text = await extractPdfText(makePdf('A haircut costs ₹299.'), 'haircut-prices.pdf', 'application/pdf')
  assert.equal(text.replace(/\s+/g, ' '), 'A haircut costs ₹299.')
})

test('rejects invalid, scanned-only, over-page, and oversized PDFs with clear codes', async () => {
  await assert.rejects(extractPdfText(Buffer.from('not a PDF'), 'prices.pdf', 'application/pdf'), (error) => error.code === 'INVALID_PDF' && error.stage === 'pdf_header_validation')
  await assert.rejects(extractPdfText(Buffer.from('%PDF-1.4\ninvalid syntax'), 'corrupt.pdf', 'application/pdf'), (error) => error.code === 'INVALID_PDF'
    && error.stage === 'text_extraction'
    && typeof error.parserErrorType === 'string'
    && /^[A-Za-z0-9_.-]{1,64}$/.test(error.parserErrorType))
  await assert.rejects(extractPdfText(makePdf(''), 'scan.pdf', 'application/pdf'), (error) => error.code === 'NO_TEXT' && error.stage === 'text_extraction')
  await assert.rejects(extractPdfText(makePdf('page text', 51), 'long.pdf', 'application/pdf'), { code: 'PAGE_LIMIT' })
  await assert.rejects(extractPdfText(Buffer.alloc(10 * 1024 * 1024 + 1), 'large.pdf', 'application/pdf'), { code: 'TOO_LARGE' })
  await assert.rejects(extractPdfText(makePdf('price'), 'price.txt', 'application/pdf'), { code: 'INVALID_TYPE' })
})
