'use client'

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  AlertCircle,
  ArrowLeft,
  BadgeCheck,
  CheckCircle,
  Loader2,
  Search,
  Upload,
  UserRound,
} from 'lucide-react'
import type { InstitutionOption } from '@/lib/institution-options'
import type { Event, Participant } from '@/types'
import { registerEventAction, uploadPaymentProofAction, validateNiamAction } from '@/lib/api-event/actions'

type Step = 1 | 2

type RegistrationContext = {
  isLoggedIn: boolean
  userId: string | null
  fullName: string | null
  email: string | null
  whatsapp: string | null
  institution?: string | null
  niam?: string | null
}

type MemberLookup = {
  id: string
  niam: string
  fullName: string
  unit: string
  photoUrl: string | null
}

type FormData = {
  niam: string
  fullName: string
  email: string
  whatsapp: string
  institution: string
  institutionId: string | null
  selectedClassId: string
  customResponses: Record<string, string | string[]>
  proofFile: File | null
}

type SubmittedPayment = {
  provider: string | null
  payUrl: string | null
  paymentId: string | null
}

type RegisterErrorState = '' | 'submit-unavailable'

const MAX_PAYMENT_PROOF_SIZE = 4 * 1024 * 1024
const PAYMENT_PROOF_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const PAYMENT_PROOF_ACCEPT = PAYMENT_PROOF_TYPES.join(',')

function formatRupiah(amount: number) {
  return 'Rp ' + amount.toLocaleString('id-ID')
}

function normalizeNiam(value: string) {
  return value.trim().toUpperCase()
}

const inputClass =
  'w-full rounded-2xl border border-gray-200 bg-white px-4 py-3.5 text-sm text-gray-800 placeholder-gray-400 shadow-sm focus:outline-none focus:ring-2 focus:ring-[#1B4332]'

const btnGold =
  'inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#C9A227] py-4 text-sm font-bold tracking-wide text-white shadow-md transition-transform active:scale-95 disabled:cursor-not-allowed disabled:opacity-60'

