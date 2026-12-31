import 'dotenv/config'
import { createHmac, timingSafeEqual, randomUUID } from 'node:crypto'
import express, { type NextFunction, type Request, type Response } from 'express'
import { neon } from '@neondatabase/serverless'

const app = express()
const port = Number(process.env.API_PORT ?? 3001)
const accessToken = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim() ?? ''
const webhookSecret = process.env.MERCADOPAGO_WEBHOOK_SECRET?.trim() ?? ''
const databaseUrl = process.env.DATABASE_URL?.trim() ?? ''
const queueFee = Number(process.env.QUEUE_ENTRY_FEE_BRL ?? '0.10')
const publicBaseUrl = process.env.APP_BASE_URL?.trim().replace(/\/$/, '')
const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase() ?? ''
const adminPassword = process.env.ADMIN_PASSWORD ?? ''
const adminSessionSecret = process.env.ADMIN_SESSION_SECRET?.trim() ?? ''
const sql = databaseUrl ? neon(databaseUrl) : null

app.use(express.json({ limit: '32kb' }))

function constantTimeEqual(value: string, expected: string) {
  const left = Buffer.from(value)
  const right = Buffer.from(expected)
  return left.length === right.length && timingSafeEqual(left, right)
}

function createAdminSession(email: string) {
  const payload = Buffer.from(JSON.stringify({ email, expiresAt: Date.now() + 365 * 24 * 60 * 60 * 1000 })).toString('base64url')
  const signature = createHmac('sha256', adminSessionSecret).update(payload).digest('base64url')
  return `${payload}.${signature}`
}

function getAdminEmail(request: Request) {
  if (adminSessionSecret.length < 32) return null
  const cookie = request.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith('jrbarber_admin='))
  const token = cookie?.slice('jrbarber_admin='.length)
  if (!token) return null
  const [payload, providedSignature] = token.split('.')
  if (!payload || !providedSignature) return null
  const expectedSignature = createHmac('sha256', adminSessionSecret).update(payload).digest('base64url')
  if (!constantTimeEqual(providedSignature, expectedSignature)) return null
  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { email?: string; expiresAt?: number }
    if (!session.email || !session.expiresAt || session.expiresAt < Date.now()) return null
    return session.email
  } catch {
    return null
  }
}

function requireAdmin(request: Request, response: Response, next: NextFunction) {
  if (!getAdminEmail(request)) return response.status(401).json({ error: 'Sua sessão expirou. Entre novamente.' })
  next()
}

type MercadoPagoPayment = {
  id: number
  status: string
  external_reference?: string | null
  point_of_interaction?: {
    transaction_data?: {
      qr_code?: string
      qr_code_base64?: string
      ticket_url?: string
    }
  }
}

async function createQueueTable() {
  if (!sql) return
  await sql`CREATE TABLE IF NOT EXISTS jrbarber_queue_entries (
    id UUID PRIMARY KEY,
    customer_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT NOT NULL,
    service TEXT NOT NULL DEFAULT 'Corte + barba',
    entry_source TEXT NOT NULL DEFAULT 'online' CHECK (entry_source IN ('online', 'presencial')),
    queue_position INTEGER,
    payment_id TEXT UNIQUE,
    payment_status TEXT NOT NULL DEFAULT 'creating',
    queue_status TEXT NOT NULL DEFAULT 'pending_payment'
      CHECK (queue_status IN ('pending_payment', 'waiting', 'serving', 'completed', 'payment_failed')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    paid_at TIMESTAMPTZ,
    serving_started_at TIMESTAMPTZ,
    completed_at TIMESTAMPTZ
  )` 
  await sql`ALTER TABLE jrbarber_queue_entries ADD COLUMN IF NOT EXISTS entry_source TEXT NOT NULL DEFAULT 'online'`
  await sql`ALTER TABLE jrbarber_queue_entries ADD COLUMN IF NOT EXISTS queue_position INTEGER`
  await sql`ALTER TABLE jrbarber_queue_entries ADD COLUMN IF NOT EXISTS serving_started_at TIMESTAMPTZ`
  await sql`UPDATE jrbarber_queue_entries SET serving_started_at = COALESCE(serving_started_at, created_at) WHERE queue_status = 'serving' AND serving_started_at IS NULL`
  await sql`ALTER TABLE jrbarber_queue_entries ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ`
  await sql`CREATE TABLE IF NOT EXISTS jrbarber_settings (id INTEGER PRIMARY KEY CHECK (id = 1), queue_fee_brl NUMERIC(10,2) NOT NULL DEFAULT 0.10, online_open BOOLEAN NOT NULL DEFAULT TRUE, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`
  await sql`INSERT INTO jrbarber_settings (id, queue_fee_brl) VALUES (1, ${Number.isFinite(queueFee) && queueFee > 0 ? queueFee : 0.10}) ON CONFLICT (id) DO NOTHING`
  await sql`CREATE TABLE IF NOT EXISTS jrbarber_services (id UUID PRIMARY KEY, name TEXT NOT NULL, price_brl NUMERIC(10,2) NOT NULL DEFAULT 0, duration_minutes INTEGER NOT NULL DEFAULT 30, active BOOLEAN NOT NULL DEFAULT TRUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`
  await sql`CREATE TABLE IF NOT EXISTS jrbarber_queue_viewers (viewer_id UUID PRIMARY KEY, customer_name TEXT NOT NULL, phone TEXT NOT NULL, first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(), last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW())`
  await sql`CREATE TABLE IF NOT EXISTS jrbarber_queue_viewer_visits (viewer_id UUID PRIMARY KEY, customer_name TEXT NOT NULL, phone TEXT NOT NULL, first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(), last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(), ended_at TIMESTAMPTZ)`
}

