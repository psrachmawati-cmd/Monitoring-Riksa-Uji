export type Role =
  | 'ADMIN'
  | 'PM'
  | 'KOORDINATOR'
  | 'INSPEKTOR'
  | 'QAQC'
  | 'DOC_CONTROLLER'
  | 'KLIEN';

export type UserStatus = 'ACTIVE' | 'INACTIVE';

export type PipelineStage =
  | 'NOT_SCHEDULED'
  | 'SCHEDULED'
  | 'INSPECTED'
  | 'REPORT_DRAFT'
  | 'REPORT_REVIEW'
  | 'REPORT_FINAL'
  | 'SUBMITTED_TO_AUTHORITY'
  | 'SUKET_ISSUED'
  | 'PRINTED_BOUND'
  | 'HANDED_OVER'
  | 'ON_HOLD'
  | 'CANCELLED_NA';

export type LinearStage = Exclude<PipelineStage, 'ON_HOLD' | 'CANCELLED_NA'>;

export const LINEAR_STAGES: LinearStage[] = [
  'NOT_SCHEDULED',
  'SCHEDULED',
  'INSPECTED',
  'REPORT_DRAFT',
  'REPORT_REVIEW',
  'REPORT_FINAL',
  'SUBMITTED_TO_AUTHORITY',
  'SUKET_ISSUED',
  'PRINTED_BOUND',
  'HANDED_OVER',
];

export const ALL_STAGES: PipelineStage[] = [
  ...LINEAR_STAGES,
  'ON_HOLD',
  'CANCELLED_NA',
];

export const STAGE_METADATA: Record<
  PipelineStage,
  {
    order: number;
    label: string;
    defaultWeight: number;
    isSpecial: boolean;
    isLightMilestone: boolean;
    ownerRole: string;
  }
> = {
  NOT_SCHEDULED: {
    order: 1,
    label: 'Belum dijadwalkan',
    defaultWeight: 0,
    isSpecial: false,
    isLightMilestone: false,
    ownerRole: 'KOORDINATOR',
  },
  SCHEDULED: {
    order: 2,
    label: 'Terjadwal',
    defaultWeight: 5,
    isSpecial: false,
    isLightMilestone: false,
    ownerRole: 'KOORDINATOR',
  },
  INSPECTED: {
    order: 3,
    label: 'Terinspeksi',
    defaultWeight: 30,
    isSpecial: false,
    isLightMilestone: false,
    ownerRole: 'INSPEKTOR',
  },
  REPORT_DRAFT: {
    order: 4,
    label: 'Draft laporan',
    defaultWeight: 45,
    isSpecial: false,
    isLightMilestone: false,
    ownerRole: 'INSPEKTOR',
  },
  REPORT_REVIEW: {
    order: 5,
    label: 'Review QA/QC',
    defaultWeight: 55,
    isSpecial: false,
    isLightMilestone: false,
    ownerRole: 'QAQC',
  },
  REPORT_FINAL: {
    order: 6,
    label: 'Laporan final',
    defaultWeight: 65,
    isSpecial: false,
    isLightMilestone: false,
    ownerRole: 'QAQC / DOC_CONTROLLER',
  },
  SUBMITTED_TO_AUTHORITY: {
    order: 7,
    label: 'Diajukan ke instansi*',
    defaultWeight: 75,
    isSpecial: false,
    isLightMilestone: true,
    ownerRole: 'DOC_CONTROLLER',
  },
  SUKET_ISSUED: {
    order: 8,
    label: 'SUKET terbit*',
    defaultWeight: 90,
    isSpecial: false,
    isLightMilestone: true,
    ownerRole: 'DOC_CONTROLLER',
  },
  PRINTED_BOUND: {
    order: 9,
    label: 'Cetak & jilid*',
    defaultWeight: 95,
    isSpecial: false,
    isLightMilestone: true,
    ownerRole: 'DOC_CONTROLLER',
  },
  HANDED_OVER: {
    order: 10,
    label: 'Diserahkan ke SHE*',
    defaultWeight: 100,
    isSpecial: false,
    isLightMilestone: true,
    ownerRole: 'DOC_CONTROLLER / PM',
  },
  ON_HOLD: {
    order: 99,
    label: 'Ditahan',
    defaultWeight: 0,
    isSpecial: true,
    isLightMilestone: false,
    ownerRole: 'PM',
  },
  CANCELLED_NA: {
    order: 100,
    label: 'Dibatalkan / N-A',
    defaultWeight: 0,
    isSpecial: true,
    isLightMilestone: false,
    ownerRole: 'PM',
  },
};

