import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { createOwnerAgent, runOwnerAgentWithFallback } from '../src/services/ownerAgent.js'
import { checkShopAvailability, ownerAgentRequestDisposition, readOwnerAgentConfiguration, readPublishedShopKnowledge } from '../src/server.js'

const serverNow = new Date('2026-12-13T00:00:00.000Z')
const tomorrow = '2026-12-14'
const faqKey = (faq, index = 0) => createHash('sha256').update(`${index}\0${faq.question}\0${faq.answer}`).digest('hex')

function shopFixture({ shopName, serviceName, price, startTime, endTime, faq = false }) {
  const publishedFaq = faq ? { question: 'How much does a haircut cost?', answer: `A haircut costs ${price}.` } : null
  return {
    shopName,
    timezone: 'Asia/Kolkata',
    availabilityServiceName: serviceName,
    weeklyWorkingHours: Array.from({ length: 7 }, (_, dayOfWeek) => ({
      dayOfWeek,
      enabled: dayOfWeek === 1,
      startTime: dayOfWeek === 1 ? startTime : '',
      endTime: dayOfWeek === 1 ? endTime : '',
    })),
    reservedSlots: [],
    faqs: publishedFaq ? [publishedFaq] : [],
    publishedFaqKeys: publishedFaq ? [faqKey(publishedFaq)] : [],
    knowledgeSources: [
      { title: 'Published price list', published: true, content: `Draft costs ₹999.`, publishedContent: `A haircut costs ${price}.` },
      { title: 'Private notes', published: false, content: 'Private source says ₹9,999.', publishedContent: '' },
    ],
    appointmentRequests: [],
    leads: [],
    conversations: [],
  }
}

function mockModel(decision, inspect) {
  return {
    withStructuredOutput(schema, options) {
      assert.equal(options.method, 'jsonSchema')
      return {
        async invoke(messages, config) {
          inspect?.(messages, config)
          if (decision instanceof Error) throw decision
          return schema.parse(typeof decision === 'function' ? decision(messages) : decision)
        },
      }
    },
  }
}

function decision(intent, values = {}) {
  return {
    intent,
    replyLanguage: values.replyLanguage ?? 'en',
    appointmentRequested: values.appointmentRequested ?? false,
    knowledgeQuery: values.knowledgeQuery ?? null,
    catalogue: values.catalogue ?? null,
    serviceChoice: values.serviceChoice ?? null,
    serviceName: values.serviceName ?? null,
    date: values.date ?? null,
    time: values.time ?? null,
  }
}

function agentFor(shop, result, counts = { knowledge: 0, availability: 0 }, now = serverNow, inspect, model = mockModel(result, inspect)) {
  return createOwnerAgent({
    model,
    timezone: shop.timezone,
    serviceName: shop.availabilityServiceName,
    now: () => now,
    searchKnowledge: async (query) => {
      counts.knowledge += 1
      return readPublishedShopKnowledge(shop, query)
    },
    checkAvailability: async (args) => {
      counts.availability += 1
      return checkShopAvailability(shop, args, now)
    },
  })
}

const shopA = shopFixture({ shopName: 'Fictional Studio A', serviceName: 'Haircut', price: '₹299', startTime: '09:00', endTime: '12:00' })
const shopB = shopFixture({ shopName: 'Fictional Lesson Studio B', serviceName: 'Trial lesson', price: '₹499', startTime: '13:00', endTime: '17:00' })

const multilingualShop = shopFixture({ shopName: 'Fictional Multilingual Shop', serviceName: 'Haircut', price: '₹400', startTime: '10:00', endTime: '14:00', faq: true })

