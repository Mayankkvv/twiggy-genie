import mongoose from 'mongoose';
import { CITIES, ORDER_STATUSES, VEG_TYPES } from '../config/constants.js';

const orderItemSchema = new mongoose.Schema(
  {
    dishId: { type: String, required: true },
    name: { type: String, required: true },
    price: { type: Number, required: true },
    quantity: { type: Number, required: true, min: 1 },
    veg_type: { type: String, enum: VEG_TYPES, required: true },
    jain_friendly: { type: Boolean, required: true },
  },
  { _id: false }
);

const statusEventSchema = new mongoose.Schema(
  {
    status: { type: String, enum: ORDER_STATUSES, required: true },
    at: { type: Date, required: true },
    note: { type: String, default: '' },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    orderId: {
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
    confirmationId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    restaurantId: { type: String, required: true },
    restaurantName: { type: String, required: true },
    restaurantCity: { type: String, enum: CITIES, required: true },
    items: {
      type: [orderItemSchema],
      required: true,
    },
    subtotal: { type: Number, required: true, min: 0 },
    deliveryFee: { type: Number, required: true, min: 0 },
    total: { type: Number, required: true, min: 0 },
    deliveryAddress: { type: String, required: true },
    deliveryLocation: {
      lat: { type: Number, required: true },
      lng: { type: Number, required: true },
    },
    etaMinutes: { type: Number, required: true, min: 1 },
    status: {
      type: String,
      enum: ORDER_STATUSES,
      default: 'PLACED',
    },
    statusHistory: {
      type: [statusEventSchema],
      default: [],
    },
    placedAt: {
      type: Date,
      default: Date.now,
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    cancelReason: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

orderSchema.index({ userId: 1, placedAt: -1 });

export default mongoose.models.Order || mongoose.model('Order', orderSchema);