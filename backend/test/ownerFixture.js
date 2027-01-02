import { testDatabaseUri } from './database.js'
import bcrypt from 'bcryptjs'
import mongoose from 'mongoose'

// Exercise existing owners with the original password format. Never bypass session setup.
export async function seedLegacyOwner(connection, { email, password, verified = true }) {
  const test = new URL(testDatabaseUri())
  if (Number(test.port || 27017) !== connection.port && test.protocol !== 'mongodb+srv:') {
    throw Error('Unexpected test connection.')
  }
  await connection.collection('users').insertOne({ ...(verified && { emailVerifiedAt:new Date() }), email: email.toLowerCase(), passwordHash: await bcrypt.hash(password, 4) })
}

export async function loginOwner(agent, headers, credentials) {
  await seedLegacyOwner(mongoose.connection, credentials)
  await agent.post('/api/auth/login').set(headers).send(credentials).expect(200)
}