export type ReasonCode =
  | 'R01'
  | 'R02'
  | 'R03'
  | 'R04'
  | 'R05'
  | 'R06'
  | 'R07'
  | 'R08'
  | 'R09'
  | 'R10'
  | 'R11'
  | 'R12'
  | 'R13'
  | 'R14';

export const REASON_CODES: Array<{ code: ReasonCode; label: string; requiresNote?: boolean }> = [
  { code: 'R01', label: 'Alat tidak bisa dihentikan / tidak beroperasi' },
  { code: 'R02', label: 'Menunggu jendela shutdown' },
  { code: 'R03', label: 'Izin kerja atau akses area terlambat' },
  { code: 'R04', label: 'Cuaca' },
  { code: 'R05', label: 'Inspektor tidak tersedia' },
  { code: 'R06', label: 'Alat uji bermasalah atau kalibrasi' },
  { code: 'R07', label: 'Menunggu data atau dokumen dari klien' },
  { code: 'R08', label: 'Menunggu jadwal pendampingan Disnaker' },
  { code: 'R09', label: 'Revisi laporan' },
  { code: 'R10', label: 'Antrean review' },
  { code: 'R11', label: 'Proses di instansi pengesah' },
  { code: 'R12', label: 'Perubahan prioritas klien' },
  { code: 'R13', label: 'Alat tidak ditemukan atau kode tidak cocok' },
  { code: 'R14', label: 'Lainnya (catatan wajib)', requiresNote: true },
];

export function getReasonCodeLabel(code: string | undefined): string {
  if (!code) return '—';
  const found = REASON_CODES.find((r) => r.code === code);
  return found ? `${found.code} — ${found.label}` : code;
}

export type ConditionGrade = 'A' | 'B' | 'C' | 'D';

export type EquipmentStatus = 'ACTIVE' | 'INACTIVE' | 'REPLACED';

export type ScheduleStatus = 'PLANNED' | 'CONFIRMED' | 'COMPLETED' | 'RESCHEDULED' | 'CANCELLED';

export type DisnakerAttendance = 'NOT_NEEDED' | 'PENDING' | 'CONFIRMED';

export type PhotoCategory =
  | 'AREA'
  | 'PENERIMA'
  | 'PENURUNAN'
  | 'SAMBUNGAN'
  | 'BAK'
  | 'INSPEKSI'
  | 'HASIL-UKUR'
  | 'TANDA'
  | 'UMUM';

export const PHOTO_CATEGORY_LABELS: Record<PhotoCategory, string> = {
  AREA: 'Foto Area / Lokasi Alat',
  PENERIMA: 'Penerima / Komponen Utama',
  PENURUNAN: 'Penghantar / Jalur Turun',
  SAMBUNGAN: 'Sambungan / Klem Baut',
  BAK: 'Bak Kontrol / Grounding Box',
  INSPEKSI: 'Aktivitas Inspeksi Lapangan',
  'HASIL-UKUR': 'Tampilan Alat Ukur',
  TANDA: 'Plat Tag / Penanda Fisik',
  UMUM: 'Dokumentasi Umum',
};

// Strictly core v2.0 document categories (NO scan SUKET, NO scan surat/berita acara)
export type DocumentCategory =
  | 'FOTO'
  | 'LAP-DRAFT'
  | 'LAP-FINAL-WORD'
  | 'LAP-FINAL-XLS'
  | 'LAP-FINAL-PDF'
  | 'DATA-UKUR'
  | 'TEMPLATE';

