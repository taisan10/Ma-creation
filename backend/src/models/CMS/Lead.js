import mongoose from "mongoose";
const schema = new mongoose.Schema(
  {
    name: { type: String, trim: true, maxLength: 80, default: "" },
    email: { type: String, lowercase: true, trim: true, default: "" },
    phone: { type: String, required: true, trim: true },
    company: { type: String, trim: true, maxLength: 120, default: "" },
    business: { type: String, trim: true, maxLength: 120, default: "" },
    location: { type: String, trim: true, maxLength: 120, default: "" },
    category: { type: String, trim: true, maxLength: 80, default: "" },
    need: { type: String, trim: true, maxLength: 80, default: "" },
    experience: { type: String, trim: true, maxLength: 40, default: "" },
    message: { type: String, trim: true, maxLength: 1000 },
    type: { type: String, enum: ["demo", "callback"], required: true },
    status: {
      type: String,
      enum: ["new", "contacted", "closed"],
      default: "new",
    },
  },
  { timestamps: true },
);
export default mongoose.model("Lead", schema);