function validSignature(dataId: string, requestId: string, signature: string, secret: string) {
  const fields = Object.fromEntries(signature.split(',').map(part => {
    const [key, ...value] = part.trim().split('=')
    return [key, value.join('=')]
  }))
  if (!fields.ts || !fields.v1) return false
  const manifest = `id:${dataId};request-id:${requestId};ts:${fields.ts};`
  const expected = createHmac('sha256', secret).update(manifest).digest()
  let received: Buffer
  try { received = Buffer.from(fields.v1, 'hex') } catch { return false }
  return received.length === expected.length && timingSafeEqual(received, expected)
}

async function syncPayment(paymentId: string) {
  if (!sql || !accessToken) throw new Error('Payment service is not configured')
  const response = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!response.ok) throw new Error('Could not verify payment')
  const payment = await response.json() as MercadoPagoPayment
  if (!payment.external_reference) return payment

  if (payment.status === 'approved') {
    await sql`UPDATE jrbarber_queue_entries
      SET payment_status = 'approved', queue_status = 'waiting', paid_at = COALESCE(paid_at, NOW())
      WHERE id = ${payment.external_reference}::uuid AND payment_id = ${String(payment.id)}`
  } else if (['cancelled', 'rejected', 'refunded', 'charged_back'].includes(payment.status)) {
    await sql`UPDATE jrbarber_queue_entries
      SET payment_status = ${payment.status}, queue_status = 'payment_failed'
      WHERE id = ${payment.external_reference}::uuid AND payment_id = ${String(payment.id)}
        AND queue_status = 'pending_payment'`
  }
  return payment
}

app.get('/api/config', async (_request, response) => {
  if (!sql) return response.json({ queueFeeBrl: Number.isFinite(queueFee) && queueFee > 0 ? queueFee : null, paymentConfigured: Boolean(accessToken), onlineOpen: true, services: [] })
  try {
    const [settings] = await sql`SELECT queue_fee_brl, online_open FROM jrbarber_settings WHERE id = 1`
    const services = await sql`SELECT id, name, price_brl AS price, duration_minutes AS duration FROM jrbarber_services WHERE active = TRUE ORDER BY created_at, name`
    return response.json({ queueFeeBrl: Number(settings?.queue_fee_brl ?? queueFee), paymentConfigured: Boolean(accessToken), onlineOpen: settings?.online_open ?? true, services })
  } catch { return response.status(500).json({ error: 'Não foi possível carregar as configurações.' }) }
})

app.get('/api/queue', async (_request, response) => {
  if (!sql) return response.status(503).json({ error: 'Fila ainda não configurada.' })
  try {
    const rows = await sql`SELECT id, customer_name AS name, service, queue_status AS status, created_at, serving_started_at
      FROM jrbarber_queue_entries
      WHERE queue_status IN ('serving', 'waiting')
      ORDER BY CASE WHEN queue_status = 'serving' THEN 0 ELSE 1 END, queue_position ASC NULLS LAST, COALESCE(paid_at, created_at) ASC`
    return response.json(rows)
  } catch {
    return response.status(500).json({ error: 'Não foi possível carregar a fila.' })
  }
})

