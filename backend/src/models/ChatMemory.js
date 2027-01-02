import mongoose from 'mongoose'

// This is short-lived bot context. Human handoffs have their own access controls.
const memorySchema = new mongoose.Schema({
  _id: String,
  items: [mongoose.Schema.Types.ObjectId],
  selected: mongoose.Schema.Types.ObjectId,
  truncated: Boolean,
  subject: { type: String, maxlength: 64 },
  references: [{ _id: false, name: { type: String, maxlength: 120 }, per: String, quantity: String }],
  focus: Number,
  purpose: { type:String, maxlength:96 },
  ceiling: Number,
  exclusive: Boolean,
  totalBudget: Boolean,
  indirect: Boolean,
  topic: { type: String, enum: ['hours', 'payments', 'delivery', 'parking'] },
  expiresAt: { type: Date, required: true, expires: 0 },
}, { versionKey: false })

export default mongoose.models.ChatMemory || mongoose.model('ChatMemory', memorySchema)
