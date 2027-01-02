import mongoose from 'mongoose'

// One active generation per address and purpose. Expiry is also checked on reads.
const schema = new mongoose.Schema({
  _id: String,
  purpose: { type: String, required: true },
  challengeId: { type: String, required: true, unique: true },
  digest: { type: String, required: true },
  email: String,
  userId: mongoose.Schema.Types.ObjectId,
  version: Number,
  passwordHash: String,
  googleSub: String,
  attempts: Number,
  resendAt: Date,
  expiresAt: { type: Date, required: true, expires: 0 },
})
export default mongoose.models.AuthChallenge || mongoose.model('AuthChallenge', schema)