app.post('/api/viewers/presence', async (request: Request, response: Response) => {
  if (!sql) return response.status(503).json({ error: 'Presença online ainda não configurada.' })
  const viewerId = typeof request.body?.viewerId === 'string' ? request.body.viewerId : ''
  const name = typeof request.body?.name === 'string' ? request.body.name.trim().slice(0, 120) : ''
  const phone = typeof request.body?.phone === 'string' ? request.body.phone.replace(/\D/g, '').slice(0, 15) : ''
  if (!/^[0-9a-f-]{36}$/i.test(viewerId) || name.length < 2 || phone.length < 10) return response.status(400).json({ error: 'Dados de visualização inválidos.' })
  try {
    await sql`INSERT INTO jrbarber_queue_viewers (viewer_id, customer_name, phone, last_seen)
      VALUES (${viewerId}::uuid, ${name}, ${phone}, NOW())
      ON CONFLICT (viewer_id) DO UPDATE SET customer_name = EXCLUDED.customer_name, phone = EXCLUDED.phone, last_seen = NOW()`
    await sql`INSERT INTO jrbarber_queue_viewer_visits (viewer_id, customer_name, phone)
      VALUES (${viewerId}::uuid, ${name}, ${phone})
      ON CONFLICT (viewer_id) DO UPDATE SET customer_name = EXCLUDED.customer_name, phone = EXCLUDED.phone, last_seen = NOW(), ended_at = NULL`
    return response.sendStatus(204)
  } catch { return response.status(500).json({ error: 'Não foi possível registrar a visualização.' }) }
})

app.post('/api/viewers/presence/leave', async (request: Request, response: Response) => {
  const viewerId = typeof request.body?.viewerId === 'string' ? request.body.viewerId : ''
  if (!sql || !/^[0-9a-f-]{36}$/i.test(viewerId)) return response.sendStatus(204)
  try {
    await sql`UPDATE jrbarber_queue_viewer_visits SET ended_at = COALESCE(ended_at, NOW()), last_seen = NOW() WHERE viewer_id = ${viewerId}::uuid`
    await sql`DELETE FROM jrbarber_queue_viewers WHERE viewer_id = ${viewerId}::uuid`
  } catch { /* A presença expira automaticamente. */ }
  return response.sendStatus(204)
})

app.delete('/api/viewers/presence/:viewerId', async (request, response) => {
  if (!sql) return response.sendStatus(204)
  const viewerId = Array.isArray(request.params.viewerId) ? '' : request.params.viewerId
  if (!/^[0-9a-f-]{36}$/i.test(viewerId)) return response.sendStatus(204)
  try {
    await sql`UPDATE jrbarber_queue_viewer_visits SET ended_at = COALESCE(ended_at, NOW()), last_seen = NOW() WHERE viewer_id = ${viewerId}::uuid`
    await sql`DELETE FROM jrbarber_queue_viewers WHERE viewer_id = ${viewerId}::uuid`
  } catch { /* A presença expira automaticamente. */ }
  return response.sendStatus(204)
})

app.get('/api/admin/session', (request, response) => {
  const email = getAdminEmail(request)
  response.setHeader('Cache-Control', 'no-store')
  return response.json({ authenticated: Boolean(email), email: email ?? undefined })
})

app.post('/api/admin/login', (request: Request, response: Response) => {
  if (!adminEmail || !adminPassword || adminSessionSecret.length < 32) {
    return response.status(503).json({ error: 'Acesso administrativo ainda não foi configurado no servidor.' })
  }
  const email = typeof request.body?.email === 'string' ? request.body.email.trim().toLowerCase() : ''
  const password = typeof request.body?.password === 'string' ? request.body.password : ''
  if (!constantTimeEqual(email, adminEmail) || !constantTimeEqual(password, adminPassword)) {
    return response.status(401).json({ error: 'E-mail ou senha incorretos.' })
  }
  const secure = publicBaseUrl?.startsWith('https://') ? '; Secure' : ''
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Set-Cookie', `jrbarber_admin=${createAdminSession(adminEmail)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000${secure}`)
  return response.json({ email: adminEmail })
})

app.post('/api/admin/logout', (_request, response) => {
  response.setHeader('Set-Cookie', 'jrbarber_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0')
  return response.sendStatus(204)
})

