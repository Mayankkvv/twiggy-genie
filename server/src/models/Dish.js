import mongoose from 'mongoose';
import { ALLERGENS, VEG_TYPES } from '../config/constants.js';

const dishSchema = new mongoose.Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    restaurant_id: {
      type: String,
      required: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    veg_type: {
      type: String,
      enum: VEG_TYPES,
      required: true,
    },
    jain_friendly: {
      type: Boolean,
      required: true,
      default: false,
    },
    spice_level: {
      type: Number,
      required: true,
      min: 0,
      max: 5,
    },
    allergens: {
      type: [String],
      enum: ALLERGENS,
      default: [],
    },
    price: {
      type: Number,
      required: true,
      min: 1,
    },
    prep_minutes: {
      type: Number,
      required: true,
      min: 1,
    },
    rating: {
      type: Number,
      required: true,
      min: 0,
      max: 5,
    },
  },
  {
    timestamps: false,
    versionKey: false,
  }
);

dishSchema.index({ restaurant_id: 1, veg_type: 1 });
dishSchema.index({ restaurant_id: 1, jain_friendly: 1 });
dishSchema.index({ restaurant_id: 1, price: 1, spice_level: -1 });
dishSchema.index({ allergens: 1 });

export default mongoose.models.Dish || mongoose.model('Dish', dishSchema);