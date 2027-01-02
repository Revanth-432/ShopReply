import mongoose from 'mongoose'

const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required() { return !this.googleSub } },
  passwordFormat: String,
  passwordChangedAt: Date,
  googleSub: String,
  emailVerifiedAt: Date,
  termsAcceptedAt: Date,
  sessionVersion: { type: Number, default: 0 },
  resetDigest: String,
  resetExpiresAt: Date,
}, { timestamps: true })

userSchema.index({ googleSub: 1 }, { unique: true, partialFilterExpression: { googleSub: { $type: 'string' } } })
userSchema.index({ resetDigest: 1 }, { unique: true, partialFilterExpression: { resetDigest: { $type: 'string' } } })

export default mongoose.models.User || mongoose.model('User', userSchema)
