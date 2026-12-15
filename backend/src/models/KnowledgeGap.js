import mongoose from 'mongoose'

const knowledgeGapSchema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
  questionKey: { type: String, required: true },
  question: { type: String, required: true, maxlength: 500 },
  count: { type: Number, required: true, min: 1 },
  lastSeenAt: { type: Date, required: true },
  status: { type: String, enum: ['Open', 'Resolved'], required: true },
})

knowledgeGapSchema.index({ shopId: 1, questionKey: 1 }, { unique: true })
knowledgeGapSchema.index({ shopId: 1, lastSeenAt: -1 })

export default mongoose.models.KnowledgeGap || mongoose.model('KnowledgeGap', knowledgeGapSchema)
