import mongoose from 'mongoose';

// Do not trust client-supplied assistant messages as proof of checkout consent.
const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, required: true },
  conversationId: { type: String, required: true },
  maxTotal: Number,
  orderRules: [String],
  suggestion: {
    restaurantId: String,
    dishId: String,
    quantity: Number,
    city: String,
    expiresAt: Date,
  },
  pending: {
    confirmationId: String,
    expiresAt: Date,
    stage: Number,
    requiresSecondConfirmation: Boolean,
    exceedsBudget: Boolean,
  },
  expiresAt: { type: Date, required: true },
}, { versionKey: false });
schema.index({ userId: 1, conversationId: 1 }, { unique: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.Conversation || mongoose.model('Conversation', schema);
