import crypto from 'node:crypto';
import {
  type AuditLogRecord,
  type ChecklistItemRecord,
  type ConditionGrade,
  type Contract,
  type ContractYear,
  type DeliverableItemRecord,
  type DiagnosticAlertRecord,
  type DiagnosticRuleRecord,
  type DiscussionComment,
  type DocumentCategory,
  type DocumentRecord,
  type DocumentStatus,
  type Equipment,
  type EquipmentType,
  type FindingRecord,
  type FormDefinition,
  type InspectionCycle,
  type InspectionRecord,
  type InspectorUnavailability,
  LINEAR_STAGES,
  type LinearStage,
  type MilestoneRecord,
  type NotificationRecord,
  type PhotoCategory,
  type PipelineStage,
  type ReasonCode,
  type ReportJobRecord,
  STAGE_METADATA,
  type ScheduleHistoryRecord,
  type ScheduleRecord,
  type ShutdownWindow,
  type StageHistoryRecord,
  type TaskRecord,
  type TestInstrument,
  type User,
  type UserCompetency,
} from '../shared/types.ts';
import { buildPdfEquipmentSeed, type SeedEquipmentSpec } from './seedEquipmentData.ts';

export interface UserWithAuth extends User {
  passwordHash: string;
  passwordSalt: string;
  failedLoginAttempts: number;
  lockedUntil: string | null;
}

export interface StoredFileBlob {
  objectKey: string;
  fileName: string;
  mimeType: string;
  contentBase64: string;
}

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { hash: derived, salt: actualSalt };
}

