import { useEffect, useState, type FormEvent } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BadgeCheck, BarChart3, Check, Clock3, Eye, EyeOff, History, ListOrdered, LockKeyhole, LogOut, Mail, Phone, Play, RefreshCw, Scissors, ShieldCheck, UserRound, UserPlus, Users, Settings2, Plus, Save, GripVertical } from 'lucide-react'

type View = 'login' | 'queue' | 'admin-login' | 'admin-panel'
type QueueEntry = { id: string; name: string; service: string; status: 'waiting' | 'serving'; created_at: string; serving_started_at?: string | null }
type AdminQueueEntry = { id: string; name: string; phone: string; email: string; service: string; source: 'online' | 'presencial'; paid_at: string | null; status: 'waiting' | 'serving' | 'completed'; created_at?: string; serving_started_at?: string | null }
type AdminHistoryEntry = AdminQueueEntry & { completed_at: string }
type AdminSection = 'dashboard' | 'queue' | 'history' | 'control' | 'viewers'
type QueueViewer = { viewer_id: string; name: string; phone: string; last_seen: string }
type ViewerVisit = { viewer_id: string; name: string; phone: string; first_seen: string; last_seen: string; ended_at: string | null }
type QueueConfirmation = { type: 'finish'; entry: AdminQueueEntry } | { type: 'reorder'; draggedId: string; targetId: string; name: string; position: number }
type ServiceOption = { id: string; name: string; price: number; duration: number; active?: boolean }
type ControlData = { queueFeeBrl: number; onlineOpen: boolean; services: ServiceOption[] }
type AdminStats = { sources: { online: number; presencial: number }; hours: { hour: number; count: number }[]; days: { day: string; count: number }[]; weekTotal: number }
type PixCheckout = { entryId: string; paymentId: string; status: string; amount: number; qrCode: string; qrCodeBase64: string; ticketUrl: string | null }

const CLIENT_PROFILE_KEY = 'jrbarber-client-profile'
const CLIENT_QUEUE_ENTRY_KEY = 'jrbarber-queue-entry'

function readClientProfile() {
  try {
    const profile = JSON.parse(window.localStorage.getItem(CLIENT_PROFILE_KEY) ?? 'null') as { name?: unknown; phone?: unknown } | null
    if (typeof profile?.name === 'string' && typeof profile.phone === 'string') return { name: profile.name, phone: profile.phone }
  } catch { /* Ignore invalid or unavailable local storage. */ }
  return { name: '', phone: '' }
}

function saveClientProfile(name: string, phone: string) {
  try { window.localStorage.setItem(CLIENT_PROFILE_KEY, JSON.stringify({ name, phone })) } catch { /* The form remains usable when storage is unavailable. */ }
}

const money = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value)
const elapsedTime = (startedAt: string | null | undefined, now: number) => {
  if (!startedAt) return 'iniciando'
  const totalSeconds = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return `${hours ? `${hours}h ` : ''}${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`
}
const demoStats = (): AdminStats => {
  const today = new Date()
  const counts = [4, 5, 7, 3, 4, 6, 6]
  const days = counts.map((count, index) => {
    const day = new Date(today)
    day.setDate(today.getDate() - (6 - index))
    return { day: day.toISOString(), count }
  })
  return { sources: { online: 24, presencial: 11 }, hours: [1, 2, 3, 5, 4, 5, 4, 3, 4, 2, 1, 0, 1].map((count, index) => ({ hour: index + 8, count })), days, weekTotal: 35 }
}
const demoQueueEntries: AdminQueueEntry[] = [
  { id: 'demo-serving', name: 'Marcos Costa', phone: '(71) 99912-4001', email: 'marcos.demo@example.com', service: 'Corte + barba', source: 'online', paid_at: new Date().toISOString(), serving_started_at: new Date(Date.now() - 18 * 60 * 1000).toISOString(), status: 'serving' },
  { id: 'demo-waiting-1', name: 'Rafael Lima', phone: '(71) 99912-4002', email: '', service: 'Corte degradê', source: 'presencial', paid_at: null, status: 'waiting' },
  { id: 'demo-waiting-2', name: 'André Ferreira', phone: '(71) 99912-4003', email: 'andre.demo@example.com', service: 'Barba completa', source: 'online', paid_at: new Date().toISOString(), status: 'waiting' },
  { id: 'demo-waiting-3', name: 'Thiago Oliveira', phone: '(71) 99912-4004', email: '', service: 'Corte clássico', source: 'presencial', paid_at: null, status: 'waiting' },
  { id: 'demo-waiting-4', name: 'Bruno Santos', phone: '(71) 99912-4005', email: 'bruno.demo@example.com', service: 'Corte + barba', source: 'online', paid_at: new Date().toISOString(), status: 'waiting' },
  { id: 'demo-waiting-5', name: 'Felipe Nascimento', phone: '(71) 99912-4006', email: '', service: 'Barba completa', source: 'presencial', paid_at: null, status: 'waiting' },
  { id: 'demo-waiting-6', name: 'Caio Ribeiro', phone: '(71) 99912-4007', email: 'caio.demo@example.com', service: 'Corte degradê', source: 'online', paid_at: new Date().toISOString(), status: 'waiting' },
  { id: 'demo-waiting-7', name: 'Eduardo Almeida', phone: '(71) 99912-4008', email: '', service: 'Corte', source: 'presencial', paid_at: null, status: 'waiting' },
  { id: 'demo-waiting-8', name: 'Vinícius Rocha', phone: '(71) 99912-4009', email: 'vinicius.demo@example.com', service: 'Corte + barba', source: 'online', paid_at: new Date().toISOString(), status: 'waiting' },
  { id: 'demo-waiting-9', name: 'Gustavo Martins', phone: '(71) 99912-4010', email: '', service: 'Barba completa', source: 'presencial', paid_at: null, status: 'waiting' },
  { id: 'demo-waiting-10', name: 'Daniel Ferreira', phone: '(71) 99912-4011', email: 'daniel.demo@example.com', service: 'Corte clássico', source: 'online', paid_at: new Date().toISOString(), status: 'waiting' },
  { id: 'demo-waiting-11', name: 'Leonardo Souza', phone: '(71) 99912-4012', email: '', service: 'Corte degradê', source: 'presencial', paid_at: null, status: 'waiting' },
  { id: 'demo-waiting-12', name: 'Matheus Carvalho', phone: '(71) 99912-4013', email: 'matheus.demo@example.com', service: 'Corte + barba', source: 'online', paid_at: new Date().toISOString(), status: 'waiting' },
  { id: 'demo-waiting-13', name: 'Igor Barbosa', phone: '(71) 99912-4014', email: '', service: 'Corte', source: 'presencial', paid_at: null, status: 'waiting' },
  { id: 'demo-waiting-14', name: 'Samuel Lopes', phone: '(71) 99912-4015', email: 'samuel.demo@example.com', service: 'Barba completa', source: 'online', paid_at: new Date().toISOString(), status: 'waiting' },
]
const demoPublicQueueEntries: QueueEntry[] = demoQueueEntries.map((entry, index) => ({
  id: entry.id,
  name: entry.name,
  service: entry.service,
  status: entry.status === 'serving' ? 'serving' : 'waiting',
  created_at: new Date(Date.now() - index * 8 * 60 * 1000).toISOString(),
  serving_started_at: entry.serving_started_at,
}))
const demoHistoryEntries: AdminHistoryEntry[] = [
  { ...demoQueueEntries[0], id: 'demo-done-1', name: 'Pedro Henrique', status: 'completed', completed_at: new Date(Date.now() - 86400000).toISOString() },
  { ...demoQueueEntries[1], id: 'demo-done-2', name: 'Lucas Almeida', status: 'completed', completed_at: new Date(Date.now() - 2 * 86400000).toISOString() },
  { ...demoQueueEntries[2], id: 'demo-done-3', name: 'Gabriel Souza', status: 'completed', completed_at: new Date(Date.now() - 3 * 86400000).toISOString() },
]

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <a className={`brand-lockup ${compact ? 'brand-compact' : ''}`} href="#inicio" aria-label="JRBarber início">
      <span className="brand-monogram" aria-hidden="true">JR</span>
      <span className="brand-name"><span>BARBER</span></span>
    </a>
  )
}