test('English, Telugu script, and Roman Telugu retain the same verified price and available slot', async () => {
  const cases = [
    ['How much is a haircut? Is there a slot tomorrow at 10:30 a.m.?', 'en', null, /is available.*not booked/u],
    ['హెయిర్‌కట్ ధర ఎంత? రేపు ఉదయం 10:30కి స్లాట్ ఉందా?', 'te', 'హెయిర్‌కట్ ధర [[F0]].', /అందుబాటులో ఉంది.*బుకింగ్ జరగలేదు/u],
    ['Haircut entha? Repu 10:30 ki slot undha?', 'te-Latn', 'Haircut dhara [[F0]].', /andubatulo undi.*Booking avvaledu/u],
    ['Haircut entha? Repu 10:30 ki slot undha? Reply in English.', 'en', null, /is available.*not booked/u],
    ['How much is a haircut? Is 10:30 a.m. tomorrow free? Reply in Telugu script.', 'te', 'హెయిర్‌కట్ ధర [[F0]].', /అందుబాటులో ఉంది.*బుకింగ్ జరగలేదు/u],
  ]
  const before = JSON.stringify(multilingualShop)
  for (const [question, language, translated, status] of cases) {
    const classification = decision('both', {
      replyLanguage: language, knowledgeQuery: 'haircut price', serviceChoice: 'matched', serviceName: 'Haircut', date: tomorrow, time: '10:30',
    })
    let calls = 0
    const model = {
      withStructuredOutput(schema) {
        return { async invoke(messages) {
          calls += 1
          if (calls === 1) {
            assert.match(messages[0].content, /explicit request about the reply language or script overrides/u)
            assert.match(messages[0].content, /repu 10:30 ki/u)
            assert.equal(JSON.parse(messages[1].content).question, question)
            return schema.parse(classification)
          }
          assert.deepEqual(JSON.parse(messages[1].content), { source: 'A haircut costs [[F0]].' })
          assert.match(messages[0].content, language === 'te' ? /Telugu in Telugu script/u : /Use Telugu vocabulary and sentence structure/u)
          return schema.parse({ text: translated })
        } }
      },
    }
    const agent = agentFor(multilingualShop, classification, undefined, serverNow, undefined, model)
    const result = await runOwnerAgentWithFallback({ invoke: () => agent.invoke(question) }, async () => 'Fallback')
    assert.equal(result.replyLanguage, language)
    assert.match(result.answer, /₹400/u)
    assert.match(result.answer, /14.*2026|2026.*14/u)
    assert.match(result.answer, /10:30.*Asia\/Kolkata/u)
    assert.match(result.answer, status)
    assert.equal(result.appointmentSlot, undefined)
    assert.equal(result.handoffOffered, undefined)
    assert.equal(calls, translated ? 2 : 1)
  }
  assert.equal(JSON.stringify(multilingualShop), before)
})

test('తెలుగులో చెప్పండి overrides Roman Telugu for the verified ₹400 FAQ and an already booked slot', async () => {
  const bookedShop = structuredClone(multilingualShop)
  bookedShop.reservedSlots.push({ slotStart: '2026-12-14T05:00:00.000Z' })
  const before = JSON.stringify(bookedShop)
  const classification = decision('both', {
    replyLanguage: 'te-Latn', knowledgeQuery: 'haircut price', appointmentRequested: true,
    serviceChoice: 'matched', serviceName: 'Haircut', date: tomorrow, time: '10:30',
  })
  const model = {
    withStructuredOutput(schema) {
      return { async invoke(messages) {
        const input = JSON.parse(messages[1].content)
        if (!input.source) return schema.parse(classification)
        assert.match(messages[0].content, /Telugu in Telugu script/u)
        assert.equal(input.source, 'A haircut costs [[F0]].')
        return schema.parse({ text: 'హెయిర్‌కట్ ధర [[F0]].' })
      } }
    },
  }
  const result = await agentFor(bookedShop, classification, undefined, serverNow, undefined, model)
    .invoke('Haircut entha? Repu 10:30 ki slot undha? తెలుగులో చెప్పండి')

  assert.equal(result.replyLanguage, 'te')
  const [price, slot] = result.answer.split('\n\n')
  assert.equal(price, 'హెయిర్‌కట్ ధర ₹400.')
  assert.match(slot, /10:30.*Asia\/Kolkata/u)
  assert.match(slot, /ఇప్పటికే బుక్ అయింది.*కొత్త బుకింగ్ జరగలేదు/u)
  assert.doesNotMatch(slot, /book ayyindi|already booked/u)
  assert.equal(result.appointmentSlot, undefined)
  assert.equal(JSON.stringify(bookedShop), before)
})

