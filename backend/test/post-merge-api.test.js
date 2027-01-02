import { loginOwner } from './ownerFixture.js'
import { saveTestFaq } from './faqFixture.js'
import { testDatabaseUri } from './database.js'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import mongoose from 'mongoose'
import request from 'supertest'
import app, { connectDatabase } from '../src/server.js'
import { makePdf } from './pdfFixture.js'

const dbName = 'sr_audit_' + randomUUID().replaceAll('-', '')
before(() => connectDatabase(testDatabaseUri(), { dbName }))
after(async () => {
  if (mongoose.connection.name === dbName) await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
})

async function owner() {
  const client = request.agent(app)
  const headers = { 'X-CSRF-Token': (await client.get('/api/auth/csrf')).body.csrfToken }
  const login = { email: randomUUID() + '@example.test', password: randomUUID() }
  await loginOwner(client, headers, login)
  await client.get('/api/shop').expect(200)
  await saveTestFaq(client, headers['X-CSRF-Token'])
  const widget = async (settings = {}, status = 200) => (await client.put('/api/widget').set(headers)
    .send({ enabled: true, faqIndexes: [0], ...settings }).expect(status)).body.widget
  const base = '/api/public/widgets/' + (await widget()).publicWidgetId
  const ask = async question => (await request(app).post(base + '/chat').send({ question }).expect(200)).body
  return { client, headers, login, widget, base, ask }
}

test('five fictional items across publication, price boundaries, visibility changes and owner sessions', async () => {
  const { client, headers, login, ask } = await owner()
  const other = await owner()
  const names = async query => (await ask(query)).catalogue.items.map(item => item.name)
  const entries = [['Haircut','299'], ['Beard Trim','150'], ['Hair Spa','500'], ['Hair Colour','999'], ['Shampoo','249']]
  const ids = []
  for (const [name, price] of entries) {
    const data = { name, price, description: 'Test item', type: name === 'Shampoo' ? 'product' : 'service' }
    const { body: { item } } = await client.post('/api/catalogue').set(headers).send(data).expect(201)
    assert.equal(item.published, false)
    ids.push(item.id)
    await client.patch('/api/catalogue/' + item.id + '/publication').set(headers).send({ published:true, customerVisible:true }).expect(200)
  }
  const below = ['Beard Trim','Haircut']
  for (const query of ['500 se kam services', '500 ke andar services', '500 లోపు సేవలు', '500 से कम सेवाएं']) {
    assert.deepEqual(await names(query), below)
  }
  assert.deepEqual(await names('500 tak services'), [...below, 'Hair Spa'])
  assert.deepEqual(await names('500 se kam haircut'), ['Haircut'])
  assert.deepEqual(await names('300 tak kya milega'), ['Beard Trim','Shampoo','Haircut'])
  for (const query of ['Mee daggara em services unnayi?', 'Aap kya services offer karte ho?', 'What services do you offer?']) {
    assert.deepEqual(await names(query), [...below,'Hair Spa','Hair Colour'])
  }
  assert.equal((await other.ask('500 tak services')).catalogue, undefined)
  const path = '/api/catalogue/' + ids[0]
  await client.patch(path).set(headers).send({ name:'Haircut', type:'service', price:'301', description:'Updated' }).expect(200)
  assert.deepEqual(await names('300 tak kya milega'), ['Beard Trim','Shampoo'])
  await client.patch(path + '/publication').set(headers).send({ published:false }).expect(200)
  assert.deepEqual(await names('500 se kam services'), ['Beard Trim'])
  await client.post('/api/catalogue').set(headers).send({
    name:'Kids Haircut', price:'150', description:'Child service', type:'service', customerVisible:true,
  }).expect(201)
  assert.equal((await ask('500 se kam haircut')).catalogue, undefined)
  assert.equal((await ask('Haircut price?')).catalogue, undefined)
  assert.deepEqual(await names('Kids haircut price?'), ['Kids Haircut'])
  await client.post('/api/auth/logout').set(headers).expect(200)
  await client.get('/api/catalogue').expect(401)
  const csrf = (await client.get('/api/auth/csrf')).body.csrfToken
  await client.post('/api/auth/login').set('X-CSRF-Token', csrf).send(login).expect(200)
  assert.equal((await client.get('/api/catalogue').expect(200)).body.items.length, 6)
})

