import { ObjectId } from 'mongodb'
import { connectDb, closeDb } from './src/lib/db'
const db = await connectDb(), now = new Date(), id = new ObjectId()
await db.collection('users').deleteMany({ email: 'ana@loja-exemplo.com.br' })
await db.collection('users').insertOne({
  _id: id, email: 'ana@loja-exemplo.com.br', name: 'Ana Souza', username: 'ana', avatarURL: '', language: 'pt-BR',
  passwordHash: await Bun.password.hash('senha-de-ensaio-123', { algorithm: 'argon2id' }),
  aiConsent: { version: '2026-11-23', accepted: true, updatedAt: now }, createdAt: now, updatedAt: now,
} as any)
console.log('SEMEADO'); await closeDb(); process.exit(0)