test('unknown and explicit handoff replies use the selected language without a translation call', async () => {
  const unknown = await agentFor(multilingualShop, decision('knowledge', {
    replyLanguage: 'te', knowledgeQuery: 'bicycle repair',
  })).invoke('మీ దగ్గర సైకిల్ రిపేర్ చేస్తారా?')
  assert.match(unknown.answer, /సమాధానం దొరకలేదు/u)
  assert.equal(unknown.handoffOffered, true)

  const explicit = await agentFor(multilingualShop, decision('human_handoff', { replyLanguage: 'te-Latn' }))
    .invoke('Shop lo evarithonaina matladacha?')
  assert.match(explicit.answer, /sibbandiki pampavachu/u)
  assert.equal(explicit.handoffOffered, true)
})

test('a translation that replaces a protected price falls back to the original verified answer', async () => {
  const classification = decision('knowledge', { replyLanguage: 'te', knowledgeQuery: 'haircut price' })
  const model = {
    withStructuredOutput(schema) {
      return { async invoke(messages) {
        return schema.parse(JSON.parse(messages[1].content).source ? { text: 'హెయిర్‌కట్ ధర ₹900.' } : classification)
      } }
    },
  }
  const result = await agentFor(multilingualShop, classification, undefined, serverNow, undefined, model).invoke('హెయిర్‌కట్ ధర ఎంత?')
  assert.equal(result.answer, 'A haircut costs ₹400.')
})

test('an echoed English FAQ in Roman Telugu mode leaves the original verified answer intact', async () => {
  const classification = decision('knowledge', { replyLanguage: 'te-Latn', knowledgeQuery: 'haircut price' })
  const model = {
    withStructuredOutput(schema) {
      return { async invoke(messages) {
        const { source } = JSON.parse(messages[1].content)
        return schema.parse(source ? { text: source } : classification)
      } }
    },
  }
  const result = await agentFor(multilingualShop, classification, undefined, serverNow, undefined, model).invoke('Haircut entha?')
  assert.equal(result.answer, 'A haircut costs ₹400.')
})

test('agent configuration is parsed from effective environment values and identifies dotenv overrides safely', () => {
  const fileValues = { SHOPREPLY_AGENT_ENABLED: 'true', SHOPREPLY_AGENT_GEMINI_API_KEY: 'file-key' }
  const enabledConfig = readOwnerAgentConfiguration({
    SHOPREPLY_AGENT_ENABLED: ' TRUE ',
    SHOPREPLY_AGENT_GEMINI_API_KEY: 'effective-key',
    SHOPREPLY_AGENT_MODEL: 'gemini-test-model',
    SHOPREPLY_AGENT_TIMEOUT_MS: '8000',
  }, fileValues)
  assert.equal(enabledConfig.enabled, true)
  assert.equal(enabledConfig.apiKeyConfigured, true)
  assert.equal(enabledConfig.modelName, 'gemini-test-model')
  assert.equal(enabledConfig.timeoutMs, 5000)
  assert.equal(enabledConfig.enablementDiffersFromEnvFile, false)
  assert.equal(enabledConfig.keyConfigurationDiffersFromEnvFile, false)
  assert.equal(ownerAgentRequestDisposition({ agentMode: true }, enabledConfig), 'configured')
  assert.equal(ownerAgentRequestDisposition({ agentMode: 'true' }, enabledConfig), 'standard_preview')

  const overriddenConfig = readOwnerAgentConfiguration({
    SHOPREPLY_AGENT_ENABLED: 'false',
    SHOPREPLY_AGENT_GEMINI_API_KEY: '',
  }, fileValues)
  assert.equal(overriddenConfig.enabled, false)
  assert.equal(overriddenConfig.apiKeyConfigured, false)
  assert.equal(overriddenConfig.enablementDiffersFromEnvFile, true)
  assert.equal(overriddenConfig.keyConfigurationDiffersFromEnvFile, true)
  assert.equal(ownerAgentRequestDisposition({ agentMode: true }, overriddenConfig), 'disabled')
})