app.get('/api/admin/queue', requireAdmin, async (_request, response) => {
  if (!sql) return response.status(503).json({ error: 'Fila ainda não configurada.' })
  try {
    const rows = await sql`SELECT id, customer_name AS name, phone, email, service, entry_source AS source, queue_status AS status, paid_at, created_at, serving_started_at
      FROM jrbarber_queue_entries
      WHERE queue_status IN ('waiting', 'serving')
      ORDER BY CASE WHEN queue_status = 'serving' THEN 0 ELSE 1 END, queue_position ASC NULLS LAST, COALESCE(paid_at, created_at) ASC`
    return response.json(rows)
  } catch {
    return response.status(500).json({ error: 'Não foi possível carregar o painel.' })
  }
})

app.get('/api/admin/viewers', requireAdmin, async (_request, response) => {
  if (!sql) return response.status(503).json({ error: 'Visualização online ainda não configurada.' })
  try {
    await sql`UPDATE jrbarber_queue_viewer_visits SET ended_at = COALESCE(ended_at, last_seen) WHERE ended_at IS NULL AND last_seen < NOW() - INTERVAL '15 seconds'`
    await sql`DELETE FROM jrbarber_queue_viewers WHERE last_seen < NOW() - INTERVAL '15 seconds'`
    const rows = await sql`SELECT viewer_id, customer_name AS name, phone, last_seen FROM (
        SELECT viewer_id, customer_name, phone, last_seen,
          ROW_NUMBER() OVER (PARTITION BY phone ORDER BY last_seen DESC) AS session_rank
        FROM jrbarber_queue_viewers WHERE last_seen >= NOW() - INTERVAL '15 seconds'
      ) AS active_sessions
      WHERE session_rank = 1 ORDER BY last_seen DESC`
    return response.json(rows)
  } catch { return response.status(500).json({ error: 'Não foi possível carregar as visualizações.' }) }
})

app.get('/api/admin/viewers/history', requireAdmin, async (request, response) => {
  if (!sql) return response.status(503).json({ error: 'Histórico de visitantes ainda não configurado.' })
  const page = Math.max(1, Number.parseInt(String(request.query.page ?? '1'), 10) || 1)
  const pageSize = Math.max(5, Math.min(50, Number.parseInt(String(request.query.pageSize ?? '10'), 10) || 10))
  try {
    await sql`UPDATE jrbarber_queue_viewer_visits SET ended_at = COALESCE(ended_at, last_seen) WHERE ended_at IS NULL AND last_seen < NOW() - INTERVAL '15 seconds'`
    const [countRow] = await sql`SELECT COUNT(*)::int AS total FROM jrbarber_queue_viewer_visits WHERE ended_at IS NOT NULL`
    const visits = await sql`SELECT viewer_id, customer_name AS name, phone, first_seen, last_seen, ended_at
      FROM jrbarber_queue_viewer_visits WHERE ended_at IS NOT NULL
      ORDER BY first_seen DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`
    return response.json({ visits, total: Number(countRow?.total ?? 0), page, pageSize })
  } catch { return response.status(500).json({ error: 'Não foi possível carregar o histórico de visitantes.' }) }
})

app.get('/api/admin/history', requireAdmin, async (request, response) => {
  if (!sql) return response.status(503).json({ error: 'Histórico ainda não configurado.' })
  const page = Math.max(1, Number.parseInt(String(request.query.page ?? '1'), 10) || 1)
  const pageSize = Math.max(5, Math.min(50, Number.parseInt(String(request.query.pageSize ?? '10'), 10) || 10))
  const name = typeof request.query.name === 'string' ? request.query.name.trim().slice(0, 100) : ''
  const source = request.query.source === 'online' || request.query.source === 'presencial' ? request.query.source : ''
  const fromDate = typeof request.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(request.query.from) ? request.query.from : ''
  const toDate = typeof request.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(request.query.to) ? request.query.to : ''
  try {
    const [countRow] = await sql`SELECT COUNT(*)::int AS total FROM jrbarber_queue_entries
      WHERE queue_status = 'completed' AND completed_at IS NOT NULL
        AND (${name} = '' OR customer_name ILIKE ${`%${name}%`})
        AND (${source} = '' OR entry_source = ${source})
        AND (${fromDate} = '' OR completed_at >= ${fromDate}::date)
        AND (${toDate} = '' OR completed_at < (${toDate}::date + INTERVAL '1 day'))`
    const rows = await sql`SELECT id, customer_name AS name, phone, email, service, entry_source AS source, paid_at, completed_at
      FROM jrbarber_queue_entries
      WHERE queue_status = 'completed' AND completed_at IS NOT NULL
        AND (${name} = '' OR customer_name ILIKE ${`%${name}%`})
        AND (${source} = '' OR entry_source = ${source})
        AND (${fromDate} = '' OR completed_at >= ${fromDate}::date)
        AND (${toDate} = '' OR completed_at < (${toDate}::date + INTERVAL '1 day'))
      ORDER BY completed_at DESC LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`
    return response.json({ entries: rows, total: Number(countRow?.total ?? 0), page, pageSize })
  } catch {
    return response.status(500).json({ error: 'Não foi possível carregar o histórico.' })
  }
})

