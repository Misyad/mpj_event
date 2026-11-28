export type EventStatus =
  | 'draft'
  | 'pending'
  | 'published'
  | 'rejected'
  | 'registration_closed'
  | 'ongoing'
  | 'completed'
export type EventCategory = 'Pelatihan' | 'Seremonial' | 'Rapat'
export type RegistrationPath = 'NIAM' | 'UMUM'
export type PaymentStatus = 'Free' | 'Unpaid' | 'Pending_Approval' | 'Paid'
export type AttendanceStatus = 'Registered' | 'Confirmed' | 'Attended' | 'Cancelled' | 'registered' | 'confirmed' | 'attended' | 'cancelled'
export type RegistrationStatus = 'open' | 'closed' | 'full'
export type SpeakerCategory = string
export type EventScope = 'pusat' | 'regional'
export type LocationType = 'offline' | 'online'
export type EventPaymentMethod = 'manual' | 'gateway'
export type GatewayProvider = 'paymenku' | string
export type GatewayConfig = {
  channel_code?: string
  channel_name?: string
  channelCode?: string
  channelName?: string
}

export type CustomFieldType = 'short_text' | 'long_text' | 'radio' | 'dropdown' | 'checkbox'

export interface CustomField {
  id: string
  event_id?: string
  label: string
  type: CustomFieldType
  options: string[] // Kosong jika bukan multiple choice
  is_required: boolean
  order: number
}

export interface CustomResponse {
  field_id: string
  value: string | string[]
}

export interface EventClass {
  id: string
  event_id?: string
  name: string
  quota?: number | null
  registeredCount?: number
  order?: number
}

export interface Event {
  id: string
  title: string
  slug?: string
  category: EventCategory
  poster_url: string
  posterUrl?: string
  description: string
  location_gmaps: string
  locationMapsUrl?: string
  location_name: string
  location?: string
  locationType?: LocationType
  meetingUrl?: string
  start_date: string
  dateStart?: string
  event_date?: string
  eventDate?: string
  event_time?: string
  eventTime?: string
  dateEnd?: string
  is_open_for_public: boolean
  allowPublic?: boolean
  is_paid: boolean
  isPaidEvent?: boolean
  payment_method?: EventPaymentMethod
  paymentMethod?: EventPaymentMethod
  registration_payment_ready?: boolean
  registration_payment_message?: string | null
  gateway_provider?: GatewayProvider | null
  gatewayProvider?: GatewayProvider | null
  gateway_config?: GatewayConfig | null
  gatewayConfig?: GatewayConfig | null
  price_niam: number
  priceNiam?: number
  price_public: number
  priceUmum?: number
  status: EventStatus
  scope?: EventScope
  regionId?: string | null
  isPublished?: boolean
  isPublic?: boolean
  bank_account: BankAccount | null
  // New fields
  max_participants?: number
  quota?: number
  current_participants?: number
  registeredCount?: number
  attendedCount?: number
  status_pendaftaran?: RegistrationStatus
  registration_deadline?: string
  registrationDeadline?: string
  speaker_id?: string
  custom_fields?: CustomField[]
  classes?: EventClass[]
  certificateEnabled?: boolean
  certificateTemplateUrl?: string | null
  certificateTemplateName?: string | null
  certificateGeneratedCount?: number
  certificateLayout?: CertificateTemplateLayout
}

export interface EventCertificateRecord {
  id: string
  eventId: string
  participantId: string
  participantName: string
  ticketCode: string
  certificateNumber: string
  verificationCode: string
  status: CertificateStatus
  templateUrl: string | null
  templateName?: string | null
  eventTitle?: string | null
  signerName?: string | null
  signerRole?: string | null
  issuedAt?: string | null
  revokedAt?: string | null
  revokedReason?: string | null
  reissuedFrom?: string | null
  generatedFileUrl?: string | null
  generatedChecksum?: string | null
  generatedAt: string
}

export type CertificateStatus = 'active' | 'revoked' | 'expired' | 'reissued'

