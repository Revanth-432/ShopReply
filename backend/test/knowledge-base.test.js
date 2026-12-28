import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import dotenv from 'dotenv'
import mongoose from 'mongoose'
import request from 'supertest'
import { resolve } from 'node:path'
import { makePdf } from './pdfFixture.js'

dotenv.config({ path: resolve(import.meta.dirname, '../.env') })
process.env.SEMANTIC_MODEL_API_KEY = ''

const databaseName = `sr_kb_api_${Date.now()}`
const password = `Test-${randomBytes(18).toString('base64url')}`
let app
let connectDatabase
let ownerA
let ownerB
let ownerAEmail
let ownerBEmail
let sourceAId
let sourceBId

async function csrf(agent) {
  const response = await agent.get('/api/auth/csrf').expect(200)
  assert.equal(typeof response.body.csrfToken, 'string')
  return response.body.csrfToken
}

async function createAccount(email) {
  const agent = request.agent(app)
  const token = await csrf(agent)
  await agent.post('/api/auth/register')
    .set('X-CSRF-Token', token)
    .send({ email, password })
    .expect(201)
  return agent
}

test('real selectable-text PDF uploads through the authenticated HTTP route as a private draft', async () => {
  const pdf = await readFile(new URL('./fixtures/shopreply-sample-salon-menu.pdf', import.meta.url))
  const token = await csrf(ownerA)
  const uploaded = await ownerA.post('/api/knowledge-sources/upload-pdf')
    .set('X-CSRF-Token', token)
    .set('Content-Type', 'application/pdf')
    .set('X-File-Name', 'ShopReply-Sample-Salon-Menu.pdf')
    .send(pdf)
    .expect(201)

  assert.deepEqual(uploaded.body.extraction, { pages: 1, ocrPages: [], emptyPages: [] })
  const source = uploaded.body.source
  assert.match(source.content, /Fringe trim/u)
  assert.match(source.content, /₹149/u)
  assert.equal(source.published, false)
  assert.equal(source.publishedContent, '')
  await ownerA.delete(`/api/knowledge-sources/${source.id}`).set('X-CSRF-Token', token).expect(200)

  const blankPdf = await ownerA.post('/api/knowledge-sources/upload-pdf')
    .set('X-CSRF-Token', token)
    .set('Content-Type', 'application/pdf')
    .set('X-File-Name', 'scanned-menu.pdf')
    .send(makePdf(''))
    .expect(400)
  assert.equal(blankPdf.body.error, 'No readable text found. Try a clearer scan or paste the text manually.')
})

before(async () => {
  const uri = process.env.MONGODB_URI?.trim()
  assert.ok(uri, 'MONGODB_URI must be set to run this isolated database test')
  const backend = await import('../src/server.js')
  app = backend.default
  connectDatabase = backend.connectDatabase
  await connectDatabase(uri, { dbName: databaseName, serverSelectionTimeoutMS: 15000 })
  ownerAEmail = `kb-a-${Date.now()}@test.invalid`
  ownerBEmail = `kb-b-${Date.now()}@test.invalid`
  ownerA = await createAccount(ownerAEmail)
  ownerB = await createAccount(ownerBEmail)
})

after(async () => {
  await mongoose.disconnect()
})