app.get('/api/admin/dashboard', requireAdmin, async (_request, response) => {
  if (!sql) return response.status(503).json({ error: 'Dashboard ainda não configurado.' })
  try {
    const [sources, hours, daily] = await Promise.all([
      sql`SELECT entry_source AS source, COUNT(*)::int AS count
        FROM jrbarber_queue_entries
        WHERE queue_status IN ('waiting', 'serving', 'completed')
          AND COALESCE(paid_at, created_at) >= date_trunc('week', NOW())
        GROUP BY entry_source`,
      sql`SELECT EXTRACT(HOUR FROM COALESCE(paid_at, created_at))::int AS hour, COUNT(*)::int AS count
        FROM jrbarber_queue_entries
        WHERE queue_status IN ('waiting', 'serving', 'completed')
          AND COALESCE(paid_at, created_at) >= date_trunc('week', NOW())
        GROUP BY EXTRACT(HOUR FROM COALESCE(paid_at, created_at))
        ORDER BY hour`,
      sql`SELECT days.day::date AS day, COUNT(entries.id)::int AS count
        FROM generate_series(date_trunc('day', NOW()) - INTERVAL '6 days', date_trunc('day', NOW()), INTERVAL '1 day') AS days(day)
        LEFT JOIN jrbarber_queue_entries AS entries
          ON entries.queue_status = 'completed'
          AND entries.completed_at >= days.day
          AND entries.completed_at < days.day + INTERVAL '1 day'
        GROUP BY days.day
        ORDER BY days.day`,
    ])
    const sourceCounts = { online: 0, presencial: 0 }
    for (const row of sources) {
      if (row.source === 'online') sourceCounts.online = Number(row.count)
      if (row.source === 'presencial') sourceCounts.presencial = Number(row.count)
    }
    const days = daily.map(row => ({ day: row.day, count: Number(row.count) }))
    return response.json({ sources: sourceCounts, hours: hours.map(row => ({ hour: Number(row.hour), count: Number(row.count) })), days, weekTotal: days.reduce((total, row) => total + row.count, 0) })
  } catch {
    return response.status(500).json({ error: 'Não foi possível carregar os indicadores.' })
  }
})

app.get('/api/admin/control', requireAdmin, async (_request, response) => {
  if (!sql) return response.status(503).json({ error: 'Controle ainda não configurado.' })
  try {
    const [settings] = await sql`SELECT queue_fee_brl, online_open FROM jrbarber_settings WHERE id = 1`
    const services = await sql`SELECT id, name, price_brl AS price, duration_minutes AS duration, active FROM jrbarber_services ORDER BY created_at, name`
    return response.json({ queueFeeBrl: Number(settings?.queue_fee_brl ?? queueFee), onlineOpen: settings?.online_open ?? true, services })
  } catch { return response.status(500).json({ error: 'Não foi possível carregar o controle.' }) }
})

app.patch('/api/admin/control', requireAdmin, async (request: Request, response: Response) => {
  if (!sql) return response.status(503).json({ error: 'Controle ainda não configurado.' })
  const fee = Number(request.body?.queueFeeBrl)
  const onlineOpen = request.body?.onlineOpen
  if (!Number.isFinite(fee) || fee < 0.01 || fee > 1000 || typeof onlineOpen !== 'boolean') return response.status(400).json({ error: 'Informe uma taxa válida e a disponibilidade da fila.' })
  try {
    await sql`UPDATE jrbarber_settings SET queue_fee_brl = ${fee.toFixed(2)}, online_open = ${onlineOpen}, updated_at = NOW() WHERE id = 1`
    return response.json({ queueFeeBrl: fee, onlineOpen })
  } catch { return response.status(500).json({ error: 'Não foi possível salvar as configurações.' }) }
})