export const DOCUMENT_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  FOTO: 'Foto Inspeksi (FOTO-{KATEGORI})',
  'LAP-DRAFT': 'Draft Laporan (LAP-DRAFT)',
  'LAP-FINAL-WORD': 'Laporan Final Word (LAP-FINAL-WORD)',
  'LAP-FINAL-XLS': 'Laporan Final Excel (LAP-FINAL-XLS)',
  'LAP-FINAL-PDF': 'Laporan Final PDF (LAP-FINAL-PDF)',
  'DATA-UKUR': 'Data Hasil Ukur Excel (DATA-UKUR)',
  TEMPLATE: 'Template Laporan (TEMPLATE)',
};

export type DocumentStatus =
  | 'DRAFT'
  | 'IN_REVIEW'
  | 'APPROVED'
  | 'REVISION_REQUIRED'
  | 'FINAL'
  | 'SUPERSEDED'
  | 'ARCHIVED';

export type MilestoneType =
  | 'SUBMITTED_TO_AUTHORITY'
  | 'SUKET_ISSUED'
  | 'PRINTED_BOUND'
  | 'HANDED_OVER';

export type ChecklistStatus = 'PENDING' | 'DONE' | 'NOT_APPLICABLE';

export type FindingSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type FindingStatus = 'OPEN' | 'IN_PROGRESS' | 'CLOSED' | 'CARRIED_OVER';

export const FINDING_CATEGORIES = [
  'Korosi',
  'Keausan',
  'Kelistrikan',
  'Struktur',
  'Sambungan',
  'Pembumian / Grounding',
  'Pengaman / Limit Switch',
  'Dokumen Teknis',
] as const;

export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type TaskStatus = 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

export type NotificationCategory = 'schedule' | 'review' | 'document' | 'stage' | 'alert';

export type ContractYearStatus = 'PLANNED' | 'OPEN' | 'CLOSED';

export interface User {
  id: string;
  username: string;
  email: string;
  fullName: string;
  role: Role;
  status: UserStatus;
  clientScopeArea?: string;
  mustChangePassword?: boolean;
  twoFactorEnabled?: boolean;
  lockedUntil?: string | null;
}

export interface UserCompetency {
  id: string;
  userId: string;
  bidang: string;
  appointmentNumber: string;
  validFrom: string;
  validTo: string;
}

export interface TestInstrument {
  id: string;
  code: string;
  name: string;
  serialNumber: string;
  calibrationValidUntil: string;
  bidang: string;
}

export interface Contract {
  id: string;
  contractNumber: string;
  title: string;
  clientName: string;
  clientAddress: string;
  reportNumberTemplate: string;
  startDate: string;
  endDate: string;
}

export interface SuketThresholdConfig {
  warningDays: number | null;
  criticalDays: number | null;
}

export interface HealthWeightsConfig {
  progress: number;
  aging: number;
  docs: number;
  quality: number;
  adherence: number;
}

export interface ContractYear {
  id: string;
  contractId: string;
  year: number;
  targetEndDate: string;
  status: ContractYearStatus;
  isActive: boolean;
  scheduleBaselineApproved: boolean;
  scheduleBaselineApprovedBy?: string;
  scheduleBaselineApprovedAt?: string;
  stageWeights: Record<LinearStage, number>;
  stageSlaDays: Record<LinearStage, number | null>;
  suketThresholds: SuketThresholdConfig;
  healthWeights: HealthWeightsConfig;
  hasBaselinePlan: boolean;
  baselinePoints: Array<{ weekLabel: string; plannedPct: number; actualPct: number | null }>;
  closedAt?: string | null;
}

export interface EquipmentType {
  id: string;
  code: string;
  name: string;
  bidang: string;
  requiresShutdown: boolean;
  validityIntervalMonths: number;
  estDurationMinutes: number;
  activeFormVersion: number;
}

export interface Equipment {
  id: string;
  code: string;
  normalizedCode: string;
  name: string;
  equipmentTypeId: string;
  equipmentTypeCode: string;
  equipmentTypeName: string;
  bidang: string;
  area: string;
  spec: string;
  qrToken: string;
  status: EquipmentStatus;
  replacedById: string | null;
  replaceReason?: string;
  replacedAt?: string;
  grade2024?: ConditionGrade;
  grade2025?: ConditionGrade;
  grade2026?: ConditionGrade;
}