test('owner-only warnings use a published PDF snapshot and never a draft, separate shop or client ID', async () => {
  const { client, headers, widget } = await owner()
  const other = await owner()
  await client.put('/api/shop').set(headers).send({ shopName:'Test', faqs:[{question:'h take?', answer:'Haircut ₹299'}] }).expect(200)
  await widget({ faqIndexes:[0] })
  const path = '/api/shop/warnings'
  const upload = await client.post('/api/knowledge-sources/upload-pdf').set(headers)
    .set('Content-Type','application/pdf').set('X-File-Name','menu.pdf').send(makePdf('A haircut costs ₹399.')).expect(201)
  const publication = '/api/knowledge-sources/' + upload.body.source.id + '/publication'
  const warnings = async () => (await client.get(path).expect(200)).body.warnings.join(' ')
  assert.match(await warnings(), /incomplete/)
  assert.doesNotMatch(await warnings(), /Different prices/)
  await client.patch(publication).set(headers).send({ published:true }).expect(200)
  assert.match(await warnings(), /Different prices/)
  await request(app).get(path).expect(401)
  const id = (await client.get('/api/shop')).body.shop.id
  assert.deepEqual((await other.client.get(path + '?shopId=' + id).expect(200)).body.warnings, [])
  await client.patch(publication).set(headers).send({ published:false }).expect(200)
  assert.doesNotMatch(await warnings(), /Different prices/)
})

test('Kolkata Monday to Saturday grid, blocked Sunday, stale times and competing decisions', async () => {
  const { client, headers, widget, base } = await owner()
  const weeklyWorkingHours = Array.from({ length:7 }, (_,dayOfWeek) => ({
    dayOfWeek, enabled:dayOfWeek !== 0, startTime:'10:00', endTime:'22:00',
  }))
  const settings = { appointmentRequestsEnabled:true, availabilityEnabled:true, availabilityStaffName:'Test', availabilityServiceName:'Trial lesson', weeklyWorkingHours }
  await widget({ ...settings, timezone:'invalid' }, 400)
  await widget({ ...settings, timezone:'Asia/Kolkata' })
  const sunday = new Date()
  sunday.setUTCDate(sunday.getUTCDate() + 14 - sunday.getUTCDay())
  const date = offset => new Date(sunday.getTime() + offset * 86400000).toISOString().slice(0,10)
  const slots = async day => (await request(app).get(base + '/availability?date=' + date(day)).expect(200)).body.slots
  assert.deepEqual(await slots(0), [])
  assert.deepEqual(await slots(-15), [])
  for (let day = 1; day <= 6; day++) {
    const grid = await slots(day)
    assert.equal(grid.length, 24)
    assert.equal(grid[0].slotStart, date(day) + 'T04:30:00.000Z')
    assert.equal(grid.at(-1).time, '21:30')
    for (let i=1; i<grid.length; i++) assert.equal(Date.parse(grid[i].slotStart)-Date.parse(grid[i-1].slotStart), 1800000)
  }
  const start = (await slots(1))[0].slotStart
  const submit = slotStart => request(app).post(base + '/appointment-requests').set('Idempotency-Key', randomUUID())
    .send({ name:'Test', phone:'5550100123', service:'Trial lesson', consent:true, slotStart, date:date(1), time:'10:00' })
  await submit(date(1) + 'T04:45:00.000Z').expect(400)
  await submit(date(-15) + 'T04:30:00.000Z').expect(400)
  await submit(start).expect(201)
  await submit(start).expect(201)
  const list = async () => (await client.get('/api/appointment-requests').expect(200)).body.requests
  const decide = (id,status) => client.patch('/api/appointment-requests/'+id+'/status').set(headers).send({ status })
  const pending = await list()
  assert.deepEqual(pending.map(row=>row.status), ['Pending','Pending'])
  const results = await Promise.all(pending.map(row=>decide(row.id,'Confirmed')))
  assert.deepEqual(results.map(r=>r.status).sort(), [200,409])
  assert.equal((await slots(1)).length, 23)
  await submit(start).expect(409)
  await decide((await list()).find(r=>r.status==='Pending').id,'Declined').expect(200)
  assert.deepEqual((await list()).map(r=>r.status).sort(), ['Confirmed','Declined'])
})