app.post('/api/admin/services', requireAdmin, async (request: Request, response: Response) => {
  if (!sql) return response.status(503).json({ error: 'Serviços ainda não configurados.' })
  const name = typeof request.body?.name === 'string' ? request.body.name.trim().slice(0, 80) : ''
  const price = Number(request.body?.price)
  const duration = Number(request.body?.duration)
  if (name.length < 2 || !Number.isFinite(price) || price < 0 || price > 10000 || !Number.isInteger(duration) || duration < 5 || duration > 480) return response.status(400).json({ error: 'Confira nome, preço e duração do serviço.' })
  try {
    const [service] = await sql`INSERT INTO jrbarber_services (id, name, price_brl, duration_minutes) VALUES (${randomUUID()}::uuid, ${name}, ${price.toFixed(2)}, ${duration}) RETURNING id, name, price_brl AS price, duration_minutes AS duration, active`
    return response.status(201).json(service)
  } catch { return response.status(500).json({ error: 'Não foi possível cadastrar o serviço.' }) }
})

app.patch('/api/admin/services/:serviceId', requireAdmin, async (request: Request, response: Response) => {
  if (!sql) return response.status(503).json({ error: 'Serviços ainda não configurados.' })
  const serviceId = Array.isArray(request.params.serviceId) ? '' : request.params.serviceId
  const name = typeof request.body?.name === 'string' ? request.body.name.trim().slice(0, 80) : ''
  const price = Number(request.body?.price)
  const duration = Number(request.body?.duration)
  const active = request.body?.active
  if (!/^[0-9a-f-]{36}$/i.test(serviceId) || name.length < 2 || !Number.isFinite(price) || price < 0 || !Number.isInteger(duration) || duration < 5 || duration > 480 || typeof active !== 'boolean') return response.status(400).json({ error: 'Confira os dados do serviço.' })
  try {
    const rows = await sql`UPDATE jrbarber_services SET name = ${name}, price_brl = ${price.toFixed(2)}, duration_minutes = ${duration}, active = ${active} WHERE id = ${serviceId}::uuid RETURNING id`
    if (!rows.length) return response.status(404).json({ error: 'Serviço não encontrado.' })
    return response.json({ ok: true })
  } catch { return response.status(500).json({ error: 'Não foi possível atualizar o serviço.' }) }
})

app.post('/api/admin/queue', requireAdmin, async (request: Request, response: Response) => {
  if (!sql) return response.status(503).json({ error: 'Fila ainda não configurada.' })
  const name = typeof request.body?.name === 'string' ? request.body.name.trim() : ''
  const phone = typeof request.body?.phone === 'string' ? request.body.phone.replace(/\D/g, '') : ''
  const service = typeof request.body?.service === 'string' ? request.body.service.trim() : ''
  if (name.length < 2 || phone.length < 10 || service.length < 2) {
    return response.status(400).json({ error: 'Informe nome, telefone e serviço válidos.' })
  }
  try {
    const [entry] = await sql`INSERT INTO jrbarber_queue_entries
      (id, customer_name, phone, email, service, entry_source, payment_status, queue_status)
      VALUES (${randomUUID()}::uuid, ${name}, ${phone}, '', ${service}, 'presencial', 'in_person', 'waiting')
      RETURNING id`
    return response.status(201).json({ id: entry.id })
  } catch {
    return response.status(500).json({ error: 'Não foi possível adicionar o cliente presencial.' })
  }
})

app.put('/api/admin/queue/reorder', requireAdmin, async (request: Request, response: Response) => {
  if (!sql) return response.status(503).json({ error: 'Fila ainda não configurada.' })
  const waitingIds = request.body?.waitingIds
  if (!Array.isArray(waitingIds) || waitingIds.length > 300 || waitingIds.some(id => typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) || new Set(waitingIds).size !== waitingIds.length) {
    return response.status(400).json({ error: 'Ordem da fila inválida.' })
  }
  try {
    const waitingRows = await sql`SELECT id FROM jrbarber_queue_entries WHERE queue_status = 'waiting'`
    const currentIds = new Set(waitingRows.map(row => String(row.id)))
    if (waitingIds.length !== currentIds.size || waitingIds.some(id => !currentIds.has(id))) {
      return response.status(409).json({ error: 'A fila mudou. Atualize a lista e tente reorganizar novamente.' })
    }
    for (const [index, id] of waitingIds.entries()) {
      await sql`UPDATE jrbarber_queue_entries SET queue_position = ${index + 1} WHERE id = ${id}::uuid AND queue_status = 'waiting'`
    }
    return response.json({ ok: true })
  } catch { return response.status(500).json({ error: 'Não foi possível salvar a nova ordem.' }) }
})