export interface FormFieldRule {
  max?: number;
  min?: number;
  basis: string;
  onPass: 'BAIK';
  onFail: 'BURUK';
}

export interface FormFieldDefinition {
  key: string;
  label: string;
  type: 'enum' | 'number' | 'integer' | 'text' | 'baikburuk' | 'equipment_ref' | 'date';
  unit?: string;
  options?: string[];
  required: boolean;
  note?: string;
  rule?: FormFieldRule;
  reportSheets?: string[];
}

export interface FormSectionDefinition {
  key: string;
  title: string;
  fields: FormFieldDefinition[];
}

export interface FormDefinition {
  id: string;
  equipmentTypeId: string;
  equipmentTypeCode: string;
  equipmentTypeName: string;
  version: number;
  validityIntervalMonths: number;
  effectiveFrom: string;
  sections: FormSectionDefinition[];
  requiredPhotoCategories: Array<{ key: PhotoCategory; min: number }>;
  overallRuleDescription: string;
  reportSheets: string[];
}

export interface InspectionCycle {
  id: string;
  equipmentId: string;
  equipmentCode: string;
  normalizedCode: string;
  equipmentName: string;
  equipmentTypeId: string;
  equipmentTypeCode: string;
  equipmentTypeName: string;
  bidang: string;
  area: string;
  requiresShutdown: boolean;
  qrToken: string;
  contractYearId: string;
  contractYear: number;
  currentStage: PipelineStage;
  stageOrder: number;
  stageEnteredAt: string;
  assignedInspectorId: string | null;
  assignedInspectorName: string | null;
  ownerName: string;
  grade: ConditionGrade | null;
  progressPct: number;
  isBackfilled: boolean;
  holdReason?: string;
  cancelReason?: string;
  reasonCode?: ReasonCode;
  agingDays: number;
  agingStatus: 'NORMAL' | 'WARNING' | 'OVERDUE' | 'UNCONFIGURED';
  attentionFlags: string[];
  hasScheduleConflict: boolean;
  missingDocsCount: number;
}

export interface StageHistoryRecord {
  id: string;
  cycleId: string;
  fromStage: PipelineStage | null;
  toStage: PipelineStage;
  changedById: string;
  changedByName: string;
  changedAt: string;
  remark: string;
  reasonCode?: ReasonCode;
}

export interface AllowedTransitionOption {
  targetStage: PipelineStage;
  label: string;
  isBackward: boolean;
  isSpecial: boolean;
  requiresRemark: boolean;
  requiresReasonCode: boolean;
  requiresMilestoneFields?: MilestoneType;
  gatePassed: boolean;
  gateReasons: string[];
}

export interface ScheduleRecord {
  id: string;
  cycleId: string;
  batchId?: string;
  equipmentCode: string;
  equipmentName: string;
  equipmentTypeCode: string;
  equipmentTypeName: string;
  bidang: string;
  area: string;
  contractYear: number;
  inspectorId: string;
  inspectorName: string;
  plannedStart: string;
  plannedEnd: string;
  estDurationMinutes: number;
  status: ScheduleStatus;
  shutdownWindowId: string | null;
  disnakerAttendance: DisnakerAttendance;
  isBaseline: boolean;
  reasonCode?: ReasonCode;
  notes: string;
  overrideRemark?: string;
}

export interface ScheduleHistoryRecord {
  id: string;
  scheduleId: string;
  oldStart: string;
  oldEnd: string;
  newStart: string;
  newEnd: string;
  oldInspectorName: string;
  newInspectorName: string;
  reasonCode: ReasonCode;
  reason: string;
  changedByName: string;
  changedAt: string;
}

export interface ScheduleValidationItem {
  severity: 'HARD' | 'SOFT';
  code: string;
  message: string;
}

