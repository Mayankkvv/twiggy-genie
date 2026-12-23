import mongoose from 'mongoose';
import { AUDIT_EVENT_TYPES } from '../config/constants.js';

const auditLogSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    source: {
      type: String,
      enum: ['rest', 'mcp', 'agent', 'eval'],
      default: 'rest',
    },
    eventType: {
      type: String,
      enum: AUDIT_EVENT_TYPES,
      required: true,
      index: true,
    },
    message: {
      type: String,
      required: true,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

auditLogSchema.index({ createdAt: -1 });

export default mongoose.models.AuditLog ||
  mongoose.model('AuditLog', auditLogSchema);