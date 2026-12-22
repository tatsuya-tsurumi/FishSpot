const mongoose = require('mongoose');
const {Schema } = mongoose;

//スキーマの定義
const spotSchema = new Schema({
  title: String,
  deletionPending: Boolean,
  sourceType: String,
  images: [
    {
      url: String,
      filename: String
    }
  ],
  location: String,
  aim: String,
  description: String,
  author: {
    type: Schema.Types.ObjectId,
    ref: 'User'
  },
  reviews: [
    {
      type: Schema.Types.ObjectId,
      ref: 'Review'
    }
  ],
  geometry: {
    type: {
      type: String, 
      enum: ['Point'], 
      required: true
    },
    coordinates: {
      type: [Number],
      required: true
    }
  }
});

//他のファイルでも使えるようにexport
module.exports = mongoose.model("Spot", spotSchema);
