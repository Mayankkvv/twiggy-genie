import mongoose from 'mongoose';

const confirmationItemSchema = new mongoose.Schema(
  {
    dishId: { type: String, required: true },
    name: { type: String, required: true },
    price: { type: Number, required: true },
    quantity: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const orderConfirmationSchema = new mongoose.Schema(
  {
    confirmationId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    restaurantId: { type: String, required: true },
    restaurantName: { type: String, required: true },
    maxTotal: { type: Number, default: null },
    budget: Number,
    previousConfirmationId: String,
    cartHash: { type: String, required: true },
    itemsSnapshot: {
      type: [confirmationItemSchema],
      required: true,
    },
    subtotal: { type: Number, required: true, min: 0 },
    deliveryFee: { type: Number, required: true, min: 0 },
    total: { type: Number, required: true, min: 0 },
    etaMinutes: { type: Number, required: true, min: 1 },
    deliveryAddress: { type: String, required: true },
    requiresHighValueConfirm: { type: Boolean, default: false },
    stage: { type: Number, enum: [1, 2], default: 1 },
    used: { type: Boolean, default: false },
    usedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

orderConfirmationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.OrderConfirmation ||
  mongoose.model('OrderConfirmation', orderConfirmationSchema);
