import mongoose from 'mongoose';
import { CITIES, CUISINES } from '../config/constants.js';

const restaurantSchema = new mongoose.Schema(
  {
    id: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    city: {
      type: String,
      enum: CITIES,
      required: true,
    },
    cuisine: {
      type: String,
      enum: CUISINES,
      required: true,
    },
    description: {
      type: String,
      default: '',
    },
    lat: {
      type: Number,
      required: true,
    },
    lng: {
      type: Number,
      required: true,
    },
    rating: {
      type: Number,
      required: true,
      min: 0,
      max: 5,
    },
    open_hours: {
      type: String,
      required: true,
      trim: true,
    },
    is_open: {
      type: Boolean,
      required: true,
    },
    price_band: {
      type: Number,
      required: true,
      min: 1,
      max: 4,
    },
  },
  {
    timestamps: false,
    versionKey: false,
  }
);

restaurantSchema.index({ city: 1, is_open: 1, cuisine: 1 });
restaurantSchema.index({ city: 1, rating: -1 });

export default mongoose.models.Restaurant ||
  mongoose.model('Restaurant', restaurantSchema);