import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, test } from 'node:test'
import dotenv from 'dotenv'
import mongoose from 'mongoose'
import request from 'supertest'
import { resolve } from 'node:path'
import Shop from '../src/models/Shop.js'

dotenv.config({ path: resolve(import.meta.dirname, '../.env') })
process.env.SEMANTIC_MODEL_API_KEY = ''

const databaseName = `sr_public_widget_${Date.now()}`
const password = `Test-${randomBytes(18).toString('base64url')}`
let app
let ownerA
let ownerB
let ownerACsrf
let ownerBCsrf
let widgetA
let widgetB

async function csrf(agent) {
  const response = await agent.get('/api/auth/csrf').expect(200)
  return response.body.csrfToken
}

async function createOwner(email) {
  const agent = request.agent(app)
  const token = await csrf(agent)
  await agent.post('/api/auth/register').set('X-CSRF-Token', token).send({ email, password }).expect(201)
  return { agent, token }
}

before(async () => {
  const uri = process.env.MONGODB_URI?.trim()
  assert.ok(uri, 'MONGODB_URI must be configured for this isolated public widget test')
  const backend = await import('../src/server.js')
  app = backend.default
  await backend.connectDatabase(uri, { dbName: databaseName, serverSelectionTimeoutMS: 15000 })
  ownerA = await createOwner(`widget-a-${Date.now()}@test.invalid`)
  ownerB = await createOwner(`widget-b-${Date.now()}@test.invalid`)

  for (const [owner, businessName, price] of [[ownerA, 'Demo Hair Studio', '₹299'], [ownerB, 'Demo Tutoring Studio', '₹499']]) {
    await owner.agent.get('/api/shop').expect(200)
    await owner.agent.put('/api/shop').set('X-CSRF-Token', owner.token).send({
      shopName: `${businessName} ${price}`,
      faqs: [
        { question: 'How much does a haircut cost?', answer: `A haircut costs ${price}.` },
        { question: 'Do you offer keratin treatment?', answer: 'Yes, ask us privately for treatment details.' },
        { question: '', answer: '' },
      ],
    }).expect(200)
    await owner.agent.post('/api/knowledge-sources').set('X-CSRF-Token', owner.token).send({
      title: 'Private service notes',
      content: 'What is the private supplier package price? It costs ₹9,999.',
    }).expect(201)
  }
  ownerACsrf = await csrf(ownerA.agent)
  ownerBCsrf = await csrf(ownerB.agent)
  const [settingsA, settingsB] = await Promise.all([
    ownerA.agent.get('/api/widget').expect(200),
    ownerB.agent.get('/api/widget').expect(200),
  ])
  widgetA = settingsA.body.widget.publicWidgetId
  widgetB = settingsB.body.widget.publicWidgetId
})

after(async () => {
  await mongoose.disconnect()
})

