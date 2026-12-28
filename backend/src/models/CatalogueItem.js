import mongoose from 'mongoose'

const catalogueItemSchema = new mongoose.Schema({
  shopId: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, immutable: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  type: { type: String, required: true, enum: ['product', 'service'] },
  description: { type: String, required: true, trim: true, maxlength: 300 },
  pricePaise: { type: Number, required: true, min: 0, max: 1_000_000_000, validate: Number.isInteger },
  published: { type: Boolean, default: false },
  customerVisible: { type: Boolean, default: false },
})

catalogueItemSchema.index({ shopId: 1, published: 1, pricePaise: 1 })

export default mongoose.models.CatalogueItem || mongoose.model('CatalogueItem', catalogueItemSchema)