export type CertificateTemplateFieldKey =
  | 'certificate_number'
  | 'participant_name'
  | 'event_name'
  | 'role'
  | 'signer_name'
  | 'date'
  | 'qr_code'

export type CertificateTemplateElement = {
  x: number
  y: number
  width: number
  fontSize: number
  fontWeight?: '400' | '500' | '600' | '700' | '800'
  color?: string
  align?: 'left' | 'center' | 'right'
  fontFamily?: string
  lineHeight?: number
  multiline?: boolean
}

export type CertificateTemplateLayout = Record<CertificateTemplateFieldKey, CertificateTemplateElement>

export type CertificateReusableTemplate = {
  id: string
  name: string
  templateUrl: string | null
  layout: CertificateTemplateLayout
  createdAt: string
}

export interface BankAccount {
  bank_name: string
  account_number: string
  account_name: string
}

export interface Crew {
  niam: string
  full_name: string
  unit: string
  photo_url: string
}

export interface Guest {
  id: string
  full_name: string
  institution_name: string
  whatsapp: string
}

export interface Participant {
  id: string
  event_id: string
  eventId?: string
  registration_path: RegistrationPath
  type?: 'niam' | 'umum'
  payment_status: PaymentStatus
  unique_amount: number
  payment_proof_url: string | null
  payment_proof_name?: string | null
  payment_proof_mime?: string | null
  payment_proof_size?: number | null
  payment_proof_uploaded_at?: string | null
  attendance_status: AttendanceStatus
  status?: AttendanceStatus
  qr_token: string
  ticketCode?: string
  paymentId?: string | null
  payment?: {
    id?: string | null
    method?: EventPaymentMethod | string | null
    provider?: string | null
    channel?: string | null
    payUrl?: string | null
    qrUrl?: string | null
    expiresAt?: string | null
    status?: string | null
    paymentProof?: {
      url: string
      name?: string | null
      mimeType?: string | null
      size?: number | null
      uploadedAt?: string | null
    } | null
  } | null
  classId?: string | null
  full_name?: string
  fullName?: string
  email?: string | null
  institution_name?: string
  institution?: string
  whatsapp?: string
  checked_in_at?: string | null
  attendedAt?: string | null
  crew?: Crew
  guest?: Guest
  event?: Pick<Event, 'id' | 'title'> & Partial<Omit<Event, 'id' | 'title' | 'status'>> & { status?: string }
  customAnswers?: Record<string, unknown>
}

export interface StaffMember {
  id: string
  event_id: string
  niam: string
  full_name: string
  role: string
  unit: string
}

export interface PaymentRecord {
  id: string
  event_id: string
  participant_id: string
  participant_name: string
  path: RegistrationPath
  amount: number
  status: PaymentStatus
  submitted_at: string | null
  verified_at: string | null
  provider?: string | null
  channel?: string | null
  externalRef?: string | null
  checkoutUrl?: string | null
  externalStatus?: string | null
}

export interface Pesantren {
  id: string
  name: string
  founder: string
  region: string
  scope?: EventScope
  regionId?: string | null
  kabupaten: string
  total_santri: number
  status: 'Aktif' | 'Non-Aktif'
}

export interface MediaUnit {
  id: string
  name: string
  type: string
  region: string
  scope?: EventScope
  regionId?: string | null
  pic: string
  status: 'Aktif' | 'Non-Aktif'
}

export interface CrewMember {
  id: string
  niam: string
  full_name: string
  unit: string
  scope?: EventScope
  regionId?: string | null
  role: string
  pesantren: string
  joined_at: string
}

export interface AdminStats {
  total_events: number
  pending_approval: number
  total_participants: number
  total_pesantren: number
  events_this_month: number
}

export interface Speaker {
  id: string
  nama_lengkap: string
  alamat: string
  keahlian: string[]
  no_telp: string
  portfolio_url: string
  kategori: SpeakerCategory
  foto_url: string
  bio: string
  whatsapp_notif_sent?: boolean
}
