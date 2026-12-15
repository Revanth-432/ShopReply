export function makePdf(text, pages = 1) {
  const codePoints = [...new Set(Array.from(text, (character) => character.codePointAt(0)))]
  const cmap = [
    '/CIDInit /ProcSet findresource begin',
    '12 dict begin',
    'begincmap',
    '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
    '/CMapName /Adobe-Identity-UCS def',
    '/CMapType 2 def',
    '1 begincodespacerange',
    '<0000> <FFFF>',
    'endcodespacerange',
    `${codePoints.length} beginbfchar`,
    ...codePoints.map((codePoint) => {
      const hex = codePoint.toString(16).padStart(4, '0').toUpperCase()
      return `<${hex}> <${hex}>`
    }),
    'endbfchar',
    'endcmap',
    'CMapName currentdict /CMap defineresource pop',
    'end',
    'end',
  ].join('\n')
  const content = `BT /F1 12 Tf 50 700 Td <${Array.from(text, (character) => character.codePointAt(0).toString(16).padStart(4, '0').toUpperCase()).join('')}> Tj ET`
  const pageIds = Array.from({ length: pages }, (_, index) => index + 3)
  const contentIds = Array.from({ length: pages }, (_, index) => pages + index + 3)
  const type0FontId = pages * 2 + 3
  const cidFontId = type0FontId + 1
  const fontDescriptorId = type0FontId + 2
  const cmapId = type0FontId + 3
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R >>`,
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages} >>`,
  ]
  for (let index = 0; index < pages; index += 1) {
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${type0FontId} 0 R >> >> /Contents ${contentIds[index]} 0 R >>`)
  }
  for (let index = 0; index < pages; index += 1) {
    objects.push(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`)
  }
  objects.push('<< /Type /Font /Subtype /Type0 /BaseFont /Arial /Encoding /Identity-H /DescendantFonts [' + `${cidFontId} 0 R] /ToUnicode ${cmapId} 0 R >>`)
  objects.push(`<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Arial /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor ${fontDescriptorId} 0 R /DW 1000 /CIDToGIDMap /Identity >>`)
  objects.push('<< /Type /FontDescriptor /FontName /Arial /Flags 32 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 900 /Descent -200 /CapHeight 700 /StemV 80 >>')
  objects.push(`<< /Length ${Buffer.byteLength(cmap)} >>\nstream\n${cmap}\nendstream`)

  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf))
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
  }
  const xrefOffset = Buffer.byteLength(pdf)
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`
  return Buffer.from(pdf)
}
