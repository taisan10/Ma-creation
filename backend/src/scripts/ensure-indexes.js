import { connectDB, disconnectDB } from '../config/db.js'
import Payment from '../models/LMS/Payment.js'
import User from '../models/AUTH/User.js'
import RefreshToken from '../models/AUTH/RefreshToken.js'
import RefundTicket from '../models/LMS/RefundTicket.js'

async function ensureHighConcurrencyIndexes() {
 
  await connectDB()

  // 1. Payment: Entitlement and access check optimization
  await Payment.collection.createIndex(
    { user: 1,  status: 1, plan: 1 },
    { name: 'idx_payment_entitlement', background: true }
  )
 
  

  // 3. RefreshToken: Session termination & revocation optimization

  await RefreshToken.collection.createIndex(
    { userId: 1, isRevoked: 1 },
    { name: 'idx_refreshtoken_user_revoked', background: true }
  )

   await User.collection.createIndex(
    { unverifiedExpiresAt: 1 },
    {
      name: 'idx_user_unverified_ttl',
      expireAfterSeconds: 0,
      partialFilterExpression: { isEmailVerified: false },
      background: true,
    }
  )
  
  
  await User.collection.createIndex(
    { createdAt: 1 },
    {
      name: 'idx_user_verified_created_at',
      partialFilterExpression: { isEmailVerified: true },
      background: true,
    },
  )
  
    await Payment.collection.createIndex(
      { createdAt: 1, amount: 1 },
      {
        name: 'idx_payment_paid_stats',
        partialFilterExpression: { status: 'paid' },
        background: true,
      },
    )

    await RefundTicket.collection.createIndex(
  { payment: 1 },
  {
    name: 'idx_refund_active_unique',
    unique: true,
    partialFilterExpression: {
      status: { $in: ['pending_review', 'processing', 'approved'] },
    },
    background: true,
  },
)


  
  await disconnectDB()
}

ensureHighConcurrencyIndexes().catch(err => {
  process.exit(1)
})

