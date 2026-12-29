import { answerKey, itemKey, simplePrice } from './businessFacts.js'
import { sourceBlocks } from './knowledgeSearch.js'

const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
function minutes(value) {
  const [hour, minute = 0] = value.split(':').map(Number)
  return hour * 60 + minute
}

// Opening hours and bookable hours may legitimately differ. Warn only about
// explicit closed days and slots outside a stated window on the same day.
function checkHours(text, hours, origin, warnings) {
  const range = /\b(open daily|open every day|(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday) (?:to|through) (?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)),? (?:from )?(\d{1,2}(?::\d\d)?)\s*(am|pm)\s*(?:to|[-–])\s*(\d{1,2}(?::\d\d)?)\s*(am|pm)/i.exec(text)
  const clock = (time, period) => (minutes(time) % 720) + (/pm/i.test(period) ? 720 : 0)
  const days = range?.[1].toLowerCase().split(/ to | through /).map(name => weekdays.findIndex(day => day.toLowerCase() === name))
  for (const row of hours.filter(day => day.enabled)) {
    const day = weekdays[row.dayOfWeek]
    const closed = new RegExp('\\bclosed (?:on )?' + day + 's?\\b', 'i').test(text)
    const covered = range && (days.length === 1 || (row.dayOfWeek - days[0] + 7) % 7 <= (days[1] - days[0] + 7) % 7)
    if (closed || (covered && (minutes(row.startTime) < clock(range[2], range[3]) || minutes(row.endTime) > clock(range[4], range[5])))) {
      warnings.add(origin + ' and the appointment schedule may disagree on ' + day + '. Check working hours in Embed widget.')
      break
    }
  }
}

export function shopWarnings(shop, { faqs, sources }, items) {
  const warnings = new Set()
  const prices = new Map()
  const answers = new Map()
  function recordPrice(name, paise, origin) {
    const previous = prices.get(name)
    if (previous && previous.paise !== paise) {
      warnings.add('Different prices for ' + name + ' in ' + previous.origin + ' and ' + origin + '. Review before publishing changes.')
    } else if (!previous) prices.set(name, { paise, origin })
  }
  function check(text, origin, question = '') {
    if (question) {
      const key = itemKey(question).replace(/[?!.,]+$/, '')
      const answer = answerKey(text, question)
      const prior = answers.get(key)
      if (prior && prior.answer !== answer) warnings.add('Different answers to the same question in ' + prior.origin + ' and ' + origin + '.')
      else answers.set(key, { answer, origin })
    }
    const price = simplePrice(text, question)
    if (price) recordPrice(price.name, price.paise, origin)
    if (shop.availabilityEnabled) checkHours(text, shop.weeklyWorkingHours || [], origin, warnings)
  }
  for (const [i, faq] of shop.faqs.entries()) {
    if (/^(?!a |i )[a-z]\s+\w+[?.!]?$/i.test(faq.question.trim())) {
      warnings.add('FAQ ' + (i + 1) + ' looks incomplete. Write the full question and check that the answer fits.')
    }
  }
  for (const faq of faqs) {
    check(faq.answer, faq.fromReply ? 'a published reply' : 'FAQ ' + (shop.faqs.indexOf(faq) + 1), faq.question)
  }
  for (const [i, source] of sources.entries()) {
    const origin = 'published Knowledge Base source ' + (i + 1)
    let question = ''
    for (const block of sourceBlocks(source.publishedContent)) {
      if (/^Q:/i.test(block)) question = block.slice(2).trim()
      else {
        check(block.replace(/^A:\s*/i, ''), origin, question)
        question = ''
      }
    }
  }
  for (const item of items) recordPrice(itemKey(item.name), item.pricePaise, 'Catalogue')
  return [...warnings].slice(0, 12)
}