export function RegisterForm({
  event,
  registrationContext = { isLoggedIn: false, userId: null, fullName: null, email: null, whatsapp: null, institution: null, niam: null },
}: {
  event: Event
  registrationContext?: RegistrationContext
}) {
  const router = useRouter()
  const [institutionOptions, setInstitutionOptions] = useState<InstitutionOption[]>([])
  const institutionRef = useRef<HTMLDivElement>(null)
  const registrationIdempotencyKeyRef = useRef<string | null>(null)

  const [step, setStep] = useState<Step>(1)
  const [form, setForm] = useState<FormData>({
    niam: '',
    fullName: registrationContext.fullName ?? '',
    email: registrationContext.email ?? '',
    whatsapp: registrationContext.whatsapp ?? '',
    institution: registrationContext.institution ?? '',
    institutionId: null,
    selectedClassId: '',
    customResponses: {},
    proofFile: null,
  })
  const [member, setMember] = useState<MemberLookup | null>(null)
  const [isCheckingMember, setIsCheckingMember] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [registeredParticipant, setRegisteredParticipant] = useState<Participant | null>(null)
  const [submittedPayment, setSubmittedPayment] = useState<SubmittedPayment | null>(null)
  const [submitError, setSubmitError] = useState('')
  const [errorState, setErrorState] = useState<RegisterErrorState>('')
  const [institutionOpen, setInstitutionOpen] = useState(false)
  const [institutionQuery, setInstitutionQuery] = useState('')
  const registrationLocked = Boolean(registeredParticipant)
  const isLoggedIn = registrationContext.isLoggedIn
  const profileComplete = Boolean(
    registrationContext.fullName
      && registrationContext.email
      && registrationContext.whatsapp
      && registrationContext.institution,
  )
  const profileNiam = registrationContext.niam?.trim() ?? ''

  useEffect(() => {
    let active = true

    async function loadInstitutions() {
      try {
        const response = await fetch('/api/institutions', { cache: 'no-store' })
        const payload = await response.json()
        if (response.ok && payload.ok && active) setInstitutionOptions(payload.data ?? [])
      } catch {
        if (active) setInstitutionOptions([])
      }
    }

    loadInstitutions()
    return () => {
      active = false
    }
  }, [])

  const filteredInstitutions = useMemo(() => {
    const keyword = (institutionQuery || form.institution).trim().toLowerCase()
    if (!keyword) return institutionOptions
    return institutionOptions.filter((option) => {
      const haystacks = [option.name, option.subtitle ?? '', option.kind]
      return haystacks.some((value) => value.toLowerCase().includes(keyword))
    })
  }, [form.institution, institutionOptions, institutionQuery])
  const canUseCustomInstitution = event.is_open_for_public && institutionQuery.trim().length > 0
  const isNiamRegistration = Boolean(member) || Boolean(isLoggedIn && profileNiam)
  const finalName = isLoggedIn ? registrationContext.fullName ?? '' : member?.fullName ?? form.fullName
  const finalInstitution = isLoggedIn ? registrationContext.institution ?? '' : member?.unit ?? form.institution
  const finalWhatsapp = isLoggedIn ? registrationContext.whatsapp ?? '' : form.whatsapp
  const finalPrice = event.is_paid ? (isNiamRegistration ? event.price_niam : event.price_public) : 0
  const usesGateway = event.is_paid && event.payment_method === 'gateway'
  const hasManualBankAccount = !event.is_paid || usesGateway || Boolean(event.bank_account)
  const registrationPaymentReady = event.registration_payment_ready === true
  const registeredBankAccount = registeredParticipant ? registeredParticipant.event?.bank_account ?? null : null
  const invoiceBasePrice = registeredParticipant?.event
    ? (registeredParticipant.registration_path === 'NIAM'
        ? registeredParticipant.event.price_niam ?? finalPrice
        : registeredParticipant.event.price_public ?? finalPrice)
    : finalPrice
  const totalAmount = registeredParticipant ? registeredParticipant.unique_amount : 0
  const uniqueCode = registeredParticipant ? Math.max(0, totalAmount - invoiceBasePrice) : 0
  const selectedClass = event.classes?.find((eventClass) => eventClass.id === form.selectedClassId)
  const hasClasses = Boolean(event.classes?.length)

  const customFieldsValid = useMemo(() => {
    if (!event.custom_fields) return true
    return event.custom_fields.every((field) => {
      if (!field.is_required) return true
      const response = form.customResponses[field.id]
      return Boolean(response) && (!Array.isArray(response) || response.length > 0)
    })
  }, [event.custom_fields, form.customResponses])

  const canContinueToPayment = Boolean(finalName)
    && (isLoggedIn ? profileComplete : isNiamRegistration || (Boolean(form.whatsapp) && Boolean(finalInstitution)))
    && (!hasClasses || Boolean(form.selectedClassId))
    && customFieldsValid
    && hasManualBankAccount
    && registrationPaymentReady

  useEffect(() => {
    function handleClickOutside(eventValue: MouseEvent) {
      if (institutionRef.current && !institutionRef.current.contains(eventValue.target as Node)) {
        setInstitutionOpen(false)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  async function validateNiam() {
    const value = form.niam.trim()
    if (!value) {
      setMember(null)
      return
    }

    setIsCheckingMember(true)
    setSubmitError('')
    try {
      const payload = await validateNiamAction(value)
      if (!payload.ok) throw new Error(payload.error || 'Validasi NIAM gagal')

      const nextMember = payload.data.valid ? payload.data.data : null
      setMember(nextMember)

      if (nextMember) {
        const matchedInstitution = institutionOptions.find(
          (option) => option.name.trim().toLowerCase() === nextMember.unit.trim().toLowerCase(),
        )
        setForm((current) => ({
          ...current,
          fullName: current.fullName || nextMember.fullName,
          institution: current.institution || nextMember.unit,
          institutionId: current.institutionId || matchedInstitution?.id || null,
        }))
      }
    } catch {
      setMember(null)
    } finally {
      setIsCheckingMember(false)
    }
  }

  function handleCustomResponse(id: string, value: string | string[]) {
    setForm((current) => ({ ...current, customResponses: { ...current.customResponses, [id]: value } }))
  }

  function handleCheckboxToggle(id: string, option: string) {
    const current = (form.customResponses[id] as string[]) || []
    handleCustomResponse(id, current.includes(option) ? current.filter((item) => item !== option) : [...current, option])
  }

  function selectInstitution(option: InstitutionOption) {
    setForm((current) => ({
      ...current,
      institution: option.name,
      institutionId: option.id,
    }))
    setInstitutionQuery('')
    setInstitutionOpen(false)
  }

  function useCustomInstitution() {
    const value = institutionQuery.trim()
    if (!value) return
    setForm((current) => ({
      ...current,
      institution: value,
      institutionId: null,
    }))
    setInstitutionOpen(false)
  }

  function handleProofFile(file: File | null) {
    setSubmitError('')
    if (!file) {
      setForm((current) => ({ ...current, proofFile: null }))
      return
    }
    if (!PAYMENT_PROOF_TYPES.includes(file.type)) {
      setForm((current) => ({ ...current, proofFile: null }))
      setSubmitError('Format bukti transfer harus JPG, PNG, atau WebP')
      return
    }
    if (file.size > MAX_PAYMENT_PROOF_SIZE) {
      setForm((current) => ({ ...current, proofFile: null }))
      setSubmitError('Ukuran bukti transfer maksimal 4MB')
      return
    }
    setForm((current) => ({ ...current, proofFile: file }))
  }

  async function uploadPaymentProof(qrToken: string, file: File) {
    const body = new FormData()
    body.append('payment_proof', file)
    const payload = await uploadPaymentProofAction(qrToken, body)
    if (!payload.ok) throw new Error(payload.error || 'Upload bukti transfer gagal')
    return payload.data
  }

  async function submitRegistration() {
    setSubmitError('')
    setErrorState('')
    setIsSubmitting(true)

    try {
      const registrationPath = isNiamRegistration ? 'NIAM' : 'UMUM'
      const identityPayload = isLoggedIn
        ? {
            registration_path: registrationPath,
            niam: registrationPath === 'NIAM' ? profileNiam : undefined,
            full_name: registrationPath === 'UMUM' ? finalName : undefined,
            email: registrationPath === 'UMUM' ? form.email : undefined,
            institution_name: registrationPath === 'UMUM' ? finalInstitution : undefined,
            whatsapp: registrationPath === 'UMUM' ? finalWhatsapp : undefined,
          }
        : {
            registration_path: registrationPath,
            niam: member?.niam,
            full_name: finalName,
            email: form.email,
            institution_name: finalInstitution,
            whatsapp: form.whatsapp,
          }

      const payload = await registerEventAction(event.id, {
        ...identityPayload,
        class_id: form.selectedClassId,
        custom_responses: form.customResponses,
        _idempotency_key: registrationIdempotencyKeyRef.current ??= globalThis.crypto.randomUUID(),
      })

      if (!payload.ok) {
        const message = String(payload.error || '')
        if (message.toLowerCase().includes('econnrefused') || message.toLowerCase().includes('connect ')) {
          setErrorState('submit-unavailable')
          return
        }
        throw new Error(payload.error || 'Pendaftaran gagal')
      }

      const participant = payload.data.participant
      setRegisteredParticipant(participant)
      setSubmittedPayment({
        provider: participant.payment?.provider ?? null,
        payUrl: participant.payment?.payUrl ?? participant.payment?.qrUrl ?? null,
        paymentId: participant.paymentId ?? payload.data.paymentId ?? null,
      })
      if (usesGateway || !event.is_paid) setSubmitted(true)
      if (!payload.data.requiresPayment) {
        const token = payload.data.ticketCode || participant.qr_token
        setTimeout(() => router.push(`/ticket?token=${encodeURIComponent(token)}`), 800)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Pendaftaran gagal'
      if (message.toLowerCase().includes('econnrefused') || message.toLowerCase().includes('connect ')) {
        setErrorState('submit-unavailable')
      } else {
        setSubmitError(message)
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  async function submitPaymentProof() {
    setSubmitError('')
    if (!registeredParticipant || !form.proofFile) return
    setIsSubmitting(true)

    try {
      const proofParticipant = await uploadPaymentProof(registeredParticipant.qr_token, form.proofFile)
      setRegisteredParticipant(proofParticipant)
      setSubmittedPayment({
        provider: proofParticipant.payment?.provider ?? null,
        payUrl: proofParticipant.payment?.payUrl ?? proofParticipant.payment?.qrUrl ?? null,
        paymentId: proofParticipant.paymentId ?? null,
      })
      setSubmitted(true)
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : 'Upload bukti transfer gagal')
    } finally {
      setIsSubmitting(false)
    }
  }

  if (submitted && !event.is_paid) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#f0f4f0] px-6 text-center">
        <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-full bg-[#e8f0ec]">
          <CheckCircle className="h-10 w-10 text-[#1B4332]" />
        </div>
        <h2 className="text-xl font-extrabold text-[#1B4332]">Pendaftaran Berhasil!</h2>
        <p className="mt-2 text-sm text-gray-500">Mengalihkan ke E-Tiket kamu...</p>
      </div>
    )
  }

  if (submitted && event.is_paid) {
    if (usesGateway) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#f0f4f0] px-6 text-center">
          <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-full bg-amber-50">
            <BadgeCheck className="h-10 w-10 text-[#C9A227]" />
          </div>
          <h2 className="text-xl font-extrabold text-[#1B4332]">Pendaftaran Berhasil</h2>
          <p className="mb-8 mt-2 text-sm leading-relaxed text-gray-500">
            Lanjutkan pembayaran melalui Paymenku. QR aktif setelah pembayaran dikonfirmasi.
          </p>
          {submittedPayment?.payUrl ? (
            <a href={submittedPayment.payUrl} className={btnGold}>
              Bayar Sekarang
            </a>
          ) : (
            <p className="rounded-2xl border border-amber-100 bg-amber-50 p-4 text-sm font-semibold text-amber-700">
              Link pembayaran belum tersedia. ID pembayaran: {submittedPayment?.paymentId || '-'}.
            </p>
          )}
        </div>
      )
    }

    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#f0f4f0] px-6 text-center">
        <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-full bg-amber-50">
          <BadgeCheck className="h-10 w-10 text-[#C9A227]" />
        </div>
        <h2 className="text-xl font-extrabold text-[#1B4332]">Bukti Transfer Terkirim</h2>
        <p className="mb-8 mt-2 text-sm leading-relaxed text-gray-500">
          Menunggu verifikasi panitia.<br />QR aktif setelah pembayaran dikonfirmasi.
        </p>
        <Link href="/" className="text-sm font-bold text-[#1B4332] underline underline-offset-4">
          Kembali ke Beranda
        </Link>
      </div>
    )
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#f0f4f0]">
      <div className="bg-white px-4 pb-3 pt-4 shadow-sm">
        <div className="mb-4 flex items-center gap-3">
          <button
            type="button"
            onClick={() => (step === 1 ? router.back() : setStep(1))}
            disabled={registrationLocked}
            className="flex h-9 w-9 items-center justify-center rounded-full bg-[#e8f0ec] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ArrowLeft className="h-4 w-4 text-[#1B4332]" />
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-gray-400">Daftar Event</p>
            <p className="truncate text-sm font-bold text-[#1B4332]">{event.title}</p>
          </div>
        </div>

        <div className="flex gap-2">
          {['Data Peserta', event.is_paid ? 'Pembayaran' : 'Konfirmasi'].map((label, index) => (
            <div key={label} className="flex-1">
              <div className={`mb-1.5 h-1.5 rounded-full transition-colors ${index + 1 <= step ? 'bg-[#1B4332]' : 'bg-gray-200'}`} />
              <p className={`text-[10px] font-semibold ${index + 1 === step ? 'text-[#1B4332]' : 'text-gray-400'}`}>
                {label}
              </p>
            </div>
          ))}
        </div>
      </div>

      <div className="flex-1 space-y-4 px-4 py-6">
        {errorState === 'submit-unavailable' ? (
          <div className="rounded-2xl border border-white/80 bg-white p-4 shadow-sm">
            <p className="text-sm font-bold text-[#1B4332]">Pendaftaran belum bisa diproses</p>
            <p className="mt-1 text-sm leading-relaxed text-gray-500">
              Sistem sedang belum dapat menyimpan pendaftaran. Silakan coba kembali nanti.
            </p>
          </div>
        ) : null}

        {submitError ? (
          <div className="flex items-start gap-2 rounded-2xl border border-amber-100 bg-amber-50 p-4 text-sm font-semibold text-amber-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {submitError}
          </div>
        ) : null}

        {step === 1 ? (
          <>
            {registrationContext.isLoggedIn ? (
              <div className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-sm">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#e8f0ec]">
                    <UserRound className="h-5 w-5 text-[#1B4332]" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Login terdeteksi</p>
                    <p className="truncate text-sm font-bold text-[#1B4332]">{registrationContext.fullName ?? 'Peserta'}</p>
                    <p className="truncate text-xs text-gray-400">{registrationContext.email ?? '-'}</p>
                  </div>
                </div>
                <div className="mt-4 space-y-2 rounded-2xl bg-[#f4f7f5] p-3">
                  <SummaryRow label="WhatsApp" value={registrationContext.whatsapp ?? '-'} />
                  <SummaryRow label="Instansi" value={registrationContext.institution ?? '-'} />
                  {profileNiam ? <SummaryRow label="NIAM" value={profileNiam} /> : null}
                </div>
                {!profileComplete ? (
                  <div className="mt-3 rounded-2xl border border-amber-100 bg-amber-50 p-3">
                    <p className="text-sm font-bold text-amber-800">Profil belum lengkap</p>
                    <p className="mt-1 text-xs leading-relaxed text-amber-700">
                      Lengkapi WhatsApp dan instansi di profil agar data pendaftaran mengikuti akun Anda.
                    </p>
                    <Link
                      href="/profile/edit"
                      className="mt-3 inline-flex rounded-full bg-[#1B4332] px-4 py-2 text-xs font-bold text-white"
                    >
                      Lengkapi Profil
                    </Link>
                  </div>
                ) : null}
              </div>
            ) : null}

            {!isLoggedIn ? (
              <div className="rounded-2xl bg-white p-4 shadow-sm">
                <p className="text-lg font-extrabold text-[#1B4332]">ID Anggota MPJ</p>
                <p className="mt-1 text-xs leading-relaxed text-gray-500">
                  Isi jika Anda anggota MPJ. Kosongkan jika belum memiliki NIAM.
                </p>
                <div className="mt-4 flex gap-2">
                  <input
                    type="text"
                    placeholder="Contoh: MPJ-001"
                    value={form.niam}
                    onChange={(eventValue) => {
                      setForm((current) => ({ ...current, niam: eventValue.target.value }))
                      setMember(null)
                    }}
                    className={inputClass}
                  />
                  <button
                    type="button"
                    onClick={validateNiam}
                    disabled={isCheckingMember || !form.niam.trim()}
                    className="rounded-2xl bg-[#1B4332] px-4 text-xs font-bold text-white disabled:opacity-50"
                  >
                    {isCheckingMember ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Cek'}
                  </button>
                </div>

                {member ? (
                  <div className="mt-3 flex items-start gap-3 rounded-2xl bg-[#e8f0ec] p-4">
                    <CheckCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#1B4332]" />
                    <div>
                      <p className="text-sm font-bold text-[#1B4332]">Data anggota terdeteksi</p>
                      <p className="mt-1 text-sm font-semibold text-[#1B4332]">{member.fullName}</p>
                      <p className="text-xs text-gray-500">{member.niam} - {member.unit || 'Unit belum tercatat'}</p>
                      <p className="mt-1 text-xs text-[#1B4332]/75">Benefit anggota akan diterapkan otomatis.</p>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {!isLoggedIn && !member ? (
              <div className="rounded-2xl bg-white p-4 shadow-sm">
                <p className="mb-3 text-lg font-extrabold text-[#1B4332]">Data Peserta</p>
                <div className="space-y-3">
                  <input
                    type="text"
                    placeholder="Nama Lengkap"
                    value={form.fullName}
                    onChange={(eventValue) => setForm((current) => ({ ...current, fullName: eventValue.target.value }))}
                    className={inputClass}
                  />
                  <input
                    type="tel"
                    placeholder="No. WhatsApp (08xx)"
                    value={form.whatsapp}
                    onChange={(eventValue) => setForm((current) => ({ ...current, whatsapp: eventValue.target.value }))}
                    className={inputClass}
                  />
                  <InstitutionCombobox
                    formInstitution={form.institution}
                    institutionId={form.institutionId}
                    institutionOpen={institutionOpen}
                    institutionQuery={institutionQuery}
                    filteredInstitutions={filteredInstitutions}
                    canUseCustomInstitution={canUseCustomInstitution}
                    institutionRef={institutionRef}
                    onFocus={() => {
                      setInstitutionOpen(true)
                      setInstitutionQuery(form.institution)
                    }}
                    onChange={(value) => {
                      const matchedInstitution = institutionOptions.find(
                        (option) => option.name.trim().toLowerCase() === value.trim().toLowerCase(),
                      )
                      setInstitutionOpen(true)
                      setInstitutionQuery(value)
                      setForm((current) => ({
                        ...current,
                        institution: value,
                        institutionId: matchedInstitution?.id ?? null,
                      }))
                    }}
                    onSelect={selectInstitution}
                    onUseCustom={useCustomInstitution}
                  />
                </div>
              </div>
            ) : null}

            {hasClasses ? (
              <div className="space-y-3">
                <p className="text-sm font-extrabold text-[#1B4332]">Pilih Kelas <span className="text-red-500">*</span></p>
                {event.classes?.map((eventClass) => {
                  const full = eventClass.quota !== null && eventClass.quota !== undefined && (eventClass.registeredCount ?? 0) >= eventClass.quota
                  return (
                    <button
                      key={eventClass.id}
                      type="button"
                      disabled={full}
                      onClick={() => setForm((current) => ({ ...current, selectedClassId: eventClass.id }))}
                      className={`w-full rounded-2xl border-2 bg-white p-4 text-left shadow-sm transition-all ${
                        form.selectedClassId === eventClass.id ? 'border-[#1B4332]' : 'border-transparent hover:border-[#1B4332]/30'
                      } ${full ? 'cursor-not-allowed opacity-50' : ''}`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="font-bold text-[#1B4332]">{eventClass.name}</p>
                          <p className="mt-0.5 text-xs text-gray-500">
                            {eventClass.quota ? `${eventClass.registeredCount ?? 0}/${eventClass.quota} peserta` : 'Kuota tidak dibatasi'}
                          </p>
                        </div>
                        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${full ? 'bg-red-50 text-red-600' : 'bg-emerald-50 text-emerald-700'}`}>
                          {full ? 'Penuh' : 'Tersedia'}
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            ) : null}

            {event.custom_fields?.length ? (
              <CustomFields
                customFields={event.custom_fields}
                responses={form.customResponses}
                onCustomResponse={handleCustomResponse}
                onCheckboxToggle={handleCheckboxToggle}
              />
            ) : null}

            <div className="rounded-2xl bg-white p-4 shadow-sm">
              <SummaryRow label="Jalur" value={isNiamRegistration ? 'NIAM' : 'Umum'} />
            </div>

            {!registrationPaymentReady ? (
              <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                <p className="text-sm font-bold text-amber-900">Pendaftaran belum dapat dilanjutkan</p>
                <p className="mt-1 text-sm leading-relaxed text-amber-800">
                  {event.registration_payment_message
                    || 'Konfigurasi pembayaran event ini belum siap. Silakan hubungi panitia.'}
                </p>
              </div>
            ) : null}

            <button type="button" className={btnGold} disabled={!canContinueToPayment} onClick={() => setStep(2)}>
              Lanjut {event.is_paid ? 'ke Pembayaran' : 'Konfirmasi'}
            </button>
          </>
        ) : (
          <>
            <p className="text-lg font-extrabold text-[#1B4332]">
              {event.is_paid && !usesGateway && registeredParticipant ? 'Invoice Pembayaran' : 'Konfirmasi Pendaftaran'}
            </p>

            <div className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
              <SummaryRow label="Event" value={event.title} />
              <SummaryRow label="Tipe Peserta" value={isNiamRegistration ? 'Anggota MPJ' : 'Peserta Umum'} />
              <SummaryRow label="Nama" value={finalName} />
              <SummaryRow label="WhatsApp" value={finalWhatsapp || '-'} />
              <SummaryRow label="Asal Pesantren / Instansi" value={finalInstitution} />
              {isNiamRegistration ? <SummaryRow label="NIAM" value={isLoggedIn ? profileNiam : normalizeNiam(form.niam)} /> : null}
              {selectedClass ? <SummaryRow label="Kelas" value={selectedClass.name} /> : null}

              {event.is_paid && (usesGateway || registeredParticipant) ? (
                <>
                  <div className="space-y-2 border-t border-dashed border-gray-200 pt-3">
                    <div className="flex justify-between text-sm">
                      <span className="text-gray-400">Harga tiket</span>
                      <span className="font-semibold text-gray-700">{formatRupiah(invoiceBasePrice)}</span>
                    </div>
                    {!usesGateway ? (
                      <div className="flex justify-between text-sm">
                        <span className="text-gray-400">Kode unik</span>
                        <span className="font-semibold text-gray-700">+{uniqueCode}</span>
                      </div>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-between border-t border-gray-200 pt-3">
                    <span className="font-bold text-[#1B4332]">Total Transfer</span>
                    <span className="text-lg font-extrabold text-[#C9A227]">{formatRupiah(totalAmount)}</span>
                  </div>
                </>
              ) : null}
            </div>

            {event.is_paid && !usesGateway && registeredParticipant && registeredBankAccount ? (
              <>
                <div className="space-y-1 rounded-2xl bg-[#1B4332] p-5">
                  <p className="mb-2 text-xs font-bold uppercase tracking-widest text-[#C9A227]">Transfer ke</p>
                  <p className="text-base font-bold text-white">{registeredBankAccount.bank_name}</p>
                  <p className="text-2xl font-extrabold tracking-wider text-white">{registeredBankAccount.account_number}</p>
                  <p className="text-sm text-gray-300">a/n {registeredBankAccount.account_name}</p>
                  <div className="mt-3 rounded-xl bg-white/10 px-3 py-2">
                    <p className="text-xs font-semibold text-[#C9A227]">
                      Transfer tepat {formatRupiah(totalAmount)} termasuk kode unik
                    </p>
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-sm font-bold text-[#1B4332]">Upload Bukti Transfer</p>
                  <label className="flex h-36 w-full cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[#1B4332]/30 bg-white shadow-sm transition-colors active:bg-[#e8f0ec]">
                    <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-[#e8f0ec]">
                      <Upload className="h-5 w-5 text-[#1B4332]" />
                    </div>
                    <p className="text-sm font-semibold text-[#1B4332]">
                      {form.proofFile ? form.proofFile.name : 'Tap untuk upload bukti'}
                    </p>
                    <p className="mt-0.5 text-xs text-gray-400">JPG, PNG, WebP, max 4MB</p>
                    <input type="file" accept={PAYMENT_PROOF_ACCEPT} className="hidden" onChange={(eventValue) => handleProofFile(eventValue.target.files?.[0] ?? null)} />
                  </label>
                </div>

                <button type="button" className={btnGold} onClick={submitPaymentProof} disabled={isSubmitting || !form.proofFile}>
                  {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Kirim Bukti Transfer
                </button>
              </>
            ) : event.is_paid && !usesGateway ? (
              <button type="button" className={btnGold} onClick={submitRegistration} disabled={isSubmitting}>
                {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Buat Invoice Pembayaran
              </button>
            ) : event.is_paid && usesGateway ? (
              <button type="button" className={btnGold} onClick={submitRegistration} disabled={isSubmitting}>
                {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Buat Link Pembayaran
              </button>
            ) : (
              <button type="button" className={btnGold} onClick={submitRegistration} disabled={isSubmitting}>
                {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Konfirmasi Pendaftaran
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}

function InstitutionCombobox({
  formInstitution,
  institutionId,
  institutionOpen,
  institutionQuery,
  filteredInstitutions,
  canUseCustomInstitution,
  institutionRef,
  onFocus,
  onChange,
  onSelect,
  onUseCustom,
}: {
  formInstitution: string
  institutionId: string | null
  institutionOpen: boolean
  institutionQuery: string
  filteredInstitutions: InstitutionOption[]
  canUseCustomInstitution: boolean
  institutionRef: RefObject<HTMLDivElement | null>
  onFocus: () => void
  onChange: (value: string) => void
  onSelect: (option: InstitutionOption) => void
  onUseCustom: () => void
}) {
  return (
    <div className="space-y-1">
      <label className="text-xs font-semibold text-gray-700">Asal Pesantren / Instansi</label>
      <div ref={institutionRef} className="relative">
        <div className="relative">
          <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            placeholder="Cari pesantren atau instansi..."
            value={institutionOpen ? institutionQuery : formInstitution}
            onFocus={onFocus}
            onChange={(eventValue) => onChange(eventValue.target.value)}
            className={`${inputClass} pl-11`}
          />
        </div>

        {institutionOpen ? (
          <div className="absolute left-0 right-0 top-full z-30 mt-1.5 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-xl">
            <div className="max-h-64 overflow-y-auto">
              {filteredInstitutions.length > 0 ? (
                filteredInstitutions.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => onSelect(option)}
                    className={`w-full px-3 py-2.5 text-left transition-colors hover:bg-[#1B4332]/5 ${
                      option.id === institutionId ? 'bg-[#1B4332]/5' : ''
                    }`}
                  >
                    <p className="truncate text-sm font-semibold text-[#1B4332]">{option.name}</p>
                    {option.subtitle ? <p className="mt-0.5 truncate text-[11px] text-gray-400">{option.subtitle}</p> : null}
                  </button>
                ))
              ) : (
                <div className="p-3">
                  <p className="text-sm text-gray-400">Data belum tersedia. Pastikan penulisan sudah benar.</p>
                  {canUseCustomInstitution ? (
                    <button
                      type="button"
                      onClick={onUseCustom}
                      className="mt-3 w-full rounded-xl border border-[#1B4332]/10 bg-[#1B4332]/5 px-3 py-2 text-sm font-semibold text-[#1B4332]"
                    >
                      Gunakan sebagai instansi baru
                    </button>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>
      <p className="text-xs text-gray-400">Ketik nama pesantren atau instansi Anda.</p>
    </div>
  )
}

function CustomFields({
  customFields,
  responses,
  onCustomResponse,
  onCheckboxToggle,
}: {
  customFields: NonNullable<Event['custom_fields']>
  responses: Record<string, string | string[]>
  onCustomResponse: (id: string, value: string | string[]) => void
  onCheckboxToggle: (id: string, option: string) => void
}) {
  return (
    <div className="space-y-4">
      <p className="text-sm font-extrabold text-[#1B4332]">Pertanyaan Tambahan</p>
      {customFields.map((field) => (
        <div key={field.id} className="space-y-2 rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
          <label className="text-xs font-semibold text-gray-700">
            {field.label} {field.is_required ? <span className="text-red-500">*</span> : null}
          </label>

          {field.type === 'short_text' ? (
            <input className={inputClass} value={(responses[field.id] as string) || ''} onChange={(eventValue) => onCustomResponse(field.id, eventValue.target.value)} />
          ) : null}
          {field.type === 'long_text' ? (
            <textarea className={`${inputClass} min-h-24 resize-none`} value={(responses[field.id] as string) || ''} onChange={(eventValue) => onCustomResponse(field.id, eventValue.target.value)} />
          ) : null}
          {field.type === 'dropdown' ? (
            <select className={inputClass} value={(responses[field.id] as string) || ''} onChange={(eventValue) => onCustomResponse(field.id, eventValue.target.value)}>
              <option value="" disabled>Pilih Opsi</option>
              {field.options.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          ) : null}
          {field.type === 'radio' ? (
            <div className="space-y-2 pt-1">
              {field.options.map((option) => (
                <label key={option} className="flex items-center gap-2 text-sm text-gray-700">
                  <input type="radio" name={`radio-${field.id}`} value={option} checked={responses[field.id] === option} onChange={(eventValue) => onCustomResponse(field.id, eventValue.target.value)} />
                  {option}
                </label>
              ))}
            </div>
          ) : null}
          {field.type === 'checkbox' ? (
            <div className="space-y-2 pt-1">
              {field.options.map((option) => {
                const checked = ((responses[field.id] as string[]) || []).includes(option)
                return (
                  <label key={option} className="flex items-center gap-2 text-sm text-gray-700">
                    <input type="checkbox" checked={checked} onChange={() => onCheckboxToggle(field.id, option)} />
                    {option}
                  </label>
                )
              })}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  )
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 text-sm">
      <span className="shrink-0 text-gray-400">{label}</span>
      <span className="line-clamp-2 text-right font-semibold text-[#1B4332]">{value}</span>
    </div>
  )
}
