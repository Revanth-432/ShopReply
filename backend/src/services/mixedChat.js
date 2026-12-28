// Visitors often mix English with Telugu or Hindi typed in Latin letters.
// Rewrite only the current turn. A new English question stays in English.
const telugu = /\b(?:namaskaram|dhanyavadalu|mee|mi (?:store|shop|salon|daggara|deggara)|meeru|daggara|deggara|emem|ememi|evi|enti|emiti|epp?udu|epp?du|ekk?ada|ekkadundi|entha|enta|enthasepu|deeniki|daniki|diniki|enni|unnaya|undha|undhi|unda|undi|untund[ia]|untundha|untundhi|untara|untaru|untay[ia]|unnayi|unnai|cheppandi|cheppu|chepandi|kavali|kaavali|cheyacha|cheyocha|cheyyacha|cheyyoccha|chupinchandi|rendo|rendodi|modati|modatidi|lopu|takkuva|teesukuntara|tiskuntara|istara|chesukovacha|cheskovacha|cheskovachha|terustaru|dhara|tisukuntara|chesth?ar[au]|avuthundi|avth?undi|paduth?undi|kuda|kooda|kadha|open aa|available aa|deeni|dani|ela|cheyandi)\b/
const hindi = /\b(?:namaste|namaskar|shukriya|dhanyavaad|dhanyavad|kya|kaise|kitn[aei]|kahan|kaha|kidhar|kab|dukaan|dukan|hai|hain|hoga|chahiye|aap|aapke|aapki|aapka|batao|bataye|dikhaiye|dikhao|kaun|dusra|doosra|pehla|sasta|karo|karte|lagta|daam|chalega|milega|milta|khulti|khulta)\b/

// Keep unfamiliar words (including item names and qualifiers) in the search.
const fillers = new Set((
  'mee mi meeru daggara deggara naku em emi emem ememi ye ae ee evi aa nenu enti emiti unnayi unnai undi undhi unda undha untundi untundha untundhi untara untaru untunda untayi untaya unnaya ' +
  'cheppandi chepandi cheppu chupinchandi kavali kaavali istara chestara chestaru chesthara chestharu chestundi andistaru teesukuntara tiskuntara tisukuntara ' +
  'cheyacha cheyocha cheyyacha cheyyoccha padutundi paduthundi gurinchi chesukovacha cheskovacha cheskovachha cheyandi lo ki tho inka emaina kuda kooda kadha avuthundi avtundi avthundi ' +
  'kya aap aapki aapke aapka mujhe ka ki ke hai hain ho hoti hota hoga hogi mein se ko par bhi aur kaun konsi si milta milti milega batao bataye bataiye ' +
  'dikhao dikhaiye karte karna kar sakte sakta dete lete lagta lagega chahiye wala wali karo kijiye chalega ' +
  'the your do you is are please pls tell show me for what which all offer have give of any about accept can i'
).split(' '))
const vocabulary = new Map()
for (const [word, variants] of Object.entries({
  shop: 'store dukan dukaan', when: 'epudu eppudu epdu eppdu kab', where: 'ekkada ekada ekkadundi kahan kaha kidhar',
  open: 'opening terustaru khulta khulti khula khuli', close: 'closing closed band',
  hours: 'timings timing samay', price: 'rate cost charges charge dhara daam',
  much: 'entha enta kitna kitni kitne', this: 'deeni dani deeniki daniki idi adi diniki iska iski uska ise isko',
  first: 'modati modatidi pehla', second: 'rendo rendodi dusra doosra', third: 'moododi teesra',
  cheap: 'takkuva sasta sasti', services: 'sevalu', free: 'uchitam muft', sunday: 'aadivaram ravivar',
})) {
  for (const variant of variants.split(' ')) vocabulary.set(variant, word)
}