app.patch('/api/admin/queue/:entryId', requireAdmin, async (request: Request, response: Response) => {
  if (!sql) return response.status(503).json({ error: 'Fila ainda não configurada.' })
  const entryId = Array.isArray(request.params.entryId) ? '' : request.params.entryId
  const status = request.body?.status
  if (!/^[0-9a-f-]{36}$/i.test(entryId) || !['serving', 'completed'].includes(status)) {
    return response.status(400).json({ error: 'Ação inválida.' })
  }
  try {
    const priorStatus = status === 'serving' ? 'waiting' : 'serving'
    if (status === 'completed' && request.body?.advanceNext === true) {
      const result = await sql`WITH completed AS (
          UPDATE jrbarber_queue_entries
          SET queue_status = 'completed', completed_at = NOW()
          WHERE id = ${entryId}::uuid AND queue_status = 'serving'
          RETURNING id
        ), next_waiting AS (
          SELECT id FROM jrbarber_queue_entries
          WHERE queue_status = 'waiting' AND EXISTS (SELECT 1 FROM completed)
          ORDER BY COALESCE(paid_at, created_at) ASC
          LIMIT 1 FOR UPDATE SKIP LOCKED
        ), advanced AS (
          UPDATE jrbarber_queue_entries AS entries
          SET queue_status = 'serving', serving_started_at = NOW()
          FROM next_waiting
          WHERE entries.id = next_waiting.id AND entries.queue_status = 'waiting'
          RETURNING entries.id
        )
        SELECT completed.id, (SELECT id FROM advanced) AS next_entry_id FROM completed`
      if (!result.length) return response.status(409).json({ error: 'O atendimento mudou. Atualize a fila e tente novamente.' })
      return response.json({ ok: true, nextEntryId: result[0].next_entry_id ?? null })
    }
    const updated = await sql`UPDATE jrbarber_queue_entries
      SET queue_status = ${status},
        serving_started_at = CASE WHEN ${status} = 'serving' THEN NOW() ELSE serving_started_at END,
        completed_at = CASE WHEN ${status} = 'completed' THEN NOW() ELSE completed_at END
      WHERE id = ${entryId}::uuid AND queue_status = ${priorStatus} RETURNING id`
    if (!updated.length) return response.status(409).json({ error: 'O status do atendimento mudou. Atualize a fila e tente novamente.' })
    return response.json({ ok: true })
  } catch {
    return response.status(500).json({ error: 'Não foi possível atualizar o atendimento.' })
  }
})