test('isolated owners keep their private text sources through chat, sign-out, sign-in, and deletion', async () => {
  const tokenA = await csrf(ownerA)
  const tokenB = await csrf(ownerB)
  const sourceA = await ownerA.post('/api/knowledge-sources')
    .set('X-CSRF-Token', tokenA)
    .send({ title: 'Haircut prices', content: 'A haircut costs ₹299' })
    .expect(201)
  const sourceB = await ownerB.post('/api/knowledge-sources')
    .set('X-CSRF-Token', tokenB)
    .send({ title: 'Haircut prices', content: 'A haircut costs ₹499' })
    .expect(201)
  sourceAId = sourceA.body.source.id
  sourceBId = sourceB.body.source.id

  const firstAnswer = await ownerA.post('/api/chat/preview')
    .set('X-CSRF-Token', tokenA)
    .send({ question: 'How much does a haircut cost?' })
    .expect(200)
  const secondAnswer = await ownerB.post('/api/chat/preview')
    .set('X-CSRF-Token', tokenB)
    .send({ question: 'How much does a haircut cost?' })
    .expect(200)
  assert.equal(firstAnswer.body.answer, 'Haircut prices: A haircut costs ₹299')
  assert.equal(secondAnswer.body.answer, 'Haircut prices: A haircut costs ₹499')

  const unrelatedAnswer = await ownerA.post('/api/chat/preview')
    .set('X-CSRF-Token', tokenA)
    .send({ question: 'Do you sell electric cars?' })
    .expect(200)
  assert.equal(unrelatedAnswer.body.answer, 'I don’t have that information yet.')

  const ownerBList = await ownerB.get('/api/knowledge-sources').expect(200)
  assert.deepEqual(ownerBList.body.sources.map((source) => source.id), [sourceBId])
  await ownerB.delete(`/api/knowledge-sources/${sourceAId}`)
    .set('X-CSRF-Token', tokenB)
    .expect(404)
  const signedOut = await ownerA.post('/api/auth/logout').set('X-CSRF-Token', tokenA).expect(200)
  assert.equal(signedOut.body.ok, true)
  await ownerA.get('/api/knowledge-sources').expect(401)

  const tokenAfterSignOut = await csrf(ownerA)
  await ownerA.post('/api/auth/login')
    .set('X-CSRF-Token', tokenAfterSignOut)
    .send({ email: ownerAEmail, password })
    .expect(200)
  const sourcesAfterSignIn = await ownerA.get('/api/knowledge-sources').expect(200)
  assert.deepEqual(sourcesAfterSignIn.body.sources.map((source) => source.id), [sourceAId])
  const answerAfterSignIn = await ownerA.post('/api/chat/preview')
    .set('X-CSRF-Token', tokenAfterSignOut)
    .send({ question: 'How much does a haircut cost?' })
    .expect(200)
  assert.equal(answerAfterSignIn.body.answer, 'Haircut prices: A haircut costs ₹299')

  const currentTokenA = await csrf(ownerA)
  await ownerA.delete(`/api/knowledge-sources/${sourceAId}`).set('X-CSRF-Token', currentTokenA).expect(200)
  const afterDeleteA = await ownerA.post('/api/chat/preview')
    .set('X-CSRF-Token', currentTokenA)
    .send({ question: 'How much does a haircut cost?' })
    .expect(200)
  const afterDeleteB = await ownerB.post('/api/chat/preview')
    .set('X-CSRF-Token', tokenB)
    .send({ question: 'How much does a haircut cost?' })
    .expect(200)
  assert.equal(afterDeleteA.body.answer, 'I don’t have that information yet.')
  assert.equal(afterDeleteB.body.answer, 'Haircut prices: A haircut costs ₹499')
  assert.notEqual(sourceAId, sourceBId)
})

test('rejects blank source values and source text over the limit', async () => {
  const token = await csrf(ownerB)
  await ownerB.post('/api/knowledge-sources').set('X-CSRF-Token', token).send({ title: ' ', content: 'some text' }).expect(400)
  await ownerB.post('/api/knowledge-sources').set('X-CSRF-Token', token).send({ title: 'Too large', content: 'x'.repeat(20001) }).expect(400)
})