function Intro({ onFinish }: { onFinish: () => void }) {
  const [showScissors, setShowScissors] = useState(false)
  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reducedMotion) {
      const timer = window.setTimeout(onFinish, 0)
      return () => window.clearTimeout(timer)
    }
    const scissorsTimer = window.setTimeout(() => setShowScissors(true), 1450)
    const finishTimer = window.setTimeout(onFinish, 3360)
    return () => {
      window.clearTimeout(scissorsTimer)
      window.clearTimeout(finishTimer)
    }
  }, [onFinish])

  return (
    <div className="intro-screen" role="status" aria-label="JRBarber">
      <div className="intro-orbit" />
      <img className={`intro-gif ${showScissors ? 'intro-reveal-done' : ''}`} src="/media/jrbarber-reveal.webp" alt="" />
      <img className={`intro-final-scissors ${showScissors ? 'active' : ''}`} src="/media/jrbarber-queue-loading.webp" alt="" />
      <div className="intro-identity"><Brand /><span>BARBER HOUSE <i>·</i> EST. 2018</span></div>
      <span className="intro-caption">CUIDADO. PRECISÃO. PRESENÇA.</span>
    </div>
  )
}

function QueueLoading() {
  return <div className="queue-loading" role="status" aria-label="Carregando fila"><img src="/media/jrbarber-queue-loading.webp" alt="" /><div className="loading-track"><span /></div></div>
}

