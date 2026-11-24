import jwt from 'jsonwebtoken';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
  res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const JWT_SECRET = process.env.JWT_SECRET;
  if (!JWT_SECRET) {
    return res.status(503).json({ error: 'Server configuration error: JWT_SECRET is not configured' });
  }

  const action = req.query.action || (req.url.includes('pay') ? 'pay' : 'balance');

  // 1. Ambil Authorization Header (Token)
  const authHeader = req.headers.authorization || req.headers.Authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized, missing or invalid token format' });
  }

  const token = authHeader.split(' ')[1];
  let userId;

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    userId = decoded.userId;
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  if (action === 'balance') {
    if (req.method !== 'GET') {
      return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
      const firebaseProjectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;
      if (!firebaseProjectId) {
        return res.status(503).json({ error: 'Server configuration error: FIREBASE_PROJECT_ID is not configured' });
      }
      const firestoreUrl = `https://firestore.googleapis.com/v1/projects/${firebaseProjectId}/databases/(default)/documents/users/${userId}`;
      const fbRes = await fetch(firestoreUrl);
      if (!fbRes.ok) {
        throw new Error("User not found in database");
      }
      const userDoc = await fbRes.json();
      const bmcField = userDoc.fields?.bmcBalance;
      const currentBalance = bmcField ? (parseFloat(bmcField.doubleValue || bmcField.integerValue || 0)) : 0;
      const userName = userDoc.fields?.name ? userDoc.fields.name.stringValue : 'BaMboo User';
      const walletAddress = userDoc.fields?.walletAddress ? userDoc.fields.walletAddress.stringValue : '';

      return res.status(200).json({
        success: true,
        balance: currentBalance,
        symbol: "BMC",
        userId: userId,
        userName: userName,
        walletAddress: walletAddress
      });
    } catch (error) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
  }

  if (action === 'pay') {
    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method not allowed' });
    }

    try {
      const { amount } = req.body || {};
      if (!amount || amount <= 0) {
        return res.status(400).json({ error: 'Invalid amount' });
      }

      return res.status(200).json({
        success: true,
        message: "Payment successful",
        tx_id: `tx_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        amount_deducted: amount,
        userId: userId
      });
    } catch (error) {
      return res.status(400).json({ success: false, message: error.message });
    }
  }

  return res.status(404).json({ error: 'Action not found' });
}