test('public widgets answer only owner-published source snapshots after FAQs and stay shop-scoped', async () => {
  const tokenA = await csrf(ownerA)
  const tokenB = await csrf(ownerB)
  for (const [owner, token, shopName] of [
    [ownerA, tokenA, 'Fictional Hair Studio A'],
    [ownerB, tokenB, 'Fictional Hair Studio B'],
  ]) {
    await owner.put('/api/shop').set('X-CSRF-Token', token).send({
      shopName,
      faqs: [
        { question: 'What are your opening hours?', answer: 'We are open by appointment.' },
      ],
    }).expect(200)
  }
  const sourceA = await ownerA.post('/api/knowledge-sources/upload-pdf')
    .set('X-CSRF-Token', tokenA).set('Content-Type', 'application/pdf').set('X-File-Name', 'haircut-prices-a.pdf')
    .send(makePdf('A haircut costs ₹299.')).expect(201)
  const sourceB = await ownerB.post('/api/knowledge-sources/upload-pdf')
    .set('X-CSRF-Token', tokenB).set('Content-Type', 'application/pdf').set('X-File-Name', 'haircut-prices-b.pdf')
    .send(makePdf('A haircut costs ₹499.')).expect(201)
  const sourceAId = sourceA.body.source.id
  const sourceBId = sourceB.body.source.id
  assert.equal(sourceA.body.source.published, false)
  assert.equal(sourceB.body.source.published, false)
  await request(app).patch(`/api/knowledge-sources/${sourceAId}/publication`).send({ published: true }).expect(401)
  await ownerA.patch(`/api/knowledge-sources/${sourceAId}/publication`).send({ published: true }).expect(403)
  await ownerB.patch(`/api/knowledge-sources/${sourceAId}/publication`).set('X-CSRF-Token', tokenB).send({ published: true }).expect(404)

  const [widgetASettings, widgetBSettings] = await Promise.all([ownerA.get('/api/widget').expect(200), ownerB.get('/api/widget').expect(200)])
  const widgetA = widgetASettings.body.widget.publicWidgetId
  const widgetB = widgetBSettings.body.widget.publicWidgetId
  await ownerA.put('/api/widget').set('X-CSRF-Token', tokenA).send({ enabled: true, faqIndexes: [0] }).expect(200)
  await ownerB.put('/api/widget').set('X-CSRF-Token', tokenB).send({ enabled: true, faqIndexes: [0] }).expect(200)
  const chatA = `/api/public/widgets/${widgetA}/chat`
  const chatB = `/api/public/widgets/${widgetB}/chat`
  const fallbackA = await request(app).post(chatA).send({ question: 'How much does a haircut cost?' }).expect(200)
  assert.equal(fallbackA.body.answer, 'I don’t have that information yet.')

  await ownerA.patch(`/api/knowledge-sources/${sourceAId}/publication`).set('X-CSRF-Token', tokenA).send({ published: true }).expect(200)
  await ownerB.patch(`/api/knowledge-sources/${sourceBId}/publication`).set('X-CSRF-Token', tokenB).send({ published: true }).expect(200)
  const [publishedA, publishedB] = await Promise.all([
    request(app).post(chatA).send({ question: 'How much does a haircut cost?' }).expect(200),
    request(app).post(chatB).send({ question: 'How much does a haircut cost?' }).expect(200),
  ])
  assert.equal(publishedA.body.answer, 'A haircut costs ₹299.')
  assert.equal(publishedB.body.answer, 'A haircut costs ₹499.')
  assert.deepEqual(Object.keys(publishedA.body).sort(), ['answer', 'shopName'])
  assert.equal(publishedA.headers['set-cookie'], undefined)
  assert.equal(publishedB.headers['set-cookie'], undefined)

  await ownerA.put('/api/shop').set('X-CSRF-Token', tokenA).send({
    shopName: 'Fictional Hair Studio A',
    faqs: [
      { question: 'What are your opening hours?', answer: 'We are open by appointment.' },
      { question: 'How much does a haircut cost?', answer: 'The saved FAQ price is ₹111.' },
    ],
  }).expect(200)
  await ownerA.put('/api/widget').set('X-CSRF-Token', tokenA).send({ enabled: true, faqIndexes: [1] }).expect(200)
  const faqPrecedence = await request(app).post(chatA).send({ question: 'How much does a haircut cost?' }).expect(200)
  assert.equal(faqPrecedence.body.answer, 'The saved FAQ price is ₹111.')
  await ownerA.put('/api/shop').set('X-CSRF-Token', tokenA).send({ shopName: 'Fictional Hair Studio A', faqs: [{ question: 'What are your opening hours?', answer: 'We are open by appointment.' }] }).expect(200)
  await ownerA.put('/api/widget').set('X-CSRF-Token', tokenA).send({ enabled: true, faqIndexes: [0] }).expect(200)

  const unrelated = await request(app).post(chatA).send({ question: 'Do you sell electric cars?' }).expect(200)
  assert.equal(unrelated.body.answer, 'I don’t have that information yet.')
  await ownerA.patch(`/api/knowledge-sources/${sourceAId}`).set('X-CSRF-Token', tokenA).send({ title: 'Haircut prices', content: 'A haircut costs ₹350.' }).expect(200)
  const countBeforeReplacement = (await ownerA.get('/api/knowledge-sources').expect(200)).body.sources.length
  const invalidReplacement = await ownerA.put(`/api/knowledge-sources/${sourceAId}/replace-pdf`)
    .set('X-CSRF-Token', tokenA).set('Content-Type', 'application/pdf').set('X-File-Name', 'broken.pdf')
    .send(Buffer.from('not a valid PDF')).expect(400)
  assert.match(invalidReplacement.body.error, /valid readable PDF/i)
  const afterFailedReplacement = (await ownerA.get('/api/knowledge-sources').expect(200)).body.sources.find((item) => item.id === sourceAId)
  assert.equal(afterFailedReplacement.content, 'A haircut costs ₹350.')
  assert.equal(afterFailedReplacement.publishedContent, 'A haircut costs ₹299.')
  assert.equal((await request(app).post(chatA).send({ question: 'How much does a haircut cost?' }).expect(200)).body.answer, 'A haircut costs ₹299.')

  await ownerB.put(`/api/knowledge-sources/${sourceAId}/replace-pdf`)
    .set('X-CSRF-Token', tokenB).set('Content-Type', 'application/pdf').set('X-File-Name', 'other-shop.pdf')
    .send(makePdf('A haircut costs ₹777.')).expect(404)
  const validReplacement = await ownerA.put(`/api/knowledge-sources/${sourceAId}/replace-pdf`)
    .set('X-CSRF-Token', tokenA).set('Content-Type', 'application/pdf').set('X-File-Name', 'replacement.pdf')
    .send(makePdf('A haircut costs ₹399.')).expect(200)
  assert.equal(validReplacement.body.source.id, sourceAId)
  assert.equal(validReplacement.body.source.content, 'A haircut costs ₹399.')
  assert.equal(validReplacement.body.source.publishedContent, 'A haircut costs ₹299.')
  assert.equal((await ownerA.get('/api/knowledge-sources').expect(200)).body.sources.length, countBeforeReplacement)
  assert.equal((await request(app).post(chatA).send({ question: 'How much does a haircut cost?' }).expect(200)).body.answer, 'A haircut costs ₹299.')

  await ownerA.patch(`/api/knowledge-sources/${sourceAId}/publication`).set('X-CSRF-Token', tokenA).send({ published: true }).expect(200)
  assert.equal((await request(app).post(chatA).send({ question: 'How much does a haircut cost?' }).expect(200)).body.answer, 'A haircut costs ₹399.')
  await ownerA.patch(`/api/knowledge-sources/${sourceAId}`).set('X-CSRF-Token', tokenA).send({ title: 'Haircut prices', content: 'A haircut costs ₹499.' }).expect(200)
  assert.equal((await request(app).post(chatA).send({ question: 'How much does a haircut cost?' }).expect(200)).body.answer, 'A haircut costs ₹399.')
  await ownerA.patch(`/api/knowledge-sources/${sourceAId}/publication`).set('X-CSRF-Token', tokenA).send({ published: true }).expect(200)
  assert.equal((await request(app).post(chatA).send({ question: 'How much does a haircut cost?' }).expect(200)).body.answer, 'A haircut costs ₹499.')
  await ownerA.patch(`/api/knowledge-sources/${sourceAId}/publication`).set('X-CSRF-Token', tokenA).send({ published: false }).expect(200)
  const afterUnpublish = await request(app).post(chatA).send({ question: 'How much does a haircut cost?' }).expect(200)
  assert.equal(afterUnpublish.body.answer, 'I don’t have that information yet.')

  await ownerA.patch(`/api/knowledge-sources/${sourceAId}/publication`).set('X-CSRF-Token', tokenA).send({ published: true }).expect(200)
  await ownerA.delete(`/api/knowledge-sources/${sourceAId}`).set('X-CSRF-Token', tokenA).expect(200)
  const afterDelete = await request(app).post(chatA).send({ question: 'How much does a haircut cost?' }).expect(200)
  const shopBStillPublished = await request(app).post(chatB).send({ question: 'How much does a haircut cost?' }).expect(200)
  assert.equal(afterDelete.body.answer, 'I don’t have that information yet.')
  assert.equal(shopBStillPublished.body.answer, 'A haircut costs ₹499.')
})

