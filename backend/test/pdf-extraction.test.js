import assert from 'node:assert/strict'
import { test } from 'node:test'
import { extractPdf, extractPdfText } from '../src/services/extractPdfText.js'
import { createCanvas, PDFDocument } from '@napi-rs/canvas'
import { makePdf } from './pdfFixture.js'

test('extracts selectable Unicode text from a valid PDF', async () => {
  const text = await extractPdfText(makePdf('A haircut costs ₹299.'), 'haircut-prices.pdf', 'application/pdf')
  assert.equal(text.replace(/\s+/g, ' '), 'A haircut costs ₹299.')
})

test('rejects invalid, blank, over-page, and oversized PDFs with clear codes', async () => {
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

function sampleMenu({ header = false } = {}) {
  const pdf = new PDFDocument()
  const menu = pdf.beginPage(480, 190)
  menu.font = '20px sans-serif'
  menu.fillText('Fringe trim', 24, 50)
  menu.fillText('Haircut', 24, 100)
  menu.fillText('Rs 149', 320, 50)
  menu.fillText('Rs 299', 320, 100)
  pdf.endPage()

  const scan = createCanvas(1200, 240)
  const ctx = scan.getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, 1200, 240)
  ctx.fillStyle = 'black'
  ctx.font = '52px sans-serif'
  ctx.fillText('Free parking behind the shop.', 60, 130)
  const page = pdf.beginPage(480, 190)
  if (header) {
    page.font = '18px sans-serif'
    page.fillText('Visitor guide', 24, 30)
  }
  page.drawImage(scan, 0, 45, 480, 96)
  pdf.endPage()
  return pdf.close()
}

test('joins split menu columns, then reads an image-only page in the same PDF', async () => {
  const { text, extraction } = await extractPdf(sampleMenu(), 'mixed.pdf', 'application/pdf')
  assert.deepEqual(extraction, { pages: 2, ocrPages: [2], emptyPages: [] })
  assert.match(text, /Fringe trim Rs 149\nHaircut Rs 299\nFree parking behind the shop/i)
})

test('full-page OCR can recover image text under a selectable header', async () => {
  const pdf = sampleMenu({ header: true })
  const { text, extraction } = await extractPdf(pdf, 'mixed.pdf', 'application/pdf', true)
  assert.deepEqual(extraction.ocrPages, [1, 2])
  assert.match(text, /Free parking behind the shop/i)
})
