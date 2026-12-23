import mongoose from 'mongoose';
import { ALLERGENS, CITIES, CITY_CENTERS, DIETS } from '../config/constants.js';

const locationSchema = new mongoose.Schema(
  {
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    isEvalUser: {
      type: Boolean,
      default: false,
      index: true,
    },
    profile: {
      city: {
        type: String,
        enum: CITIES,
        required: true,
        default: 'Bengaluru',
      },
      address: {
        type: String,
        trim: true,
        default: 'City Center',
      },
      location: {
        type: locationSchema,
        default: function () {
          return CITY_CENTERS[this.profile?.city] || CITY_CENTERS.Bengaluru;
        },
      },
      diet: {
        type: String,
        enum: DIETS,
        required: true,
        default: 'veg',
      },
      allergens: {
        type: [String],
        enum: ALLERGENS,
        default: [],
      },
      budget: {
        type: Number,
        min: 50,
        max: 50000,
        default: 500,
      },
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

export default mongoose.models.User || mongoose.model('User', userSchema);