test('knowledge-only uses only published content and preserves published FAQ precedence', async () => {
  const faqShop = shopFixture({ shopName: 'Fictional FAQ Shop', serviceName: 'Haircut', price: '₹299', startTime: '09:00', endTime: '12:00', faq: true })
  faqShop.knowledgeSources[0].publishedContent = 'A haircut costs ₹111.'
  const before = JSON.stringify(faqShop)
  const counts = { knowledge: 0, availability: 0 }
  const result = await agentFor(faqShop, decision('knowledge', { knowledgeQuery: 'haircut price' }), counts, serverNow, (messages) => {
    const prompt = JSON.stringify(messages)
    assert.doesNotMatch(prompt, /₹299|₹999|₹9,999|Private notes|Published price list/)
  }).invoke('What is the haircut price?')
  assert.equal(result.answer, 'A haircut costs ₹299.')
  assert.doesNotMatch(result.answer, /₹111/)
  assert.equal(result.intent, 'knowledge')
  assert.deepEqual(counts, { knowledge: 1, availability: 0 })
  assert.equal(JSON.stringify(faqShop), before)

  const publishedResult = readPublishedShopKnowledge(shopA, 'haircut price')
  assert.equal(publishedResult.answer, 'A haircut costs ₹299.')
  assert.equal(publishedResult.answer.includes('₹999'), false)
  assert.equal(publishedResult.answer.includes('₹9,999'), false)
})

test('availability-only checks tomorrow in the shop timezone and never books', async () => {
  let classifierInput
  const counts = { knowledge: 0, availability: 0 }
  const result = await agentFor(shopA, decision('availability', {
    serviceChoice: 'single_service', date: tomorrow, time: '10:00',
  }), counts, serverNow, (messages, config) => {
    classifierInput = JSON.parse(messages[1].content)
    assert.ok(config.signal instanceof AbortSignal)
    assert.ok(config.timeout > 0 && config.timeout <= 4500)
  }).invoke('Is there a time tomorrow at 10?')
  assert.match(classifierInput.shopContext.serverLocalDate, /^2026-12-13$/)
  assert.equal(classifierInput.shopContext.timezone, 'Asia/Kolkata')
  assert.equal('shopId' in classifierInput.shopContext, false)
  assert.match(result.answer, /Haircut is available/)
  assert.match(result.answer, /10:00 AM/)
  assert.match(result.answer, /not booked/)
  assert.deepEqual(counts, { knowledge: 0, availability: 1 })
  assert.equal(shopA.appointmentRequests.length, 0)
  assert.equal(shopA.reservedSlots.length, 0)
})

test('availability reports a future scheduled slot and a verifiable out-of-hours time', async () => {
  const scheduledShop = structuredClone(shopA)
  scheduledShop.weeklyWorkingHours[1] = { dayOfWeek: 1, enabled: true, startTime: '10:00', endTime: '14:00' }
  const available = await agentFor(scheduledShop, decision('availability', {
    serviceChoice: 'matched', serviceName: 'Haircut', date: tomorrow, time: '10:30',
  }), undefined, serverNow).invoke('Can I book a Haircut at 10:30 a.m. on Dec 14?')
  assert.match(available.answer, /Haircut is available at Dec 14, 2026, 10:30 AM \(Asia\/Kolkata\)/)
  assert.match(available.answer, /not booked/)
  assert.equal(available.appointmentSlot, undefined)

  const outsideHours = await agentFor(scheduledShop, decision('availability', {
    serviceChoice: 'matched', serviceName: 'Haircut', date: tomorrow, time: '15:00',
  }), undefined, serverNow).invoke('Can I get a Haircut at 3 p.m. on Dec 14?')
  assert.match(outsideHours.answer, /outside the shop’s working hours/)
  assert.match(outsideHours.answer, /Dec 14, 2026, 3:00 PM \(Asia\/Kolkata\)/)
  assert.doesNotMatch(outsideHours.answer, /can’t verify/u)
  assert.equal(scheduledShop.appointmentRequests.length, 0)
  assert.equal(scheduledShop.reservedSlots.length, 0)
})