test('widget retrieves an uploaded PDF by meaning only while it is published', async () => {
  const owner = await createAccount(`semantic-${Date.now()}@test.invalid`)
  const token = await csrf(owner)
  await owner.put('/api/shop').set('X-CSRF-Token', token).send({
    shopName: 'Test Salon', faqs: [{ question: 'What are your hours?', answer: 'Open from 9 to 5.' }],
  }).expect(200)
  const widget = (await owner.get('/api/widget').expect(200)).body.widget
  await owner.put('/api/widget').set('X-CSRF-Token', token).send({ enabled: true, faqIndexes: [0] }).expect(200)
  const ids = []
  for (const text of ['We accept cash, cards and UPI. Hair Spa ₹799.', 'We deliver to your doorstep within 2 days.']) {
    const upload = await owner.post('/api/knowledge-sources/upload-pdf')
      .set('X-CSRF-Token', token).set('Content-Type', 'application/pdf').set('X-File-Name', `policy-${ids.length}.pdf`)
      .send(makePdf(text)).expect(201)
    assert.equal(upload.body.source.content, text)
    ids.push(upload.body.source.id)
  }
  async function publish(published) {
    for (const id of ids) {
      await owner.patch(`/api/knowledge-sources/${id}/publication`)
        .set('X-CSRF-Token', token).send({ published }).expect(200)
    }
  }
  const ask = async question => (await request(app).post(`/api/public/widgets/${widget.publicWidgetId}/chat`)
    .send({ question }).expect(200)).body.answer
  const q = 'Will you ship it to my house?'
  assert.equal(await ask(q), 'I don’t have that information yet.')
  await publish(true)
  assert.equal(await ask(q), 'We deliver to your doorstep within 2 days.')
  assert.equal(await ask('what r ur payment options?'), 'We accept cash, cards and UPI.')
  assert.equal(await ask('do u offer hair spa?'), 'Hair Spa ₹799.')
  await publish(false)
  assert.equal(await ask(q), 'I don’t have that information yet.')
})