export interface ScheduleValidationResult {
  valid: boolean;
  canProceedWithRemark: boolean;
  hardConflicts: ScheduleValidationItem[];
  softWarnings: ScheduleValidationItem[];
}

export interface ShutdownWindow {
  id: string;
  area: string;
  label: string;
  startAt: string;
  endAt: string;
  status: 'PLANNED' | 'ACTIVE' | 'CLOSED';
}

export interface InspectorUnavailability {
  id: string;
  userId: string;
  userName: string;
  startAt: string;
  endAt: string;
  reason: string;
  createdAt: string;
}

export interface FieldEvaluationItem {
  fieldKey: string;
  label: string;
  value: string | number | null;
  unit?: string;
  status: 'BAIK' | 'BURUK' | 'INFO';
  ruleBasis?: string;
}

export interface InspectionRecord {
  id: string;
  cycleId: string;
  formDefinitionId: string;
  formVersion: number;
  inspectionDate: string;
  inspectorId: string;
  inspectorName: string;
  testEquipmentId: string | null;
  testEquipmentLabel: string;
  result: Record<string, string | number | null>;
  fieldEvaluations: FieldEvaluationItem[];
  overallResult: 'LAYAK' | 'LAYAK_DENGAN_CATATAN' | 'TIDAK_LAYAK';
  grade: ConditionGrade;
  notes: string;
  isDraft: boolean;
  submittedAt: string | null;
  validUntilDate: string | null;
  idempotencyKey?: string;
}

export interface FindingRecord {
  id: string;
  cycleId: string;
  equipmentId: string;
  equipmentCode: string;
  equipmentTypeName: string;
  area: string;
  contractYear: number;
  category: string;
  severity: FindingSeverity;
  description: string;
  recommendation: string;
  dueDate: string;
  status: FindingStatus;
  recurringOfId: string | null;
  createdByName: string;
  createdAt: string;
}

export interface DocumentVersionRecord {
  id: string;
  documentId: string;
  versionNumber: number;
  fileName: string;
  namaBaku: string | null;
  mimeType: string;
  sizeBytes: number;
  fileHash: string;
  uploadedById: string;
  uploadedByName: string;
  uploadedAt: string;
  status: DocumentStatus;
  revisionNote?: string;
  driveUrl?: string;
  driveFileId?: string;
  isCurrent: boolean;
}

export interface DocumentReviewRecord {
  id: string;
  documentVersionId: string;
  versionNumber: number;
  reviewerId: string;
  reviewerName: string;
  decision: 'APPROVED' | 'REVISION_REQUIRED';
  remark: string;
  reviewedAt: string;
}

export interface DocumentRecord {
  id: string;
  cycleId: string | null; // null = masih di Inbox Dokumen
  equipmentCode: string | null;
  equipmentName: string | null;
  equipmentTypeCode: string | null;
  equipmentTypeName: string | null;
  area: string | null;
  bidang: string | null;
  contractYear: number;
  category: DocumentCategory;
  photoCategory?: PhotoCategory;
  title: string;
  namaBaku: string | null;
  namaAsli: string;
  logicalPath: string;
  reportNumber?: string;
  currentVersion: number;
  status: DocumentStatus;
  uploadedById: string;
  uploadedByName: string;
  uploadedAt: string;
  reviewerName: string | null;
  reviewedAt: string | null;
  finalizedByName?: string | null;
  finalizedAt?: string | null;
  finalHash?: string | null;
  cycleHandedOver: boolean;
  driveUrl?: string;
  driveFileId?: string;
  candidateSuggestions?: Array<{
    cycleId: string;
    equipmentCode: string;
    equipmentName: string;
    score: number;
  }>;
  versions: DocumentVersionRecord[];
  reviews: DocumentReviewRecord[];
}

export interface SheetsDbTabPayload {
  title: string;
  rows: Array<Array<string | number>>;
}

export interface SheetsExportPayload {
  year?: number;
  generatedAt: string;
  tabs: SheetsDbTabPayload[];
  counts: {
    equipmentCycles: number;
    schedules: number;
    milestones: number;
    documents: number;
    findings: number;
  };
}