export function verifyPassword(password: string, hash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(hash, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

export function normalizeCode(code: string): string {
  return code
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

const DEFAULT_WEIGHTS: Record<LinearStage, number> = {
  NOT_SCHEDULED: 0,
  SCHEDULED: 5,
  INSPECTED: 30,
  REPORT_DRAFT: 45,
  REPORT_REVIEW: 55,
  REPORT_FINAL: 65,
  SUBMITTED_TO_AUTHORITY: 75,
  SUKET_ISSUED: 90,
  PRINTED_BOUND: 95,
  HANDED_OVER: 100,
};

// Bab 5.3 initial SLA proposal (configurable by PM)
const DEFAULT_SLA: Record<LinearStage, number | null> = {
  NOT_SCHEDULED: 14,
  SCHEDULED: 7,
  INSPECTED: 5,
  REPORT_DRAFT: 5,
  REPORT_REVIEW: 3,
  REPORT_FINAL: 3,
  SUBMITTED_TO_AUTHORITY: 14,
  SUKET_ISSUED: 5,
  PRINTED_BOUND: 5,
  HANDED_OVER: null,
};

export interface DocNumberSequence {
  year: number;
  branchCode: string;
  lastSeq: number;
  groupCode: string;
}

export interface DatabaseState {
  users: UserWithAuth[];
  competencies: UserCompetency[];
  testInstruments: TestInstrument[];
  contracts: Contract[];
  contractYears: ContractYear[];
  equipmentTypes: EquipmentType[];
  formDefinitions: FormDefinition[];
  equipments: Equipment[];
  cycles: Array<
    Omit<
      InspectionCycle,
      'agingDays' | 'agingStatus' | 'attentionFlags' | 'hasScheduleConflict' | 'missingDocsCount'
    >
  >;
  stageHistory: StageHistoryRecord[];
  shutdownWindows: ShutdownWindow[];
  unavailabilities: InspectorUnavailability[];
  schedules: ScheduleRecord[];
  scheduleHistory: ScheduleHistoryRecord[];
  inspections: InspectionRecord[];
  findings: FindingRecord[];
  documents: DocumentRecord[];
  fileBlobs: Map<string, StoredFileBlob>;
  milestones: MilestoneRecord[];
  checklists: ChecklistItemRecord[];
  deliverables: DeliverableItemRecord[];
  docNumberSequences: DocNumberSequence[];
  diagRules: DiagnosticRuleRecord[];
  diagAlerts: DiagnosticAlertRecord[];
  tasks: TaskRecord[];
  notifications: NotificationRecord[];
  auditLogs: AuditLogRecord[];
  discussions: DiscussionComment[];
  reportJobs: ReportJobRecord[];
  idempotencyKeys: Set<string>;
}

function makeUsers(): UserWithAuth[] {
  const pwd = hashPassword('RiksaUji2026!');
  const list: Array<Omit<UserWithAuth, 'passwordHash' | 'passwordSalt' | 'failedLoginAttempts' | 'lockedUntil'>> = [
    {
      id: 'usr-admin',
      username: 'admin',
      email: 'admin@riksauji.co.id',
      fullName: 'Rendra Wijaya',
      role: 'ADMIN',
      status: 'ACTIVE',
      mustChangePassword: false,
      twoFactorEnabled: false,
    },
    {
      id: 'usr-pm',
      username: 'pm.budi',
      email: 'pm@riksauji.co.id',
      fullName: 'Budi Santoso, S.T.',
      role: 'PM',
      status: 'ACTIVE',
      mustChangePassword: false,
      twoFactorEnabled: false,
    },
    {
      id: 'usr-koor',
      username: 'koordinator',
      email: 'koordinator@riksauji.co.id',
      fullName: 'Koordinator Jadwal',
      role: 'KOORDINATOR',
      status: 'ACTIVE',
      mustChangePassword: false,
    },
    {
      id: 'usr-insp-tomy',
      username: 'insp.tomy',
      email: 'tomy.inspektor@riksauji.co.id',
      fullName: 'Tomy',
      role: 'INSPEKTOR',
      status: 'ACTIVE',
      mustChangePassword: false,
    },
    {
      id: 'usr-insp-robbi',
      username: 'insp.robbi',
      email: 'robbi.inspektor@riksauji.co.id',
      fullName: 'Robbi',
      role: 'INSPEKTOR',
      status: 'ACTIVE',
      mustChangePassword: false,
    },
    {
      id: 'usr-insp-ogie',
      username: 'insp.ogie',
      email: 'ogie.inspektor@riksauji.co.id',
      fullName: 'Ogie',
      role: 'INSPEKTOR',
      status: 'ACTIVE',
      mustChangePassword: false,
    },
    {
      id: 'usr-insp-rio',
      username: 'insp.rio',
      email: 'rio.inspektor@riksauji.co.id',
      fullName: 'Rio',
      role: 'INSPEKTOR',
      status: 'ACTIVE',
      mustChangePassword: false,
    },
    {
      id: 'usr-insp-roi',
      username: 'insp.roi',
      email: 'roi.inspektor@riksauji.co.id',
      fullName: 'Roi',
      role: 'INSPEKTOR',
      status: 'ACTIVE',
      mustChangePassword: false,
    },
    {
      id: 'usr-insp-fauzi',
      username: 'insp.fauzi',
      email: 'fauzi.inspektor@riksauji.co.id',
      fullName: 'Fauzi',
      role: 'INSPEKTOR',
      status: 'ACTIVE',
      mustChangePassword: false,
    },
    {
      id: 'usr-qaqc',
      username: 'qaqc.siti',
      email: 'qaqc@riksauji.co.id',
      fullName: 'Siti Rahmawati',
      role: 'QAQC',
      status: 'ACTIVE',
      mustChangePassword: false,
    },
    {
      id: 'usr-doc',
      username: 'doc.control',
      email: 'doc@riksauji.co.id',
      fullName: 'Document Control',
      role: 'DOC_CONTROLLER',
      status: 'ACTIVE',
      mustChangePassword: false,
    },
    {
      id: 'usr-client',
      username: 'client.she',
      email: 'she.client@semenpadang.co.id',
      fullName: 'Hendra Gunawan (Unit SHE)',
      role: 'KLIEN',
      status: 'ACTIVE',
      clientScopeArea: 'ALL',
      mustChangePassword: false,
    },
    {
      id: 'usr-temp',
      username: 'temp.baru',
      email: 'baru@riksauji.co.id',
      fullName: 'Taufik Hidayat (Login Pertama)',
      role: 'INSPEKTOR',
      status: 'ACTIVE',
      mustChangePassword: true,
    },
    {
      id: 'usr-inactive',
      username: 'nonaktif',
      email: 'nonaktif@riksauji.co.id',
      fullName: 'Akun Nonaktif',
      role: 'INSPEKTOR',
      status: 'INACTIVE',
      mustChangePassword: false,
    },
  ];
  return list.map((u) => ({
    ...u,
    passwordHash: pwd.hash,
    passwordSalt: pwd.salt,
    failedLoginAttempts: 0,
    lockedUntil: null,
  }));
}

function makeDiagRules(): DiagnosticRuleRecord[] {
  return [
    {
      ruleId: 'DX-F01',
      name: 'Mandek di tahap',
      category: 'FLOW',
      conditionText: 'aging > SLA (WARNING), > 2 x SLA (OVERDUE)',
      severity: 'HIGH',
      suggestedAction: 'Tindak lanjuti atau beri kode alasan keterlambatan',
      targetRole: 'PM',
      active: true,
      params: { multiplierOverdue: 2 },
    },
    {
      ruleId: 'DX-F02',
      name: 'Selisih tahap besar',
      category: 'FLOW',
      conditionText: 'cycle terinspeksi tetapi belum REPORT_FINAL melebihi ambang (15% atau 20 unit)',
      severity: 'HIGH',
      suggestedAction: 'Alokasi tambahan penyusun laporan & percepat review QA/QC',
      targetRole: 'PM',
      active: true,
      params: { maxGapCount: 20, maxGapPct: 15 },
    },
    {
      ruleId: 'DX-F03',
      name: 'Terinspeksi tanpa draft',
      category: 'FLOW',
      conditionText: 'INSPECTED lebih dari N hari kerja tanpa LAP-DRAFT',
      severity: 'MEDIUM',
      suggestedAction: 'Generate draft laporan dari data inspeksi',
      targetRole: 'INSPEKTOR',
      active: true,
      params: { maxDays: 3 },
    },
    {
      ruleId: 'DX-F04',
      name: 'Antrean review menumpuk',
      category: 'FLOW',
      conditionText: 'WIP REPORT_REVIEW melebihi kapasitas atau rata-rata review > SLA',
      severity: 'HIGH',
      suggestedAction: 'Tambah reviewer atau prioritaskan antrean tertua',
      targetRole: 'QAQC',
      active: true,
      params: { maxWip: 10 },
    },
    {
      ruleId: 'DX-F05',
      name: 'Revisi berulang',
      category: 'FLOW',
      conditionText: 'cycle ditolak QA/QC 2 kali atau lebih',
      severity: 'MEDIUM',
      suggestedAction: 'Pendampingan inspektor dan periksa kesesuaian template',
      targetRole: 'QAQC',
      active: true,
      params: { minRejections: 2 },
    },
    {
      ruleId: 'DX-F06',
      name: 'Proses instansi lama',
      category: 'MILESTONE',
      conditionText: 'Diajukan ke instansi lebih dari 1,5 x SLA instansi',
      severity: 'MEDIUM',
      suggestedAction: 'Tindak lanjut status pengesahan ke Disnaker',
      targetRole: 'DOC_CONTROLLER',
      active: true,
      params: { multiplier: 1.5 },
    },
    {
      ruleId: 'DX-M01',
      name: 'SUKET belum terbit',
      category: 'MILESTONE',
      conditionText: 'Pengajuan melebihi lead time ditambah toleransi tanpa nomor SUKET',
      severity: 'MEDIUM',
      suggestedAction: 'Tindak lanjut penerbitan SUKET & catat milestone',
      targetRole: 'DOC_CONTROLLER',
      active: true,
      params: { toleranceDays: 3 },
    },
    {
      ruleId: 'DX-S01',
      name: 'Kapasitas penjadwalan tidak cukup',
      category: 'SCHEDULE',
      conditionText: 'Alat belum terjadwal melebihi kapasitas inspektor sampai target tahun',
      severity: 'HIGH',
      suggestedAction: 'Tambah kapasitas inspektor atau sesuaikan target mingguan',
      targetRole: 'KOORDINATOR',
      active: true,
      params: { dailyHours: 7 },
    },
    {
      ruleId: 'DX-S02',
      name: 'Jadwal terlewat',
      category: 'SCHEDULE',
      conditionText: 'planned_end lewat tetapi belum INSPECTED',
      severity: 'HIGH',
      suggestedAction: 'Reschedule jadwal dengan kode alasan wajib',
      targetRole: 'KOORDINATOR',
      active: true,
      params: {},
    },
    {
      ruleId: 'DX-S03',
      name: 'Overload inspektor',
      category: 'SCHEDULE',
      conditionText: 'Utilisasi inspektor melebihi 100%',
      severity: 'MEDIUM',
      suggestedAction: 'Redistribusi jadwal ke inspektor kompeten lain',
      targetRole: 'KOORDINATOR',
      active: true,
      params: { maxUtilizationPct: 100 },
    },
    {
      ruleId: 'DX-S04',
      name: 'Reschedule berulang',
      category: 'SCHEDULE',
      conditionText: 'Jadwal diundur 2 kali atau lebih',
      severity: 'MEDIUM',
      suggestedAction: 'Analisis akar masalah di Pareto alasan keterlambatan',
      targetRole: 'KOORDINATOR',
      active: true,
      params: { minReschedules: 2 },
    },
    {
      ruleId: 'DX-S05',
      name: 'Disnaker belum konfirmasi',
      category: 'SCHEDULE',
      conditionText: 'Status pendampingan belum CONFIRMED pada H-3',
      severity: 'MEDIUM',
      suggestedAction: 'Konfirmasi ulang jadwal pendampingan Disnaker',
      targetRole: 'KOORDINATOR',
      active: true,
      params: { daysBefore: 3 },
    },
    {
      ruleId: 'DX-S06',
      name: 'Di luar jendela shutdown',
      category: 'SCHEDULE',
      conditionText: 'Jadwal alat butuh henti berada di luar jendela shutdown area',
      severity: 'MEDIUM',
      suggestedAction: 'Sesuaikan jadwal ke jendela shutdown aktif',
      targetRole: 'KOORDINATOR',
      active: true,
      params: {},
    },
    {
      ruleId: 'DX-S07',
      name: 'Kepatuhan jadwal rendah',
      category: 'SCHEDULE',
      conditionText: 'Adherence jadwal < 80%',
      severity: 'MEDIUM',
      suggestedAction: 'Tinjau kapasitas dan hambatan akses area',
      targetRole: 'PM',
      active: true,
      params: { minAdherencePct: 80 },
    },
    {
      ruleId: 'DX-P01',
      name: 'Target akhir tahun berisiko',
      category: 'PACE',
      conditionText: 'Tanggal proyeksi penyelesaian melewati target tahun kontrak',
      severity: 'HIGH',
      suggestedAction: 'Gunakan simulator what-if untuk tambah kapasitas mingguan',
      targetRole: 'PM',
      active: true,
      params: {},
    },
    {
      ruleId: 'DX-P02',
      name: 'Laju penyelesaian turun',
      category: 'PACE',
      conditionText: 'Velocity turun > 30% dibanding periode sebelumnya',
      severity: 'MEDIUM',
      suggestedAction: 'Periksa penyebab terbesar di diagram Pareto alasan',
      targetRole: 'PM',
      active: true,
      params: { maxDropPct: 30 },
    },
    {
      ruleId: 'DX-Q01',
      name: 'Nilai melanggar batas namun dinilai Baik',
      category: 'QUALITY',
      conditionText: 'Nilai ukur melanggar ketentuan form namun ditandai Baik/Layak',
      severity: 'HIGH',
      suggestedAction: 'Koreksi hasil evaluasi inspeksi sesuai peraturan K3',
      targetRole: 'QAQC',
      active: true,
      params: {},
    },
    {
      ruleId: 'DX-Q02',
      name: 'Nilai ukur tidak wajar',
      category: 'QUALITY',
      conditionText: 'Perubahan nilai ukur > 50% dibanding tahun lalu atau di luar rentang wajar',
      severity: 'MEDIUM',
      suggestedAction: 'Verifikasi pengukuran ulang di lapangan',
      targetRole: 'QAQC',
      active: true,
      params: { maxDeltaPct: 50 },
    },
    {
      ruleId: 'DX-Q03',
      name: 'Satuan atau tipe data tidak sesuai',
      category: 'QUALITY',
      conditionText: 'Isian atau catatan satuan menyimpang dari definisi field',
      severity: 'MEDIUM',
      suggestedAction: 'Perbaiki isian sesuai satuan baku form',
      targetRole: 'INSPEKTOR',
      active: true,
      params: {},
    },
    {
      ruleId: 'DX-Q04',
      name: 'Alat uji bermasalah / kalibrasi kedaluwarsa',
      category: 'QUALITY',
      conditionText: 'Alat uji tidak terdaftar atau kalibrasi kedaluwarsa pada tanggal inspeksi',
      severity: 'HIGH',
      suggestedAction: 'Ganti alat uji terkalibrasi atau ukur ulang',
      targetRole: 'QAQC',
      active: true,
      params: {},
    },
    {
      ruleId: 'DX-Q05',
      name: 'Field wajib kosong tanpa N/A',
      category: 'QUALITY',
      conditionText: 'Field wajib kosong pada record inspeksi',
      severity: 'LOW',
      suggestedAction: 'Lengkapi field form inspeksi',
      targetRole: 'INSPEKTOR',
      active: true,
      params: {},
    },
    {
      ruleId: 'DX-Q06',
      name: 'Identitas tidak sesuai master',
      category: 'QUALITY',
      conditionText: 'Area atau nama klien pada dokumen berbeda dari master',
      severity: 'LOW',
      suggestedAction: 'Regenerate laporan menggunakan template master',
      targetRole: 'DOC_CONTROLLER',
      active: true,
      params: {},
    },
    {
      ruleId: 'DX-Q07',
      name: 'Duplikasi dokumen FINAL / inspeksi',
      category: 'QUALITY',
      conditionText: 'Lebih dari satu dokumen FINAL aktif untuk jenis & cycle sama',
      severity: 'MEDIUM',
      suggestedAction: 'Tentukan versi berlaku dan tandai versi lain SUPERSEDED',
      targetRole: 'QAQC',
      active: true,
      params: {},
    },
    {
      ruleId: 'DX-D01',
      name: 'Dokumen final tidak lengkap',
      category: 'DOCUMENT',
      conditionText: 'Tahap >= REPORT_FINAL tanpa LAP-FINAL-WORD/XLS dan LAP-FINAL-PDF berstatus FINAL',
      severity: 'HIGH',
      suggestedAction: 'Lengkapi dan finalisasi dokumen Word/Excel dan PDF',
      targetRole: 'DOC_CONTROLLER',
      active: true,
      params: {},
    },
    {
      ruleId: 'DX-D02',
      name: 'Foto wajib kurang',
      category: 'DOCUMENT',
      conditionText: 'Kategori foto inspeksi di bawah batas minimal form',
      severity: 'MEDIUM',
      suggestedAction: 'Unggah foto inspeksi sesuai kategori wajib',
      targetRole: 'INSPEKTOR',
      active: true,
      params: {},
    },
    {
      ruleId: 'DX-D03',
      name: 'Inbox dokumen menumpuk',
      category: 'DOCUMENT',
      conditionText: 'Berkas di Inbox Dokumen lebih dari 3 hari belum dipetakan',
      severity: 'LOW',
      suggestedAction: 'Petakan berkas Inbox ke alat terkait',
      targetRole: 'DOC_CONTROLLER',
      active: true,
      params: { maxDays: 3 },
    },
    {
      ruleId: 'DX-D04',
      name: 'Nama file asli tidak baku',
      category: 'DOCUMENT',
      conditionText: 'Nama file unggahan awal tidak mengikuti pola baku',
      severity: 'LOW',
      suggestedAction: 'Sistem sudah menormalisasi ke nama baku saat ingest',
      targetRole: 'DOC_CONTROLLER',
      active: true,
      params: {},
    },
    {
      ruleId: 'DX-D05',
      name: 'Integritas berkas FINAL',
      category: 'DOCUMENT',
      conditionText: 'Hash berkas final tidak cocok dengan hash tersimpan',
      severity: 'HIGH',
      suggestedAction: 'Selidiki dan pulihkan berkas dari arsip aman',
      targetRole: 'ADMIN',
      active: true,
      params: {},
    },
    {
      ruleId: 'DX-Y01',
      name: 'Kondisi alat memburuk YoY',
      category: 'YOY',
      conditionText: 'Grade kondisi turun dibanding tahun lalu',
      severity: 'MEDIUM',
      suggestedAction: 'Prioritaskan tindak lanjut dan jadwal lebih awal',
      targetRole: 'PM',
      active: true,
      params: {},
    },
    {
      ruleId: 'DX-Y02',
      name: 'Temuan berulang berat',
      category: 'YOY',
      conditionText: 'Temuan berulang (recurring_of_id) dengan severity >= HIGH',
      severity: 'HIGH',
      suggestedAction: 'Eskalasi perbaikan ke manajemen unit klien',
      targetRole: 'PM',
      active: true,
      params: {},
    },
    {
      ruleId: 'DX-Y03',
      name: 'Nilai ukur mendekati batas',
      category: 'YOY',
      conditionText: 'Tren memburuk dan nilai > 80% dari batas ketentuan',
      severity: 'MEDIUM',
      suggestedAction: 'Rekomendasikan pemeriksaan dini dan pemeliharaan preventif',
      targetRole: 'QAQC',
      active: true,
      params: { thresholdPctOfMax: 80 },
    },
    {
      ruleId: 'DX-Y04',
      name: 'Alat tahun lalu belum terpetakan',
      category: 'YOY',
      conditionText: 'Alat tercatat pada tahun 2025 namun tidak memiliki cycle/penggantian di 2026',
      severity: 'MEDIUM',
      suggestedAction: 'Petakan penggantian kode alat atau generate cycle 2026',
      targetRole: 'DOC_CONTROLLER',
      active: true,
      params: {},
    },
  ];
}

function createInitialDatabase(): DatabaseState {
  const users = makeUsers();

  const competencies: UserCompetency[] = [
    {
      id: 'comp-tomy-lis',
      userId: 'usr-insp-tomy',
      bidang: 'Listrik',
      appointmentNumber: 'SKP-K3-LIS-2025-011',
      validFrom: '2025-01-01',
      validTo: '2027-12-31',
    },
    {
      id: 'comp-robbi-lis',
      userId: 'usr-insp-robbi',
      bidang: 'Listrik',
      appointmentNumber: 'SKP-K3-LIS-2025-012',
      validFrom: '2025-01-01',
      validTo: '2027-01-12',
    },
    {
      id: 'comp-ogie-paa',
      userId: 'usr-insp-ogie',
      bidang: 'PAA',
      appointmentNumber: 'SKP-K3-PAA-2025-021',
      validFrom: '2025-01-01',
      validTo: '2027-12-31',
    },
    {
      id: 'comp-ogie-mek',
      userId: 'usr-insp-ogie',
      bidang: 'Mekanik',
      appointmentNumber: 'SKP-K3-MEK-2025-022',
      validFrom: '2025-01-01',
      validTo: '2027-12-31',
    },
    {
      id: 'comp-ogie-umu',
      userId: 'usr-insp-ogie',
      bidang: 'K3 Umum',
      appointmentNumber: 'SKP-K3-UMU-2025-023',
      validFrom: '2025-01-01',
      validTo: '2027-12-31',
    },
    {
      id: 'comp-rio-paa',
      userId: 'usr-insp-rio',
      bidang: 'PAA',
      appointmentNumber: 'SKP-K3-PAA-2025-031',
      validFrom: '2025-01-01',
      validTo: '2027-12-31',
    },
    {
      id: 'comp-rio-mek',
      userId: 'usr-insp-rio',
      bidang: 'Mekanik',
      appointmentNumber: 'SKP-K3-MEK-2025-032',
      validFrom: '2025-01-01',
      validTo: '2027-12-31',
    },
    {
      id: 'comp-rio-umu',
      userId: 'usr-insp-rio',
      bidang: 'K3 Umum',
      appointmentNumber: 'SKP-K3-UMU-2025-033',
      validFrom: '2025-01-01',
      validTo: '2026-12-22',
    },
    {
      id: 'comp-roi-pubt',
      userId: 'usr-insp-roi',
      bidang: 'PUBT',
      appointmentNumber: 'SKP-K3-PUBT-2025-041',
      validFrom: '2025-02-01',
      validTo: '2027-12-31',
    },
    {
      id: 'comp-fauzi-pubt',
      userId: 'usr-insp-fauzi',
      bidang: 'PUBT',
      appointmentNumber: 'SKP-K3-PUBT-2025-042',
      validFrom: '2025-02-01',
      validTo: '2027-01-28',
    },
  ];

  const testInstruments: TestInstrument[] = [
    {
      id: 'ti-1',
      code: 'EARTH-01',
      name: 'Earth Ground Tester Kyoritsu 4105A',
      serialNumber: 'KY-4105-8821',
      calibrationValidUntil: '2027-08-15',
      bidang: 'Listrik',
    },
    {
      id: 'ti-2',
      code: 'LOAD-20T',
      name: 'Digital Load Cell & Dynamometer 20T',
      serialNumber: 'LC-20T-1190',
      calibrationValidUntil: '2027-05-30',
      bidang: 'PAA',
    },
    {
      id: 'ti-3',
      code: 'TACH-01',
      name: 'Laser Tachometer & Thickness Gauge',
      serialNumber: 'TG-9920-442',
      calibrationValidUntil: '2027-10-01',
      bidang: 'Mekanik',
    },
    {
      id: 'ti-4',
      code: 'UT-02',
      name: 'Ultrasonic Thickness Gauge (Kalibrasi Habis)',
      serialNumber: 'UT-002-OLD',
      calibrationValidUntil: '2026-08-01', // Expired! Used to trigger DX-Q04 if picked
      bidang: 'PUBT',
    },
  ];

  const contracts: Contract[] = [
    {
      id: 'ctr-1',
      contractNumber: 'KONTRAK-RU-2024-2026',
      title: 'Jasa Riksa Uji & Sertifikasi Peralatan Industri Multi-Year',
      clientName: 'PT Semen Padang',
      clientAddress: 'Jl. Raya Indarung, Padang 25237, Sumatera Barat',
      reportNumberTemplate: '{SEQ}.{GRP}/PDG-X/{YEAR}',
      startDate: '2024-01-02',
      endDate: '2026-12-31',
    },
  ];

  const defaultHealthWeights = { progress: 40, aging: 20, docs: 15, quality: 15, adherence: 10 };

  const contractYears: ContractYear[] = [
    {
      id: 'cy-2024',
      contractId: 'ctr-1',
      year: 2024,
      targetEndDate: '2024-12-20',
      status: 'CLOSED',
      isActive: false,
      scheduleBaselineApproved: true,
      scheduleBaselineApprovedBy: 'Budi Santoso, S.T.',
      scheduleBaselineApprovedAt: '2024-01-15T09:00:00+07:00',
      stageWeights: { ...DEFAULT_WEIGHTS },
      stageSlaDays: { ...DEFAULT_SLA },
      suketThresholds: { warningDays: 90, criticalDays: 30 },
      healthWeights: { ...defaultHealthWeights },
      hasBaselinePlan: false,
      baselinePoints: [],
      closedAt: '2024-12-28T17:00:00+07:00',
    },
    {
      id: 'cy-2025',
      contractId: 'ctr-1',
      year: 2025,
      targetEndDate: '2025-12-20',
      status: 'CLOSED',
      isActive: false,
      scheduleBaselineApproved: true,
      scheduleBaselineApprovedBy: 'Budi Santoso, S.T.',
      scheduleBaselineApprovedAt: '2025-01-15T09:00:00+07:00',
      stageWeights: { ...DEFAULT_WEIGHTS },
      stageSlaDays: { ...DEFAULT_SLA },
      suketThresholds: { warningDays: 90, criticalDays: 30 },
      healthWeights: { ...defaultHealthWeights },
      hasBaselinePlan: true,
      baselinePoints: [
        { weekLabel: 'Q1', plannedPct: 22, actualPct: 20.5 },
        { weekLabel: 'Q2', plannedPct: 50, actualPct: 48.2 },
        { weekLabel: 'Q3', plannedPct: 78, actualPct: 74.0 },
        { weekLabel: 'Q4', plannedPct: 100, actualPct: 96.4 },
      ],
      closedAt: '2025-12-29T17:00:00+07:00',
    },
    {
      id: 'cy-2026',
      contractId: 'ctr-1',
      year: 2026,
      targetEndDate: '2026-12-22',
      status: 'OPEN',
      isActive: true,
      scheduleBaselineApproved: true,
      scheduleBaselineApprovedBy: 'Budi Santoso, S.T.',
      scheduleBaselineApprovedAt: '2026-02-01T09:00:00+07:00',
      stageWeights: { ...DEFAULT_WEIGHTS },
      stageSlaDays: { ...DEFAULT_SLA },
      suketThresholds: { warningDays: 90, criticalDays: 30 },
      healthWeights: { ...defaultHealthWeights },
      hasBaselinePlan: true,
      baselinePoints: [
        { weekLabel: 'Mgg 1 Okt', plannedPct: 12.0, actualPct: 4.5 },
        { weekLabel: 'Mgg 2 Okt', plannedPct: 16.5, actualPct: 6.2 },
        { weekLabel: 'Mgg 3 Okt', plannedPct: 21.0, actualPct: 8.1 },
        { weekLabel: 'Mgg 4 Okt', plannedPct: 26.0, actualPct: 10.4 },
        { weekLabel: 'Mgg 1 Nov', plannedPct: 31.5, actualPct: 13.0 },
        { weekLabel: 'Mgg 2 Nov', plannedPct: 37.0, actualPct: 15.8 },
        { weekLabel: 'Mgg 3 Nov', plannedPct: 43.0, actualPct: 18.6 },
        { weekLabel: 'Mgg 1 Des', plannedPct: 49.0, actualPct: 21.35 },
      ],
      closedAt: null,
    },
  ];

  // Exact 16 equipment types from PT. SEMEN PADANG 2026-2027.pdf (Page 1 Summary, total 347 units)
  const equipmentTypes: EquipmentType[] = [
    { id: 'et-1', code: 'BC', name: 'Belt Conveyor', bidang: 'Mekanik', requiresShutdown: true, validityIntervalMonths: 12, estDurationMinutes: 90, activeFormVersion: 1 },
    { id: 'et-2', code: 'OHC', name: 'OverHead Crane', bidang: 'PAA', requiresShutdown: false, validityIntervalMonths: 12, estDurationMinutes: 120, activeFormVersion: 1 },
    { id: 'et-3', code: 'FL', name: 'Forklift', bidang: 'PAA', requiresShutdown: false, validityIntervalMonths: 12, estDurationMinutes: 60, activeFormVersion: 1 },
    { id: 'et-4', code: 'PP', name: 'Penyalur Petir', bidang: 'Listrik', requiresShutdown: false, validityIntervalMonths: 24, estDurationMinutes: 90, activeFormVersion: 1 },
    { id: 'et-5', code: 'DT', name: 'Dump Truck', bidang: 'PAA', requiresShutdown: false, validityIntervalMonths: 12, estDurationMinutes: 60, activeFormVersion: 1 },
    { id: 'et-6', code: 'EXC', name: 'Excavator', bidang: 'PAA', requiresShutdown: false, validityIntervalMonths: 12, estDurationMinutes: 60, activeFormVersion: 1 },
    { id: 'et-7', code: 'LDR', name: 'Loader', bidang: 'PAA', requiresShutdown: false, validityIntervalMonths: 12, estDurationMinutes: 60, activeFormVersion: 1 },
    { id: 'et-8', code: 'MD', name: 'Motor Diesel', bidang: 'Mekanik', requiresShutdown: true, validityIntervalMonths: 12, estDurationMinutes: 120, activeFormVersion: 1 },
    { id: 'et-9', code: 'LP', name: 'Lift Penumpang', bidang: 'K3 Umum', requiresShutdown: false, validityIntervalMonths: 12, estDurationMinutes: 90, activeFormVersion: 1 },
    { id: 'et-10', code: 'LC', name: 'Loading Crane', bidang: 'PAA', requiresShutdown: false, validityIntervalMonths: 12, estDurationMinutes: 90, activeFormVersion: 1 },
    { id: 'et-11', code: 'MC', name: 'Mobil Crane', bidang: 'PAA', requiresShutdown: false, validityIntervalMonths: 12, estDurationMinutes: 90, activeFormVersion: 1 },
    { id: 'et-12', code: 'TRB', name: 'Turbin', bidang: 'PUBT', requiresShutdown: true, validityIntervalMonths: 12, estDurationMinutes: 180, activeFormVersion: 1 },
    { id: 'et-13', code: 'KLN', name: 'Kiln', bidang: 'Mekanik', requiresShutdown: true, validityIntervalMonths: 12, estDurationMinutes: 180, activeFormVersion: 1 },
    { id: 'et-14', code: 'SL', name: 'Skid Loader', bidang: 'PAA', requiresShutdown: false, validityIntervalMonths: 12, estDurationMinutes: 60, activeFormVersion: 1 },
    { id: 'et-15', code: 'FLX', name: 'Fluxo', bidang: 'Mekanik', requiresShutdown: true, validityIntervalMonths: 12, estDurationMinutes: 90, activeFormVersion: 1 },
    { id: 'et-16', code: 'BT', name: 'Bejana Tekan', bidang: 'PUBT', requiresShutdown: true, validityIntervalMonths: 24, estDurationMinutes: 120, activeFormVersion: 1 },
  ];

  // Exact Lampiran A + priority BC & OHC + generic form definitions
  const formDefinitions: FormDefinition[] = [
    {
      id: 'fdef-pp-v1',
      equipmentTypeId: 'et-4',
      equipmentTypeCode: 'PP',
      equipmentTypeName: 'Penyalur Petir',
      version: 1,
      validityIntervalMonths: 24,
      effectiveFrom: '2024-01-01',
      sections: [
        {
          key: 'data_teknik',
          title: 'Data Teknik',
          fields: [
            { key: 'tipe_penerima', label: 'Tipe', type: 'enum', options: ['Elektrostatis', 'Konvensional', 'Faraday'], required: true },
            { key: 'tinggi_penerima_m', label: 'Tinggi penerima', type: 'number', unit: 'm', required: true },
            {
              key: 'radius_proteksi_m',
              label: 'Radius perlindungan',
              type: 'number',
              unit: 'm',
              required: true,
              note: 'Gunakan satuan radius (m); konfirmasi bila laporan lama memakai luas (m2)',
            },
            { key: 'jumlah_penerima', label: 'Jumlah penerima', type: 'integer', required: true },
            { key: 'tahun_pemasangan', label: 'Tahun pemasangan', type: 'integer', required: false },
            { key: 'jenis_elektroda', label: 'Jenis elektroda', type: 'text', required: true },
          ],
        },
        {
          key: 'kondisi_material',
          title: 'Kondisi Material dan Sambungan',
          fields: [
            { key: 'terminal_berkarat', label: 'Terminal berkarat', type: 'enum', options: ['Tidak berkarat', 'Berkarat'], required: true },
            { key: 'air_terminal_klem_baut', label: 'Air terminal & klem baut', type: 'baikburuk', required: true },
            { key: 'penghantar_turun', label: 'Penghantar turun (down conductor)', type: 'baikburuk', required: true },
            { key: 'bak_kontrol', label: 'Bak kontrol', type: 'baikburuk', required: true },
            { key: 'akar_pembumian', label: 'Akar pembumian', type: 'baikburuk', required: true },
            { key: 'sambungan_down_conductor_pembumian', label: 'Sambungan down conductor & pembumian', type: 'baikburuk', required: true },
          ],
        },
        {
          key: 'pengujian',
          title: 'Pengujian',
          fields: [
            {
              key: 'tahanan_pembumian_ohm',
              label: 'Tahanan pembumian',
              type: 'number',
              unit: 'ohm',
              required: true,
              rule: { max: 5, basis: 'PER.02/MEN/1989 Pasal 54 ayat 1', onPass: 'BAIK', onFail: 'BURUK' },
            },
            { key: 'alat_uji_id', label: 'Alat uji', type: 'equipment_ref', required: true },
          ],
        },
      ],
      requiredPhotoCategories: [
        { key: 'AREA', min: 1 },
        { key: 'PENERIMA', min: 1 },
        { key: 'PENURUNAN', min: 1 },
        { key: 'SAMBUNGAN', min: 1 },
        { key: 'BAK', min: 1 },
        { key: 'INSPEKSI', min: 1 },
        { key: 'HASIL-UKUR', min: 1 },
        { key: 'TANDA', min: 1 },
      ],
      overallRuleDescription:
        'TIDAK_LAYAK jika ada item BURUK atau tahanan pembumian > 5 Ohm; LAYAK_DENGAN_CATATAN jika ada catatan; selain itu LAYAK.',
      reportSheets: [
        'laporan_utama',
        'daftar_pemeriksaan_k3',
        'checklist_visual',
        'pengukuran_dimensi',
        'grounding_measurement',
        'dokumentasi_foto',
      ],
    },
    {
      id: 'fdef-bc-v1',
      equipmentTypeId: 'et-1',
      equipmentTypeCode: 'BC',
      equipmentTypeName: 'Belt Conveyor',
      version: 1,
      validityIntervalMonths: 12,
      effectiveFrom: '2024-01-01',
      sections: [
        {
          key: 'data_teknik',
          title: 'Data Teknik Belt Conveyor',
          fields: [
            { key: 'panjang_conveyor_m', label: 'Panjang lintasan conveyor', type: 'number', unit: 'm', required: true },
            { key: 'lebar_belt_mm', label: 'Lebar belt', type: 'number', unit: 'mm', required: true },
            { key: 'kecepatan_belt_ms', label: 'Kecepatan belt', type: 'number', unit: 'm/s', required: true },
          ],
        },
        {
          key: 'pemeriksaan_keselamatan',
          title: 'Pemeriksaan Visual & Pengaman',
          fields: [
            { key: 'kondisi_belt_sambungan', label: 'Kondisi belt & sambungan', type: 'baikburuk', required: true },
            { key: 'idler_roller_align', label: 'Idler, roller & kelurusan', type: 'baikburuk', required: true },
            { key: 'pelindung_nip_point', label: 'Pelindung nip point & coupling', type: 'baikburuk', required: true },
            { key: 'emergency_pull_cord', label: 'Emergency pull cord switch', type: 'baikburuk', required: true },
          ],
        },
        {
          key: 'pengujian',
          title: 'Pengujian & Alat Ukur',
          fields: [
            {
              key: 'tahanan_isolasi_mohm',
              label: 'Tahanan isolasi motor',
              type: 'number',
              unit: 'MOhm',
              required: true,
              rule: { min: 1, basis: 'PUIL / Standar Isolasi Motor >= 1 MOhm', onPass: 'BAIK', onFail: 'BURUK' },
            },
            { key: 'alat_uji_id', label: 'Alat uji', type: 'equipment_ref', required: true },
          ],
        },
      ],
      requiredPhotoCategories: [
        { key: 'AREA', min: 1 },
        { key: 'INSPEKSI', min: 1 },
        { key: 'HASIL-UKUR', min: 1 },
        { key: 'TANDA', min: 1 },
      ],
      overallRuleDescription:
        'TIDAK_LAYAK jika ada item BURUK atau tahanan isolasi < 1 MOhm; LAYAK_DENGAN_CATATAN jika ada catatan; selain itu LAYAK.',
      reportSheets: ['laporan_utama', 'daftar_pemeriksaan_k3', 'checklist_visual', 'dokumentasi_foto'],
    },
    {
      id: 'fdef-ohc-v1',
      equipmentTypeId: 'et-2',
      equipmentTypeCode: 'OHC',
      equipmentTypeName: 'Overhead Crane',
      version: 1,
      validityIntervalMonths: 12,
      effectiveFrom: '2024-01-01',
      sections: [
        {
          key: 'data_teknik',
          title: 'Data Teknik Pesawat Angkat',
          fields: [
            { key: 'kapasitas_swl_ton', label: 'Kapasitas aman (SWL)', type: 'number', unit: 'ton', required: true },
            { key: 'bentang_span_m', label: 'Bentang (span)', type: 'number', unit: 'm', required: true },
          ],
        },
        {
          key: 'pemeriksaan_komponen',
          title: 'Pemeriksaan Struktur & Pengaman',
          fields: [
            { key: 'girder_rel_landasan', label: 'Girder & rel landasan', type: 'baikburuk', required: true },
            { key: 'wire_rope_hook', label: 'Wire rope, sheave & hook latch', type: 'baikburuk', required: true },
            { key: 'limit_switch_hoist_travel', label: 'Limit switch hoist & travel', type: 'baikburuk', required: true },
            { key: 'sistem_rem_dinamis', label: 'Sistem pengereman', type: 'baikburuk', required: true },
          ],
        },
        {
          key: 'pengujian',
          title: 'Pengujian Beban',
          fields: [
            {
              key: 'defleksi_girder_mm',
              label: 'Defleksi girder saat uji beban',
              type: 'number',
              unit: 'mm',
              required: true,
              rule: { max: 25, basis: 'Permenaker 8/2020 Uji Beban & Defleksi', onPass: 'BAIK', onFail: 'BURUK' },
            },
            { key: 'alat_uji_id', label: 'Alat uji', type: 'equipment_ref', required: true },
          ],
        },
      ],
      requiredPhotoCategories: [
        { key: 'AREA', min: 1 },
        { key: 'INSPEKSI', min: 1 },
        { key: 'HASIL-UKUR', min: 1 },
        { key: 'TANDA', min: 1 },
      ],
      overallRuleDescription:
        'TIDAK_LAYAK jika ada item BURUK atau defleksi > 25 mm; LAYAK_DENGAN_CATATAN jika ada catatan; selain itu LAYAK.',
      reportSheets: ['laporan_utama', 'daftar_pemeriksaan_k3', 'pengujian_beban', 'dokumentasi_foto'],
    },
  ];

  // Add generic v1 form definition for remaining equipment types
  equipmentTypes
    .filter((et) => !['et-1', 'et-2', 'et-4'].includes(et.id))
    .forEach((et) => {
    formDefinitions.push({
      id: `fdef-${et.code.toLowerCase()}-v1`,
      equipmentTypeId: et.id,
      equipmentTypeCode: et.code,
      equipmentTypeName: et.name,
      version: 1,
      validityIntervalMonths: et.validityIntervalMonths,
      effectiveFrom: '2024-01-01',
      sections: [
        {
          key: 'pemeriksaan_umum',
          title: `Pemeriksaan K3 ${et.name}`,
          fields: [
            { key: 'konstruksi_fisik', label: 'Konstruksi fisik & pondasi', type: 'baikburuk', required: true },
            { key: 'alat_pengaman', label: 'Alat pengaman (safety device)', type: 'baikburuk', required: true },
            { key: 'uji_fungsi_operasional', label: 'Uji fungsi operasional', type: 'baikburuk', required: true },
            { key: 'alat_uji_id', label: 'Alat uji', type: 'equipment_ref', required: true },
          ],
        },
      ],
      requiredPhotoCategories: [
        { key: 'AREA', min: 1 },
        { key: 'INSPEKSI', min: 1 },
        { key: 'TANDA', min: 1 },
      ],
      overallRuleDescription: 'TIDAK_LAYAK jika ada item BURUK; LAYAK_DENGAN_CATATAN jika ada catatan; selain itu LAYAK.',
      reportSheets: ['laporan_utama', 'daftar_pemeriksaan_k3', 'dokumentasi_foto'],
    });
  });

  const pdfSeedRows = buildPdfEquipmentSeed();
  const seedSpecByEqId = new Map<string, SeedEquipmentSpec>();
  const equipments: Equipment[] = [];
  const etById = new Map(equipmentTypes.map((et) => [et.id, et]));

  pdfSeedRows.forEach((row, idx) => {
    const et = etById.get(row.typeId)!;
    const id = `eq-${String(idx + 1).padStart(3, '0')}`;
    seedSpecByEqId.set(id, row);
    equipments.push({
      id,
      code: row.code,
      normalizedCode: normalizeCode(row.code),
      name: `${et.name} ${row.rawSerial}`,
      equipmentTypeId: et.id,
      equipmentTypeCode: et.code,
      equipmentTypeName: et.name,
      bidang: et.bidang,
      area: row.area,
      spec: `Lokasi: ${row.locationDetail} (${et.bidang})`,
      qrToken: `QR-${normalizeCode(row.code)}`,
      status: 'ACTIVE',
      replacedById: null,
      grade2024: idx % 8 === 0 ? 'B' : 'A',
      grade2025: row.code === 'PP-052' ? 'B' : idx % 6 === 0 ? 'B' : 'A',
      grade2026: undefined,
    });
  });

  // Historical replaced equipment linked to eq-001 (4C1J03)
  equipments.push({
    id: 'eq-old-001',
    code: '4C1J03-OLD',
    normalizedCode: normalizeCode('4C1J03-OLD'),
    name: 'Belt Conveyor 4C1J03 (Lama)',
    equipmentTypeId: 'et-1',
    equipmentTypeCode: 'BC',
    equipmentTypeName: 'Belt Conveyor',
    bidang: 'Mekanik',
    area: 'Indarung IV',
    spec: 'Unit lama diganti akhir 2024',
    qrToken: 'QR-4C1J03OLD',
    status: 'REPLACED',
    replacedById: 'eq-001',
    replaceReason: 'Penggantian unit conveyor utama pada turnaround 2024',
    replacedAt: '2024-12-20',
    grade2024: 'C',
  });

  // Historical 2025 equipment NOT yet mapped to 2026 -> triggers DX-Y04!
  equipments.push({
    id: 'eq-unmapped-2025',
    code: 'BT-990',
    normalizedCode: normalizeCode('BT-990'),
    name: 'Bejana Tekan Cadangan Lama',
    equipmentTypeId: 'et-16',
    equipmentTypeCode: 'BT',
    equipmentTypeName: 'Bejana Tekan',
    bidang: 'PUBT',
    area: 'WHRPG & Pembangkit',
    spec: 'Unit bejana tekan cadangan yang tercatat di 2025 namun belum dipetakan di 2026',
    qrToken: 'QR-BT990',
    status: 'INACTIVE',
    replacedById: null,
    grade2025: 'B',
  });

  const active347 = equipments.slice(0, 347);

  const cycles: DatabaseState['cycles'] = [];
  const stageHistory: StageHistoryRecord[] = [];
  const schedules: ScheduleRecord[] = [];
  const scheduleHistory: ScheduleHistoryRecord[] = [];
  const inspections: InspectionRecord[] = [];
  const findings: FindingRecord[] = [];
  const documents: DocumentRecord[] = [];
  const fileBlobs = new Map<string, StoredFileBlob>();
  const milestones: MilestoneRecord[] = [];
  const checklists: ChecklistItemRecord[] = [];
  const deliverables: DeliverableItemRecord[] = [];
  const tasks: TaskRecord[] = [];
  const notifications: NotificationRecord[] = [];
  const auditLogs: AuditLogRecord[] = [];
  const discussions: DiscussionComment[] = [];

  const inspectorByBidang = (bidang: string, idx = 0): { id: string; name: string } => {
    const even = idx % 2 === 0;
    if (bidang === 'Listrik' || bidang === 'Penyalur Petir') {
      return even ? { id: 'usr-insp-tomy', name: 'Tomy' } : { id: 'usr-insp-robbi', name: 'Robbi' };
    }
    if (bidang === 'PUBT') {
      return even ? { id: 'usr-insp-roi', name: 'Roi' } : { id: 'usr-insp-fauzi', name: 'Fauzi' };
    }
    // PAA, Mekanik, K3 Umum -> Ogie atau Rio
    return even ? { id: 'usr-insp-ogie', name: 'Ogie' } : { id: 'usr-insp-rio', name: 'Rio' };
  };

  const defaultPicForBidang = (bidang: string, inspName?: string | null): string => {
    if (inspName) return inspName;
    return inspectorByBidang(bidang, 0).name;
  };

  const ownerForStage = (stage: PipelineStage, inspName: string | null, bidang = 'Mekanik'): string => {
    if (stage === 'NOT_SCHEDULED' || stage === 'SCHEDULED') return defaultPicForBidang(bidang, inspName);
    if (stage === 'INSPECTED' || stage === 'REPORT_DRAFT') return defaultPicForBidang(bidang, inspName);
    if (stage === 'REPORT_REVIEW') return 'Siti Rahmawati';
    return defaultPicForBidang(bidang, inspName);
  };

  const daysAgoIso = (days: number) => {
    const d = new Date('2026-12-07T09:00:00+07:00');
    d.setDate(d.getDate() - days);
    return d.toISOString();
  };

  const createPlaceholderBlob = (fileName: string, content: string, mimeType = 'application/pdf'): { key: string; hash: string; size: number } => {
    const key = `blob-${crypto.randomUUID()}`;
    const base64 = Buffer.from(content, 'utf-8').toString('base64');
    const hash = crypto.createHash('sha256').update(content).digest('hex');
    fileBlobs.set(key, { objectKey: key, fileName, mimeType, contentBase64: base64 });
    return { key, hash, size: Buffer.byteLength(content) };
  };

  const addChecklistAndDeliverables = (
    cycleId: string,
    stage: PipelineStage,
    isBackfilled: boolean,
    inspName?: string | null,
    bidang = 'Mekanik'
  ) => {
    const order = STAGE_METADATA[stage].order;
    const isCompletedCycle = stage === 'HANDED_OVER';
    const inspDone = isCompletedCycle || (!STAGE_METADATA[stage].isSpecial && order >= 3);
    const finalDone = isCompletedCycle || (!STAGE_METADATA[stage].isSpecial && order >= 6);
    const suketDone = isCompletedCycle || (!STAGE_METADATA[stage].isSpecial && order >= 8);
    const printDone = isCompletedCycle || (!STAGE_METADATA[stage].isSpecial && order >= 9);
    const picName = defaultPicForBidang(bidang, inspName);

    checklists.push(
      {
        id: `chk-${cycleId}-1`,
        cycleId,
        code: 'CHK-INSP',
        label: 'Form Inspeksi & Foto Kategori Wajib',
        required: true,
        stageRequirement: 'INSPECTED',
        status: inspDone ? 'DONE' : 'PENDING',
        evidenceDocumentId: null,
        evidenceTitle: null,
        doneByName: inspDone ? picName : null,
        doneAt: inspDone ? daysAgoIso(10) : null,
      },
      {
        id: `chk-${cycleId}-2`,
        cycleId,
        code: 'CHK-RPT',
        label: 'Laporan Final (Word/Excel & PDF) Terkunci',
        required: true,
        stageRequirement: 'REPORT_FINAL',
        status: finalDone ? 'DONE' : 'PENDING',
        evidenceDocumentId: null,
        evidenceTitle: null,
        doneByName: finalDone ? 'Siti Rahmawati' : null,
        doneAt: finalDone ? daysAgoIso(6) : null,
      },
      {
        id: `chk-${cycleId}-3`,
        cycleId,
        code: 'CHK-HARD',
        label: 'Cetak/Jilid & Serah Terima SHE',
        required: true,
        stageRequirement: 'PRINTED_BOUND',
        status: printDone ? 'DONE' : 'PENDING',
        evidenceDocumentId: null,
        evidenceTitle: null,
        doneByName: printDone ? picName : null,
        doneAt: printDone ? daysAgoIso(2) : null,
      }
    );

    deliverables.push(
      {
        id: `del-${cycleId}-1`,
        cycleId,
        code: 'DEL-RPT-FINAL',
        label: 'Laporan Final (Word/Excel & PDF)',
        contractRef: 'Pasal 2.1 Ruang Lingkup',
        status: finalDone ? 'DONE' : 'PENDING',
        evidenceDocumentId: null,
        evidenceTitle: null,
        doneByName: finalDone ? picName : null,
        doneAt: finalDone ? daysAgoIso(5) : null,
      },
      {
        id: `del-${cycleId}-2`,
        cycleId,
        code: 'DEL-MS-SUKET',
        label: 'Pencatatan SUKET (Tanpa Scan)',
        contractRef: 'Pasal 2.2 Pengesahan Instansi',
        status: suketDone ? 'DONE' : 'PENDING',
        evidenceDocumentId: null,
        evidenceTitle: null,
        doneByName: suketDone ? picName : null,
        doneAt: suketDone ? daysAgoIso(3) : null,
      },
      {
        id: `del-${cycleId}-3`,
        cycleId,
        code: 'DEL-MS-HANDOVER',
        label: 'Serah Terima Unit SHE PT Semen Padang',
        contractRef: 'Pasal 2.3 Serah Terima',
        status: isCompletedCycle || isBackfilled ? 'DONE' : 'PENDING',
        evidenceDocumentId: null,
        evidenceTitle: null,
        doneByName: isCompletedCycle ? 'Budi Santoso, S.T.' : null,
        doneAt: isCompletedCycle ? daysAgoIso(1) : null,
      }
    );
  };

  // Seed 2024 & 2025 historical cycles & inspections (for YoY comparison!)
  active347.forEach((eq, idx) => {
    const formDef =
      formDefinitions.find((f) => f.equipmentTypeId === eq.equipmentTypeId) || formDefinitions[formDefinitions.length - 1];

    if (idx < 60 || eq.equipmentTypeCode === 'PP') {
      const c24Id = `cyc-2024-${eq.id}`;
      cycles.push({
        id: c24Id,
        equipmentId: eq.id,
        equipmentCode: eq.code,
        normalizedCode: eq.normalizedCode,
        equipmentName: eq.name,
        equipmentTypeId: eq.equipmentTypeId,
        equipmentTypeCode: eq.equipmentTypeCode,
        equipmentTypeName: eq.equipmentTypeName,
        bidang: eq.bidang,
        area: eq.area,
        requiresShutdown: equipmentTypes.find((t) => t.id === eq.equipmentTypeId)?.requiresShutdown ?? false,
        qrToken: eq.qrToken,
        contractYearId: 'cy-2024',
        contractYear: 2024,
        currentStage: 'HANDED_OVER',
        stageOrder: 10,
        stageEnteredAt: '2024-12-10T14:00:00+07:00',
        assignedInspectorId: inspectorByBidang(eq.bidang, idx).id,
        assignedInspectorName: inspectorByBidang(eq.bidang, idx).name,
        ownerName: inspectorByBidang(eq.bidang, idx).name,
        grade: eq.grade2024 || 'A',
        progressPct: 100,
        isBackfilled: true,
      });
      stageHistory.push({
        id: `sh-24-${idx}`,
        cycleId: c24Id,
        fromStage: 'PRINTED_BOUND',
        toStage: 'HANDED_OVER',
        changedById: 'usr-pm',
        changedByName: 'Budi Santoso, S.T.',
        changedAt: '2024-12-10T14:00:00+07:00',
        remark: 'Migrasi backfill serah terima kontrak 2024',
      });
      if (eq.equipmentTypeCode === 'PP' || idx < 20) {
        const val = eq.equipmentTypeCode === 'PP' ? (eq.code === 'PP-052' ? 2.4 : 1.9 + (idx % 3) * 0.4) : 12 + (idx % 4);
        const key = eq.equipmentTypeCode === 'PP' ? 'tahanan_pembumian_ohm' : 'defleksi_girder_mm';
        inspections.push({
          id: `insp-24-${eq.id}`,
          cycleId: c24Id,
          formDefinitionId: formDef.id,
          formVersion: 1,
          inspectionDate: '2024-11-15T10:00:00+07:00',
          inspectorId: inspectorByBidang(eq.bidang, idx).id,
          inspectorName: inspectorByBidang(eq.bidang, idx).name,
          testEquipmentId: eq.equipmentTypeCode === 'PP' ? 'ti-1' : 'ti-3',
          testEquipmentLabel: eq.equipmentTypeCode === 'PP' ? 'EARTH-01 — Kyoritsu 4105A' : 'TACH-01',
          result: { [key]: val },
          fieldEvaluations: [{ fieldKey: key, label: key, value: val, status: 'BAIK' }],
          overallResult: 'LAYAK',
          grade: eq.grade2024 || 'A',
          notes: 'Data historis 2024 (backfilled).',
          isDraft: false,
          submittedAt: '2024-11-15T12:00:00+07:00',
          validUntilDate: '2026-11-15',
        });
      }
    }

    if (idx < 120 || eq.equipmentTypeCode === 'PP') {
      const st25: PipelineStage = idx < 114 || eq.equipmentTypeCode === 'PP' ? 'HANDED_OVER' : idx < 118 ? 'SUKET_ISSUED' : 'ON_HOLD';
      const c25Id = `cyc-2025-${eq.id}`;
      cycles.push({
        id: c25Id,
        equipmentId: eq.id,
        equipmentCode: eq.code,
        normalizedCode: eq.normalizedCode,
        equipmentName: eq.name,
        equipmentTypeId: eq.equipmentTypeId,
        equipmentTypeCode: eq.equipmentTypeCode,
        equipmentTypeName: eq.equipmentTypeName,
        bidang: eq.bidang,
        area: eq.area,
        requiresShutdown: equipmentTypes.find((t) => t.id === eq.equipmentTypeId)?.requiresShutdown ?? false,
        qrToken: eq.qrToken,
        contractYearId: 'cy-2025',
        contractYear: 2025,
        currentStage: st25,
        stageOrder: STAGE_METADATA[st25].order,
        stageEnteredAt: '2025-12-15T10:00:00+07:00',
        assignedInspectorId: inspectorByBidang(eq.bidang, idx).id,
        assignedInspectorName: inspectorByBidang(eq.bidang, idx).name,
        ownerName: ownerForStage(st25, inspectorByBidang(eq.bidang, idx).name, eq.bidang),
        grade: eq.grade2025 || 'A',
        progressPct: st25 === 'HANDED_OVER' ? 100 : st25 === 'SUKET_ISSUED' ? 90 : 0,
        isBackfilled: true,
        holdReason: st25 === 'ON_HOLD' ? 'Alat dalam perbaikan overhaul mayor' : undefined,
        reasonCode: st25 === 'ON_HOLD' ? 'R01' : undefined,
      });
      stageHistory.push({
        id: `sh-25-${idx}`,
        cycleId: c25Id,
        fromStage: 'INSPECTED',
        toStage: st25,
        changedById: 'usr-pm',
        changedByName: 'Budi Santoso, S.T.',
        changedAt: '2025-12-15T10:00:00+07:00',
        remark: st25 === 'ON_HOLD' ? 'Alat dalam perbaikan overhaul mayor' : 'Data historis 2025',
        reasonCode: st25 === 'ON_HOLD' ? 'R01' : undefined,
      });
      if (eq.equipmentTypeCode === 'PP' || idx < 30) {
        const val =
          eq.equipmentTypeCode === 'PP'
            ? eq.code === 'PP-052'
              ? 3.8
              : 2.3 + (idx % 3) * 0.4
            : 13 + (idx % 5);
        const key = eq.equipmentTypeCode === 'PP' ? 'tahanan_pembumian_ohm' : 'tahanan_isolasi_mohm';
        inspections.push({
          id: `insp-25-${eq.id}`,
          cycleId: c25Id,
          formDefinitionId: formDef.id,
          formVersion: 1,
          inspectionDate: '2025-11-18T10:00:00+07:00',
          inspectorId: inspectorByBidang(eq.bidang, idx).id,
          inspectorName: inspectorByBidang(eq.bidang, idx).name,
          testEquipmentId: eq.equipmentTypeCode === 'PP' ? 'ti-1' : 'ti-3',
          testEquipmentLabel: eq.equipmentTypeCode === 'PP' ? 'EARTH-01 — Kyoritsu 4105A' : 'TACH-01',
          result: { [key]: val },
          fieldEvaluations: [{ fieldKey: key, label: key, value: val, status: 'BAIK' }],
          overallResult: 'LAYAK',
          grade: eq.grade2025 || 'A',
          notes: 'Data historis 2025 (backfilled).',
          isDraft: false,
          submittedAt: '2025-11-18T12:00:00+07:00',
          validUntilDate: '2027-11-18',
        });
      }
    }
  });

  // Historical cycle for replaced eq-old-001 (2024) + unmapped 2025 cycle (DX-Y04)
  cycles.push(
    {
      id: 'cyc-2024-eq-old-001',
      equipmentId: 'eq-old-001',
      equipmentCode: '4C1J03-OLD',
      normalizedCode: '4C1J03OLD',
      equipmentName: 'Belt Conveyor 4C1J03 (Lama)',
      equipmentTypeId: 'et-1',
      equipmentTypeCode: 'BC',
      equipmentTypeName: 'Belt Conveyor',
      bidang: 'Mekanik',
      area: 'Indarung IV',
      requiresShutdown: true,
      qrToken: 'QR-4C1J03OLD',
      contractYearId: 'cy-2024',
      contractYear: 2024,
      currentStage: 'HANDED_OVER',
      stageOrder: 10,
      stageEnteredAt: '2024-11-28T11:00:00+07:00',
      assignedInspectorId: 'usr-insp-ogie',
      assignedInspectorName: 'Ogie',
      ownerName: 'Ogie',
      grade: 'C',
      progressPct: 100,
      isBackfilled: true,
    },
    {
      id: 'cyc-2025-eq-unmapped',
      equipmentId: 'eq-unmapped-2025',
      equipmentCode: 'BT-990',
      normalizedCode: 'BT990',
      equipmentName: 'Bejana Tekan Cadangan Lama',
      equipmentTypeId: 'et-16',
      equipmentTypeCode: 'BT',
      equipmentTypeName: 'Bejana Tekan',
      bidang: 'PUBT',
      area: 'WHRPG & Pembangkit',
      requiresShutdown: false,
      qrToken: 'QR-BT990',
      contractYearId: 'cy-2025',
      contractYear: 2025,
      currentStage: 'HANDED_OVER',
      stageOrder: 10,
      stageEnteredAt: '2025-11-20T11:00:00+07:00',
      assignedInspectorId: 'usr-insp-roi',
      assignedInspectorName: 'Roi',
      ownerName: 'Roi',
      grade: 'B',
      progressPct: 100,
      isBackfilled: true,
    }
  );

  // Shutdown windows for Dec 2026
  const shutdownWindows: ShutdownWindow[] = [
    {
      id: 'sw-1',
      area: 'Indarung II/III',
      label: 'Turnaround Indarung II/III Des 2026',
      startAt: '2026-12-08T00:00:00+07:00',
      endAt: '2026-12-12T23:59:00+07:00',
      status: 'ACTIVE',
    },
    {
      id: 'sw-2',
      area: 'Indarung V',
      label: 'Shutdown Kiln Indarung V Des 2026',
      startAt: '2026-12-14T00:00:00+07:00',
      endAt: '2026-12-18T23:59:00+07:00',
      status: 'PLANNED',
    },
    {
      id: 'sw-3',
      area: 'Indarung IV',
      label: 'Pemeliharaan Area Indarung IV',
      startAt: '2026-12-10T06:00:00+07:00',
      endAt: '2026-12-13T18:00:00+07:00',
      status: 'PLANNED',
    },
  ];

  const unavailabilities: InspectorUnavailability[] = [
    {
      id: 'unav-1',
      userId: 'usr-insp-roi',
      userName: 'Roi',
      startAt: '2026-12-03T00:00:00+07:00',
      endAt: '2026-12-04T23:59:00+07:00',
      reason: 'Pelatihan Penyegaran Ahli K3 PUBT',
      createdAt: daysAgoIso(5),
    },
  ];

  // Seed 2026 cycles (exact 347 units matching PT. SEMEN PADANG 2026-2027.pdf)
  const add2026Cycle = (eq: Equipment, stage: PipelineStage, index: number) => {
    const spec = seedSpecByEqId.get(eq.id);
    const cycleId = `cyc-2026-${eq.id}`;
    const et = equipmentTypes.find((t) => t.id === eq.equipmentTypeId)!;
    const formDef = formDefinitions.find((f) => f.equipmentTypeId === eq.equipmentTypeId) || formDefinitions[formDefinitions.length - 1];
    const insp = stage === 'NOT_SCHEDULED' || stage === 'CANCELLED_NA' ? null : inspectorByBidang(eq.bidang, index);

    let ageDays = 2;
    if (stage === 'NOT_SCHEDULED') ageDays = index % 9 === 0 ? 32 : index % 5 === 0 ? 18 : 6;
    else if (stage === 'SCHEDULED') ageDays = index % 6 === 0 ? 16 : index % 3 === 0 ? 9 : 2;
    else if (stage === 'INSPECTED') ageDays = index % 4 === 0 ? 8 : index % 2 === 0 ? 5 : 2;
    else if (stage === 'REPORT_DRAFT') ageDays = index % 3 === 0 ? 12 : index % 2 === 0 ? 7 : 3;
    else if (stage === 'REPORT_REVIEW') ageDays = index % 3 === 0 ? 8 : index % 2 === 0 ? 5 : 1;
    else if (stage === 'SUBMITTED_TO_AUTHORITY') ageDays = index % 3 === 0 ? 31 : 10;

    const stageEnteredIso =
      spec?.reportDoneDate
        ? `${spec.reportDoneDate}T15:00:00+07:00`
        : spec?.inspectionDate && stage === 'INSPECTED'
        ? `${spec.inspectionDate}T16:00:00+07:00`
        : daysAgoIso(ageDays);

    const progressPct =
      stage === 'ON_HOLD' || stage === 'CANCELLED_NA' ? 0 : DEFAULT_WEIGHTS[stage as LinearStage];

    const grade2026: ConditionGrade | null =
      !STAGE_METADATA[stage].isSpecial && STAGE_METADATA[stage].order >= 3
        ? spec?.isNonCompliantK3
          ? 'D'
          : index % 7 === 0
          ? 'B'
          : 'A'
        : null;

    if (grade2026) eq.grade2026 = grade2026;

    cycles.push({
      id: cycleId,
      equipmentId: eq.id,
      equipmentCode: eq.code,
      normalizedCode: eq.normalizedCode,
      equipmentName: eq.name,
      equipmentTypeId: eq.equipmentTypeId,
      equipmentTypeCode: eq.equipmentTypeCode,
      equipmentTypeName: eq.equipmentTypeName,
      bidang: eq.bidang,
      area: eq.area,
      requiresShutdown: et.requiresShutdown,
      qrToken: eq.qrToken,
      contractYearId: 'cy-2026',
      contractYear: 2026,
      currentStage: stage,
      stageOrder: STAGE_METADATA[stage].order,
      stageEnteredAt: stageEnteredIso,
      assignedInspectorId: insp?.id ?? null,
      assignedInspectorName: insp?.name ?? null,
      ownerName: ownerForStage(stage, insp?.name ?? null, eq.bidang),
      grade: grade2026,
      progressPct,
      isBackfilled: false,
      holdReason: stage === 'ON_HOLD' ? (spec?.isNotOperating ? 'Unit tidak beroperasi (sesuai laporan lapangan 2026)' : 'Alat sedang overhaul dan tidak dapat dihentikan terpisah') : undefined,
      cancelReason: stage === 'CANCELLED_NA' ? 'Unit didekomisioning pada Q3 2026' : undefined,
      reasonCode: stage === 'ON_HOLD' ? 'R01' : stage === 'CANCELLED_NA' ? 'R12' : undefined,
    });

    // Stage History
    const order = STAGE_METADATA[stage].order;
    if (stage === 'NOT_SCHEDULED') {
      stageHistory.push({
        id: `sh-${cycleId}-1`,
        cycleId,
        fromStage: null,
        toStage: 'NOT_SCHEDULED',
        changedById: 'usr-pm',
        changedByName: 'Budi Santoso, S.T.',
        changedAt: daysAgoIso(ageDays),
        remark: 'Generate cycle kontrak tahun 2026',
      });
    } else if (stage === 'ON_HOLD' || stage === 'CANCELLED_NA') {
      stageHistory.push({
        id: `sh-${cycleId}-1`,
        cycleId,
        fromStage: 'NOT_SCHEDULED',
        toStage: stage,
        changedById: 'usr-pm',
        changedByName: 'Budi Santoso, S.T.',
        changedAt: daysAgoIso(ageDays),
        remark: stage === 'ON_HOLD' ? 'Alat sedang overhaul dan tidak dapat dihentikan terpisah' : 'Unit didekomisioning pada Q3 2026',
        reasonCode: stage === 'ON_HOLD' ? 'R01' : 'R12',
      });
    } else {
      const steps = LINEAR_STAGES.slice(0, order);
      const stepPicName = defaultPicForBidang(eq.bidang, insp?.name ?? null);
      const stepPicId = insp?.id || inspectorByBidang(eq.bidang, index).id;
      steps.forEach((st, sIdx) => {
        stageHistory.push({
          id: `sh-${cycleId}-${sIdx + 1}`,
          cycleId,
          fromStage: sIdx === 0 ? null : steps[sIdx - 1],
          toStage: st,
          changedById: sIdx === 4 ? 'usr-qaqc' : stepPicId,
          changedByName: sIdx === 4 ? 'Siti Rahmawati' : stepPicName,
          changedAt: daysAgoIso(ageDays + (steps.length - 1 - sIdx) * 2),
          remark: sIdx === 0 ? 'Generate cycle 2026' : `Pindah ke ${STAGE_METADATA[st].label}`,
        });
      });
    }

    addChecklistAndDeliverables(cycleId, stage, false, insp?.name, eq.bidang);

    // Schedules for SCHEDULED and later
    if (!STAGE_METADATA[stage].isSpecial && order >= 2) {
      // Keep some SCHEDULED dates today (Nov 23) + next 7 days + 2 overdue schedules for DX-S02!
      const dayOffset =
        stage === 'SCHEDULED'
          ? index % 11 === 0
            ? -2 // overdue schedule -> triggers DX-S02
            : index % 7 // today (0) to +6 days
          : -((index % 20) + 3);
      const baseDate = new Date('2026-12-07T08:00:00+07:00');
      baseDate.setDate(baseDate.getDate() + dayOffset);
      const startIso = spec?.inspectionDate ? `${spec.inspectionDate}T08:00:00+07:00` : baseDate.toISOString();
      const durMin = et.estDurationMinutes || 90;
      const endDate = new Date(new Date(startIso).getTime() + durMin * 60 * 1000);
      const endIso = endDate.toISOString();

      schedules.push({
        id: `sch-${cycleId}`,
        cycleId,
        batchId: `2026-${et.code}-${eq.area.replace(/[^A-Z0-9]/gi, '').slice(0, 6).toUpperCase()}-01`,
        equipmentCode: eq.code,
        equipmentName: eq.name,
        equipmentTypeCode: et.code,
        equipmentTypeName: et.name,
        bidang: eq.bidang,
        area: eq.area,
        contractYear: 2026,
        inspectorId: insp!.id,
        inspectorName: insp!.name,
        plannedStart: startIso,
        plannedEnd: endIso,
        estDurationMinutes: durMin,
        status: order >= 3 ? 'COMPLETED' : 'CONFIRMED',
        shutdownWindowId: et.requiresShutdown ? 'sw-1' : null,
        disnakerAttendance: index % 4 === 0 ? 'PENDING' : index % 2 === 0 ? 'CONFIRMED' : 'NOT_NEEDED',
        isBaseline: true,
        notes: et.requiresShutdown ? 'Perlu koordinasi shutdown area sebelum uji beban' : 'Inspeksi operasional standar',
      });
    }

    // Inspections for INSPECTED+
    if (!STAGE_METADATA[stage].isSpecial && order >= 3) {
      const inspIso = spec?.inspectionDate ? `${spec.inspectionDate}T10:00:00+07:00` : daysAgoIso(ageDays + 1);
      const teamInfo = spec?.inspectorTeam ? `Tim Lapangan: ${spec.inspectorTeam}${spec.clientEscort ? ` · Pendamping PT SP: ${spec.clientEscort}` : ''}. ` : '';
      if (eq.equipmentTypeCode === 'PP') {
        const ohm = eq.code === 'PP-052' ? 4.4 : 2.1;
        inspections.push({
          id: `insp-${cycleId}`,
          cycleId,
          formDefinitionId: formDef.id,
          formVersion: 1,
          inspectionDate: inspIso,
          inspectorId: insp!.id,
          inspectorName: insp!.name,
          testEquipmentId: 'ti-1',
          testEquipmentLabel: 'EARTH-01 — Earth Ground Tester Kyoritsu 4105A',
          result: {
            tipe_penerima: 'Elektrostatis',
            tinggi_penerima_m: 22,
            radius_proteksi_m: 65,
            jumlah_penerima: 1,
            tahun_pemasangan: 2019,
            jenis_elektroda: 'Copper Rod 5/8 inch',
            terminal_berkarat: eq.code === 'PP-052' ? 'Berkarat' : 'Tidak berkarat',
            air_terminal_klem_baut: 'BAIK',
            penghantar_turun: 'BAIK',
            bak_kontrol: eq.code === 'PP-052' ? 'BURUK' : 'BAIK',
            akar_pembumian: 'BAIK',
            sambungan_down_conductor_pembumian: 'BAIK',
            tahanan_pembumian_ohm: ohm,
            alat_uji_id: 'ti-1',
          },
          fieldEvaluations: [
            {
              fieldKey: 'tahanan_pembumian_ohm',
              label: 'Tahanan pembumian',
              value: ohm,
              unit: 'ohm',
              status: ohm <= 5 ? 'BAIK' : 'BURUK',
              ruleBasis: 'PER.02/MEN/1989 Pasal 54 ayat 1',
            },
          ],
          overallResult: eq.code === 'PP-052' ? 'TIDAK_LAYAK' : 'LAYAK',
          grade: grade2026 || 'A',
          notes: 'Pengukuran tahanan pembumian sesuai Permenaker PER.02/MEN/1989.',
          isDraft: false,
          submittedAt: inspIso,
          validUntilDate: '2028-11-20',
        });
      } else {
        const resObj: Record<string, string | number | null> =
          eq.equipmentTypeCode === 'BC'
            ? {
                panjang_conveyor_m: 120,
                lebar_belt_mm: 1000,
                kecepatan_belt_ms: 2.2,
                kondisi_belt_sambungan: spec?.isNonCompliantK3 ? 'BURUK' : 'BAIK',
                idler_roller_align: 'BAIK',
                pelindung_nip_point: spec?.isNonCompliantK3 ? 'BURUK' : 'BAIK',
                emergency_pull_cord: 'BAIK',
                tahanan_isolasi_mohm: 18.5,
                alat_uji_id: 'ti-3',
              }
            : eq.equipmentTypeCode === 'OHC'
            ? {
                kapasitas_swl_ton: 20,
                bentang_span_m: 18,
                girder_rel_landasan: 'BAIK',
                wire_rope_hook: spec?.isNonCompliantK3 ? 'BURUK' : 'BAIK',
                limit_switch_hoist_travel: spec?.isNonCompliantK3 ? 'BURUK' : 'BAIK',
                sistem_rem_dinamis: 'BAIK',
                defleksi_girder_mm: spec?.isNonCompliantK3 ? 28.5 : 11.4,
                alat_uji_id: 'ti-2',
              }
            : {
                konstruksi_fisik: 'BAIK',
                alat_pengaman: 'BAIK',
                uji_fungsi_operasional: 'BAIK',
                alat_uji_id: 'ti-3',
              };
        inspections.push({
          id: `insp-${cycleId}`,
          cycleId,
          formDefinitionId: formDef.id,
          formVersion: 1,
          inspectionDate: inspIso,
          inspectorId: insp!.id,
          inspectorName: insp!.name,
          testEquipmentId: eq.equipmentTypeCode === 'OHC' ? 'ti-2' : 'ti-3',
          testEquipmentLabel:
            eq.equipmentTypeCode === 'OHC'
              ? 'LOAD-20T — Digital Load Cell 20T'
              : 'TACH-01 — Laser Tachometer & Thickness Gauge',
          result: resObj,
          fieldEvaluations: [
            {
              fieldKey: Object.keys(resObj)[0],
              label: 'Hasil Uji Utama',
              value: Object.values(resObj)[0],
              status: spec?.isNonCompliantK3 ? 'BURUK' : 'BAIK',
            },
          ],
          overallResult: spec?.isNonCompliantK3 ? 'TIDAK_LAYAK' : index % 5 === 0 ? 'LAYAK_DENGAN_CATATAN' : 'LAYAK',
          grade: grade2026 || 'A',
          notes: spec?.isNonCompliantK3
            ? `${teamInfo}TIDAK MEMENUHI SYARAT K3 — diperlukan perbaikan pengaman sebelum sertifikasi.`
            : `${teamInfo}Pengujian lapangan selesai disaksikan perwakilan unit PT Semen Padang.`,
          isDraft: false,
          submittedAt: inspIso,
          validUntilDate: '2027-11-20',
        });
      }
    }

    // Core v2.0 Documents: FOTO-{KATEGORI} for INSPECTED+
    if (!STAGE_METADATA[stage].isSpecial && order >= 3) {
      const photoCat: PhotoCategory = eq.equipmentTypeCode === 'PP' ? 'HASIL-UKUR' : 'INSPEKSI';
      const bakuName = `${eq.code}_2026_FOTO-${photoCat}-01.jpg`;
      const blob = createPlaceholderBlob(
        bakuName,
        `Foto Inspeksi ${eq.code} (${photoCat})`,
        'image/jpeg'
      );
      documents.push({
        id: `doc-${cycleId}-foto`,
        cycleId,
        equipmentCode: eq.code,
        equipmentName: eq.name,
        equipmentTypeCode: eq.equipmentTypeCode,
        equipmentTypeName: eq.equipmentTypeName,
        area: eq.area,
        bidang: eq.bidang,
        contractYear: 2026,
        category: 'FOTO',
        photoCategory: photoCat,
        title: `Foto ${photoCat} ${eq.code}`,
        namaBaku: bakuName,
        namaAsli: `IMG_${eq.code}_lapangan.jpg`,
        logicalPath: `/KONTRAK-RU-2024-2026/2026/${eq.equipmentTypeCode}/${eq.code}/foto/${bakuName}`,
        currentVersion: 1,
        status: 'APPROVED',
        uploadedById: insp!.id,
        uploadedByName: insp!.name,
        uploadedAt: daysAgoIso(ageDays + 1),
        reviewerName: 'Siti Rahmawati',
        reviewedAt: daysAgoIso(ageDays),
        cycleHandedOver: stage === 'HANDED_OVER',
        versions: [
          {
            id: `ver-${cycleId}-foto-1`,
            documentId: `doc-${cycleId}-foto`,
            versionNumber: 1,
            fileName: bakuName,
            namaBaku: bakuName,
            mimeType: 'image/jpeg',
            sizeBytes: blob.size,
            fileHash: blob.hash,
            uploadedById: insp!.id,
            uploadedByName: insp!.name,
            uploadedAt: daysAgoIso(ageDays + 1),
            status: 'APPROVED',
            isCurrent: true,
          },
        ],
        reviews: [],
      });
    }

    // LAP-DRAFT for Stage 4-5, and LAP-FINAL-WORD + LAP-FINAL-PDF for Stage 6+
    if (!STAGE_METADATA[stage].isSpecial && order >= 4 && order < 6) {
      const inReview = stage === 'REPORT_REVIEW';
      const needsRev = stage === 'REPORT_DRAFT' && index % 2 === 0;
      const docStatus: DocumentStatus = inReview ? 'IN_REVIEW' : needsRev ? 'REVISION_REQUIRED' : 'DRAFT';
      const bakuName = `${eq.code}_2026_LAP-DRAFT_v01.docx`;
      const blob = createPlaceholderBlob(bakuName, `Draft Laporan ${eq.code}`, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      documents.push({
        id: `doc-${cycleId}-draft`,
        cycleId,
        equipmentCode: eq.code,
        equipmentName: eq.name,
        equipmentTypeCode: eq.equipmentTypeCode,
        equipmentTypeName: eq.equipmentTypeName,
        area: eq.area,
        bidang: eq.bidang,
        contractYear: 2026,
        category: 'LAP-DRAFT',
        title: `Draft Laporan Riksa Uji ${eq.code}`,
        namaBaku: bakuName,
        namaAsli: `Draft_${eq.code}.docx`,
        logicalPath: `/KONTRAK-RU-2024-2026/2026/${eq.equipmentTypeCode}/${eq.code}/draft/${bakuName}`,
        reportNumber: `${String(900 + (index % 90)).padStart(4, '0')}.13/PDG-X/2026`,
        currentVersion: 1,
        status: docStatus,
        uploadedById: insp!.id,
        uploadedByName: insp!.name,
        uploadedAt: daysAgoIso(ageDays),
        reviewerName: needsRev ? 'Siti Rahmawati' : null,
        reviewedAt: needsRev ? daysAgoIso(ageDays) : null,
        cycleHandedOver: false,
        versions: [
          {
            id: `ver-${cycleId}-draft-1`,
            documentId: `doc-${cycleId}-draft`,
            versionNumber: 1,
            fileName: bakuName,
            namaBaku: bakuName,
            mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            sizeBytes: blob.size,
            fileHash: blob.hash,
            uploadedById: insp!.id,
            uploadedByName: insp!.name,
            uploadedAt: daysAgoIso(ageDays),
            status: docStatus,
            revisionNote: needsRev ? 'Lampirkan kalibrasi alat ukur & verifikasi nilai grounding' : undefined,
            isCurrent: true,
          },
        ],
        reviews: needsRev
          ? [
              {
                id: `rev-${cycleId}-1`,
                documentVersionId: `ver-${cycleId}-draft-1`,
                versionNumber: 1,
                reviewerId: 'usr-qaqc',
                reviewerName: 'Siti Rahmawati',
                decision: 'REVISION_REQUIRED',
                remark: 'Lampirkan kalibrasi alat ukur & verifikasi nilai grounding',
                reviewedAt: daysAgoIso(ageDays),
              },
            ]
          : [],
      });
    }

    if (!STAGE_METADATA[stage].isSpecial && order >= 6) {
      // Complete Final pair: LAP-FINAL-WORD + LAP-FINAL-PDF (FINAL locked with hash)
      const wordName = `${eq.code}_2026_LAP-FINAL-WORD_v01.docx`;
      const wordBlob = createPlaceholderBlob(wordName, `Laporan Final Word ${eq.code}`, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      const pdfName = `${eq.code}_2026_LAP-FINAL-PDF_v01.pdf`;
      const pdfBlob = createPlaceholderBlob(pdfName, `Laporan Final PDF ${eq.code}`, 'application/pdf');
      const rptNum = `${String(800 + index).padStart(4, '0')}.13/PDG-X/2026`;

      documents.push(
        {
          id: `doc-${cycleId}-final-word`,
          cycleId,
          equipmentCode: eq.code,
          equipmentName: eq.name,
          equipmentTypeCode: eq.equipmentTypeCode,
          equipmentTypeName: eq.equipmentTypeName,
          area: eq.area,
          bidang: eq.bidang,
          contractYear: 2026,
          category: 'LAP-FINAL-WORD',
          title: `Laporan Final Editable (Word) ${eq.code}`,
          namaBaku: wordName,
          namaAsli: wordName,
          logicalPath: `/KONTRAK-RU-2024-2026/2026/${eq.equipmentTypeCode}/${eq.code}/final/${wordName}`,
          reportNumber: rptNum,
          currentVersion: 1,
          status: 'FINAL',
          uploadedById: insp!.id,
          uploadedByName: insp!.name,
          uploadedAt: daysAgoIso(ageDays + 1),
          reviewerName: 'Siti Rahmawati',
          reviewedAt: daysAgoIso(ageDays),
          finalizedByName: insp!.name,
          finalizedAt: daysAgoIso(ageDays),
          finalHash: wordBlob.hash,
          cycleHandedOver: stage === 'HANDED_OVER',
          versions: [
            {
              id: `ver-${cycleId}-fw-1`,
              documentId: `doc-${cycleId}-final-word`,
              versionNumber: 1,
              fileName: wordName,
              namaBaku: wordName,
              mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
              sizeBytes: wordBlob.size,
              fileHash: wordBlob.hash,
              uploadedById: insp!.id,
              uploadedByName: insp!.name,
              uploadedAt: daysAgoIso(ageDays + 1),
              status: 'FINAL',
              isCurrent: true,
            },
          ],
          reviews: [
            {
              id: `rev-${cycleId}-fw`,
              documentVersionId: `ver-${cycleId}-fw-1`,
              versionNumber: 1,
              reviewerId: 'usr-qaqc',
              reviewerName: 'Siti Rahmawati',
              decision: 'APPROVED',
              remark: 'Format dan isi laporan Word telah diverifikasi.',
              reviewedAt: daysAgoIso(ageDays),
            },
          ],
        },
        {
          id: `doc-${cycleId}-final-pdf`,
          cycleId,
          equipmentCode: eq.code,
          equipmentName: eq.name,
          equipmentTypeCode: eq.equipmentTypeCode,
          equipmentTypeName: eq.equipmentTypeName,
          area: eq.area,
          bidang: eq.bidang,
          contractYear: 2026,
          category: 'LAP-FINAL-PDF',
          title: `Laporan Final PDF ${eq.code}`,
          namaBaku: pdfName,
          namaAsli: pdfName,
          logicalPath: `/KONTRAK-RU-2024-2026/2026/${eq.equipmentTypeCode}/${eq.code}/final/${pdfName}`,
          reportNumber: rptNum,
          currentVersion: 1,
          status: 'FINAL',
          uploadedById: insp!.id,
          uploadedByName: insp!.name,
          uploadedAt: daysAgoIso(ageDays + 1),
          reviewerName: 'Siti Rahmawati',
          reviewedAt: daysAgoIso(ageDays),
          finalizedByName: insp!.name,
          finalizedAt: daysAgoIso(ageDays),
          finalHash: pdfBlob.hash,
          cycleHandedOver: stage === 'HANDED_OVER',
          versions: [
            {
              id: `ver-${cycleId}-fp-1`,
              documentId: `doc-${cycleId}-final-pdf`,
              versionNumber: 1,
              fileName: pdfName,
              namaBaku: pdfName,
              mimeType: 'application/pdf',
              sizeBytes: pdfBlob.size,
              fileHash: pdfBlob.hash,
              uploadedById: insp!.id,
              uploadedByName: insp!.name,
              uploadedAt: daysAgoIso(ageDays + 1),
              status: 'FINAL',
              isCurrent: true,
            },
          ],
          reviews: [
            {
              id: `rev-${cycleId}-fp`,
              documentVersionId: `ver-${cycleId}-fp-1`,
              versionNumber: 1,
              reviewerId: 'usr-qaqc',
              reviewerName: 'Siti Rahmawati',
              decision: 'APPROVED',
              remark: 'PDF laporan bertanda tangan sesuai standar QA/QC.',
              reviewedAt: daysAgoIso(ageDays),
            },
          ],
        }
      );
    }

    // Stage 7-10: Lightweight Milestones ONLY (NO uploaded scan SUKET or berita acara!)
    if (!STAGE_METADATA[stage].isSpecial && order >= 7) {
      milestones.push({
        id: `ms-${cycleId}-sub`,
        cycleId,
        type: 'SUBMITTED_TO_AUTHORITY',
        date: daysAgoIso(ageDays + 3).slice(0, 10),
        number: `SRT/${100 + index}/DISNAKER-SUMBAR/2026`,
        picId: insp!.id,
        picName: insp!.name,
        notes: 'Diajukan ke Disnakertrans Provinsi Sumatera Barat (milestone tanpa berkas scan).',
        createdAt: daysAgoIso(ageDays + 3),
      });
    }
    if (!STAGE_METADATA[stage].isSpecial && order >= 8) {
      milestones.push({
        id: `ms-${cycleId}-suk`,
        cycleId,
        type: 'SUKET_ISSUED',
        date: daysAgoIso(ageDays + 2).slice(0, 10),
        number: `566/${200 + index}/WASNAKER-SB/XI/2026`,
        expiryDate: '2027-11-10',
        picId: insp!.id,
        picName: insp!.name,
        notes: 'SUKET terbit dan dicatat nomor & tanggalnya tanpa unggah scan.',
        createdAt: daysAgoIso(ageDays + 2),
      });
    }
    if (!STAGE_METADATA[stage].isSpecial && order >= 9) {
      milestones.push({
        id: `ms-${cycleId}-prt`,
        cycleId,
        type: 'PRINTED_BOUND',
        date: daysAgoIso(ageDays + 1).slice(0, 10),
        number: `JLD-${eq.code}-2026`,
        picId: insp!.id,
        picName: insp!.name,
        notes: 'Laporan tercetak, dijilid rapi, dan plat tag terpasang.',
        createdAt: daysAgoIso(ageDays + 1),
      });
    }
    if (stage === 'HANDED_OVER') {
      milestones.push({
        id: `ms-${cycleId}-hnd`,
        cycleId,
        type: 'HANDED_OVER',
        date: daysAgoIso(ageDays).slice(0, 10),
        number: `BAST-${eq.code}-2026`,
        recipient: 'Hendra Gunawan (Unit SHE PT Semen Padang)',
        picId: insp!.id,
        picName: insp!.name,
        approvedByPmName: 'Budi Santoso, S.T.',
        notes: 'Diserahkan ke Unit SHE PT Semen Padang dan disetujui PM.',
        createdAt: daysAgoIso(ageDays),
      });
    }
  };

  active347.forEach((eq, idx) => {
    const spec = seedSpecByEqId.get(eq.id);
    add2026Cycle(eq, spec?.stage2026 || 'NOT_SCHEDULED', idx);
  });

  // Seed 3 Inbox Dokumen files (unmapped codes -> waiting in _inbox > 3 days triggers DX-D03!)
  const pp1Eq = active347.find((e) => e.code === 'PP-014') || active347[301];
  const pp2Eq = active347.find((e) => e.code === 'PP-052') || active347[302];
  const ohc1Eq = active347.find((e) => e.equipmentTypeCode === 'OHC') || active347[216];
  const inboxFiles = [
    {
      id: 'doc-inbox-1',
      fileName: 'Laporan_Conveyor_Area_Indarung_Draft.pdf',
      category: 'LAP-DRAFT' as DocumentCategory,
      daysOld: 5,
      suggestions: [
        { cycleId: `cyc-2026-${active347[0].id}`, equipmentCode: active347[0].code, equipmentName: active347[0].name, score: 0.78 },
        { cycleId: `cyc-2026-${active347[1].id}`, equipmentCode: active347[1].code, equipmentName: active347[1].name, score: 0.74 },
      ],
    },
    {
      id: 'doc-inbox-2',
      fileName: 'IMG_20261118_grounding_petir.jpg',
      category: 'FOTO' as DocumentCategory,
      daysOld: 4,
      suggestions: [
        { cycleId: `cyc-2026-${pp1Eq.id}`, equipmentCode: pp1Eq.code, equipmentName: pp1Eq.name, score: 0.85 },
        { cycleId: `cyc-2026-${pp2Eq.id}`, equipmentCode: pp2Eq.code, equipmentName: pp2Eq.name, score: 0.82 },
      ],
    },
    {
      id: 'doc-inbox-3',
      fileName: 'Data_Ukur_Crane_Baru.xlsx',
      category: 'DATA-UKUR' as DocumentCategory,
      daysOld: 2,
      suggestions: [
        { cycleId: `cyc-2026-${ohc1Eq.id}`, equipmentCode: ohc1Eq.code, equipmentName: ohc1Eq.name, score: 0.72 },
      ],
    },
  ];
  inboxFiles.forEach((ib) => {
    const blob = createPlaceholderBlob(ib.fileName, `Inbox File: ${ib.fileName}`, 'application/octet-stream');
    documents.unshift({
      id: ib.id,
      cycleId: null,
      equipmentCode: null,
      equipmentName: null,
      equipmentTypeCode: null,
      equipmentTypeName: null,
      area: null,
      bidang: null,
      contractYear: 2026,
      category: ib.category,
      photoCategory: ib.category === 'FOTO' ? 'HASIL-UKUR' : undefined,
      title: `Inbox: ${ib.fileName}`,
      namaBaku: null,
      namaAsli: ib.fileName,
      logicalPath: `/KONTRAK-RU-2024-2026/_inbox/${ib.fileName}`,
      currentVersion: 1,
      status: 'DRAFT',
      uploadedById: 'usr-insp-ogie',
      uploadedByName: 'Ogie',
      uploadedAt: daysAgoIso(ib.daysOld),
      reviewerName: null,
      reviewedAt: null,
      cycleHandedOver: false,
      candidateSuggestions: ib.suggestions,
      versions: [
        {
          id: `ver-${ib.id}-1`,
          documentId: ib.id,
          versionNumber: 1,
          fileName: ib.fileName,
          namaBaku: null,
          mimeType: 'application/octet-stream',
          sizeBytes: blob.size,
          fileHash: blob.hash,
          uploadedById: 'usr-insp-ogie',
          uploadedByName: 'Ogie',
          uploadedAt: daysAgoIso(ib.daysOld),
          status: 'DRAFT',
          isCurrent: true,
        },
      ],
      reviews: [],
    });
  });

  // Seed Template Document managed by ADMIN
  const tplBlob = createPlaceholderBlob('TEMPLATE_2026_PP_v01.docx', 'Template Laporan Penyalur Petir PT Semen Padang');
  documents.push({
    id: 'doc-tpl-pp',
    cycleId: `cyc-2026-${pp1Eq.id}`,
    equipmentCode: pp1Eq.code,
    equipmentName: pp1Eq.name,
    equipmentTypeCode: 'PP',
    equipmentTypeName: 'Penyalur Petir',
    area: pp1Eq.area,
    bidang: 'Listrik',
    contractYear: 2026,
    category: 'TEMPLATE',
    title: 'Template Baku Laporan Penyalur Petir v1',
    namaBaku: 'PP_2026_TEMPLATE_v01.docx',
    namaAsli: 'Template_Penyalur_Petir_2026.docx',
    logicalPath: '/KONTRAK-RU-2024-2026/_template/PP_2026_TEMPLATE_v01.docx',
    currentVersion: 1,
    status: 'FINAL',
    uploadedById: 'usr-admin',
    uploadedByName: 'Rendra Wijaya',
    uploadedAt: '2026-01-10T09:00:00+07:00',
    reviewerName: 'Siti Rahmawati',
    reviewedAt: '2026-01-11T09:00:00+07:00',
    finalizedByName: 'Rendra Wijaya',
    finalizedAt: '2026-01-11T10:00:00+07:00',
    finalHash: tplBlob.hash,
    cycleHandedOver: false,
    versions: [
      {
        id: 'ver-tpl-pp-1',
        documentId: 'doc-tpl-pp',
        versionNumber: 1,
        fileName: 'PP_2026_TEMPLATE_v01.docx',
        namaBaku: 'PP_2026_TEMPLATE_v01.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        sizeBytes: tplBlob.size,
        fileHash: tplBlob.hash,
        uploadedById: 'usr-admin',
        uploadedByName: 'Rendra Wijaya',
        uploadedAt: '2026-01-10T09:00:00+07:00',
        status: 'FINAL',
        isCurrent: true,
      },
    ],
    reviews: [],
  });

  // Seed Schedule History with R01..R14 reason codes for ReasonParetoChart!
  const sampleSched = schedules.find((s) => s.contractYear === 2026);
  if (sampleSched) {
    const seedReasons: Array<{ code: ReasonCode; text: string }> = [
      { code: 'R02', text: 'Menunggu jadwal shutdown kiln Indarung IV' },
      { code: 'R01', text: 'Conveyor produksi sedang operasi penuh' },
      { code: 'R02', text: 'Pergeseran jendela shutdown oleh unit produksi' },
      { code: 'R08', text: 'Pendampingan pengawas Disnaker dijadwalkan ulang' },
      { code: 'R04', text: 'Hujan lebat di area luar ruangan' },
      { code: 'R03', text: 'Surat izin kerja aman (SIKA) belum terbit' },
    ];
    seedReasons.forEach((sr, i) => {
      scheduleHistory.push({
        id: `shist-seed-${i}`,
        scheduleId: sampleSched.id,
        oldStart: daysAgoIso(12 - i),
        oldEnd: daysAgoIso(12 - i),
        newStart: sampleSched.plannedStart,
        newEnd: sampleSched.plannedEnd,
        oldInspectorName: sampleSched.inspectorName,
        newInspectorName: sampleSched.inspectorName,
        reasonCode: sr.code,
        reason: sr.text,
        changedByName: sampleSched.inspectorName,
        changedAt: daysAgoIso(10 - i),
      });
    });
  }

  // Seed Findings including recurring_of_id & items flagged TIDAK MEMENUHI SYARAT K3 in PDF
  const finding2025Id = 'fnd-2025-001';
  const ohcFail1 = active347.find((e) => e.code === '301031') || ohc1Eq;
  const ohcFail2 = active347.find((e) => e.code === '97-2156') || ohc1Eq;
  const bcFail = active347.find((e) => e.code === 'P5U02') || active347[86];

  findings.push(
    {
      id: finding2025Id,
      cycleId: `cyc-2025-${ohcFail1.id}`,
      equipmentId: ohcFail1.id,
      equipmentCode: ohcFail1.code,
      equipmentTypeName: ohcFail1.equipmentTypeName,
      area: ohcFail1.area,
      contractYear: 2025,
      category: 'Pengaman / Limit Switch',
      severity: 'HIGH',
      description: 'Limit switch hoist atas Coal Mill Lt.2 mengalami keterlambatan respon saat uji beban.',
      recommendation: 'Ganti modul limit switch dan uji ulang fungsi sebelum operasional penuh.',
      dueDate: '2025-12-10',
      status: 'CARRIED_OVER',
      recurringOfId: null,
      createdByName: 'Ogie',
      createdAt: '2025-11-14T10:30:00+07:00',
    },
    {
      id: 'fnd-2026-001',
      cycleId: `cyc-2026-${ohcFail1.id}`,
      equipmentId: ohcFail1.id,
      equipmentCode: ohcFail1.code,
      equipmentTypeName: ohcFail1.equipmentTypeName,
      area: ohcFail1.area,
      contractYear: 2026,
      category: 'Pengaman / Limit Switch',
      severity: 'CRITICAL',
      description: 'TIDAK MEMENUHI SYARAT K3 — Limit switch & wire rope OverHead Crane Coal Mill Lt.2 tidak lolos inspeksi 23-Nov-26.',
      recommendation: 'Penggantian komponen switch OEM & wire rope sebelum dioperasikan.',
      dueDate: '2026-12-12',
      status: 'OPEN',
      recurringOfId: finding2025Id,
      createdByName: 'Ogie',
      createdAt: '2026-11-23T11:15:00+07:00',
    },
    {
      id: 'fnd-2026-002',
      cycleId: `cyc-2026-${ohcFail2.id}`,
      equipmentId: ohcFail2.id,
      equipmentCode: ohcFail2.code,
      equipmentTypeName: ohcFail2.equipmentTypeName,
      area: ohcFail2.area,
      contractYear: 2026,
      category: 'Struktur',
      severity: 'HIGH',
      description: 'Defleksi girder Grate Cooler Lt.2 melebihi ambang batas saat pengujian 23-Nov-26.',
      recommendation: 'Lakukan pemeriksaan kelurusan girder dan pengencangan baut landasan.',
      dueDate: '2026-12-14',
      status: 'IN_PROGRESS',
      recurringOfId: null,
      createdByName: 'Rio',
      createdAt: '2026-11-23T14:40:00+07:00',
    },
    {
      id: 'fnd-2026-003',
      cycleId: `cyc-2026-${bcFail.id}`,
      equipmentId: bcFail.id,
      equipmentCode: bcFail.code,
      equipmentTypeName: bcFail.equipmentTypeName,
      area: bcFail.area,
      contractYear: 2026,
      category: 'Korosi',
      severity: 'CRITICAL',
      description: 'TIDAK MEMENUHI SYARAT K3 — Pelindung nip point & sambungan belt P5U02 Packer Lama PPI Indarung rusak.',
      recommendation: 'Pasang ulang pelindung nip point & perbaiki sambungan belt sebelum operasional penuh.',
      dueDate: '2026-12-10',
      status: 'OPEN',
      recurringOfId: null,
      createdByName: 'Ogie',
      createdAt: '2026-11-05T14:20:00+07:00',
    }
  );

  // Tasks & Notifications
  const reviewCycles = cycles.filter((c) => c.contractYear === 2026 && c.currentStage === 'REPORT_REVIEW').slice(0, 4);
  reviewCycles.forEach((c, idx) => {
    tasks.push({
      id: `tsk-rev-${idx + 1}`,
      title: `Review QA/QC Laporan ${c.equipmentCode}`,
      description: `Telaah draft laporan dan data ukur untuk ${c.equipmentName}.`,
      assigneeId: 'usr-qaqc',
      assigneeName: 'Siti Rahmawati',
      priority: idx === 0 ? 'HIGH' : 'MEDIUM',
      dueDate: '2026-12-12',
      status: 'OPEN',
      entityType: 'CYCLE',
      entityId: c.id,
      cycleId: c.id,
      equipmentCode: c.equipmentCode,
      createdByName: c.assignedInspectorName || 'Sistem Workflow',
      createdAt: daysAgoIso(2),
      completedAt: null,
    });
  });

  const schedCycles = cycles.filter((c) => c.contractYear === 2026 && c.currentStage === 'SCHEDULED').slice(0, 5);
  schedCycles.forEach((c, idx) => {
    tasks.push({
      id: `tsk-insp-${idx + 1}`,
      title: `Inspeksi Lapangan ${c.equipmentCode}`,
      description: `Laksanakan riksa uji pada area ${c.area} dan lengkapi foto kategori wajib.`,
      assigneeId: c.assignedInspectorId || 'usr-insp-ogie',
      assigneeName: c.assignedInspectorName || 'Ogie',
      priority: idx === 0 ? 'HIGH' : 'MEDIUM',
      dueDate: '2026-12-09',
      status: 'OPEN',
      entityType: 'CYCLE',
      entityId: c.id,
      cycleId: c.id,
      equipmentCode: c.equipmentCode,
      createdByName: c.assignedInspectorName || defaultPicForBidang(c.bidang),
      createdAt: daysAgoIso(1),
      completedAt: null,
    });
  });

  tasks.push({
    id: 'tsk-pm-1',
    title: 'Tindak Lanjut Gap 85 Unit Terinspeksi Belum Final',
    description: '85 unit telah selesai inspeksi namun belum mencapai tahap Laporan Selesai (DX-F02).',
    assigneeId: 'usr-pm',
    assigneeName: 'Budi Santoso, S.T.',
    priority: 'CRITICAL',
    dueDate: '2026-12-15',
    status: 'OPEN',
    entityType: 'ALERT',
    entityId: 'rule-DX-F02',
    cycleId: reviewCycles[0]?.id,
    equipmentCode: reviewCycles[0]?.equipmentCode,
    createdByName: 'Mesin Aturan Diagnostik',
    createdAt: daysAgoIso(1),
    completedAt: null,
  });

  notifications.push(
    {
      id: 'notif-1',
      userId: 'usr-pm',
      category: 'alert',
      title: 'DX-F02: Selisih Tahap Besar (85 Alat)',
      message: '121 unit sudah diinspeksi namun baru 36 laporan selesai (selisih 85 unit).',
      cycleId: reviewCycles[0]?.id,
      readAt: null,
      createdAt: daysAgoIso(1),
    },
    {
      id: 'notif-2',
      userId: 'usr-qaqc',
      category: 'review',
      title: 'Antrean Review QA/QC Baru',
      message: `${reviewCycles[0]?.equipmentCode || 'P3U43'} menunggu approval laporan.`,
      cycleId: reviewCycles[0]?.id,
      readAt: null,
      createdAt: daysAgoIso(1),
    },
    {
      id: 'notif-3',
      userId: 'usr-doc',
      category: 'document',
      title: '3 Berkas Menunggu di Inbox Dokumen',
      message: 'Terdapat berkas tanpa kode alat baku di _inbox lebih dari 3 hari (DX-D03).',
      readAt: null,
      createdAt: daysAgoIso(0),
    }
  );

  auditLogs.push(
    {
      id: 'aud-1',
      actorId: 'usr-pm',
      actorName: 'Budi Santoso, S.T.',
      actorRole: 'PM',
      action: 'APPROVE_SCHEDULE_BASELINE',
      entity: 'contract_year',
      entityId: 'cy-2026',
      summary: 'Menyetujui & mengunci baseline jadwal kontrak tahun 2026 (347 unit).',
      ipAddress: '10.14.22.10',
      createdAt: '2026-02-01T09:00:00+07:00',
    },
    {
      id: 'aud-2',
      actorId: 'usr-qaqc',
      actorName: 'Siti Rahmawati',
      actorRole: 'QAQC',
      action: 'APPROVE_DOCUMENT',
      entity: 'document',
      entityId: documents.find((d) => d.status === 'FINAL')?.id || 'doc-1',
      summary: 'Menyetujui dokumen laporan final sebelum dikunci oleh Document Controller.',
      ipAddress: '10.14.22.18',
      createdAt: daysAgoIso(3),
    },
    {
      id: 'aud-3',
      actorId: 'usr-admin',
      actorName: 'Rendra Wijaya',
      actorRole: 'ADMIN',
      action: 'PUBLISH_FORM_DEFINITION',
      entity: 'form_definition',
      entityId: 'fdef-pp-v1',
      summary: 'Menerbitkan definisi form dinamis Instalasi Penyalur Petir v1 (PER.02/MEN/1989).',
      ipAddress: '10.14.22.5',
      createdAt: '2026-01-10T09:00:00+07:00',
    }
  );

  if (reviewCycles[0]) {
    discussions.push({
      id: 'disc-1',
      cycleId: reviewCycles[0].id,
      authorId: reviewCycles[0].assignedInspectorId || 'usr-insp-ogie',
      authorName: reviewCycles[0].assignedInspectorName || 'Ogie',
      authorRole: 'INSPEKTOR',
      content: '@Siti Rahmawati Data ukur dan foto kategori wajib sudah lengkap pada draft v01, mohon review QA/QC.',
      createdAt: daysAgoIso(1),
    });
  }

  const reportJobs: ReportJobRecord[] = [
    {
      id: 'rep-1',
      type: 'REKAP_PROGRES',
      format: 'CSV_EXCEL',
      year: 2026,
      filtersSummary: 'Tahun 2026 · Semua Area · Semua Jenis Alat',
      status: 'COMPLETED',
      createdByName: 'Budi Santoso, S.T.',
      createdAt: daysAgoIso(2),
      completedAt: daysAgoIso(2),
      asOfDate: '2026-12-07',
      rowCount: 347,
    },
  ];

  const docNumberSequences: DocNumberSequence[] = [
    { year: 2026, branchCode: 'PDG-X', groupCode: '13', lastSeq: 922 },
  ];

  return {
    users,
    competencies,
    testInstruments,
    contracts,
    contractYears,
    equipmentTypes,
    formDefinitions,
    equipments,
    cycles,
    stageHistory,
    shutdownWindows,
    unavailabilities,
    schedules,
    scheduleHistory,
    inspections,
    findings,
    documents,
    fileBlobs,
    milestones,
    checklists,
    deliverables,
    docNumberSequences,
    diagRules: makeDiagRules(),
    diagAlerts: [],
    tasks,
    notifications,
    auditLogs,
    discussions,
    reportJobs,
    idempotencyKeys: new Set<string>(),
  };
}

export const db: DatabaseState = createInitialDatabase();
