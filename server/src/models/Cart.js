import mongoose from 'mongoose';
import { ALLERGENS, VEG_TYPES } from '../config/constants.js';

const cartItemSchema = new mongoose.Schema(
  {
    dishId: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    price: { type: Number, required: true, min: 1 },
    veg_type: { type: String, enum: VEG_TYPES, required: true },
    jain_friendly: { type: Boolean, required: true },
    spice_level: { type: Number, required: true, min: 0, max: 5 },
    allergens: { type: [String], enum: ALLERGENS, default: [] },
    prep_minutes: { type: Number, required: true, min: 1 },
    quantity: { type: Number, required: true, min: 1, max: 50 },
  },
  { _id: false }
);

const cartSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    restaurantId: {
      type: String,
      default: null,
      trim: true,
    },
    restaurantName: {
      type: String,
      default: null,
      trim: true,
    },
    orderRules: [String],
    maxTotal: { type: Number, default: null },
    checkoutId: { type: String, default: null },
    groupDigest: { type: String, index: true, sparse: true },
    groupExpiresAt: Date,
    items: {
      type: [cartItemSchema],
      default: [],
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

export default mongoose.models.Cart || mongoose.model('Cart', cartSchema);