export interface SheetsImportResult {
  updatedCycles: number;
  createdCycles: number;
  updatedDocuments: number;
  createdDriveLinks: number;
  createdMilestones: number;
  createdFindings: number;
  importedAt: string;
}

export interface BulkIngestResultItem {
  fileName: string;
  status: 'AUTO_MAPPED' | 'INBOX' | 'REJECTED_DUPLICATE' | 'REJECTED_INVALID';
  namaBaku?: string;
  equipmentCode?: string;
  message: string;
  documentId?: string;
}

export interface MilestoneRecord {
  id: string;
  cycleId: string;
  type: MilestoneType;
  date: string;
  number: string;
  recipient?: string;
  expiryDate?: string | null;
  picId: string;
  picName: string;
  approvedByPmName?: string | null;
  notes: string;
  createdAt: string;
}

export interface ChecklistItemRecord {
  id: string;
  cycleId: string;
  code: string;
  label: string;
  required: boolean;
  stageRequirement: LinearStage;
  status: ChecklistStatus;
  evidenceDocumentId: string | null;
  evidenceTitle: string | null;
  doneByName: string | null;
  doneAt: string | null;
  naReason?: string;
}

export interface DeliverableItemRecord {
  id: string;
  cycleId: string;
  code: string;
  label: string;
  contractRef: string;
  status: ChecklistStatus;
  evidenceDocumentId: string | null;
  evidenceTitle: string | null;
  doneByName: string | null;
  doneAt: string | null;
  naReason?: string;
}

export interface TaskRecord {
  id: string;
  title: string;
  description: string;
  assigneeId: string;
  assigneeName: string;
  priority: TaskPriority;
  dueDate: string;
  status: TaskStatus;
  entityType: 'CYCLE' | 'SCHEDULE' | 'DOCUMENT' | 'FINDING' | 'ALERT';
  entityId: string;
  cycleId?: string;
  equipmentCode?: string;
  createdByName: string;
  createdAt: string;
  completedAt: string | null;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  category: NotificationCategory;
  title: string;
  message: string;
  cycleId?: string;
  readAt: string | null;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: Role;
  action: string;
  entity: string;
  entityId: string;
  summary: string;
  before?: string;
  after?: string;
  ipAddress: string;
  createdAt: string;
}

export interface DiscussionComment {
  id: string;
  cycleId: string;
  authorId: string;
  authorName: string;
  authorRole: Role;
  content: string;
  createdAt: string;
}

export interface ReportJobRecord {
  id: string;
  type:
    | 'REKAP_PROGRES'
    | 'LAPORAN_DIAGNOSTIK'
    | 'REKAP_JADWAL'
    | 'PERBANDINGAN_YOY'
    | 'REKAP_DOKUMEN'
    | 'REKAP_TEMUAN'
    | 'PAKET_HANDOVER';
  format: 'CSV_EXCEL' | 'HTML_PRINT';
  year: number;
  filtersSummary: string;
  status: 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
  createdByName: string;
  createdAt: string;
  completedAt: string | null;
  asOfDate: string;
  rowCount: number;
  errorMessage?: string;
}

export interface DiagnosticRuleRecord {
  ruleId: string;
  name: string;
  category: 'FLOW' | 'MILESTONE' | 'SCHEDULE' | 'PACE' | 'QUALITY' | 'DOCUMENT' | 'YOY';
  conditionText: string;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  suggestedAction: string;
  targetRole: Role;
  active: boolean;
  params: Record<string, number>;
}

export interface DiagnosticAlertRecord {
  id: string;
  ruleId: string;
  ruleName: string;
  category: DiagnosticRuleRecord['category'];
  cycleId: string;
  equipmentCode: string;
  equipmentName: string;
  equipmentTypeName: string;
  area: string;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
  evidence: string;
  suggestedAction: string;
  targetRole: Role;
  assigneeId?: string;
  assigneeName?: string;
  reasonCode?: ReasonCode;
  reasonNote?: string;
  openedAt: string;
  closedAt: string | null;
}