function searchQuestion(text) {
  if (/^(namaskaram|namaste|namaskar)$/.test(text)) return 'hi'
  if (/^(dhanyavadalu|shukriya|dhanyavaad|dhanyavad)$/.test(text)) return 'thanks'
  const budget = text.match(/(?:₹\s*)?(\d+(?:\.\d+)?)\s*(?:(?:rs|rupees|rupayalu|rupaye)\s*)?(lopu|kanna takkuva|se kam|ke andar|varaku|tak)\b/)
  const tokens = text.replace(budget?.[0] || '', '').split(' ').filter(word => word && !fillers.has(word))
    .map(word => vocabulary.get(word) || word)
  const terms = tokens.join(' ').replace(/^(first|second|third|last) (?:di|this)\b/, '$1')
  if (budget) return (terms + (/^(varaku|tak)$/.test(budget[2]) ? ' up to ' : ' under ') + budget[1]).trim()
  if (/^(?:this )?(?:much (?:time|sepu|der)|time much|enthasepu)$/.test(terms)) return 'How long does it take?'
  if (/^(?:this )?(?:price|much|price much|much price)$/.test(terms)) return 'How much does it cost?'
  if (/^(?:this )?(?:appointment )?book$/.test(terms)) return 'Can I book it?'
  if (/^(?:this )?(?:cheap|cheap price|cheap one)$/.test(terms)) return 'Anything cheaper?'
  if (/^(?:first|second|third|last) (?:price|much|price much)$/.test(terms)) return 'How much is the ' + tokens[0] + ' one?'
  if (/^(?:first|second|third|last)(?: one| details)?$/.test(terms)) return tokens[0] + ' one'
  if (/^(?:this )?details$/.test(terms)) return 'Tell me more'
  if (terms === 'this available') return 'Is it available?'
  const day = tokens.find(token => /^(mon|tues|wednes|thurs|fri|satur|sun)day$/.test(token))
  if (day && tokens.every(token => [day, 'shop', 'open', 'close', 'on'].includes(token))) {
    return (tokens.includes('close') ? 'Are you closed on ' : 'Are you open on ') + day + '?'
  }
  if (tokens.some(token => ['open', 'close', 'hours', 'time'].includes(token)) &&
      tokens.every(token => ['shop', 'salon', 'open', 'close', 'hours', 'time', 'when', 'much', 'baje', 'enni', 'gantalaki', 'gantala', 'and'].includes(token))) {
    return 'What are your opening hours?'
  }
  if (/^(?:shop |salon )?(?:where|address|location)(?: shop| where| address| location)?$/.test(terms)) return 'Where are you located?'
  if (/^(?:parking|parking where|where parking|parking available|parking facility)$/.test(terms)) return 'Where is the parking?'
  if (/^(?:parking free|free parking)$/.test(terms)) return 'Is parking free?'
  if (/^(?:this )?free$/.test(terms)) return 'Is it free?'
  if (/^(?:home )?delivery(?: available)?$/.test(terms)) return 'Do you offer home delivery?'
  if (/^(?:payments?|payment (?:methods|options|modes)|(?:ela|kaise) pay|pay (?:ela|kaise))$/.test(terms)) return 'What payment methods do you accept?'
  if (/^(?:upi|cash|cards?)(?: payment| available)?$/.test(terms)) return 'Do you accept ' + tokens[0] + '?'
  if (/^(?:student )?discounts?$/.test(terms)) return terms.startsWith('student') ? 'Do you offer a student discount?' : 'Do you offer discounts?'
  if (/^(?:shop )?(?:services?|products?|catalogue|catalog|menu)(?: list)?$/.test(terms)) return terms.replace(/^shop /, '')
  const item = terms.replace(/ (?:price much|much price|price|much)$/, '')
  if (item && item !== terms) return 'How much is ' + item + '?'
  if (terms && /\b(?:unda|undha|istara|milta|milega|chesthara|chestara)\b/.test(text)) return 'Do you offer ' + terms + '?'
  return terms || text
}

export function mixedQuestion(question) {
  const text = question.normalize('NFKC').toLowerCase().replace(/[?!,;:…]/g, ' ').replace(/\.(?!\d)/g, ' ').replace(/\s+/g, ' ').trim()
  const language = telugu.test(text) ? 'te-Latn' : hindi.test(text) ? 'hi-Latn' : null
  if (!language || /\b(?:nahi|nahin|mat|ledu|vaddu|kaadu|kadu|not|never|except|without)\b/.test(text)) return { question }
  return { question: searchQuestion(text), language }
}

// Only rephrase complete, recognized answers. Preserve exceptions, unusual
// schedules and custom policies verbatim when no safe template fits.
const messages = new Map([
  ['Hi! How can I help you today?', ['Namaskaram! Meeku ela help cheyali?', 'Namaste! Aapko kya jaanna hai?']],
  ['You’re welcome!', ['Parledandi! Inkemaina kavala?', 'Koi baat nahi! Aur kuch poochna hai?']],
  ['Our services', ['Maa services', 'Hamari services']],
  ['Our products', ['Maa products', 'Hamare products']],
  ['Our catalogue', ['Maa catalogue', 'Hamara catalogue']],
  ['Here’s what I found', ['Ivi dorikayi', 'Ye options mile']],
  ['Within your budget', ['Mee budget lo', 'Aapke budget mein']],
  ['None of those items fit that budget.', ['Aa list lo mee budget ki saripoye items levu.', 'Us list mein aapke budget ka koi item nahi hai.']],
  ['Which item do you mean? Tell me its name or pick a number from the list.', ['Ye item gurinchi adugutunnaru? Peru leda list lo number cheppandi.', 'Kaunsa item? Naam ya list ka number batayein.']],
  ['Which product or service do you mean? You can ask to see the catalogue.', ['Ye product leda service gurinchi adugutunnaru? Catalogue kuda chudachu.', 'Kaunsa product ya service? Aap catalogue bhi dekh sakte hain.']],
])
const day = '(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)'
const time = '(\\d{1,2}(?::\\d\\d)?\\s*(?:am|pm)?)'
const schedule = new RegExp("^(?:(?:we(?:’re|'re| are)|the shop is) )?(?:open )?(?:from )?" + day + ' (?:to|through|-) ' + day + ',? (?:from )?' + time + '\\s*(?:to|–|-)\\s*' + time + '\\.?$', 'i')
const closed = new RegExp("^(?:(?:we(?:’re|'re| are)|the shop is) )?closed on " + day + 's?\\.?$', 'i')