function Login({ onEnter, onAdmin }: { onEnter: (name: string, phone: string) => void; onAdmin: () => void }) {
  const [savedProfile] = useState(readClientProfile)
  const [name, setName] = useState(savedProfile.name)
  const [phone, setPhone] = useState(savedProfile.phone)
  const [nameError, setNameError] = useState('')
  const [phoneError, setPhoneError] = useState('')

  function formatPhone(value: string) {
    const digits = value.replace(/\D/g, '').slice(0, 11)
    if (digits.length > 6) return `(${digits.slice(0, 2)}) ${digits.slice(2, digits.length > 10 ? 7 : 6)}-${digits.slice(digits.length > 10 ? 7 : 6)}`
    if (digits.length > 2) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`
    return digits
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const digits = phone.replace(/\D/g, '')
    if (name.trim().length < 2) {
      setNameError('Digite seu nome completo.')
      return
    }
    setNameError('')
    if (digits.length < 10) {
      setPhoneError('Digite um número de telefone válido.')
      return
    }
    setPhoneError('')
    saveClientProfile(name.trim(), phone)
    onEnter(name.trim(), phone)
  }

  return (
    <main className="login-scene min-h-screen relative isolate flex items-center px-5 py-10 sm:px-10 lg:px-20">
      <div className="login-photo" aria-hidden="true" />
      <div className="login-shade" aria-hidden="true" />
      <div className="login-layout relative z-10 mx-auto grid w-full max-w-6xl items-center gap-12 lg:grid-cols-[minmax(340px,440px)_1fr]">
        <section className="login-card" id="login">
          <div className="login-card-top"><Brand compact /><span className="secure-note"><ShieldCheck size={14} /> ACESSO SEGURO</span></div>
          <div className="login-copy">
            <p className="eyebrow">SUA EXPERIÊNCIA COMEÇA AQUI</p>
            <h1>Entre no<br /><em>seu tempo.</em></h1>
            <p className="muted-copy">Acompanhe sua vez na fila e chegue na hora certa. Simples, direto, sem espera no balcão.</p>
          </div>
          <form onSubmit={submit} className="login-form">
            <label htmlFor="client-name">NOME COMPLETO <span className="required-mark">*</span></label>
            <div className={`phone-field text-field ${nameError ? 'phone-invalid' : ''}`}>
              <UserRound size={16} aria-hidden="true" />
              <input id="client-name" type="text" autoComplete="name" placeholder="Como podemos te chamar?" value={name} required onChange={event => { setName(event.target.value); saveClientProfile(event.target.value, phone); setNameError('') }} />
            </div>
            {nameError && <p className="field-error" role="alert">{nameError}</p>}
            <label htmlFor="phone" className="phone-label-spaced">CELULAR COM DDD <span className="required-mark">*</span></label>
            <div className={`phone-field ${phoneError ? 'phone-invalid' : ''}`}>
              <span className="country-code">+55</span>
              <input id="phone" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="(11) 99999-9999" value={phone} required onChange={event => { const nextPhone = formatPhone(event.target.value); setPhone(nextPhone); saveClientProfile(name, nextPhone); setPhoneError('') }} />
              <Phone size={15} aria-hidden="true" />
            </div>
            {phoneError && <p className="field-error" role="alert">{phoneError}</p>}
            <button className="gold-button mt-3 w-full" type="submit">Acompanhar minha fila <ArrowRight size={16} /></button>
          </form>
          <div className="login-foot"><span><span className="online-dot" /> FILA ATUALIZADA EM TEMPO REAL</span><span>Seus dados ficam protegidos</span></div>
          <button className="admin-entry-link" onClick={onAdmin}>Acesso administrativo <ArrowRight size={12} /></button>
        </section>

        <aside className="login-editorial hidden lg:block">
          <div className="editorial-rule" />
          <p>O SEU CORTE.<br />NO SEU RITMO.</p>
          <span>Da recepção à cadeira, cada minuto conta.</span>
          <button onClick={() => document.querySelector('#login')?.scrollIntoView({ behavior: 'smooth' })} className="discover-link">ACESSAR FILA <ArrowDown size={13} /></button>
        </aside>
      </div>
      <span className="login-location">JR BARBER HOUSE <i>·</i> SALVADOR, BA</span>
    </main>
  )
}

function Queue({ name, phone, onExit }: { name: string; phone: string; onExit: () => void }) {
  const [viewerId] = useState(() => window.crypto.randomUUID())
  const [lastUpdated, setLastUpdated] = useState('agora mesmo')
  const [currentTime, setCurrentTime] = useState(Date.now())
  const [entries, setEntries] = useState<QueueEntry[]>([])
  const [queueFee, setQueueFee] = useState(0.1)
  const [onlineOpen, setOnlineOpen] = useState(true)
  const [services, setServices] = useState<ServiceOption[]>([])
  const [selectedServiceId, setSelectedServiceId] = useState('')
  const [joinOpen, setJoinOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [payment, setPayment] = useState<PixCheckout | null>(null)
  const [paymentStatus, setPaymentStatus] = useState<'pending' | 'approved'>('pending')
  const [paymentError, setPaymentError] = useState('')
  const [creatingPayment, setCreatingPayment] = useState(false)
  const entryId = payment?.entryId ?? window.localStorage.getItem(CLIENT_QUEUE_ENTRY_KEY) ?? window.sessionStorage.getItem(CLIENT_QUEUE_ENTRY_KEY)
  const currentEntry = entries.find(entry => entry.id === entryId)
  const currentIndex = currentEntry ? entries.findIndex(entry => entry.id === currentEntry.id) : -1
  const queueIsDemo = entries.length === 0
  const shownQueueEntries = queueIsDemo ? demoPublicQueueEntries : entries
  const servingEntry = shownQueueEntries.find(entry => entry.status === 'serving')
  const shownWaitingQueueEntries = shownQueueEntries.filter(entry => entry.status === 'waiting')

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    let active = true
    const sendPresence = () => {
      if (!active || document.visibilityState !== 'visible') return
      void fetch('/api/viewers/presence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ viewerId, name, phone }),
      }).catch(() => undefined)
    }
    const leavePresence = () => {
      const body = new Blob([JSON.stringify({ viewerId })], { type: 'application/json' })
      if (!navigator.sendBeacon('/api/viewers/presence/leave', body)) {
        void fetch(`/api/viewers/presence/${viewerId}`, { method: 'DELETE', keepalive: true }).catch(() => undefined)
      }
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') sendPresence()
      else leavePresence()
    }
    sendPresence()
    const timer = window.setInterval(sendPresence, 5000)
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('pagehide', leavePresence)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('pagehide', leavePresence)
      leavePresence()
    }
  }, [name, phone, viewerId])

  useEffect(() => {
    let active = true
    const refreshQueue = async () => {
      try {
        const [queueResponse, configResponse] = await Promise.all([fetch('/api/queue'), fetch('/api/config')])
        if (queueResponse.ok && active) setEntries(await queueResponse.json() as QueueEntry[])
        if (configResponse.ok && active) {
          const config = await configResponse.json() as { queueFeeBrl?: number | null; onlineOpen?: boolean; services?: ServiceOption[] }
          if (config.queueFeeBrl) setQueueFee(config.queueFeeBrl)
          if (typeof config.onlineOpen === 'boolean') setOnlineOpen(config.onlineOpen)
          if (config.services) {
            setServices(config.services)
            setSelectedServiceId(current => current || config.services?.[0]?.id || '')
          }
        }
        if (active) setLastUpdated('agora mesmo')
      } catch {
        if (active) setLastUpdated('sem conexão')
      }
    }
    void refreshQueue()
    const timer = window.setInterval(() => void refreshQueue(), 12000)
    return () => { active = false; window.clearInterval(timer) }
  }, [])

  useEffect(() => {
    if (!payment || paymentStatus === 'approved') return
    let active = true
    const checkPayment = async () => {
      try {
        const response = await fetch(`/api/payments/${payment.entryId}`)
        if (!response.ok) return
        const result = await response.json() as { status: string; queueStatus: string }
        if (active && (result.status === 'approved' || result.queueStatus === 'waiting')) {
          setPaymentStatus('approved')
          window.localStorage.setItem(CLIENT_QUEUE_ENTRY_KEY, payment.entryId)
          window.sessionStorage.setItem(CLIENT_QUEUE_ENTRY_KEY, payment.entryId)
          const queueResponse = await fetch('/api/queue')
          if (queueResponse.ok) setEntries(await queueResponse.json() as QueueEntry[])
        }
      } catch { /* A próxima consulta tenta novamente. */ }
    }
    const timer = window.setInterval(() => void checkPayment(), 5000)
    void checkPayment()
    return () => { active = false; window.clearInterval(timer) }
  }, [payment, paymentStatus])

  async function createPix(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setCreatingPayment(true)
    setPaymentError('')
    try {
      const response = await fetch('/api/payments/pix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, phone, email, serviceId: selectedServiceId }),
      })
      const result = await response.json() as PixCheckout & { error?: string }
      if (!response.ok) throw new Error(result.error || 'Não foi possível criar o Pix.')
      setPayment(result)
      setPaymentStatus('pending')
      window.localStorage.setItem(CLIENT_QUEUE_ENTRY_KEY, result.entryId)
      window.sessionStorage.setItem(CLIENT_QUEUE_ENTRY_KEY, result.entryId)
    } catch (error) {
      setPaymentError(error instanceof Error ? error.message : 'Não foi possível iniciar o pagamento.')
    } finally {
      setCreatingPayment(false)
    }
  }

  async function copyPixCode() {
    if (!payment) return
    try {
      await navigator.clipboard.writeText(payment.qrCode)
      setPaymentError('Código Pix copiado.')
    } catch {
      setPaymentError('Não foi possível copiar. Toque e segure o código Pix para copiá-lo.')
    }
  }

  return (
    <main className="queue-page min-h-screen">
      <header className="queue-header">
        <Brand compact />
        <div className="queue-header-right"><span className="open-label"><span className="online-dot" /> BARBEARIA ABERTA</span><span className="header-separator" /><span className="header-user">{phone || 'Cliente'}</span><button onClick={onExit} className="exit-button" aria-label="Sair"><LogOut size={16} /></button></div>
      </header>

      <section className="queue-content mx-auto w-full max-w-5xl px-5 pb-12 pt-10 sm:px-9 lg:pt-16">
        <div className="queue-intro flex flex-wrap items-end justify-between gap-5">
          <div><p className="eyebrow">JR BARBER HOUSE <i>·</i> QUARTA-FEIRA</p><h1>Olá, {name}<span>.</span></h1><p className="muted-copy">Acompanhe sua vez. A gente cuida do resto.</p></div>
          <div className="queue-intro-actions">{onlineOpen && !services.length && <span className="service-not-ready">A entrada online será liberada após o cadastro dos serviços.</span>}<div className={`live-status ${onlineOpen ? '' : 'paused-status'}`}><span className={onlineOpen ? queueIsDemo ? 'demo-live-dot' : 'live-pulse' : 'state-dot'} /> {onlineOpen ? queueIsDemo ? 'PRÉVIA DA FILA' : 'FILA AO VIVO' : 'ENTRADA REMOTA PAUSADA'}</div><button className="gold-button queue-join-cta" disabled={!onlineOpen || !services.length} onClick={() => { setPayment(null); setPaymentError(''); setJoinOpen(true) }}>Entrar na fila remota <span>{money(queueFee)}</span><ArrowRight size={15} /></button></div>
        </div>

        {currentEntry && <section className="queue-ticket" aria-label="Sua posição na fila">
          <div className="ticket-topline"><span>SEU LUGAR NA FILA</span><span className="ticket-date">ATUALIZADO {lastUpdated.toUpperCase()}</span></div>
          <div className="ticket-main">
            <div className="position-block"><span className="position-label">POSIÇÃO</span><strong>{String(currentIndex + 1).padStart(2, '0')}</strong><span className="position-note">de {String(entries.length).padStart(2, '0')} clientes</span></div>
            <div className="ticket-divider" />
            <div className="wait-block"><span className="position-label">TEMPO ESTIMADO</span><strong>~{Math.max(currentIndex, 0) * 22} <small>min</small></strong><span className="position-note">{currentIndex === 0 ? 'Sua vez agora' : `${currentIndex} pessoa${currentIndex === 1 ? '' : 's'} na sua frente`}</span></div>
            <div className="ticket-divider ticket-divider-service" />
            <div className="service-block"><span className="service-icon"><Scissors size={18} /></span><div><span className="position-label">SERVIÇO</span><b>{currentEntry.service}</b><span className="position-note">Entrada remota confirmada</span></div></div>
          </div>
          <div className="ticket-progress"><span className="progress-done" /><span className="progress-current" /><span /><span /></div>
          <div className="ticket-stages"><span>Na fila</span><b>{currentIndex === 0 ? 'Sua vez agora' : 'Aguardando atendimento'}</b><span>Atendido</span></div>
        </section>}

        {servingEntry && <section className={`current-serving-card ${queueIsDemo ? 'demo-serving-card' : ''}`} aria-label="Cliente em atendimento"><span className="current-serving-icon"><Scissors size={17} /></span><div className="current-serving-copy"><span>{queueIsDemo ? 'PRÉVIA · NA CADEIRA AGORA' : 'NA CADEIRA AGORA'}</span><b>{servingEntry.name}</b><small>{servingEntry.service}</small></div><div className="serving-clock"><span>TEMPO DE ATENDIMENTO</span><b>{elapsedTime(servingEntry.serving_started_at, currentTime)}</b></div></section>}

        <div className="queue-lower-grid">
          <section className="queue-list-card">
            <div className="section-heading"><div><p className="eyebrow">ANDAMENTO</p><h2>Quem está na fila</h2></div><button className="refresh-button" onClick={() => setLastUpdated('agora mesmo')} aria-label="Atualizar fila"><RefreshCw size={15} /></button></div>
            {queueIsDemo && <div className="demo-banner public-demo-banner">PRÉVIA · 15 clientes fictícios: um em atendimento, destacado acima, e os demais aguardando.</div>}
            <div className="queue-list-scroll">
            {shownWaitingQueueEntries.map((entry, index) => <div key={entry.id} className={`queue-entry ${entry.id === entryId ? 'is-you' : ''}`}><span className="queue-index">{String(index + 1).padStart(2, '0')}</span><span className="entry-details"><b>{entry.name}{entry.id === entryId && <i>VOCÊ</i>}</b><small>{entry.service}</small></span><span className="entry-state"><span className="state-dot" />Aguardando</span></div>)}
            </div>
          </section>

          <aside className="queue-tip"><div className="tip-icon"><Clock3 size={18} /></div><p className="eyebrow">PRA VOCÊ SE PROGRAMAR</p><h3>Chegue perto<br />da sua vez.</h3><p>O tempo é uma estimativa e pode mudar um pouco durante os atendimentos. Acompanhe esta tela para ver as atualizações.</p><div className="tip-updated"><Check size={13} /> Lista sincronizada {lastUpdated}</div></aside>
        </div>
        <footer className="queue-footer"><Brand compact /><span>Uma boa experiência começa antes da cadeira.</span><button onClick={onExit}><ArrowLeft size={14} /> Sair da fila</button></footer>
      </section>

      {joinOpen && <div className="join-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setJoinOpen(false) }}><section className="join-dialog" role="dialog" aria-modal="true" aria-labelledby="join-title"><button className="join-close" onClick={() => setJoinOpen(false)} aria-label="Fechar">×</button>{payment ? paymentStatus === 'approved' ? <div className="payment-success"><span className="success-icon"><Check size={22} /></span><p className="eyebrow">PAGAMENTO CONFIRMADO</p><h2>Você entrou na fila.</h2><p>Sua posição já está reservada. Acompanhe as atualizações nesta tela.</p><button className="gold-button" onClick={() => setJoinOpen(false)}>Ver minha posição <ArrowRight size={15} /></button></div> : <div className="pix-view"><p className="eyebrow">PAGAMENTO PIX</p><h2 id="join-title">Escaneie para pagar</h2><p className="pix-total">{money(payment.amount)} <span>· Entrada remota na fila</span></p><img className="pix-qr" src={`data:image/png;base64,${payment.qrCodeBase64}`} alt="QR code Pix do Mercado Pago" /><p className="pix-wait"><span className="live-pulse" /> Aguardando confirmação do pagamento</p><label className="pix-code-label" htmlFor="pix-code">PIX COPIA E COLA</label><textarea id="pix-code" className="pix-code" readOnly value={payment.qrCode} /><button className="gold-button w-full" onClick={() => void copyPixCode()}>Copiar código Pix</button>{paymentError && <p className="payment-feedback" role="status">{paymentError}</p>}{payment.ticketUrl && <a className="ticket-link" href={payment.ticketUrl} target="_blank" rel="noreferrer">Abrir pagamento no Mercado Pago ↗</a>}</div> : <><p className="eyebrow">ENTRADA REMOTA</p><h2 id="join-title">Confirme seus dados.</h2><p className="join-description">Vamos gerar um Pix para reservar sua posição. Você entra na fila após a confirmação do pagamento.</p><form className="join-form" onSubmit={createPix}><label htmlFor="join-name">NOME DO CLIENTE</label><input id="join-name" value={name} readOnly /><label htmlFor="join-phone">TELEFONE</label><input id="join-phone" value={phone} readOnly /><label htmlFor="join-service">SERVIÇO</label><select id="join-service" className="walkin-select" value={selectedServiceId} onChange={event => setSelectedServiceId(event.target.value)} required>{services.map(service => <option key={service.id} value={service.id}>{service.name} · {money(service.price)} · {service.duration} min</option>)}</select><label htmlFor="join-email">E-MAIL <span className="required-mark">*</span></label><input id="join-email" type="email" autoComplete="email" placeholder="voce@email.com" value={email} onChange={event => setEmail(event.target.value)} required /><div className="join-fee"><span>Taxa de entrada na fila</span><b>{money(queueFee)}</b></div>{paymentError && <p className="field-error" role="alert">{paymentError}</p>}<button className="gold-button w-full" type="submit" disabled={creatingPayment || !onlineOpen || !services.length}>{creatingPayment ? 'Gerando Pix…' : <>Gerar Pix e entrar na fila <ArrowRight size={15} /></>}</button><p className="join-secure"><ShieldCheck size={13} /> Pagamento processado com segurança pelo Mercado Pago</p></form></>}</section></div>}
    </main>
  )
}

function AdminLogin({ onSuccess, onBack }: { onSuccess: (email: string) => void; onBack: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    fetch('/api/admin/session').then(async response => {
      if (!response.ok) return
      const result = await response.json() as { authenticated: boolean; email?: string }
      if (active && result.authenticated && result.email) onSuccess(result.email)
    }).catch(() => undefined)
    return () => { active = false }
  }, [onSuccess])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      const result = await response.json() as { email?: string; error?: string }
      if (!response.ok || !result.email) throw new Error(result.error || 'Não foi possível entrar no painel.')
      onSuccess(result.email)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Falha ao entrar. Tente novamente.')
    } finally {
      setBusy(false)
    }
  }

  return <main className="login-scene admin-login-scene min-h-screen relative isolate flex items-center px-5 py-10 sm:px-10 lg:px-20"><div className="login-photo" aria-hidden="true" /><div className="login-shade" aria-hidden="true" /><section className="admin-login-card relative z-10 mx-auto w-full"><div className="admin-login-brand"><Brand compact /></div><p className="eyebrow">ÁREA RESTRITA</p><h1>Acesso do<br /><em>administrador.</em></h1><p className="muted-copy">Entre com as credenciais administrativas da barbearia.</p><form className="admin-login-form" onSubmit={submit}><label htmlFor="admin-email">E-MAIL</label><div className="admin-input"><Mail size={16} /><input id="admin-email" type="email" autoComplete="username" placeholder="admin@jrbarber.com" value={email} onChange={event => setEmail(event.target.value)} required /></div><label htmlFor="admin-password">SENHA</label><div className="admin-input"><LockKeyhole size={16} /><input id="admin-password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Sua senha de administrador" value={password} onChange={event => setPassword(event.target.value)} required /><button type="button" className="password-toggle" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}>{showPassword ? <EyeOff size={15} /> : <Eye size={15} />}</button></div>{error && <p className="field-error" role="alert">{error}</p>}<button className="gold-button admin-submit" type="submit" disabled={busy}>{busy ? 'Verificando…' : <>Entrar no painel <ArrowRight size={15} /></>}</button></form><button className="admin-back" onClick={onBack}><ArrowLeft size={13} /> Voltar para a fila</button></section><span className="login-location">JR BARBER HOUSE <i>·</i> SALVADOR, BA</span></main>
}

function AdminDashboard({ email, onLogout }: { email: string; onLogout: () => void }) {
  const [section, setSection] = useState<AdminSection>('dashboard')
  const [currentTime, setCurrentTime] = useState(Date.now())
  const [entries, setEntries] = useState<AdminQueueEntry[]>([])
  const [viewers, setViewers] = useState<QueueViewer[]>([])
  const [viewersLoading, setViewersLoading] = useState(false)
  const [viewerVisits, setViewerVisits] = useState<ViewerVisit[]>([])
  const [viewerVisitsTotal, setViewerVisitsTotal] = useState(0)
  const [viewerVisitsPage, setViewerVisitsPage] = useState(1)
  const [viewerVisitsLoading, setViewerVisitsLoading] = useState(false)
  const [history, setHistory] = useState<AdminHistoryEntry[]>([])
  const [historyTotal, setHistoryTotal] = useState(0)
  const [historyPage, setHistoryPage] = useState(1)
  const [historyFilters, setHistoryFilters] = useState({ from: '', to: '', source: '', name: '' })
  const [controlData, setControlData] = useState<ControlData>({ queueFeeBrl: 0.1, onlineOpen: true, services: [] })
  const [controlBusy, setControlBusy] = useState(false)
  const [controlMessage, setControlMessage] = useState('')
  const [newService, setNewService] = useState({ name: '', price: '0', duration: '30' })
  const [stats, setStats] = useState<AdminStats>({ sources: { online: 0, presencial: 0 }, hours: [], days: [], weekTotal: 0 })
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [draggingId, setDraggingId] = useState<string | null>(null)
  const [queueConfirmation, setQueueConfirmation] = useState<QueueConfirmation | null>(null)
  const [error, setError] = useState('')
  const [walkInOpen, setWalkInOpen] = useState(false)
  const [walkInBusy, setWalkInBusy] = useState(false)
  const [walkInError, setWalkInError] = useState('')
  const [walkInName, setWalkInName] = useState('')
  const [walkInPhone, setWalkInPhone] = useState('')
  const [walkInService, setWalkInService] = useState('')

  useEffect(() => {
    const timer = window.setInterval(() => setCurrentTime(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  async function loadQueue() {
    try {
      const response = await fetch('/api/admin/queue')
      if (response.status === 401) { onLogout(); return }
      const result = await response.json() as AdminQueueEntry[] | { error?: string }
      if (!response.ok || !Array.isArray(result)) throw new Error('Não foi possível carregar a fila.')
      setEntries(result)
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Falha ao atualizar a fila.')
    } finally {
      setLoading(false)
    }
  }

  async function loadViewers() {
    setViewersLoading(true)
    try {
      const response = await fetch('/api/admin/viewers')
      if (response.status === 401) { onLogout(); return }
      const result = await response.json() as QueueViewer[] | { error?: string }
      if (!response.ok || !Array.isArray(result)) throw new Error('Não foi possível carregar as visualizações.')
      setViewers(result)
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Falha ao carregar clientes online.')
    } finally { setViewersLoading(false) }
  }

  async function loadViewerVisits() {
    setViewerVisitsLoading(true)
    try {
      const response = await fetch(`/api/admin/viewers/history?page=${viewerVisitsPage}&pageSize=10`)
      if (response.status === 401) { onLogout(); return }
      const result = await response.json() as { visits?: ViewerVisit[]; total?: number; error?: string }
      if (!response.ok || !Array.isArray(result.visits)) throw new Error(result.error || 'Não foi possível carregar o histórico de visitas.')
      setViewerVisits(result.visits)
      setViewerVisitsTotal(Number(result.total ?? 0))
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Falha ao carregar o histórico de visitas.')
    } finally { setViewerVisitsLoading(false) }
  }

  async function loadDashboard() {
    try {
      const response = await fetch('/api/admin/dashboard')
      if (response.status === 401) { onLogout(); return }
      if (!response.ok) throw new Error('Não foi possível carregar os gráficos.')
      setStats(await response.json() as AdminStats)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Falha ao carregar indicadores.')
    }
  }

  async function loadHistory() {
    setLoading(true)
    try {
      const params = new URLSearchParams({ page: String(historyPage), pageSize: '10', ...historyFilters })
      const response = await fetch(`/api/admin/history?${params}`)
      if (response.status === 401) { onLogout(); return }
      const result = await response.json() as { entries?: AdminHistoryEntry[]; total?: number; error?: string }
      if (!response.ok || !Array.isArray(result.entries)) throw new Error(result.error || 'Não foi possível carregar o histórico.')
      setHistory(result.entries)
      setHistoryTotal(result.total ?? 0)
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Falha ao atualizar o histórico.')
    } finally {
      setLoading(false)
    }
  }

  async function loadControl() {
    try {
      const response = await fetch('/api/admin/control')
      if (response.status === 401) { onLogout(); return }
      const result = await response.json() as ControlData & { error?: string }
      if (!response.ok) throw new Error(result.error || 'Não foi possível carregar o controle.')
      setControlData(result)
      setWalkInService(current => result.services.some(service => service.active && service.name === current) ? current : result.services.find(service => service.active)?.name || '')
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Falha ao carregar controle.') }
  }

  async function saveControl() {
    setControlBusy(true)
    setControlMessage('')
    try {
      const response = await fetch('/api/admin/control', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ queueFeeBrl: controlData.queueFeeBrl, onlineOpen: controlData.onlineOpen }) })
      const result = await response.json() as { error?: string }
      if (!response.ok) throw new Error(result.error || 'Não foi possível salvar o controle.')
      setControlMessage('Configurações salvas.')
      await loadControl()
    } catch (reason) { setControlMessage(reason instanceof Error ? reason.message : 'Falha ao salvar.') }
    finally { setControlBusy(false) }
  }

  async function addService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setControlBusy(true)
    setControlMessage('')
    try {
      const response = await fetch('/api/admin/services', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: newService.name, price: Number(newService.price), duration: Number(newService.duration) }) })
      const result = await response.json() as { error?: string }
      if (!response.ok) throw new Error(result.error || 'Não foi possível cadastrar o serviço.')
      setNewService({ name: '', price: '0', duration: '30' })
      setControlMessage('Serviço cadastrado.')
      await loadControl()
    } catch (reason) { setControlMessage(reason instanceof Error ? reason.message : 'Falha ao cadastrar serviço.') }
    finally { setControlBusy(false) }
  }

  async function saveService(service: ServiceOption) {
    setControlBusy(true)
    setControlMessage('')
    try {
      const response = await fetch(`/api/admin/services/${service.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(service) })
      const result = await response.json() as { error?: string }
      if (!response.ok) throw new Error(result.error || 'Não foi possível atualizar o serviço.')
      setControlMessage('Serviço atualizado.')
      await loadControl()
    } catch (reason) { setControlMessage(reason instanceof Error ? reason.message : 'Falha ao atualizar serviço.') }
    finally { setControlBusy(false) }
  }

  useEffect(() => {
    let active = true
    const refresh = async () => { if (active) await loadQueue() }
    void refresh()
    void loadDashboard()
    void loadControl()
    const timer = window.setInterval(() => void refresh(), 12000)
    const statsTimer = window.setInterval(() => { if (active) void loadDashboard() }, 30000)
    return () => { active = false; window.clearInterval(timer); window.clearInterval(statsTimer) }
  }, [])

  useEffect(() => {
    if (section === 'queue') void loadQueue()
    if (section === 'dashboard') void loadDashboard()
    if (section === 'control') void loadControl()
    if (section === 'viewers') { void loadViewers(); void loadViewerVisits() }
  }, [section, viewerVisitsPage])

  useEffect(() => {
    if (section !== 'viewers') return
    const timer = window.setInterval(() => void loadViewers(), 5000)
    const historyTimer = window.setInterval(() => void loadViewerVisits(), 20000)
    return () => { window.clearInterval(timer); window.clearInterval(historyTimer) }
  }, [section, viewerVisitsPage])

  useEffect(() => { if (section === 'history') void loadHistory() }, [section, historyPage, historyFilters])

  async function setStatus(entry: AdminQueueEntry, status: AdminQueueEntry['status'], skipConfirmation = false) {
    if (status === 'completed' && !skipConfirmation) {
      setQueueConfirmation({ type: 'finish', entry })
      return
    }
    setBusyId(entry.id)
    setError('')
    try {
      const response = await fetch(`/api/admin/queue/${entry.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, advanceNext: status === 'completed' }),
      })
      const result = await response.json() as { error?: string }
      if (!response.ok) throw new Error(result.error || 'Não foi possível atualizar o atendimento.')
      await loadQueue()
      await loadDashboard()
      if (status === 'completed') await loadHistory()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Falha ao atualizar o atendimento.')
    } finally {
      setBusyId(null)
    }
  }

  function requestQueueReorder(draggedId: string, targetId: string) {
    if (draggedId === targetId || queueIsDemo) return
    const waiting = entries.filter(entry => entry.status === 'waiting')
    const from = waiting.findIndex(entry => entry.id === draggedId)
    const to = waiting.findIndex(entry => entry.id === targetId)
    if (from < 0 || to < 0) return
    setQueueConfirmation({ type: 'reorder', draggedId, targetId, name: waiting[from].name, position: to + 1 })
  }

  async function reorderQueue(draggedId: string, targetId: string) {
    if (draggedId === targetId || queueIsDemo) return
    const waiting = entries.filter(entry => entry.status === 'waiting')
    const from = waiting.findIndex(entry => entry.id === draggedId)
    const to = waiting.findIndex(entry => entry.id === targetId)
    if (from < 0 || to < 0) return
    const reordered = [...waiting]
    const [moved] = reordered.splice(from, 1)
    reordered.splice(to, 0, moved)
    setEntries(current => [...current.filter(entry => entry.status === 'serving'), ...reordered])
    try {
      const response = await fetch('/api/admin/queue/reorder', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ waitingIds: reordered.map(entry => entry.id) }),
      })
      const result = await response.json() as { error?: string }
      if (response.status === 401) { onLogout(); return }
      if (!response.ok) throw new Error(result.error || 'Não foi possível reorganizar a fila.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Falha ao reorganizar a fila.')
      await loadQueue()
    }
  }

  function moveQueueItem(entryId: string, direction: -1 | 1) {
    const waiting = entries.filter(entry => entry.status === 'waiting')
    const index = waiting.findIndex(entry => entry.id === entryId)
    const target = waiting[index + direction]
    if (target) requestQueueReorder(entryId, target.id)
  }

  function confirmQueueAction() {
    if (!queueConfirmation) return
    const pending = queueConfirmation
    setQueueConfirmation(null)
    if (pending.type === 'finish') void setStatus(pending.entry, 'completed', true)
    else void reorderQueue(pending.draggedId, pending.targetId)
  }

  async function addWalkIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setWalkInBusy(true)
    setWalkInError('')
    try {
      const response = await fetch('/api/admin/queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: walkInName, phone: walkInPhone, service: walkInService }),
      })
      const result = await response.json() as { error?: string }
      if (!response.ok) throw new Error(result.error || 'Não foi possível adicionar o cliente.')
      setWalkInName('')
      setWalkInPhone('')
      setWalkInOpen(false)
      setSection('queue')
      await loadQueue()
      await loadDashboard()
    } catch (reason) {
      setWalkInError(reason instanceof Error ? reason.message : 'Falha ao adicionar cliente.')
    } finally {
      setWalkInBusy(false)
    }
  }

  async function logout() {
    await fetch('/api/admin/logout', { method: 'POST' }).catch(() => undefined)
    onLogout()
  }

  const queueIsDemo = entries.length === 0
  const historyHasFilters = Boolean(historyFilters.from || historyFilters.to || historyFilters.source || historyFilters.name.trim())
  const historyIsDemo = historyTotal === 0 && !historyHasFilters
  const statsAreDemo = stats.weekTotal === 0 && stats.sources.online === 0 && stats.sources.presencial === 0 && stats.hours.length === 0
  const shownEntries = queueIsDemo ? demoQueueEntries : entries
  const servingEntry = shownEntries.find(entry => entry.status === 'serving')
  const shownWaitingEntries = shownEntries.filter(entry => entry.status === 'waiting')
  const shownHistory = historyIsDemo ? demoHistoryEntries : history
  const shownStats = statsAreDemo ? demoStats() : stats
  const waiting = shownEntries.filter(entry => entry.status === 'waiting').length
  const serving = shownEntries.filter(entry => entry.status === 'serving').length
  const maxHourly = Math.max(1, ...shownStats.hours.map(item => item.count))
  const maxDaily = Math.max(1, ...shownStats.days.map(item => item.count))
  const sourceTotal = shownStats.sources.online + shownStats.sources.presencial
  const onlinePercent = sourceTotal ? (shownStats.sources.online / sourceTotal) * 100 : 0
  const hourly = Array.from({ length: 13 }, (_, index) => {
    const hour = index + 8
    return { hour, count: shownStats.hours.find(item => item.hour === hour)?.count ?? 0 }
  })

  return (
    <main className="admin-page min-h-screen">
      <header className="admin-header">
        <Brand compact />
        <div className="admin-header-side"><span className="admin-header-label"><BadgeCheck size={14} /> PAINEL ADMIN</span><span className="admin-user-email">{email}</span><button className="exit-button" onClick={() => void logout()} aria-label="Sair do painel"><LogOut size={16} /></button></div>
      </header>
      <div className="admin-layout mx-auto w-full max-w-6xl px-5 sm:px-9">
        <nav className="admin-nav" aria-label="Seções administrativas">
          <button className={section === 'dashboard' ? 'active' : ''} onClick={() => setSection('dashboard')}><BarChart3 size={15} />Dashboard</button>
          <button className={section === 'queue' ? 'active' : ''} onClick={() => setSection('queue')}><ListOrdered size={15} />Fila<span>{waiting + serving}</span></button>
          <button className={section === 'history' ? 'active' : ''} onClick={() => setSection('history')}><History size={15} />Histórico</button>
          <button className={section === 'control' ? 'active' : ''} onClick={() => setSection('control')}><Settings2 size={15} />Controle</button>
          <button className={section === 'viewers' ? 'active' : ''} onClick={() => setSection('viewers')}><Eye size={15} />Visualização<span>{viewers.length}</span></button>
        </nav>
        <section className="admin-content admin-section-content pb-12 pt-9 lg:pt-12">
          <div className="admin-title-row"><div><p className="eyebrow">OPERAÇÃO DA BARBEARIA</p><h1>{section === 'dashboard' ? 'Dashboard' : section === 'queue' ? 'Fila' : section === 'history' ? 'Histórico' : section === 'control' ? 'Controle' : 'Visualização'}<span>.</span></h1><p className="muted-copy">{section === 'dashboard' ? 'Movimento e atendimentos da semana.' : section === 'queue' ? 'Clientes que aguardam ou estão em atendimento.' : section === 'history' ? 'Atendimentos finalizados pelo proprietário.' : section === 'control' ? 'Taxa, serviços e disponibilidade da fila online.' : 'Clientes com a tela da fila aberta neste momento.'}</p></div><button className="refresh-button admin-refresh" onClick={() => { if (section === 'queue') void loadQueue(); else if (section === 'history') void loadHistory(); else if (section === 'control') void loadControl(); else if (section === 'viewers') void loadViewers(); else void loadDashboard() }} aria-label="Atualizar painel"><RefreshCw size={15} /></button></div>
          {error && <p className="admin-error" role="alert">{error}</p>}

          {section === 'dashboard' && <>
            {statsAreDemo && <div className="demo-banner">PRÉVIA · Dados fictícios para visualizar o painel. Os dados reais do Neon serão exibidos assim que houver movimento.</div>}
            <div className="admin-metrics"><article><span><Users size={15} /> Aguardando</span><strong>{waiting.toString().padStart(2, '0')}</strong><small>na fila neste momento</small></article><article><span><Scissors size={15} /> Em atendimento</span><strong>{serving.toString().padStart(2, '0')}</strong><small>na cadeira agora</small></article><article><span><Check size={15} /> Atendimentos</span><strong>{shownStats.weekTotal.toString().padStart(2, '0')}</strong><small>clientes concluídos na semana</small></article></div>
            <div className="admin-charts-grid">
              <section className="admin-chart-card source-chart"><div className="chart-heading"><div><p className="eyebrow">ORIGEM DOS CLIENTES</p><h2>Como os clientes entraram</h2></div><span className="chart-period">{statsAreDemo ? 'PRÉVIA' : 'ESTA SEMANA'}</span></div><div className="source-total">{sourceTotal}<small> entradas</small></div><div className="source-legend"><span><i className="source-online-dot" />Online <b>{shownStats.sources.online}</b></span><span><i className="source-inperson-dot" />Presencial <b>{shownStats.sources.presencial}</b></span></div><div className="source-stacked"><span style={{ width: `${onlinePercent}%` }} /><span style={{ width: `${100 - onlinePercent}%` }} /></div><p className="chart-note">Contagem de entradas pagas online e registros feitos na barbearia.</p></section>
              <section className="admin-chart-card hourly-chart"><div className="chart-heading"><div><p className="eyebrow">MOVIMENTO NA FILA</p><h2>Entradas por hora na semana</h2></div><span className="chart-period">{statsAreDemo ? 'PRÉVIA' : 'SEMANA ATUAL'}</span></div><div className="hourly-bars">{hourly.map(item => <div className="hour-column" key={item.hour}><div className="hour-bar-wrap"><span className="hour-bar" style={{ height: `${item.count ? Math.max((item.count / maxHourly) * 100, 8) : 2}%` }} title={`${item.count} entradas`} /></div><small>{String(item.hour).padStart(2, '0')}</small></div>)}</div><div className="chart-axis-caption">HORÁRIO DE ENTRADA</div></section>
              <section className="admin-chart-card daily-chart"><div className="chart-heading"><div><p className="eyebrow">ATENDIMENTOS</p><h2>Clientes atendidos por dia</h2></div><span className="weekly-total"><b>{shownStats.weekTotal}</b> na semana</span></div><div className="daily-bars">{shownStats.days.map(item => { const dayDate = new Date(`${item.day.slice(0, 10)}T12:00:00`); return <div className="day-column" key={item.day}><span className="day-count">{item.count || ''}</span><div className="day-bar-wrap"><span className="day-bar" style={{ height: `${item.count ? Math.max((item.count / maxDaily) * 100, 8) : 2}%` }} /></div><small>{new Intl.DateTimeFormat('pt-BR', { weekday: 'short' }).format(dayDate).replace('.', '')}</small></div> })}</div><div className="chart-axis-caption">ÚLTIMOS 7 DIAS</div></section>
            </div>
          </>}

          {section === 'queue' && <section className="admin-queue-panel"><div className="admin-panel-heading"><div><p className="eyebrow">ACOMPANHAMENTO EM TEMPO REAL</p><h2>Fila atual</h2></div><div className="queue-admin-tools"><span className="live-status"><span className="live-pulse" /> AO VIVO</span><button className="admin-action add-walkin-button" onClick={() => { setWalkInError(''); setWalkInOpen(true) }}><UserPlus size={13} /> Adicionar presencial</button></div></div>
            {queueIsDemo && <div className="demo-banner">PRÉVIA · Clientes fictícios para visualizar a fila. Reordenação e ações ficam indisponíveis até haver clientes reais.</div>}
            {servingEntry && <div className={`admin-current-serving ${queueIsDemo ? 'demo-current-serving' : ''}`}><span className="current-serving-icon"><Scissors size={16} /></span><span className="admin-serving-name"><small>{queueIsDemo ? 'PRÉVIA · EM ATENDIMENTO' : 'EM ATENDIMENTO'}</small><b>{servingEntry.name}</b><i>{servingEntry.service}</i></span><span className="serving-clock"><small>TEMPO DE CORTE</small><b>{elapsedTime(servingEntry.serving_started_at, currentTime)}</b></span>{!queueIsDemo && <button className="admin-action finish-next-action admin-main-finish" disabled={busyId === servingEntry.id} onClick={() => void setStatus(servingEntry, 'completed')}><Check size={14} />Finalizar corte e chamar próximo</button>}</div>}
            <div className="admin-table-wrap"><div className="admin-table-head queue-table-head"><span>ORDEM</span><span>CLIENTE</span><span>SERVIÇO</span><span>STATUS</span><span>ORIGEM</span><span>AÇÃO</span></div>{loading ? <div className="admin-empty">Carregando fila…</div> : shownWaitingEntries.map(entry => <div className={`admin-row queue-admin-row ${entry.status === 'serving' ? 'is-current-client' : ''} ${draggingId === entry.id ? 'is-dragging' : ''}`} key={entry.id} draggable={!queueIsDemo && entry.status === 'waiting'} onDragStart={event => { if ((event.target as HTMLElement).closest('button')) { event.preventDefault(); return }; setDraggingId(entry.id); event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', entry.id) }} onDragOver={event => { if (!queueIsDemo && entry.status === 'waiting') { event.preventDefault(); event.dataTransfer.dropEffect = 'move' } }} onDrop={event => { event.preventDefault(); const sourceId = event.dataTransfer.getData('text/plain') || draggingId; if (sourceId) requestQueueReorder(sourceId, entry.id); setDraggingId(null) }} onDragEnd={() => setDraggingId(null)}><span className={`queue-drag-handle ${entry.status === 'waiting' && !queueIsDemo ? 'can-drag' : ''}`} aria-label={entry.status === 'waiting' && !queueIsDemo ? 'Arraste para reorganizar' : undefined}>{entry.status === 'waiting' && !queueIsDemo ? <><GripVertical size={16} /><span className="queue-move-buttons"><button aria-label={`Mover ${entry.name} para cima`} title="Mover para cima" disabled={entries.filter(item => item.status === 'waiting')[0]?.id === entry.id} onClick={() => moveQueueItem(entry.id, -1)}><ArrowUp size={12} /></button><button aria-label={`Mover ${entry.name} para baixo`} title="Mover para baixo" disabled={entries.filter(item => item.status === 'waiting').slice(-1)[0]?.id === entry.id} onClick={() => moveQueueItem(entry.id, 1)}><ArrowDown size={12} /></button></span></> : entry.status === 'serving' ? <Scissors size={14} /> : <span className="drag-spacer" />}</span><div className="admin-customer"><span className="avatar avatar-soft">{entry.name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</span><span><b>{entry.name}</b><small>{entry.phone}{entry.email ? ` · ${entry.email}` : ''}</small></span></div><span className="admin-service">{entry.service}</span><span className={`admin-status ${entry.status}`}><i />{entry.status === 'serving' ? <span>Em atendimento<small className="admin-row-elapsed">{elapsedTime(entry.serving_started_at, currentTime)}</small></span> : 'Aguardando'}</span><span className={`admin-source ${entry.source}`}><i />{entry.source === 'online' ? 'Online' : 'Presencial'}</span><span className="queue-row-action">{queueIsDemo ? <span className="demo-action-label">Prévia</span> : entry.status === 'waiting' ? <button className="admin-action" disabled={busyId === entry.id || Boolean(servingEntry)} onClick={() => void setStatus(entry, 'serving')}><Play size={13} /> Iniciar</button> : <button className="admin-action finish-next-action" disabled={busyId === entry.id} onClick={() => void setStatus(entry, 'completed')}><Check size={13} /> Finalizar corte e chamar próximo</button>}</span></div>)}</div></section>}

          {section === 'viewers' && <section className="viewers-panel">
            <div className="viewers-summary"><span className="viewers-summary-icon"><Eye size={18} /></span><div><p className="eyebrow">ACESSOS REMOTOS ATIVOS</p><h2>{viewers.length} <small>{viewers.length === 1 ? 'cliente visualizando' : 'clientes visualizando'}</small></h2></div><span className="viewers-live"><i /> AO VIVO</span></div>
            <p className="viewers-caption">Clientes que entraram com nome e celular e mantêm a tela da fila aberta. A lista atualiza automaticamente.</p>
            {viewersLoading && !viewers.length ? <div className="admin-empty">Buscando clientes online…</div> : viewers.length ? <div className="viewers-list">{viewers.map(viewer => <article className="viewer-card" key={viewer.viewer_id}><span className="avatar avatar-soft">{viewer.name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</span><div className="viewer-details"><b>{viewer.name}</b><span>+{viewer.phone}</span></div><span className="viewer-online-tag"><i /> Visualizando a fila</span><time dateTime={viewer.last_seen}>Visto às {new Date(viewer.last_seen).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time></article>)}</div> : <div className="viewers-empty"><Eye size={20} /><b>Nenhum cliente está visualizando a fila agora.</b><span>Quando alguém abrir a tela da fila, aparecerá aqui.</span></div>}
            <p className="viewers-footnote">A presença é removida ao sair da tela e expira após 15 segundos sem atualização.</p>
            <section className="viewer-history">
              <div className="viewer-history-heading"><div><p className="eyebrow">VISITAS ANTERIORES</p><h2>Histórico de visitantes</h2></div><span className="history-count">{viewerVisitsTotal} registros</span></div>
              {viewerVisitsLoading && !viewerVisits.length ? <div className="admin-empty">Carregando histórico…</div> : viewerVisits.length ? <div className="viewer-history-list">{viewerVisits.map(visit => <article className="viewer-history-card" key={visit.viewer_id}><span className="avatar avatar-soft">{visit.name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</span><div className="viewer-details"><b>{visit.name}</b><span>+{visit.phone}</span></div><div className="viewer-visit-times"><span>Entrou {new Date(visit.first_seen).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span><span>{visit.ended_at ? `Saiu ${new Date(visit.ended_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : 'Ainda visualizando'}</span></div></article>)}</div> : <div className="viewer-history-empty"><History size={18} /><span>Nenhuma visita anterior registrada.</span></div>}
              <div className="history-pagination"><span>{viewerVisitsTotal ? `Página ${viewerVisitsPage} de ${Math.max(1, Math.ceil(viewerVisitsTotal / 10))}` : 'Sem visitas registradas'}</span><div><button className="admin-action" disabled={viewerVisitsPage <= 1 || viewerVisitsLoading} onClick={() => setViewerVisitsPage(page => Math.max(1, page - 1))}>Anterior</button><button className="admin-action" disabled={viewerVisitsPage >= Math.ceil(viewerVisitsTotal / 10) || viewerVisitsLoading || !viewerVisitsTotal} onClick={() => setViewerVisitsPage(page => page + 1)}>Próxima</button></div></div>
            </section>
          </section>}

          {section === 'history' && <section className="admin-queue-panel"><div className="admin-panel-heading"><div><p className="eyebrow">FINALIZADOS PELO PROPRIETÁRIO</p><h2>Histórico de atendimentos</h2></div><span className="history-count">{historyIsDemo ? shownHistory.length : historyTotal} registros</span></div>
            <div className="history-filters"><label>CLIENTE<input type="search" placeholder="Buscar pelo nome" value={historyFilters.name} onChange={event => { setHistoryPage(1); setHistoryFilters(current => ({ ...current, name: event.target.value })) }} /></label><label>ORIGEM<select value={historyFilters.source} onChange={event => { setHistoryPage(1); setHistoryFilters(current => ({ ...current, source: event.target.value })) }}><option value="">Todas</option><option value="online">Online</option><option value="presencial">Presencial</option></select></label><label>DE<input type="date" value={historyFilters.from} onChange={event => { setHistoryPage(1); setHistoryFilters(current => ({ ...current, from: event.target.value })) }} /></label><label>ATÉ<input type="date" value={historyFilters.to} onChange={event => { setHistoryPage(1); setHistoryFilters(current => ({ ...current, to: event.target.value })) }} /></label><button className="admin-action filter-clear" onClick={() => { setHistoryPage(1); setHistoryFilters({ from: '', to: '', source: '', name: '' }) }}>Limpar</button></div>
            {historyIsDemo && <div className="demo-banner">PRÉVIA · Atendimentos fictícios para visualizar o histórico. Registros reais aparecerão após a conclusão dos atendimentos.</div>}
            <div className="admin-table-wrap"><div className="admin-table-head history-table-head"><span>CLIENTE</span><span>SERVIÇO</span><span>ORIGEM</span><span>FINALIZADO</span><span>STATUS</span></div>{loading ? <div className="admin-empty">Carregando histórico…</div> : shownHistory.length ? shownHistory.map(entry => <div className="admin-row history-row" key={entry.id}><div className="admin-customer"><span className="avatar avatar-soft">{entry.name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase()}</span><span><b>{entry.name}</b><small>{entry.phone}</small></span></div><span className="admin-service">{entry.service}</span><span className={`admin-source ${entry.source}`}>{entry.source === 'online' ? 'Online · Pix' : 'Presencial'}</span><span className="completed-at">{new Date(entry.completed_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span><span className="admin-status completed"><i />Concluído</span></div>) : <div className="admin-empty">Nenhum atendimento encontrado para esses filtros.</div>}</div>
            <div className="history-pagination"><span>{historyIsDemo ? 'Exibindo prévia demonstrativa' : `Página ${historyPage} de ${Math.max(1, Math.ceil(historyTotal / 10))}`}</span><div><button className="admin-action" disabled={historyPage <= 1 || historyIsDemo} onClick={() => setHistoryPage(page => Math.max(1, page - 1))}>Anterior</button><button className="admin-action" disabled={historyIsDemo || historyPage >= Math.ceil(historyTotal / 10)} onClick={() => setHistoryPage(page => page + 1)}>Próxima</button></div></div>
          </section>}
          {section === 'control' && <section className="control-screen"><details className="control-accordion" open><summary className="control-accordion-summary"><span><small>AJUSTES DE ENTRADA</small><b>Taxa Pix e disponibilidade</b></span><span className="accordion-current">{money(controlData.queueFeeBrl)} · {controlData.onlineOpen ? 'Online aberta' : 'Online pausada'}</span></summary><div className="control-accordion-body"><div className="control-settings-card"><div><p className="eyebrow">ENTRADA REMOTA</p><h2>Taxa Pix e disponibilidade</h2><p className="muted-copy">A pausa bloqueia novas entradas online; quem já está na fila continua sendo atendido.</p></div><label className="control-fee-field">TAXA DE ENTRADA R$<input type="number" min="0.01" step="0.01" value={controlData.queueFeeBrl} onChange={event => setControlData(current => ({ ...current, queueFeeBrl: Number(event.target.value) }))} /></label><button className={`availability-toggle ${controlData.onlineOpen ? 'is-open' : ''}`} onClick={() => setControlData(current => ({ ...current, onlineOpen: !current.onlineOpen }))}><span className="toggle-indicator" />Entrada online {controlData.onlineOpen ? 'aberta' : 'pausada'}</button><button className="gold-button control-save" onClick={() => void saveControl()} disabled={controlBusy}><Save size={14} />Salvar configurações</button></div></div></details>
            {controlMessage && <p className="control-message" role="status">{controlMessage}</p>}
            <details className="control-accordion"><summary className="control-accordion-summary"><span><small>CATÁLOGO DA BARBEARIA</small><b>Serviços, preços e duração</b></span><span className="accordion-current">{controlData.services.length} serviços</span></summary><section className="services-admin-card"><div className="admin-panel-heading"><div><p className="eyebrow">CATÁLOGO</p><h2>Serviços da barbearia</h2></div><span className="history-count">{controlData.services.length} cadastrados</span></div>{controlData.services.length === 0 && <p className="control-empty">Cadastre os serviços e seus valores para disponibilizá-los na entrada online.</p>}<form className="service-create-form" onSubmit={addService}><label>NOME DO SERVIÇO<input value={newService.name} onChange={event => setNewService(current => ({ ...current, name: event.target.value }))} placeholder="Ex.: Corte degradê" required minLength={2} maxLength={80} /></label><label>PREÇO R$<input type="number" min="0" step="0.01" value={newService.price} onChange={event => setNewService(current => ({ ...current, price: event.target.value }))} required /></label><label>DURAÇÃO · MIN<input type="number" min="5" max="480" step="5" value={newService.duration} onChange={event => setNewService(current => ({ ...current, duration: event.target.value }))} required /></label><button className="admin-action" type="submit" disabled={controlBusy}><Plus size={14} />Adicionar serviço</button></form><div className="service-list">{controlData.services.map(service => <article className={`service-admin-row ${service.active ? '' : 'service-inactive'}`} key={service.id}><label>SERVIÇO<input value={service.name} onChange={event => setControlData(current => ({ ...current, services: current.services.map(item => item.id === service.id ? { ...item, name: event.target.value } : item) }))} /></label><label>PREÇO R$<input type="number" min="0" step="0.01" value={service.price} onChange={event => setControlData(current => ({ ...current, services: current.services.map(item => item.id === service.id ? { ...item, price: Number(event.target.value) } : item) }))} /></label><label>DURAÇÃO · MIN<input type="number" min="5" max="480" step="5" value={service.duration} onChange={event => setControlData(current => ({ ...current, services: current.services.map(item => item.id === service.id ? { ...item, duration: Number(event.target.value) } : item) }))} /></label><button className={`service-active-toggle ${service.active ? 'active' : ''}`} onClick={() => setControlData(current => ({ ...current, services: current.services.map(item => item.id === service.id ? { ...item, active: !item.active } : item) }))}>{service.active ? 'Disponível' : 'Oculto'}</button><button className="admin-action" disabled={controlBusy} onClick={() => void saveService(service)}><Save size={13} />Salvar</button></article>)}</div><p className="chart-note">Serviços ativos aparecem para o cliente na solicitação de entrada e para o proprietário no registro presencial.</p></section></details>
          </section>}
        </section>
      </div>
      {section === 'queue' && servingEntry && !queueIsDemo && <div className="mobile-finish-dock"><button onClick={() => void setStatus(servingEntry, 'completed')} disabled={busyId === servingEntry.id}><Check size={17} />Finalizar corte e chamar próximo</button></div>}
      {queueConfirmation && <div className="join-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setQueueConfirmation(null) }}><section className="join-dialog queue-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="queue-confirm-title"><p className="eyebrow">CONFIRME A AÇÃO</p><h2 id="queue-confirm-title">{queueConfirmation.type === 'finish' ? 'Finalizar atendimento?' : 'Reorganizar a fila?'}</h2><p className="join-description">{queueConfirmation.type === 'finish' ? `Deseja finalizar o corte de ${queueConfirmation.entry.name} e chamar o próximo cliente?` : `Mover ${queueConfirmation.name} para a posição ${queueConfirmation.position} da fila?`}</p><div className="queue-confirm-actions"><button className="admin-action" onClick={() => setQueueConfirmation(null)}>Cancelar</button><button className="gold-button" onClick={confirmQueueAction}>{queueConfirmation.type === 'finish' ? 'Finalizar e chamar próximo' : 'Confirmar mudança'} <ArrowRight size={15} /></button></div></section></div>}
      <footer className="admin-footer admin-footer-wide"><Brand compact /><span>Atualização automática da fila a cada 12 segundos</span></footer>
      {walkInOpen && <div className="join-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setWalkInOpen(false) }}><section className="join-dialog" role="dialog" aria-modal="true" aria-labelledby="walkin-title"><button className="join-close" onClick={() => setWalkInOpen(false)} aria-label="Fechar">×</button><p className="eyebrow">ENTRADA PRESENCIAL</p><h2 id="walkin-title">Adicionar à fila.</h2><p className="join-description">Registre o cliente que chegou à barbearia.</p><form className="join-form" onSubmit={addWalkIn}><label htmlFor="walkin-name">NOME DO CLIENTE</label><input id="walkin-name" value={walkInName} onChange={event => setWalkInName(event.target.value)} required minLength={2} /><label htmlFor="walkin-phone">TELEFONE</label><input id="walkin-phone" type="tel" inputMode="tel" value={walkInPhone} onChange={event => setWalkInPhone(event.target.value)} required minLength={10} /><label htmlFor="walkin-service">SERVIÇO</label><select id="walkin-service" className="walkin-select" value={walkInService} onChange={event => setWalkInService(event.target.value)} required>{controlData.services.filter(service => service.active).map(service => <option key={service.id} value={service.name}>{service.name} · {money(service.price)} · {service.duration} min</option>)}</select>{walkInError && <p className="field-error" role="alert">{walkInError}</p>}<button className="gold-button w-full" type="submit" disabled={walkInBusy}>{walkInBusy ? 'Adicionando…' : <>Adicionar à fila <ArrowRight size={15} /></>}</button></form></section></div>}
    </main>
  )
}

export default function App() {
  const [showIntro, setShowIntro] = useState(true)
  const [view, setView] = useState<View>('login')
  const [queueLoading, setQueueLoading] = useState(false)
  const [savedProfile] = useState(readClientProfile)
  const [name, setName] = useState(savedProfile.name)
  const [phone, setPhone] = useState(savedProfile.phone)
  const [adminEmail, setAdminEmail] = useState('')
  const finishIntro = () => setShowIntro(false)

  useEffect(() => {
    let active = true
    async function restoreSession() {
      const profile = readClientProfile()
      if (profile.name && profile.phone) {
        setName(profile.name)
        setPhone(profile.phone)
      }
      try {
        const response = await fetch('/api/admin/session', { cache: 'no-store' })
        const session = response.ok ? await response.json() as { authenticated?: boolean; email?: string } : null
        if (active && session?.authenticated && session.email) {
          setAdminEmail(session.email)
          setView('admin-panel')
          setShowIntro(false)
          return
        }
      } catch { /* Restore the client session below if admin session lookup is unavailable. */ }

      const entryId = window.localStorage.getItem(CLIENT_QUEUE_ENTRY_KEY) ?? window.sessionStorage.getItem(CLIENT_QUEUE_ENTRY_KEY)
      if (!active || !entryId || !profile.name || !profile.phone) return
      try {
        const response = await fetch('/api/queue', { cache: 'no-store' })
        if (!response.ok) return
        const entries = await response.json() as QueueEntry[]
        if (active && entries.some(entry => entry.id === entryId)) {
          setView('queue')
          setShowIntro(false)
        }
      } catch { /* The login screen remains available while the queue service is unreachable. */ }
    }
    void restoreSession()
    return () => { active = false }
  }, [])

  function enterQueue(clientName: string, clientPhone: string) {
    saveClientProfile(clientName, clientPhone)
    setName(clientName)
    setPhone(clientPhone)
    setQueueLoading(true)
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reducedMotion) {
      window.setTimeout(() => {
        setView('queue')
        setQueueLoading(false)
      }, 150)
      return
    }
    window.setTimeout(() => setView('queue'), 1300)
    window.setTimeout(() => {
      setQueueLoading(false)
    }, 2000)
  }

  return <>
    {view === 'login' && <Login onEnter={enterQueue} onAdmin={() => setView('admin-login')} />}
    {view === 'queue' && <Queue name={name} phone={phone} onExit={() => setView('login')} />}
    {view === 'admin-login' && <AdminLogin onSuccess={email => { setAdminEmail(email); setView('admin-panel') }} onBack={() => setView('login')} />}
    {view === 'admin-panel' && <AdminDashboard email={adminEmail} onLogout={() => setView('admin-login')} />}
    {queueLoading && <QueueLoading />}
    {showIntro && <Intro onFinish={finishIntro} />}
  </>
}
