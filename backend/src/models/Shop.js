import mongoose from 'mongoose'

// Read at validation time so server.js has already loaded the environment.
export function faqLimit() {
  const value = Number(process.env.SHOPREPLY_MAX_FAQS)
  return Number.isSafeInteger(value) && value > 0 ? value : 100
}

const faqSchema = new mongoose.Schema({
  question: { type: String, required: true, trim: true },
  answer: { type: String, required: true, trim: true },
}, { _id: false })

const knowledgeSourceSchema = new mongoose.Schema({
  // Reply sources use the visitor question as the editable title.
  fromReply: { type: Boolean, default: false },
  title: { type: String, required: true, trim: true, maxlength: 2000 },
  publishedQuestion: { type: String, maxlength: 2000 },
  content: { type: String, required: true, trim: true, maxlength: 20000 },
  published: { type: Boolean, default: false },
  publishedContent: { type: String, default: '' },
  indexVersion: String,
  indexState: { type: String, enum: ['queued','processing','ready','failed'] },
  indexLease: Date,
  indexedPassages: Number,
}, { timestamps: true })

const leadSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  phone: { type: String, required: true, trim: true, maxlength: 30 },
  message: { type: String, trim: true, maxlength: 500, default: '' },
  type: { type: String, enum: ['callback', 'human_handoff'], default: 'callback' },
  question: { type: String, trim: true, maxlength: 500, default: '' },
  status: { type: String, enum: ['New', 'Contacted', 'Closed'], default: 'New' },
  statusUpdatedAt: { type: Date, default: Date.now },
  createdAt: { type: Date, default: Date.now },
  idempotencyKey: { type: String, required: true, maxlength: 80 },
}, { _id: true })

const conversationMessageSchema = new mongoose.Schema({
  sourceId: mongoose.Schema.Types.ObjectId,
  emailStatus: { type: String, enum: ['pending', 'failed', 'sent'] },
  emailAttemptAt: Date,
  emailShopName: String,
  sender: { type: String, enum: ['visitor', 'owner'], required: true },
  text: { type: String, required: true, trim: true, maxlength: 2000 },
  createdAt: { type: Date, default: Date.now },
  idempotencyKey: { type: String, default: '', maxlength: 80 },
}, { _id: true })

const conversationSchema = new mongoose.Schema({
  leadId: { type: mongoose.Schema.Types.ObjectId, required: true },
  replyEmail: String,
  emailConsentAt: Date,
  verificationHash: String,
  verificationExpiresAt: Date,
  verificationAttemptAt: Date,
  verificationResends: Number,
  verifiedAt: Date,
  continuationHash: String,
  tokenHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
  messages: { type: [conversationMessageSchema], default: [] },
  createdAt: { type: Date, default: Date.now },
}, { _id: true })

const appointmentRequestSchema = new mongoose.Schema({
  service: { type: String, required: true, trim: true, maxlength: 120 },
  preferredAt: { type: Date, required: true },
  timezone: { type: String, required: true, maxlength: 100 },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  phone: { type: String, required: true, trim: true, maxlength: 30 },
  status: { type: String, enum: ['Pending', 'Confirmed', 'Declined'], default: 'Pending' },
  statusUpdatedAt: { type: Date, default: Date.now },
  availabilityManaged: { type: Boolean, default: false },
  statusTokenHash: { type: String, match: /^[a-f0-9]{64}$/ },
  notificationEmail: String,
  emailConsentAt: Date,
  verificationHash: String,
  verificationExpiresAt: Date,
  verifiedAt: Date,
  submissionTokenHash: String,
  emailStatus: { type: String, enum: ['pending', 'failed', 'sent'] },
  emailAttemptAt: Date,
  emailFirstAttemptAt: Date,
  emailShopName: String,
  createdAt: { type: Date, default: Date.now },
  idempotencyKey: { type: String, required: true, maxlength: 80 },
}, { _id: true })

const weeklyHoursSchema = new mongoose.Schema({
  dayOfWeek: { type: Number, min: 0, max: 6, required: true },
  enabled: { type: Boolean, default: false },
  startTime: { type: String, default: '' },
  endTime: { type: String, default: '' },
}, { _id: false })

const reservedSlotSchema = new mongoose.Schema({
  slotStart: { type: Date, required: true },
  requestId: { type: mongoose.Schema.Types.ObjectId, required: true },
  createdAt: { type: Date, default: Date.now },
}, { _id: false })

// The notification ID is the destination record ID. Never copy visitor content.
const ownerNotificationSchema = new mongoose.Schema({
  _id: { type: mongoose.Schema.Types.ObjectId, required: true },
  kind: { type: String, enum: ['callback', 'conversation', 'appointment'], required: true },
  createdAt: { type: Date, default: Date.now },
  readAt: { type: Date, default: null },
})

const shopSchema = new mongoose.Schema({
  // `key` is retained because the existing shops collection has a unique key_1 index.
  // Owner keys avoid inserting null into that non-sparse index; the legacy demo key stays private.
  key: { type: String, unique: true },
  // The legacy demo record has no ownerId and is deliberately never used by API routes.
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', unique: true, sparse: true },
  shopName: { type: String, required: true, trim: true },
  faqs: {
    type: [faqSchema],
    default: [],
    validate: {
      validator: (faqs) => faqs.length <= faqLimit(),
      message: 'This shop exceeds the configured FAQ safety limit.',
    },
  },
  knowledgeSources: {
    type: [knowledgeSourceSchema],
    default: [],
  },
  publicWidgetId: { type: String, unique: true, sparse: true },
  widgetEnabled: { type: Boolean, default: false },
  widgetAgentEnabled: { type: Boolean, default: false },
  publishedFaqKeys: { type: [String], default: [] },
  callbackRequestsEnabled: { type: Boolean, default: false },
  appointmentRequestsEnabled: { type: Boolean, default: false },
  timezone: { type: String, trim: true, maxlength: 100, default: '' },
  leads: { type: [leadSchema], default: [] },
  ownerNotifications: { type: [ownerNotificationSchema], default: [] },
  ownerAlert: {
    type: new mongoose.Schema({
      email: { type: String, required: true },
      codeHash: String,
      expiresAt: Date,
      verifiedAt: Date,
    }, { _id: false }),
    default: undefined,
  },
  conversations: { type: [conversationSchema], default: [] },
  appointmentRequests: { type: [appointmentRequestSchema], default: [] },
  availabilityEnabled: { type: Boolean, default: false },
  availabilityStaffName: { type: String, trim: true, maxlength: 100, default: '' },
  availabilityServiceName: { type: String, trim: true, maxlength: 120, default: '' },
  weeklyWorkingHours: { type: [weeklyHoursSchema], default: [] },
  // Slot claims and appointment status live in the same Shop document so the
  // conditional update that checks an unclaimed slot and confirms a request is atomic.
  reservedSlots: { type: [reservedSlotSchema], default: [] },
}, { timestamps: true })

export default mongoose.models.Shop || mongoose.model('Shop', shopSchema)
