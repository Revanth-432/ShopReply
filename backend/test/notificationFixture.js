import { loginOwner } from './ownerFixture.js'
import { saveTestFaq } from './faqFixture.js'
import { randomUUID } from 'node:crypto'
import request from 'supertest'
import app from '../src/server.js'

export const route = '/api/notifications'
export const readPath = id => route + '/' + id + '/read'
export async function owner() {
  const credentials = { email: randomUUID() + '@example.test', password: randomUUID() }
  const client = request.agent(app)
  const csrf = async () => (await client.get('/api/auth/csrf')).body.csrfToken
  const headers = { 'X-CSRF-Token': await csrf() }
  await loginOwner(client, headers, credentials)
  const shopId = (await client.get('/api/shop').expect(200)).body.shop.id
  await saveTestFaq(client, headers['X-CSRF-Token'])
  const settings = await client.put('/api/widget').set(headers).send({
    enabled: true, faqIndexes: [0], callbackRequestsEnabled: true, appointmentRequestsEnabled: true, timezone: 'Asia/Kolkata',
  }).expect(200)
  const widget = settings.body.widget.publicWidgetId
  return {
    client, shopId, headers, email: credentials.email,
    submit: (endpoint, key, fields) => request(app).post('/api/public/widgets/' + widget + '/' + endpoint)
      .set('Idempotency-Key', key).send({ consent: true, name: 'Private Visitor', phone: '2025550199', ...fields }),
    list: async () => (await client.get(route).expect('Cache-Control', 'no-store').expect(200)).body,
    read: id => client.patch(readPath(id)).set(headers),
    async signInAgain() {
      await client.post('/api/auth/logout').set(headers).expect(200)
      await client.get(route).expect(401)
      headers['X-CSRF-Token'] = await csrf()
      await client.post('/api/auth/login').set(headers).send(credentials).expect(200)
    },
  }
}
