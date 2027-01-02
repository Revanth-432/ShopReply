import { testDatabaseUri } from './database.js'
import { seedLegacyOwner } from './ownerFixture.js'
import { before, after, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import mongoose from 'mongoose'
import request from 'supertest'
import app, { connectDatabase } from '../src/server.js'
import User from '../src/models/User.js'
import Shop from '../src/models/Shop.js'
import Challenge from '../src/models/AuthChallenge.js'

const password = 'A sample password 905!'
const email = 'river@example.test'
const clientId = 'test.apps.googleusercontent.com'
const inbox = []
const code = () => inbox.at(-1).text.match(/\b\d{6}\b/)[0]
const resetToken = () => inbox.at(-1).text.match(/reset-password#([a-f0-9]{64})/)[1]
const mail = async message => { inbox.push(message) }
before(async () => {
  Object.assign(process.env, {
    AUTH_OTP_SECRET: randomUUID(), SHOPREPLY_EMAIL_SECRET: randomUUID(),
    SHOPREPLY_PUBLIC_URL: 'https://fictional.example.test', GOOGLE_AUTH_ENABLED:'true', GOOGLE_CLIENT_ID:clientId,
  })
  // Mirror the single trusted proxy in production. Each simulated browser
  // uses its own documentation-only IP so independent cases do not share quotas.
  app.set('trust proxy', 1)
  app.locals.authMailTransport = mail
  await connectDatabase(testDatabaseUri(), { dbName: 'sr_auth_' + randomUUID() })
})
after(async () => {
  if (mongoose.connection.name?.startsWith('sr_auth_')) await mongoose.connection.dropDatabase()
  await mongoose.disconnect()
})

let clientNumber = 0
async function browser() {
  const agent = request.agent(app).set('X-Forwarded-For', '192.0.2.' + (++clientNumber))
  const csrf = (await agent.get('/api/auth/csrf').expect(200)).body.csrfToken
  const post = (route,body={}) => agent.post('/api/auth/'+route).set('X-CSRF-Token',csrf).send(body)
  return {agent, post}
}
async function google(client, overrides={}, path='google', extra={}) {
  const {nonce} = (await client.post('google/nonce').expect(200)).body
  app.locals.googleVerifier = {
    async verifyIdToken({idToken,audience}) {
      if (idToken !== 'fixture' || audience !== clientId) throw Error()
      return { getPayload: () => ({ email:'demo@gmail.com', sub:'stable', email_verified:true, iss:'https://accounts.google.com',
        aud:clientId, nonce, exp:Date.now()/1000+500, ...overrides }) }
    },
  }
  return client.post(path,{ credential:'fixture',...extra })
}

test('signup requires a purpose-bound code, creates no orphan shop, and rotates to a persistent session', async () => {
  const a = await browser()
  await a.agent.post('/api/auth/register').send({email,password}).expect(403)
  const start = await a.post('register',{email,password}).expect(202)
  const proof = {challengeId:start.body.challengeId,code:code(),remember:true}
  assert.equal(await User.countDocuments(),0)
  assert.equal(await Shop.countDocuments(),0)
  assert.ok(!JSON.stringify(start.body).includes('"code"'))
  assert.equal((await Challenge.findOne()).digest.length,64)
  assert.match(inbox.at(-1).html,/ShopReply/)
  await a.agent.get('/api/shop').expect(401)
  await a.post('otp/verify',proof).expect(404)
  await a.post('login/verify',proof).expect(400)
  const result = await a.post('register/verify',proof).expect(201)
  assert.match(result.headers['set-cookie'].join(' '),/Expires=.*HttpOnly.*SameSite=Lax/)
  assert.deepEqual(result.body.user,{email})
  await a.post('register/verify',proof).expect(400)
  await a.agent.get('/api/shop').expect(200)
  assert.equal(await Shop.countDocuments(),1)
  const normal = await browser()
  const login = await normal.post('login',{email,password}).expect(200)
  assert.doesNotMatch(login.headers['set-cookie'].find(s=>s.startsWith('shopreply.sid')), /Expires=/)
  await normal.post('password',{currentPassword:'invalid',password,confirmation:password}).expect(403)
  await normal.post('password',{currentPassword:password,password,confirmation:password}).expect(200)
  await a.agent.get('/api/shop').expect(401)
  await normal.agent.get('/api/shop').expect(200)
  assert.match(inbox.at(-1).subject,/Password updated/)
  const other = await browser()
  await other.post('login',{email,password}).expect(200)
  await normal.agent.post('/api/auth/logout-all').send({currentPassword:password}).expect(403)
  await normal.post('logout-all',{currentPassword:password}).expect(200)
  await normal.agent.get('/api/shop').expect(401)
  await other.agent.get('/api/shop').expect(401)
})

test('Signup verification cooldown, resend, expiry, attempts, concurrent single use and duplicate accounts', async () => {
  const a=await browser()
  const email='otp@example.test'
  const first=await a.post('register',{email,password}).expect(202)
  const old={challengeId:first.body.challengeId,code:code()}
  await a.post('register',{email,password}).expect(429)
  const next=async()=>{
    await Challenge.updateOne({purpose:'signup',email},{resendAt:new Date(0)})
    const response=await a.post('register',{email,password}).expect(202)
    return {challengeId:response.body.challengeId,code:code()}
  }
  const second=await next()
  await a.post('register/verify',old).expect(400)
  const wrong=second.code==='000000'?'111111':'000000'
  for(let i=0;i<5;i++)await a.post('register/verify',{...second,code:wrong}).expect(400)
  await a.post('register/verify',second).expect(400)
  const expired=await next()
  await Challenge.updateOne({challengeId:expired.challengeId},{expiresAt:new Date(0)})
  await a.post('register/verify',expired).expect(400)
  const last=await next()
  const b=await browser()
  const replies=await Promise.all([a.post('register/verify',last),b.post('register/verify',last)])
  assert.deepEqual(replies.map(r=>r.status).sort(),[201,400])
  await a.post('register/verify',last).expect(400)
  const count=inbox.length
  const unknown=await a.post('register',{email,password}).expect(202)
  assert.equal(first.body.message,unknown.body.message)
  assert.equal(inbox.length,count)
})

test('reset uses trusted origin and only one concurrent request can update and revoke sessions', async () => {
  const a=await browser(), b=await browser()
  const email='recovery@example.test'
  await seedLegacyOwner(mongoose.connection,{email,password})
  await User.updateOne({email},{emailVerifiedAt:new Date()})
  await a.post('login',{email,password}).expect(200)
  const unknown=await b.post('forgot',{email:'other@example.test'}).expect(202)
  const first=await b.post('forgot',{email}).set('Host','not-trusted.example.test').expect(202)
  assert.deepEqual(first.body,unknown.body)
  assert.match(inbox.at(-1).text,/https:\/\/fictional.example.test\/reset-password#/)
  const original=resetToken()
  await b.post('reset/check',{token:original}).expect(200)
  await b.post('forgot',{email}).expect(202)
  await b.post('reset/check',{token:original}).expect(400)
  const expired=resetToken()
  await User.updateOne({email},{resetExpiresAt:new Date(0)})
  await b.post('reset/check',{token:expired}).expect(400)
  await b.post('forgot',{email}).expect(202)
  const token=resetToken()
  const change={token,password:'new secure pass123',confirmation:'new secure pass123'}
  await b.post('reset',{...change,token:'a'.repeat(64)}).expect(400)
  const concurrent=await Promise.all([b.post('reset',change),b.post('reset',change)])
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,400])
  await a.agent.get('/api/shop').expect(401)
  await b.agent.get('/api/shop').expect(401)
  const c=await browser()
  await c.post('reset',change).expect(400)
  await c.post('login',{email,password}).expect(401)
  await c.post('login',{email,password:change.password}).expect(200)
})

test('legacy access needs separate mailbox proof before email sign-in, no silent linking',async()=>{
  const legacy={email:'legacy@example.test',password}
  await seedLegacyOwner(mongoose.connection,{...legacy,verified:false})
  const a=await browser()
  const count=inbox.length
  await a.post('otp',legacy).expect(404)
  assert.equal(inbox.length,count)
  const profile={email:legacy.email,sub:'legacy-google'}
  assert.equal((await google(a,profile,'google',{acceptTerms:true})).status,409)
  const begin=await a.post('login',legacy).expect(202)
  await a.agent.get('/api/shop').expect(401)
  const proof={challengeId:begin.body.challengeId,code:code()}
  await a.post('register/verify',proof).expect(400)
  await a.post('login/verify',proof).expect(200)
  await a.post('login/verify',proof).expect(400)
  await (await browser()).post('login',legacy).expect(200)
  assert.equal((await google(a,profile,'google/link',{currentPassword:'bad'})).status,403)
  assert.equal((await google(a,profile,'google/link',{currentPassword:password})).status,200)
  assert.equal((await User.findOne({email:legacy.email})).googleSub,profile.sub)
  const b=await browser()
  assert.equal((await google(b,profile)).status,200)
  await a.post('google/unlink',{currentPassword:password}).expect(200)
  await b.agent.get('/api/shop').expect(401)
})

test('mock Google signature boundary, claims, nonce replay, signup, subject identity and password setup', async()=>{
  const a=await browser()
  for (const bad of [{aud:'other'},{exp:1},{iss:'wrong'},{email_verified:false},{nonce:'bad'}]) {
    assert.equal((await google(a,bad)).status,400)
  }
  assert.equal((await google(a,{},'google',{credential:'bad'})).status,400)
  assert.equal((await google(a)).status,409)
  assert.equal((await google(a,{},'google',{acceptTerms:true})).status,201)
  await a.post('google',{credential:'fixture'}).expect(400)
  const saved=await User.findOne({googleSub:'stable'})
  assert.equal(saved.passwordHash,undefined)
  await assert.rejects(User.create({googleSub:'stable',email:'conflict@example.test'}),{code:11000})
  await a.post('google/unlink').expect(400)
  const b=await browser()
  const returning=await google(b,{email:'changed@gmail.com'})
  assert.equal(returning.body.user.email,saved.email)
  const shop=(await a.agent.get('/api/shop').expect(200)).body.shop
  assert.equal((await b.agent.get('/api/shop').expect(200)).body.shop.id,shop.id)
  assert.equal(await Shop.countDocuments({ownerId:saved._id}),1)
  const googleOwner=await browser()
  assert.equal((await google(googleOwner)).status,200)
  assert.equal((await google(googleOwner,{},'google/reauth')).status,200)
  await googleOwner.post('password',{password,confirmation:password}).expect(200)
  await a.agent.get('/api/shop').expect(401)
  await b.agent.get('/api/shop').expect(401)
  await googleOwner.post('google/unlink',{currentPassword:password}).expect(200)
  assert.equal((await googleOwner.agent.get('/api/auth/security')).body.google,false)
})

test('Google with a third-party mailbox requires direct proof before activation',async()=>{
  const a=await browser()
  const profile={email:'independent@example.test',sub:'independent'}
  const start=await google(a,profile,'google',{acceptTerms:true})
  assert.equal(start.status,202)
  assert.equal(await User.exists({email:profile.email}),null)
  const proof={challengeId:start.body.challengeId,code:code()}
  await a.post('register/verify',proof).expect(201)
  assert.equal((await User.findOne({email:profile.email})).googleSub,profile.sub)
  const shopId=(await a.agent.get('/api/shop').expect(200)).body.shop.id
  const b=await browser()
  const credentials={email:'second@example.test',password}
  await seedLegacyOwner(mongoose.connection,credentials)
  await b.post('login',credentials).expect(200)
  assert.notEqual((await b.agent.get('/api/shop').expect(200)).body.shop.id,shopId)
  await b.post('google/reauth',{credential:'bad'}).expect(400)
  assert.equal((await b.agent.get('/api/auth/security')).body.google,false)
})

test('password attempts are throttled by IP and a different client can still sign in',async()=>{
  const credentials={email:'ratelimit@example.test',password}
  await seedLegacyOwner(mongoose.connection,credentials)
  const a=await browser(), b=await browser()
  for(let i=0;i<10;i++) await a.post('login',{email:credentials.email,password:'incorrect'}).expect(401)
  await a.post('login',credentials).expect(429)
  await b.post('login',credentials).expect(200)
})

test('missing providers fail closed and password login still works', async()=>{
  process.env.GOOGLE_AUTH_ENABLED='false'
  delete app.locals.authMailTransport
  const a=await browser()
  await a.post('google/nonce').expect(503)
  await a.post('otp',{email:'unavailable@example.test'}).expect(404)
  await a.post('forgot',{email}).expect(503)
  await a.post('register',{email:'unavailable@example.test',password}).expect(503)
  const legacy = {email:'no-mail@example.test',password}
  await seedLegacyOwner(mongoose.connection,legacy)
  await a.post('login',legacy).expect(200)
})