test('explicit booking intent prepares only an available, server-verified slot', async () => {
  const before = JSON.stringify(shopA)
  const bookingDecision = (time) => decision('availability', {
    appointmentRequested: true, serviceChoice: 'matched', serviceName: 'Haircut', date: tomorrow, time,
  })
  const result = await agentFor(shopA, bookingDecision('10:30')).invoke('Please book a Haircut tomorrow at 10:30 a.m.')
  assert.deepEqual(result.appointmentSlot, {
    status: 'available', serviceName: 'Haircut', slotStart: '2026-12-14T05:00:00.000Z', timezone: 'Asia/Kolkata',
  })
  const outside = await agentFor(shopA, bookingDecision('15:00')).invoke('Please book a Haircut tomorrow at 3 p.m.')
  assert.equal(outside.appointmentSlot, undefined)
  assert.equal(JSON.stringify(shopA), before)
})

test('availability distinguishes an already reserved slot from a schedule miss', async () => {
  const reservedShop = structuredClone(shopA)
  reservedShop.weeklyWorkingHours[1] = { dayOfWeek: 1, enabled: true, startTime: '10:00', endTime: '14:00' }
  reservedShop.reservedSlots.push({ slotStart: new Date('2026-12-14T05:00:00.000Z') })
  const booked = await agentFor(reservedShop, decision('availability', {
    serviceChoice: 'single_service', date: tomorrow, time: '10:30',
  }), undefined, serverNow).invoke('Is Haircut available at 10:30 on Dec 14?')
  assert.match(booked.answer, /already booked/u)
  assert.doesNotMatch(booked.answer, /outside the shop’s working hours/u)
  assert.equal(booked.handoffOffered, undefined)
  assert.equal(reservedShop.reservedSlots.length, 1)
})

test('availability that cannot be verified can offer a handoff alongside the clarification', async () => {
  const unconfigured = structuredClone(shopA)
  unconfigured.availabilityServiceName = ''
  const result = await agentFor(unconfigured, decision('availability', {
    serviceChoice: 'single_service', date: tomorrow, time: '10:30',
  })).invoke('Is there an appointment tomorrow at 10:30 a.m.?')
  assert.match(result.answer, /has not configured an availability service/u)
  assert.equal(result.handoffOffered, true)
  assert.equal(result.appointmentSlot, undefined)
})

test('mixed Telugu and English runs knowledge and availability lookups and keeps both results', async () => {
  const before = JSON.stringify(shopA)
  const counts = { knowledge: 0, availability: 0 }
  const result = await agentFor(shopA, decision('both', {
    knowledgeQuery: 'haircut price',
    serviceChoice: 'matched',
    serviceName: 'Haircut',
    date: tomorrow,
    time: '10:00',
  }), counts).invoke('రేపు 10కి Haircut available? ధర ఎంత?')
  assert.match(result.answer, /₹299/)
  assert.match(result.answer, /10:00 AM/)
  assert.deepEqual(counts, { knowledge: 1, availability: 1 })
  assert.equal(JSON.stringify(shopA), before)
})

test('no match remains explicit and the two shop lookups stay isolated', async () => {
  const beforeA = JSON.stringify(shopA)
  const beforeB = JSON.stringify(shopB)
  const resultA = await agentFor(shopA, decision('knowledge', { knowledgeQuery: 'haircut price' })).invoke('How much is a haircut?')
  const resultB = await agentFor(shopB, decision('knowledge', { knowledgeQuery: 'haircut price' })).invoke('How much is a haircut?')
  assert.match(resultA.answer, /₹299/)
  assert.doesNotMatch(resultA.answer, /₹499/)
  assert.match(resultB.answer, /₹499/)
  assert.doesNotMatch(resultB.answer, /₹299/)

  const noMatch = await agentFor(shopA, decision('knowledge', { knowledgeQuery: 'dog grooming policy' })).invoke('Do you offer dog grooming?')
  assert.match(noMatch.answer, /couldn’t find that in the shop’s published information/)
  assert.equal(JSON.stringify(shopA), beforeA)
  assert.equal(JSON.stringify(shopB), beforeB)
})