export interface ContractHealthScore {
  total: number;
  status: 'GREEN' | 'YELLOW' | 'RED';
  components: Array<{
    key: string;
    label: string;
    weight: number;
    score: number;
    weighted: number;
  }>;
}

export interface BottleneckRow {
  stage: LinearStage;
  label: string;
  wip: number;
  inPerWeek: number;
  outPerWeek: number;
  avgStayDays: number;
  score: number;
  estCycleTimeDays: number | null;
  cycleIds: string[];
}

export interface ReasonParetoItem {
  reasonCode: ReasonCode;
  label: string;
  count: number;
  pct: number;
}

export interface YoYEquipmentComparison {
  equipmentId: string;
  equipmentCode: string;
  equipmentName: string;
  equipmentTypeCode: string;
  equipmentTypeName: string;
  area: string;
  grade2024: ConditionGrade | null;
  grade2025: ConditionGrade | null;
  grade2026: ConditionGrade | null;
  trend: 'MEMBAIK' | 'STABIL' | 'MENURUN' | 'BELUM_LENGKAP';
  metricKey: string | null;
  metricLabel: string | null;
  metricUnit: string | null;
  value2024: number | null;
  value2025: number | null;
  value2026: number | null;
  pctChange25to26: number | null;
  recurringFindingsCount: number;
  needsAttention: boolean;
  attentionReason: string | null;
  activeCycleId: string | null;
}

export interface CloseYearChecklistResult {
  year: number;
  canClose: boolean;
  items: Array<{
    key: string;
    label: string;
    passed: boolean;
    detail: string;
    failedCount: number;
  }>;
}

export interface DashboardSummaryResponse {
  year: number;
  yearStatus: ContractYearStatus;
  contractNumber: string;
  targetEndDate: string;
  snapshotAt: string;
  healthScore: ContractHealthScore;
  totalCyclesActive: number;
  totalWithCancelled: number;
  cancelledCount: number;
  onHoldCount: number;
  inspectedCount: number;
  inspectedPct: number;
  reportFinalCount: number;
  reportFinalPct: number;
  suketIssuedCount: number;
  suketIssuedPct: number;
  printedBoundCount: number;
  printedBoundPct: number;
  handedOverCount: number;
  handedOverPct: number;
  overdueOrRiskCount: number;
  avgContractProgressPct: number;
  stageGapInspectedToReportFinal: number;
  stageCounts: Array<{
    stage: PipelineStage;
    label: string;
    count: number;
    isSpecial: boolean;
  }>;
  equipmentTypeSummary: Array<{
    equipmentTypeId: string;
    equipmentTypeCode: string;
    equipmentTypeName: string;
    bidang: string;
    totalActive: number;
    inspected: number;
    reportFinal: number;
    suketIssued: number;
    printedBound: number;
    handedOver: number;
    avgProgressPct: number;
  }>;
  upcomingSchedules: ScheduleRecord[];
  topAlerts: DiagnosticAlertRecord[];
  needsAttention: Array<{
    cycleId: string;
    equipmentCode: string;
    equipmentName: string;
    equipmentTypeName: string;
    area: string;
    stage: PipelineStage;
    agingDays: number;
    severity: 'HIGH' | 'MEDIUM';
    reason: string;
    ownerName: string;
  }>;
  sCurve: {
    available: boolean;
    reason?: string;
    points: Array<{ weekLabel: string; plannedPct: number; actualPct: number | null }>;
  };
  forecast: {
    available: boolean;
    reason?: string;
    cutOffDate: string;
    remainingWorkPoints: number;
    weeklyVelocity: number;
    weeksNeeded: number | null;
    projectedFinishDate: string | null;
    riskStatus: 'AMAN' | 'SEDANG' | 'TINGGI' | 'TIDAK_TERSEDIA';
    assumptions: string[];
  };
}

export interface DiagnosticIndicator {
  key: string;
  title: string;
  category: 'SCHEDULE' | 'DOCUMENT' | 'PROCESS' | 'CONTRACT';
  count: number;
  numerator: number;
  denominator: number;
  definition: string;
  thresholdLabel: string;
  thresholdConfigured: boolean;
  severity: 'CRITICAL' | 'WARNING' | 'NORMAL' | 'UNCONFIGURED';
  affectedCycleIds: string[];
}