app.post('/api/payments/pix', async (request: Request, response: Response) => {
  const name = typeof request.body?.name === 'string' ? request.body.name.trim() : ''
  const phone = typeof request.body?.phone === 'string' ? request.body.phone.replace(/\D/g, '') : ''
  const email = typeof request.body?.email === 'string' ? request.body.email.trim().toLowerCase() : ''
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)

  if (name.length < 2 || phone.length < 10 || !emailValid) {
    return response.status(400).json({ error: 'Informe nome, celular e e-mail válidos.' })
  }
  const serviceId = typeof request.body?.serviceId === 'string' ? request.body.serviceId : ''
  if (!/^[0-9a-f-]{36}$/i.test(serviceId)) return response.status(400).json({ error: 'Selecione um serviço disponível.' })
  if (!sql || !accessToken) {
    return response.status(503).json({ error: 'O pagamento Pix ainda não está configurado.' })
  }

  const [settings] = await sql`SELECT queue_fee_brl, online_open FROM jrbarber_settings WHERE id = 1`
  const currentQueueFee = Number(settings?.queue_fee_brl ?? queueFee)
  if (!settings?.online_open) return response.status(403).json({ error: 'A entrada remota está pausada no momento. Tente novamente mais tarde ou venha à barbearia.' })
  const [selectedService] = await sql`SELECT name FROM jrbarber_services WHERE id = ${serviceId}::uuid AND active = TRUE LIMIT 1`
  if (!selectedService) return response.status(400).json({ error: 'Selecione um serviço disponível.' })
  if (!Number.isFinite(currentQueueFee) || currentQueueFee <= 0) return response.status(503).json({ error: 'A taxa da fila ainda não está configurada.' })

  const entryId = randomUUID()
  const [firstName, ...lastNames] = name.split(/\s+/)
  try {
    await sql`INSERT INTO jrbarber_queue_entries (id, customer_name, phone, email, service, payment_status)
      VALUES (${entryId}::uuid, ${name}, ${phone}, ${email}, ${selectedService.name}, 'creating')`

    const paymentBody: Record<string, unknown> = {
      transaction_amount: Number(currentQueueFee.toFixed(2)),
      description: `Entrada remota na fila JRBarber · ${selectedService.name}`,
      payment_method_id: 'pix',
      external_reference: entryId,
      payer: { email, first_name: firstName, last_name: lastNames.join(' ') || firstName },
    }
    if (publicBaseUrl?.startsWith('https://') && webhookSecret) {
      paymentBody.notification_url = `${publicBaseUrl}/api/webhooks/mercadopago`
    }

    const mpResponse = await fetch('https://api.mercadopago.com/v1/payments', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'X-Idempotency-Key': entryId,
      },
      body: JSON.stringify(paymentBody),
    })
    if (!mpResponse.ok) {
      await sql`UPDATE jrbarber_queue_entries SET payment_status = 'failed', queue_status = 'payment_failed' WHERE id = ${entryId}::uuid`
      return response.status(502).json({ error: 'O Mercado Pago não conseguiu criar o Pix. Confira os dados da sua conta e tente novamente.' })
    }

    const payment = await mpResponse.json() as MercadoPagoPayment
    const transaction = payment.point_of_interaction?.transaction_data
    if (!payment.id || !transaction?.qr_code || !transaction.qr_code_base64) {
      await sql`UPDATE jrbarber_queue_entries SET payment_status = 'failed', queue_status = 'payment_failed' WHERE id = ${entryId}::uuid`
      return response.status(502).json({ error: 'O Mercado Pago não retornou os dados do Pix.' })
    }

    await sql`UPDATE jrbarber_queue_entries SET payment_id = ${String(payment.id)}, payment_status = ${payment.status} WHERE id = ${entryId}::uuid`
    return response.status(201).json({
      entryId,
      paymentId: String(payment.id),
      status: payment.status,
      amount: Number(currentQueueFee.toFixed(2)),
      qrCode: transaction.qr_code,
      qrCodeBase64: transaction.qr_code_base64,
      ticketUrl: transaction.ticket_url ?? null,
    })
  } catch {
    return response.status(500).json({ error: 'Não foi possível iniciar o pagamento agora.' })
  }
})

app.get('/api/payments/:entryId', async (request, response) => {
  if (!sql || !accessToken) return response.status(503).json({ error: 'O pagamento Pix ainda não está configurado.' })
  const entryId = request.params.entryId
  if (!/^[0-9a-f-]{36}$/i.test(entryId)) return response.status(400).json({ error: 'Identificador inválido.' })
  try {
    const rows = await sql`SELECT payment_id, payment_status, queue_status FROM jrbarber_queue_entries WHERE id = ${entryId}::uuid LIMIT 1`
    const entry = rows[0]
    if (!entry?.payment_id) return response.status(404).json({ error: 'Pagamento não encontrado.' })
    const payment = await syncPayment(String(entry.payment_id))
    const updated = await sql`SELECT queue_status FROM jrbarber_queue_entries WHERE id = ${entryId}::uuid LIMIT 1`
    return response.json({ status: payment.status, queueStatus: updated[0]?.queue_status ?? entry.queue_status })
  } catch {
    return response.status(502).json({ error: 'Não foi possível consultar o pagamento.' })
  }
})

app.post('/api/webhooks/mercadopago', async (request, response) => {
  const dataId = String(request.query['data.id'] ?? request.body?.data?.id ?? '')
  const signature = request.header('x-signature') ?? ''
  const requestId = request.header('x-request-id') ?? ''
  if (!webhookSecret || !dataId || !requestId || !validSignature(dataId, requestId, signature, webhookSecret)) {
    return response.sendStatus(401)
  }
  try {
    await syncPayment(dataId)
    return response.sendStatus(200)
  } catch {
    return response.sendStatus(500)
  }
})

void createQueueTable()
  .then(() => console.log('JRBarber database initialized.'))
  .catch(() => console.error('JRBarber database initialization failed. Check DATABASE_URL.'))

if (!process.env.VERCEL) {
  app.listen(port, () => console.log(`JRBarber API listening on ${port}`))
}

export default app