test('two anonymous widgets expose only explicitly published FAQs and remain isolated', async () => {
  assert.match(widgetA, /^[a-f0-9]{32}$/)
  assert.match(widgetB, /^[a-f0-9]{32}$/)
  assert.notEqual(widgetA, widgetB)
  assert.equal((await ownerA.agent.get('/api/widget')).body.widget.enabled, false)
  await request(app).get(`/api/public/widgets/${widgetA}`).expect(404)
  await ownerA.agent.put('/api/widget').set('X-CSRF-Token', ownerACsrf).send({ enabled: true, faqIndexes: [0] }).expect(200)
  await ownerB.agent.put('/api/widget').set('X-CSRF-Token', ownerBCsrf).send({ enabled: true, faqIndexes: [0] }).expect(200)

  const [infoA, infoB] = await Promise.all([
    request(app).get(`/api/public/widgets/${widgetA}`).expect(200),
    request(app).get(`/api/public/widgets/${widgetB}`).expect(200),
  ])
  assert.deepEqual(Object.keys(infoA.body).sort(), ['appointmentRequestsEnabled', 'availabilityEnabled', 'callbackRequestsEnabled', 'shopName', 'timezone'])
  assert.deepEqual(Object.keys(infoB.body).sort(), ['appointmentRequestsEnabled', 'availabilityEnabled', 'callbackRequestsEnabled', 'shopName', 'timezone'])
  assert.equal(infoA.headers['set-cookie'], undefined)
  assert.equal(infoB.headers['set-cookie'], undefined)

  const [answerA, answerB] = await Promise.all([
    request(app).post(`/api/public/widgets/${widgetA}/chat`).send({ question: 'How much does a haircut cost?' }).expect(200),
    request(app).post(`/api/public/widgets/${widgetB}/chat`).send({ question: 'How much does a haircut cost?' }).expect(200),
  ])
  assert.equal(answerA.body.answer, 'A haircut costs ₹299.')
  assert.equal(answerB.body.answer, 'A haircut costs ₹499.')
  assert.deepEqual(Object.keys(answerA.body).sort(), ['answer', 'shopName'])
  assert.equal(answerA.headers['set-cookie'], undefined)
  assert.equal(answerB.headers['set-cookie'], undefined)

  const unpublishedFaq = await request(app).post(`/api/public/widgets/${widgetA}/chat`).send({ question: 'Do you offer keratin treatment?' }).expect(200)
  const privateSource = await request(app).post(`/api/public/widgets/${widgetA}/chat`).send({ question: 'What is the private supplier package price?' }).expect(200)
  assert.equal(unpublishedFaq.body.answer, 'I don’t have that information yet.')
  assert.equal(privateSource.body.answer, 'I don’t have that information yet.')

  await ownerA.agent.put('/api/widget').set('X-CSRF-Token', ownerACsrf).send({ enabled: true, faqIndexes: [0], callbackRequestsEnabled: true, appointmentRequestsEnabled: true, timezone: 'Asia/Kolkata' }).expect(200)
  const callbackWidget = await request(app).get(`/api/public/widgets/${widgetA}`).expect(200)
  assert.equal(callbackWidget.body.callbackRequestsEnabled, true)
  const fallbackWithCallback = await request(app).post(`/api/public/widgets/${widgetA}/chat`).send({ question: 'Do you offer dog grooming?' }).expect(200)
  assert.equal(fallbackWithCallback.body.answer, 'I don’t have that information yet.')
  const callbackUrl = `/api/public/widgets/${widgetA}/callback-requests`
  const requestKey = randomBytes(16).toString('hex')
  await request(app).post(callbackUrl).set('Idempotency-Key', requestKey).send({ name: 'Fictional Visitor A', phone: '+1 202 555 0144', consent: false }).expect(400)
  await request(app).post(callbackUrl).set('Idempotency-Key', randomBytes(16).toString('hex')).send({ name: 'Fictional Visitor A', phone: 'not-a-phone', consent: true }).expect(400)
  const callbackPayload = { name: 'Fictional Visitor A', phone: '+1 202 555 0144', message: 'Please call about an appointment.', consent: true }
  const savedCallback = await request(app).post(callbackUrl).set('Idempotency-Key', requestKey).send(callbackPayload).expect(201)
  assert.deepEqual(savedCallback.body, { success: true })
  await request(app).post(callbackUrl).set('Idempotency-Key', requestKey).send(callbackPayload).expect(200)
  const handoffKey = randomBytes(16).toString('hex')
  const handoffToken = randomBytes(32).toString('hex')
  const handoffPayload = { ...callbackPayload, message: 'This should stay with the lead, not the conversation.', type: 'human_handoff', question: 'Do you offer evening appointments?', conversationToken: handoffToken, consent: false }
  await request(app).post(callbackUrl).set('Idempotency-Key', handoffKey).send(handoffPayload).expect(400)
  const savedHandoff = await request(app).post(callbackUrl).set('Idempotency-Key', handoffKey).send({ ...handoffPayload, consent: true }).expect(201)
  assert.deepEqual(Object.keys(savedHandoff.body).sort(), ['conversationId', 'success'])
  assert.equal('question' in savedHandoff.body, false)
  assert.equal('phone' in savedHandoff.body, false)
  const conversationId = savedHandoff.body.conversationId
  const retriedHandoff = await request(app).post(callbackUrl).set('Idempotency-Key', handoffKey).send({ ...handoffPayload, consent: true }).expect(200)
  assert.equal(retriedHandoff.body.conversationId, conversationId)
  const [leadsA, leadsB] = await Promise.all([
    ownerA.agent.get('/api/leads').expect(200),
    ownerB.agent.get('/api/leads').expect(200),
  ])
  assert.equal(leadsA.body.leads.length, 2)
  const ordinaryLead = leadsA.body.leads.find((lead) => lead.type === 'callback')
  const handoffLead = leadsA.body.leads.find((lead) => lead.type === 'human_handoff')
  assert.equal(ordinaryLead.name, 'Fictional Visitor A')
  assert.equal(ordinaryLead.phone, '+1 202 555 0144')
  assert.equal(ordinaryLead.status, 'New')
  assert.equal(handoffLead.question, 'Do you offer evening appointments?')
  assert.equal(handoffLead.status, 'New')
  assert.equal(handoffLead.conversationId, conversationId)
  assert.equal(leadsB.body.leads.length, 0)

  const visitorConversationUrl = `/api/public/widgets/${widgetA}/conversations/${conversationId}`
  const ownerConversationUrl = `/api/conversations/${conversationId}`
  const visitorHeaders = { 'X-Conversation-Token': handoffToken }
  const wrongToken = randomBytes(32).toString('hex')
  await request(app).get(visitorConversationUrl).expect(404)
  await request(app).get(visitorConversationUrl).set('X-Conversation-Token', wrongToken).expect(404)
  await request(app).get(`/api/public/widgets/${widgetB}/conversations/${conversationId}`).set(visitorHeaders).expect(404)
  await request(app).get(`/api/public/widgets/${widgetA}/conversations/${new mongoose.Types.ObjectId()}`).set(visitorHeaders).expect(404)
  const firstVisitorView = await request(app).get(visitorConversationUrl).set(visitorHeaders).expect(200)
  assert.equal(firstVisitorView.body.messages.length, 1)
  assert.equal(firstVisitorView.body.messages[0].text, 'Do you offer evening appointments?')
  assert.equal('name' in firstVisitorView.body, false)
  assert.equal('phone' in firstVisitorView.body, false)
  assert.equal('tokenHash' in firstVisitorView.body, false)
  assert.equal(firstVisitorView.headers['set-cookie'], undefined)
  await request(app).get(ownerConversationUrl).expect(401)
  await ownerB.agent.get(ownerConversationUrl).expect(404)
  const ownerView = await ownerA.agent.get(ownerConversationUrl).expect(200)
  assert.equal(ownerView.body.conversation.messages.length, 1)
  assert.equal(ownerView.body.conversation.messages[0].sender, 'visitor')
  const ownerReplyKey = randomBytes(16).toString('hex')
  await request(app).post(`/api/conversations/${conversationId}/messages`).send({ text: 'A reply without sign-in.' }).expect(401)
  await ownerB.agent.post(`/api/conversations/${conversationId}/messages`).set('X-CSRF-Token', ownerBCsrf).set('Idempotency-Key', randomBytes(16).toString('hex')).send({ text: 'Cross-shop attempt.' }).expect(404)
  await ownerA.agent.post(`/api/conversations/${conversationId}/messages`).set('X-CSRF-Token', ownerACsrf).set('Idempotency-Key', randomBytes(16).toString('hex')).send({ text: '   ' }).expect(400)
  await ownerA.agent.post(`/api/conversations/${conversationId}/messages`).set('X-CSRF-Token', ownerACsrf).set('Idempotency-Key', randomBytes(16).toString('hex')).send({ text: 'x'.repeat(2001) }).expect(400)
  await ownerA.agent.post(`/api/conversations/${conversationId}/messages`).set('X-CSRF-Token', ownerACsrf).set('Idempotency-Key', ownerReplyKey).send({ text: 'We can help with evening appointments.' }).expect(200)
  await ownerA.agent.post(`/api/conversations/${conversationId}/messages`).set('X-CSRF-Token', ownerACsrf).set('Idempotency-Key', ownerReplyKey).send({ text: 'We can help with evening appointments.' }).expect(200)
  const visitorRefresh = await request(app).get(visitorConversationUrl).set(visitorHeaders).expect(200)
  assert.equal(visitorRefresh.body.messages.length, 2)
  assert.equal(visitorRefresh.body.messages[1].sender, 'owner')
  assert.equal(visitorRefresh.body.messages[1].text, 'We can help with evening appointments.')
  const visitorReplyKey = randomBytes(16).toString('hex')
  await request(app).post(`/api/public/widgets/${widgetA}/conversations/${conversationId}/messages`).set('X-Conversation-Token', wrongToken).set('Idempotency-Key', randomBytes(16).toString('hex')).send({ text: 'Wrong visitor.' }).expect(404)
  await request(app).post(`/api/public/widgets/${widgetB}/conversations/${conversationId}/messages`).set(visitorHeaders).set('Idempotency-Key', randomBytes(16).toString('hex')).send({ text: 'Wrong shop.' }).expect(404)
  await request(app).post(`/api/public/widgets/${widgetA}/conversations/${conversationId}/messages`).set(visitorHeaders).set('Idempotency-Key', randomBytes(16).toString('hex')).send({ text: 'x'.repeat(2001) }).expect(400)
  const visitorSent = await request(app).post(`/api/public/widgets/${widgetA}/conversations/${conversationId}/messages`).set(visitorHeaders).set('Idempotency-Key', visitorReplyKey).send({ text: 'Thank you. What days are available?' }).expect(200)
  assert.equal(visitorSent.body.messages.length, 3)
  const visitorRetry = await request(app).post(`/api/public/widgets/${widgetA}/conversations/${conversationId}/messages`).set(visitorHeaders).set('Idempotency-Key', visitorReplyKey).send({ text: 'Thank you. What days are available?' }).expect(200)
  assert.equal(visitorRetry.body.messages.length, 3)
  const ownerRefresh = await ownerA.agent.get(ownerConversationUrl).expect(200)
  assert.equal(ownerRefresh.body.conversation.messages[2].text, 'Thank you. What days are available?')
  await request(app).get('/api/leads').expect(401)
  const leadId = ordinaryLead.id
  const leadStatusUrl = `/api/leads/${leadId}/status`
  await request(app).patch(leadStatusUrl).send({ status: 'Contacted' }).expect(401)
  await ownerA.agent.patch('/api/leads/not-an-object-id/status').set('X-CSRF-Token', ownerACsrf).send({ status: 'Contacted' }).expect(400)
  await ownerA.agent.patch(leadStatusUrl).set('X-CSRF-Token', ownerACsrf).send({ status: 'Closed' }).expect(409)
  await ownerB.agent.patch(leadStatusUrl).set('X-CSRF-Token', ownerBCsrf).send({ status: 'Contacted' }).expect(409)
  await ownerA.agent.patch(leadStatusUrl).set('X-CSRF-Token', ownerACsrf).send({ status: 'Contacted' }).expect(200)
  await ownerA.agent.patch(leadStatusUrl).set('X-CSRF-Token', ownerACsrf).send({ status: 'Closed' }).expect(200)
  const closedLeads = await ownerA.agent.get('/api/leads').expect(200)
  assert.equal(closedLeads.body.leads.length, 2)
  const reloadedOrdinary = closedLeads.body.leads.find((lead) => lead.id === leadId)
  assert.equal(reloadedOrdinary.status, 'Closed')
  assert.ok(reloadedOrdinary.statusUpdatedAt)
  await ownerA.agent.patch(leadStatusUrl).set('X-CSRF-Token', ownerACsrf).send({ status: 'Contacted' }).expect(409)
  await request(app).post(`/api/public/widgets/${widgetB}/callback-requests`).set('Idempotency-Key', randomBytes(16).toString('hex')).send(callbackPayload).expect(404)

  const appointmentUrl = `/api/public/widgets/${widgetA}/appointment-requests`
  const appointmentKey = randomBytes(16).toString('hex')
  const futureDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + 48 * 60 * 60 * 1000))
  const appointmentPayload = { service: 'Fictional haircut', date: futureDate, time: '23:59', name: 'Fictional Visitor B', phone: '+1 202 555 0155', consent: false }
  await request(app).post(appointmentUrl).set('Idempotency-Key', appointmentKey).send(appointmentPayload).expect(400)
  await request(app).post(appointmentUrl).set('Idempotency-Key', randomBytes(16).toString('hex')).send({ ...appointmentPayload, date: '2000-01-01', consent: true }).expect(400)
  const savedAppointment = await request(app).post(appointmentUrl).set('Idempotency-Key', appointmentKey).send({ ...appointmentPayload, consent: true }).expect(201)
  assert.deepEqual(savedAppointment.body, { success: true })
  await request(app).post(appointmentUrl).set('Idempotency-Key', appointmentKey).send({ ...appointmentPayload, consent: true }).expect(200)
  const declinedKey = randomBytes(16).toString('hex')
  await request(app).post(appointmentUrl).set('Idempotency-Key', declinedKey).send({ ...appointmentPayload, service: 'Fictional color service', consent: true }).expect(201)
  const pastKey = randomBytes(16).toString('hex')
  await request(app).post(appointmentUrl).set('Idempotency-Key', pastKey).send({ ...appointmentPayload, service: 'Fictional past-time request', consent: true }).expect(201)
  const raceKey = randomBytes(16).toString('hex')
  await request(app).post(appointmentUrl).set('Idempotency-Key', raceKey).send({ ...appointmentPayload, service: 'Fictional concurrent-decision request', consent: true }).expect(201)
  const [appointmentsA, appointmentsB] = await Promise.all([
    ownerA.agent.get('/api/appointment-requests').expect(200),
    ownerB.agent.get('/api/appointment-requests').expect(200),
  ])
  assert.equal(appointmentsA.body.requests.length, 4)
  const haircutAppointment = appointmentsA.body.requests.find((item) => item.service === 'Fictional haircut')
  const colorAppointment = appointmentsA.body.requests.find((item) => item.service === 'Fictional color service')
  const pastAppointment = appointmentsA.body.requests.find((item) => item.service === 'Fictional past-time request')
  const raceAppointment = appointmentsA.body.requests.find((item) => item.service === 'Fictional concurrent-decision request')
  assert.equal(haircutAppointment.timezone, 'Asia/Kolkata')
  assert.equal(haircutAppointment.status, 'Pending')
  assert.equal(colorAppointment.status, 'Pending')
  assert.equal(pastAppointment.status, 'Pending')
  assert.equal(raceAppointment.status, 'Pending')
  assert.equal(appointmentsB.body.requests.length, 0)
  await request(app).get('/api/appointment-requests').expect(401)
  const statusUrl = (item) => `/api/appointment-requests/${item.id}/status`
  await request(app).patch(statusUrl(haircutAppointment)).send({ status: 'Confirmed' }).expect(401)
  await ownerA.agent.patch('/api/appointment-requests/not-an-object-id/status').set('X-CSRF-Token', ownerACsrf).send({ status: 'Confirmed' }).expect(400)
  await ownerA.agent.patch(statusUrl(haircutAppointment)).set('X-CSRF-Token', ownerACsrf).send({ status: 'Pending' }).expect(400)
  await ownerB.agent.patch(statusUrl(haircutAppointment)).set('X-CSRF-Token', ownerBCsrf).send({ status: 'Confirmed' }).expect(409)
  await Shop.updateOne({ publicWidgetId: widgetA, 'appointmentRequests._id': pastAppointment.id }, { $set: { 'appointmentRequests.$.preferredAt': new Date(Date.now() - 60_000) } })
  await ownerA.agent.patch(statusUrl(pastAppointment)).set('X-CSRF-Token', ownerACsrf).send({ status: 'Confirmed' }).expect(409)
  await ownerA.agent.patch(statusUrl(pastAppointment)).set('X-CSRF-Token', ownerACsrf).send({ status: 'Declined' }).expect(200)
  await ownerA.agent.patch(statusUrl(haircutAppointment)).set('X-CSRF-Token', ownerACsrf).send({ status: 'Confirmed' }).expect(200)
  await ownerA.agent.patch(statusUrl(colorAppointment)).set('X-CSRF-Token', ownerACsrf).send({ status: 'Declined' }).expect(200)
  await ownerA.agent.patch(statusUrl(haircutAppointment)).set('X-CSRF-Token', ownerACsrf).send({ status: 'Declined' }).expect(409)
  await ownerA.agent.patch(statusUrl(colorAppointment)).set('X-CSRF-Token', ownerACsrf).send({ status: 'Declined' }).expect(409)
  const raceResults = await Promise.all([
    ownerA.agent.patch(statusUrl(raceAppointment)).set('X-CSRF-Token', ownerACsrf).send({ status: 'Confirmed' }),
    ownerA.agent.patch(statusUrl(raceAppointment)).set('X-CSRF-Token', ownerACsrf).send({ status: 'Declined' }),
  ])
  assert.deepEqual(raceResults.map((result) => result.status).sort(), [200, 409])
  const finalAppointments = await ownerA.agent.get('/api/appointment-requests').expect(200)
  assert.equal(finalAppointments.body.requests.find((item) => item.id === haircutAppointment.id).status, 'Confirmed')
  assert.equal(finalAppointments.body.requests.find((item) => item.id === colorAppointment.id).status, 'Declined')
  assert.equal(finalAppointments.body.requests.find((item) => item.id === pastAppointment.id).status, 'Declined')
  assert.ok(['Confirmed', 'Declined'].includes(finalAppointments.body.requests.find((item) => item.id === raceAppointment.id).status))
  assert.ok(finalAppointments.body.requests.find((item) => item.id === haircutAppointment.id).statusUpdatedAt)
  await ownerB.agent.put('/api/widget').set('X-CSRF-Token', ownerBCsrf).send({ enabled: true, faqIndexes: [0], appointmentRequestsEnabled: true }).expect(400)
  await request(app).post(`/api/public/widgets/${widgetB}/appointment-requests`).set('Idempotency-Key', randomBytes(16).toString('hex')).send({ ...appointmentPayload, consent: true }).expect(404)

  const workingDay = new Date(`${futureDate}T12:00:00.000Z`).getUTCDay()
  const schedule = (startTime, endTime) => Array.from({ length: 7 }, (_, dayOfWeek) => ({ dayOfWeek, enabled: dayOfWeek === workingDay, startTime: dayOfWeek === workingDay ? startTime : '', endTime: dayOfWeek === workingDay ? endTime : '' }))
  const openSchedule = schedule('09:00', '17:00')
  for (const [owner, token, serviceName] of [[ownerA, ownerACsrf, 'Haircut'], [ownerB, ownerBCsrf, 'Trial lesson']]) {
    await owner.agent.put('/api/widget').set('X-CSRF-Token', token).send({ enabled: true, faqIndexes: [0], appointmentRequestsEnabled: true, availabilityEnabled: true, availabilityStaffName: 'Fictional Staff', availabilityServiceName: serviceName, timezone: 'Asia/Kolkata', weeklyWorkingHours: openSchedule }).expect(200)
  }
  const availabilityUrlA = `/api/public/widgets/${widgetA}/availability?date=${futureDate}`
  const availabilityUrlB = `/api/public/widgets/${widgetB}/availability?date=${futureDate}`
  const initialAvailability = await request(app).get(availabilityUrlA).expect(200)
  const shopBAvailability = await request(app).get(availabilityUrlB).expect(200)
  assert.deepEqual(Object.keys(initialAvailability.body).sort(), ['durationMinutes', 'service', 'slots', 'timezone'])
  assert.equal(initialAvailability.body.service, 'Haircut')
  assert.equal(shopBAvailability.body.service, 'Trial lesson')
  const publicInfoA = await request(app).get(`/api/public/widgets/${widgetA}`).expect(200)
  const publicInfoB = await request(app).get(`/api/public/widgets/${widgetB}`).expect(200)
  assert.equal(publicInfoA.body.availabilityServiceName, 'Haircut')
  assert.equal(publicInfoB.body.availabilityServiceName, 'Trial lesson')
  assert.equal('availabilityServiceName' in publicInfoA.body && publicInfoA.body.availabilityServiceName === 'Trial lesson', false)
  assert.equal('availabilityServiceName' in publicInfoB.body && publicInfoB.body.availabilityServiceName === 'Haircut', false)
  assert.equal(initialAvailability.body.slots.some((slot) => 'name' in slot || 'phone' in slot), false)
  const chosenSlot = initialAvailability.body.slots.find((slot) => slot.time === '09:30')
  assert.ok(chosenSlot)
  assert.ok(shopBAvailability.body.slots.some((slot) => slot.time === '09:30'))
  await request(app).post(`/api/public/widgets/${widgetB}/appointment-requests`).set('Idempotency-Key', randomBytes(16).toString('hex')).send({ ...appointmentPayload, service: 'Haircut', slotStart: shopBAvailability.body.slots.find((slot) => slot.time === '09:30').slotStart, consent: true }).expect(400)
  await request(app).post(`/api/public/widgets/${widgetB}/appointment-requests`).set('Idempotency-Key', randomBytes(16).toString('hex')).send({ ...appointmentPayload, service: 'Trial lesson', slotStart: shopBAvailability.body.slots.find((slot) => slot.time === '09:30').slotStart, consent: true }).expect(201)
  const makeLocalSlot = (dateValue, hour, minute) => {
    const [year, month, day] = dateValue.split('-').map(Number)
    return new Date(Date.UTC(year, month - 1, day, hour - 5, minute - 30)).toISOString()
  }
  const outOfHoursStart = makeLocalSlot(futureDate, 8, 30)
  await request(app).post(appointmentUrl).set('Idempotency-Key', randomBytes(16).toString('hex')).send({ ...appointmentPayload, slotStart: outOfHoursStart, consent: true }).expect(400)
  const oldLocalDate = new Date(`${futureDate}T12:00:00.000Z`)
  oldLocalDate.setUTCDate(oldLocalDate.getUTCDate() - 7)
  await request(app).post(appointmentUrl).set('Idempotency-Key', randomBytes(16).toString('hex')).send({ ...appointmentPayload, slotStart: makeLocalSlot(oldLocalDate.toISOString().slice(0, 10), 12, 0), consent: true }).expect(400)
  const changedScheduleSlot = initialAvailability.body.slots.find((slot) => slot.time === '10:00')
  assert.ok(changedScheduleSlot)
  await request(app).post(appointmentUrl).set('Idempotency-Key', randomBytes(16).toString('hex')).send({ ...appointmentPayload, service: 'Haircut', slotStart: changedScheduleSlot.slotStart, consent: true }).expect(201)
  const scheduleTestRequest = (await ownerA.agent.get('/api/appointment-requests').expect(200)).body.requests.find((item) => item.preferredAt === changedScheduleSlot.slotStart)
  const shortenedSchedule = schedule('11:00', '17:00')
  await ownerA.agent.put('/api/widget').set('X-CSRF-Token', ownerACsrf).send({ enabled: true, faqIndexes: [0], appointmentRequestsEnabled: true, availabilityEnabled: true, availabilityStaffName: 'Fictional Staff', availabilityServiceName: 'Haircut', timezone: 'Asia/Kolkata', weeklyWorkingHours: shortenedSchedule }).expect(200)
  await ownerA.agent.patch(`/api/appointment-requests/${scheduleTestRequest.id}/status`).set('X-CSRF-Token', ownerACsrf).send({ status: 'Confirmed' }).expect(409)
  const stillPendingAfterScheduleChange = (await ownerA.agent.get('/api/appointment-requests').expect(200)).body.requests.find((item) => item.id === scheduleTestRequest.id)
  assert.equal(stillPendingAfterScheduleChange.status, 'Pending')
  assert.equal(stillPendingAfterScheduleChange.preferredAt, changedScheduleSlot.slotStart)
  const remainingAvailability = await request(app).get(availabilityUrlA).expect(200)
  const contestedSlot = remainingAvailability.body.slots.find((slot) => slot.time === '12:00')
  assert.ok(contestedSlot)
  const contestPayload = { ...appointmentPayload, service: 'Haircut', slotStart: contestedSlot.slotStart, consent: true }
  await request(app).post(appointmentUrl).set('Idempotency-Key', randomBytes(16).toString('hex')).send(contestPayload).expect(201)
  await request(app).post(appointmentUrl).set('Idempotency-Key', randomBytes(16).toString('hex')).send(contestPayload).expect(201)
  const conflictRequests = (await ownerA.agent.get('/api/appointment-requests').expect(200)).body.requests.filter((item) => item.preferredAt === contestedSlot.slotStart && item.availabilityManaged)
  assert.equal(conflictRequests.length, 2)
  const concurrentDecisions = await Promise.all(conflictRequests.map((item) => ownerA.agent.patch(`/api/appointment-requests/${item.id}/status`).set('X-CSRF-Token', ownerACsrf).send({ status: 'Confirmed' })))
  assert.deepEqual(concurrentDecisions.map((result) => result.status).sort(), [200, 409])
  const onePendingConflict = (await ownerA.agent.get('/api/appointment-requests').expect(200)).body.requests.filter((item) => item.preferredAt === contestedSlot.slotStart && item.availabilityManaged && item.status === 'Pending')
  assert.equal(onePendingConflict.length, 1)
  const updatedAvailabilityA = await request(app).get(availabilityUrlA).expect(200)
  const updatedAvailabilityB = await request(app).get(availabilityUrlB).expect(200)
  assert.equal(updatedAvailabilityA.body.slots.some((slot) => slot.time === '12:00'), false)
  assert.equal(updatedAvailabilityB.body.slots.some((slot) => slot.time === '12:00'), true)


  await ownerA.agent.put('/api/widget').set('X-CSRF-Token', ownerACsrf).send({ enabled: false, faqIndexes: [0] }).expect(200)
  await request(app).get(`/api/public/widgets/${widgetA}`).expect(404)
  await request(app).post(`/api/public/widgets/${widgetA}/chat`).send({ question: 'How much does a haircut cost?' }).expect(404)
  const stillWorking = await request(app).post(`/api/public/widgets/${widgetB}/chat`).send({ question: 'How much does a haircut cost?' }).expect(200)
  assert.equal(stillWorking.body.answer, 'A haircut costs ₹499.')
  await request(app).get(`/api/public/widgets/${'f'.repeat(32)}`).expect(404)
})

test('widget owner controls remain authenticated and validate settings', async () => {
  await request(app).get('/api/widget').expect(401)
  await request(app).put('/api/widget').send({ enabled: true, faqIndexes: [0] }).expect(401)
  await ownerB.agent.put('/api/widget').set('X-CSRF-Token', ownerBCsrf).send({ enabled: true, faqIndexes: [] }).expect(400)
  await request(app).post(`/api/public/widgets/${widgetB}/chat`).send({ question: 'x'.repeat(501) }).expect(400)
})