export interface DiagnosticsResponse {
  year: number;
  computedAt: string;
  slaConfigured: boolean;
  healthScore: ContractHealthScore;
  indicators: DiagnosticIndicator[];
  agingBuckets: Array<{
    bucket: string;
    normalCount: number;
    warningCount: number;
    overdueCount: number;
    unconfiguredCount: number;
    cycleIds: string[];
  }>;
  bottleneckAnalysis: BottleneckRow[];
  bottleneckByStage: Array<{
    stage: LinearStage;
    label: string;
    cycleCount: number;
    avgAgingDays: number;
    maxAgingDays: number;
    slaDays: number | null;
    cycleIds: string[];
  }>;
  agingHeatmap: Array<{
    equipmentTypeCode: string;
    equipmentTypeName: string;
    cells: Array<{
      stage: LinearStage;
      count: number;
      maxAgingStatus: 'NORMAL' | 'WARNING' | 'OVERDUE' | 'UNCONFIGURED';
      cycleIds: string[];
    }>;
  }>;
  reasonPareto: ReasonParetoItem[];
  alerts: DiagnosticAlertRecord[];
  actionQueue: Array<{
    id: string;
    severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
    category: 'SCHEDULE' | 'DOCUMENT' | 'PROCESS' | 'CONTRACT';
    issue: string;
    cycleId: string;
    equipmentCode: string;
    equipmentTypeName: string;
    area: string;
    ownerName: string;
    dueDate: string;
    recommendedAction: string;
  }>;
  scheduleHealth: {
    totalScheduled: number;
    unscheduledCount: number;
    conflictCount: number;
    rescheduleCount: number;
    adherencePct: number;
    weeklyAdherence: Array<{ weekLabel: string; adherencePct: number; total: number }>;
  };
  documentHealth: {
    missingChecklistItems: number;
    pendingReviewCount: number;
    revisionCount: number;
    inboxCount: number;
    incompleteFinalDocsCount: number;
  };
  completenessMatrix: Array<{
    cycleId: string;
    equipmentCode: string;
    equipmentTypeName: string;
    stage: PipelineStage;
    fotoComplete: boolean;
    draftReady: boolean;
    finalWordOrXls: boolean;
    finalPdf: boolean;
  }>;
  contractOutlook: DashboardSummaryResponse['forecast'];
}

export type BrevetReminderStatus = 'EXPIRED' | 'EXPIRING_SOON' | 'ACTIVE';

export interface BrevetAffectedSchedule {
  scheduleId: string;
  cycleId: string;
  equipmentCode: string;
  equipmentName: string;
  area: string;
  plannedStart: string;
  status: ScheduleStatus;
  conflictType: 'EXPIRED_BEFORE_SCHEDULE' | 'EXPIRING_SOON';
}

export interface BrevetReminderItem {
  id: string;
  userId: string;
  inspectorName: string;
  inspectorUsername: string;
  bidang: string;
  appointmentNumber: string;
  validFrom: string;
  validTo: string;
  daysRemaining: number;
  status: BrevetReminderStatus;
  activeScheduleCount: number;
  affectedScheduleCount: number;
  affectedSchedules: BrevetAffectedSchedule[];
  schedulingBlocked: boolean;
}

export interface BrevetRemindersPayload {
  year: number;
  referenceDate: string;
  warningThresholdDays: number;
  summary: {
    total: number;
    expired: number;
    expiringSoon: number;
    active: number;
    affectedSchedules: number;
  };
  items: BrevetReminderItem[];
  inspectors: Array<{ id: string; fullName: string; username: string }>;
  bidangOptions: string[];
}

export interface ApiEnvelope<T> {
  data: T;
  meta: {
    page: number;
    pageSize: number;
    total: number;
    filters: Record<string, unknown>;
    generatedAt: string;
  };
  errors: Array<{ code: string; message: string; details?: string[] }>;
}