test('availability asks for clarification at ambiguous boundaries and respects current hours', async () => {
  assert.deepEqual(checkShopAvailability(shopA, {
    serviceChoice: 'single_service', serviceName: null, date: tomorrow, time: null,
  }, serverNow), { status: 'clarification', reason: 'dateTime', timezone: 'Asia/Kolkata' })
  assert.equal(checkShopAvailability(shopA, {
    serviceChoice: 'matched', serviceName: 'Other service', date: tomorrow, time: '10:00',
  }, serverNow).status, 'clarification')
  assert.equal(checkShopAvailability(shopA, {
    serviceChoice: 'single_service', serviceName: null, date: '2026-12-12', time: '10:00',
  }, serverNow).status, 'clarification')
  assert.equal(checkShopAvailability(shopA, {
    serviceChoice: 'single_service', serviceName: null, date: tomorrow, time: '08:00',
  }, serverNow).status, 'outside_hours')
  assert.equal(checkShopAvailability(shopA, {
    serviceChoice: 'single_service', serviceName: null, date: tomorrow, time: '10:00',
  }, serverNow).status, 'available')
  assert.equal(checkShopAvailability(shopB, {
    serviceChoice: 'single_service', serviceName: null, date: tomorrow, time: '10:00',
  }, serverNow).status, 'outside_hours')
  assert.equal(checkShopAvailability(shopB, {
    serviceChoice: 'single_service', serviceName: null, date: tomorrow, time: '14:00',
  }, serverNow).status, 'available')

  const nowBoundaryShop = structuredClone(shopA)
  nowBoundaryShop.weeklyWorkingHours[0] = { dayOfWeek: 0, enabled: true, startTime: '05:00', endTime: '08:00' }
  assert.equal(checkShopAvailability(nowBoundaryShop, {
    serviceChoice: 'single_service', serviceName: null, date: '2026-12-13', time: '05:30',
  }, serverNow).status, 'clarification')
  assert.equal(checkShopAvailability(nowBoundaryShop, {
    serviceChoice: 'single_service', serviceName: null, date: '2026-12-13', time: '06:00',
  }, serverNow).status, 'available')
})

test('provider failure returns the standard preview fallback without exposing the error', async () => {
  const failure = new Error('private provider failure detail')
  const agent = agentFor(shopA, failure)
  const response = await runOwnerAgentWithFallback(agent, async () => 'I don’t have that information yet.')
  assert.equal(response.answer, 'I don’t have that information yet.')
  assert.equal(response.agentStatus, 'unavailable')
  assert.match(response.agentMessage, /showing the standard preview/)
  assert.doesNotMatch(JSON.stringify(response), /private provider failure detail/)
})

test('an availability lookup exception uses the standard fallback instead of claiming hours or a booking', async () => {
  const agent = createOwnerAgent({
    model: mockModel(decision('availability', {
      serviceChoice: 'single_service', serviceName: null, date: tomorrow, time: '15:00',
    })),
    timezone: 'Asia/Kolkata',
    serviceName: 'Haircut',
    now: () => serverNow,
    searchKnowledge: async () => ({ found: false, answer: null }),
    checkAvailability: async () => { throw new Error('private availability backend detail') },
  })
  const response = await runOwnerAgentWithFallback(agent, async () => 'I don’t have that information yet.')
  assert.equal(response.answer, 'I don’t have that information yet.')
  assert.equal(response.agentStatus, 'unavailable')
  assert.match(response.agentMessage, /showing the standard preview/u)
  assert.doesNotMatch(JSON.stringify(response), /private availability backend detail|outside the shop’s working hours|already booked/u)
})