function rephrase(answer, te) {
  if (messages.has(answer)) return messages.get(answer)[te ? 0 : 1]
  let m = schedule.exec(answer)
  if (m) return te ? 'Maa store ' + m[1] + ' nunchi ' + m[2] + ' varaku, ' + m[3] + ' nunchi ' + m[4] + ' varaku open untundi.'
    : 'Hamari dukaan ' + m[1] + ' se ' + m[2] + ' tak, ' + m[3] + ' se ' + m[4] + ' tak khuli rehti hai.'
  m = /^(?:(?:we(?:’re|'re| are)|the shop is) )?open (?:daily|every day) (?:from )?(\d{1,2}(?::\d\d)?\s*(?:am|pm)?)\s*(?:to|–|-)\s*(\d{1,2}(?::\d\d)?\s*(?:am|pm)?)\.?$/i.exec(answer)
  if (m) return te ? 'Maa store roju ' + m[1] + ' nunchi ' + m[2] + ' varaku open untundi.'
    : 'Hamari dukaan roz ' + m[1] + ' se ' + m[2] + ' tak khuli rehti hai.'
  m = /^Yes, we deliver across the city\. Delivery is free on orders over (₹[\d,.]+)\.$/i.exec(answer)
  if (m) return te ? 'Avunu, city motham delivery chestam. ' + m[1] + ' kante ekkuva orders ki delivery free.'
    : 'Haan, poore shehar mein delivery karte hain. ' + m[1] + ' se zyada ke orders par delivery free hai.'
  m = closed.exec(answer)
  if (m) return te ? m[1] + ' maa store closed untundi.' : m[1] + ' ko dukaan band rehti hai.'
  m = /^(.+) costs (₹[\d,.]+)\.$/.exec(answer)
  if (m) return te ? m[1] + ' price ' + m[2] + '.' : m[1] + ' ka price ' + m[2] + ' hai.'
  m = /^(?:You can find us at|Our address is|We are located at|We’re located at) (.+?)\.?$/i.exec(answer)
  if (m) return (te ? 'Maa address ' : 'Hamara address ') + m[1] + '.'
  m = /^We accept (.+?)\.?$/i.exec(answer)
  if (m && m[1].split(/,\s*(?:and )?| and /i).every(method => /^(?:upi|cash|(?:debit |credit )?cards?|bank transfer)$/i.test(method))) {
    return te ? 'Memu ' + m[1] + ' accept chestam.' : 'Hum ' + m[1] + ' accept karte hain.'
  }
  m = /^(Free )?(customer )?parking is available behind the (?:shop|store)\.?$/i.exec(answer)
  if (m) return (te ? 'Shop venakala ' : 'Dukaan ke peeche ') + (m[1] ? 'free ' : '') + (m[2] ? 'customer ' : '') + (te ? 'parking undi.' : 'parking hai.')
  m = /^Students receive a (\d+%) discount with a valid (?:student )?ID(?: card)?\.$/i.exec(answer)
  if (m) return te ? 'Valid student ID chupisthe ' + m[1] + ' discount untundi.' : 'Valid student ID dikhane par ' + m[1] + ' discount milta hai.'
  return answer
}

export function mixedReply(result, language) {
  if (!language || !result.answer) return result
  const te = language === 'te-Latn'
  if (result.catalogue) {
    const title = rephrase(result.catalogue.title, te)
    return { ...result, catalogue: { ...result.catalogue, title }, answer: title + result.answer.slice(result.catalogue.title.length) }
  }
  if (result.requestedService) {
    const step = te ? ' kosam “Request an appointment” meeda click cheyandi. Shop confirm cheyali.'
      : ' ke liye “Request an appointment” par click karein. Dukaan se confirmation abhi baaki hai.'
    return { ...result, answer: result.requestedService + step }
  }
  return { ...result, answer: rephrase(result.answer, te) }
}
