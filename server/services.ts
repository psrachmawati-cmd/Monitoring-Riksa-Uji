import crypto from 'node:crypto';
import {
  type AllowedTransitionOption,
  type AuditLogRecord,
  type BottleneckRow,
  type BrevetAffectedSchedule,
  type BrevetReminderItem,
  type BrevetRemindersPayload,
  type BrevetReminderStatus,
  type BulkIngestResultItem,
  type ChecklistItemRecord,
  type ChecklistStatus,
  type CloseYearChecklistResult,
  type ConditionGrade,
  type ContractHealthScore,
  type ContractYear,
  type DashboardSummaryResponse,
  type DeliverableItemRecord,
  type DiagnosticAlertRecord,
  type DiagnosticIndicator,
  type DiagnosticsResponse,
  type DisnakerAttendance,
  type DocumentCategory,
  type DocumentRecord,
  type DocumentStatus,
  type Equipment,
  type FieldEvaluationItem,
  type FindingRecord,
  type FormDefinition,
  type InspectionCycle,
  type InspectionRecord,
  LINEAR_STAGES,
  type LinearStage,
  type MilestoneRecord,
  type MilestoneType,
  type NotificationCategory,
  type PhotoCategory,
  type PipelineStage,
  REASON_CODES,
  type ReasonCode,
  type ReasonParetoItem,
  type Role,
  STAGE_METADATA,
  type ScheduleRecord,
  type ScheduleValidationItem,
  type ScheduleValidationResult,
  type SheetsDbTabPayload,
  type SheetsExportPayload,
  type SheetsImportResult,
  type User,
  type UserCompetency,
  type YoYEquipmentComparison,
} from '../shared/types.ts';
import { db, hashPassword, normalizeCode, type UserWithAuth, verifyPassword } from './db.ts';

function defaultInspectorNameForBidang(bidang: string): string {
  if (bidang === 'Listrik' || bidang === 'Penyalur Petir') return 'Tomy';
  if (bidang === 'PUBT') return 'Roi';
  return 'Ogie';
}

export const REFERENCE_NOW = new Date('2026-12-07T09:00:00+07:00');
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const VALID_REASON_CODES = new Set<string>(REASON_CODES.map((r) => r.code));

export class DomainError extends Error {
  status: number;
  code: string;
  details?: string[];
  constructor(status: number, code: string, message: string, details?: string[]) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function assertReasonCode(code?: string, note?: string): ReasonCode {
  if (!code || !VALID_REASON_CODES.has(code)) {
    throw new DomainError(422, 'MISSING_REASON_CODE', 'Kode alasan dari kamus (R01–R14) wajib dipilih.');
  }
  if (code === 'R14' && (!note || !note.trim())) {
    throw new DomainError(422, 'MISSING_REASON_NOTE', 'Catatan teks wajib diisi saat memilih kode alasan R14 (Lainnya).');
  }
  return code as ReasonCode;
}

// ==========================================
// SESSION TOKEN & AUTH SECURITY (Bab 2.2)
// ==========================================
const loginAttemptsByIp = new Map<string, { count: number; resetAt: number }>();
const registerAttemptsByIp = new Map<string, { count: number; resetAt: number }>();

export function signToken(payload: Record<string, unknown>, ttlSeconds = 3600 * 8): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = Buffer.from(JSON.stringify({ ...payload, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyToken(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf-8')) as Record<string, unknown>;
    if (typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function sanitizeUser(u: UserWithAuth): User {
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    fullName: u.fullName,
    role: u.role,
    status: u.status,
    clientScopeArea: u.clientScopeArea,
    mustChangePassword: Boolean(u.mustChangePassword),
    twoFactorEnabled: Boolean(u.twoFactorEnabled),
    lockedUntil: u.lockedUntil,
  };
}

export function authenticateUser(identifier: string, password: string, ip = '127.0.0.1'): { token: string; user: User } {
  const now = Date.now();
  const ipEntry = loginAttemptsByIp.get(ip);
  if (ipEntry && ipEntry.resetAt > now && ipEntry.count >= 25) {
    throw new DomainError(429, 'RATE_LIMITED', 'Terlalu banyak percobaan login dari IP ini. Silakan tunggu.');
  }

  const key = identifier.trim().toLowerCase();
  const found = db.users.find((u) => u.username.toLowerCase() === key || u.email.toLowerCase() === key);

  if (!found) {
    loginAttemptsByIp.set(ip, {
      count: (ipEntry && ipEntry.resetAt > now ? ipEntry.count : 0) + 1,
      resetAt: now + 15 * 60 * 1000,
    });
    // Generic error to avoid leaking account existence (Bab 2.2)
    throw new DomainError(401, 'INVALID_CREDENTIALS', 'Email/username atau kata sandi salah.');
  }

  if (found.lockedUntil && new Date(found.lockedUntil).getTime() > now) {
    throw new DomainError(
      423,
      'ACCOUNT_LOCKED',
      'Akun terkunci sementara selama 15 menit karena 5 kali percobaan gagal berturut-turut.'
    );
  }

  if (found.status !== 'ACTIVE') {
    throw new DomainError(403, 'USER_INACTIVE', 'Akun pengguna berstatus nonaktif. Hubungi Administrator.');
  }

  if (!verifyPassword(password, found.passwordHash, found.passwordSalt)) {
    found.failedLoginAttempts = (found.failedLoginAttempts || 0) + 1;
    if (found.failedLoginAttempts >= 5) {
      found.lockedUntil = new Date(now + 15 * 60 * 1000).toISOString();
      recordAudit(
        sanitizeUser(found),
        'ACCOUNT_LOCKED',
        'user',
        found.id,
        `Akun ${found.username} dikunci 15 menit setelah 5 kali salah sandi.`,
        undefined,
        undefined,
        ip
      );
      throw new DomainError(
        423,
        'ACCOUNT_LOCKED',
        'Akun terkunci selama 15 menit setelah 5 kali percobaan login gagal.'
      );
    }
    throw new DomainError(401, 'INVALID_CREDENTIALS', 'Email/username atau kata sandi salah.');
  }

  found.failedLoginAttempts = 0;
  found.lockedUntil = null;
  const token = signToken({ sub: found.id, role: found.role });
  const sanitized = sanitizeUser(found);
  recordAudit(sanitized, 'LOGIN', 'session', found.id, `Login berhasil sebagai ${found.role}.`, undefined, undefined, ip);
  return { token, user: sanitized };
}

export function changeUserPassword(user: User, currentPassword: string, newPassword: string, ip = '127.0.0.1'): User {
  const rec = db.users.find((u) => u.id === user.id);
  if (!rec) throw new DomainError(404, 'USER_NOT_FOUND', 'Akun tidak ditemukan.');
  if (!verifyPassword(currentPassword, rec.passwordHash, rec.passwordSalt)) {
    throw new DomainError(422, 'INVALID_CURRENT_PASSWORD', 'Kata sandi saat ini tidak sesuai.');
  }
  if (!newPassword || newPassword.length < 10) {
    throw new DomainError(422, 'PASSWORD_TOO_SHORT', 'Kata sandi baru minimal 10 karakter.');
  }
  if (newPassword === currentPassword || verifyPassword(newPassword, rec.passwordHash, rec.passwordSalt)) {
    throw new DomainError(422, 'PASSWORD_REUSED', 'Kata sandi baru tidak boleh sama dengan kata sandi sebelumnya.');
  }
  const hashed = hashPassword(newPassword);
  rec.passwordHash = hashed.hash;
  rec.passwordSalt = hashed.salt;
  rec.mustChangePassword = false;
  recordAudit(user, 'CHANGE_PASSWORD', 'user', rec.id, 'Mengganti kata sandi akun.', undefined, undefined, ip);
  return sanitizeUser(rec);
}

export function resolveUserFromToken(tokenOrHeader?: string): User | null {
  if (!tokenOrHeader) return null;
  const rawToken = tokenOrHeader.startsWith('Bearer ') ? tokenOrHeader.slice(7).trim() : tokenOrHeader.trim();
  if (!rawToken) return null;
  const parsed = verifyToken(rawToken);
  if (!parsed || typeof parsed.sub !== 'string') return null;
  const found = db.users.find((u) => u.id === parsed.sub);
  if (!found || found.status !== 'ACTIVE') return null;
  return sanitizeUser(found);
}

// ==========================================
// AUDIT & NOTIFICATIONS (Append-only)
// ==========================================
export function recordAudit(
  actor: User,
  action: string,
  entity: string,
  entityId: string,
  summary: string,
  before?: string,
  after?: string,
  ipAddress = '127.0.0.1'
): void {
  const entry: AuditLogRecord = {
    id: `aud-${crypto.randomUUID()}`,
    actorId: actor.id,
    actorName: actor.fullName,
    actorRole: actor.role,
    action,
    entity,
    entityId,
    summary,
    before,
    after,
    ipAddress,
    createdAt: new Date().toISOString(),
  };
  db.auditLogs.unshift(entry);
}

export function createNotificationIdempotent(
  userId: string,
  category: NotificationCategory,
  title: string,
  message: string,
  cycleId?: string
): void {
  const exists = db.notifications.some(
    (n) => n.userId === userId && n.title === title && n.cycleId === cycleId && n.readAt === null
  );
  if (exists) return;
  db.notifications.unshift({
    id: `notif-${crypto.randomUUID()}`,
    userId,
    category,
    title,
    message,
    cycleId,
    readAt: null,
    createdAt: new Date().toISOString(),
  });
}

// ==========================================
// BUSINESS DAYS, AGING & CYCLE ENRICHMENT
// ==========================================
export function countBusinessDays(fromIso: string, toDate: Date = REFERENCE_NOW): number {
  const start = new Date(fromIso);
  if (Number.isNaN(start.getTime()) || start >= toDate) return 0;
  let count = 0;
  const cur = new Date(start);
  cur.setHours(0, 0, 0, 0);
  const end = new Date(toDate);
  end.setHours(0, 0, 0, 0);
  while (cur < end) {
    cur.setDate(cur.getDate() + 1);
    const day = cur.getDay();
    if (day !== 0 && day !== 6) count++;
  }
  return count;
}

export function getContractYearConfig(year: number): ContractYear {
  return db.contractYears.find((c) => c.year === year) || db.contractYears[db.contractYears.length - 1];
}

export function assertYearMutable(year: number): ContractYear {
  const cy = getContractYearConfig(year);
  if (cy.status === 'CLOSED') {
    throw new DomainError(
      409,
      'YEAR_CLOSED',
      `Tahun kontrak ${year} berstatus CLOSED (dibekukan). Pembukaan kembali memerlukan persetujuan PM dan eksekusi ADMIN.`
    );
  }
  return cy;
}

export function enrichCycle(raw: (typeof db.cycles)[number]): InspectionCycle {
  const cy = getContractYearConfig(raw.contractYear);
  const agingDays = countBusinessDays(raw.stageEnteredAt);
  let agingStatus: InspectionCycle['agingStatus'] = 'NORMAL';
  if (raw.currentStage === 'ON_HOLD' || raw.currentStage === 'CANCELLED_NA' || raw.currentStage === 'HANDED_OVER') {
    agingStatus = 'NORMAL';
  } else {
    const sla = cy.stageSlaDays[raw.currentStage as LinearStage];
    if (sla === null || sla === undefined) {
      agingStatus = 'UNCONFIGURED';
    } else if (agingDays > sla * 2) {
      agingStatus = 'OVERDUE';
    } else if (agingDays > sla) {
      agingStatus = 'WARNING';
    }
  }

  const missingDocsCount = db.checklists.filter(
    (ch) => ch.cycleId === raw.id && ch.required && ch.status === 'PENDING'
  ).length;

  const hasOverdueSchedule = db.schedules.some(
    (s) =>
      s.cycleId === raw.id &&
      (s.status === 'PLANNED' || s.status === 'CONFIRMED') &&
      new Date(s.plannedEnd) < REFERENCE_NOW &&
      raw.stageOrder < 3
  );

  const attentionFlags: string[] = [];
  if (agingStatus === 'OVERDUE') attentionFlags.push('OVERDUE');
  else if (agingStatus === 'WARNING') attentionFlags.push('MELEBIHI_SLA');
  if (raw.currentStage === 'ON_HOLD') attentionFlags.push('ON_HOLD');
  if (hasOverdueSchedule) attentionFlags.push('JADWAL_TERLEWAT');
  if (
    db.documents.some((d) => d.cycleId === raw.id && d.status === 'REVISION_REQUIRED')
  ) {
    attentionFlags.push('REVISI_DOKUMEN');
  }

  const progressPct =
    raw.currentStage === 'ON_HOLD' || raw.currentStage === 'CANCELLED_NA'
      ? 0
      : cy.stageWeights[raw.currentStage as LinearStage] ?? raw.progressPct;

  return {
    ...raw,
    progressPct,
    agingDays,
    agingStatus,
    attentionFlags,
    hasScheduleConflict: hasOverdueSchedule,
    missingDocsCount,
  };
}

// ==========================================
// RBAC & SCOPE FILTERING (Bab 2.4 & 2.5)
// ==========================================
export function canAccessCycle(user: User, cycle: InspectionCycle): boolean {
  if (user.role === 'INSPEKTOR') {
    // Inspektor only accesses cycles assigned to them unless viewing equipment history
    return cycle.assignedInspectorId === user.id || cycle.contractYear < 2026;
  }
  if (user.role === 'KLIEN') {
    if (user.clientScopeArea && user.clientScopeArea !== 'ALL' && cycle.area !== user.clientScopeArea) {
      return false;
    }
    return true;
  }
  return true;
}

export interface CycleFilterParams {
  year?: number;
  bidang?: string[];
  area?: string[];
  equipmentTypeId?: string[];
  stage?: PipelineStage[];
  inspectorId?: string;
  aging?: string;
  search?: string;
  onlyAttention?: boolean;
  ids?: string[];
}

export function filterCyclesForUser(user: User, params: CycleFilterParams): InspectionCycle[] {
  const targetYear = params.year || 2026;
  return db.cycles
    .filter((c) => c.contractYear === targetYear)
    .map(enrichCycle)
    .filter((c) => {
      if (!canAccessCycle(user, c)) return false;
      if (params.ids && params.ids.length > 0 && !params.ids.includes(c.id)) return false;
      if (params.bidang && params.bidang.length > 0 && !params.bidang.includes(c.bidang)) return false;
      if (params.area && params.area.length > 0 && !params.area.includes(c.area)) return false;
      if (params.equipmentTypeId && params.equipmentTypeId.length > 0 && !params.equipmentTypeId.includes(c.equipmentTypeId)) {
        return false;
      }
      if (params.stage && params.stage.length > 0 && !params.stage.includes(c.currentStage)) return false;
      if (params.inspectorId && c.assignedInspectorId !== params.inspectorId) return false;
      if (params.aging && c.agingStatus !== params.aging) return false;
      if (params.onlyAttention && c.attentionFlags.length === 0) return false;
      if (params.search && params.search.trim()) {
        const q = params.search.trim().toLowerCase();
        const hay = `${c.equipmentCode} ${c.normalizedCode} ${c.equipmentName} ${c.equipmentTypeName} ${c.area} ${c.ownerName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
}

export function filterDocumentsForUser(
  user: User,
  params: { year?: number; category?: DocumentCategory; status?: string; search?: string; inboxOnly?: boolean }
): DocumentRecord[] {
  return db.documents.filter((d) => {
    if (params.inboxOnly) {
      if (d.cycleId !== null) return false;
      if (user.role === 'KLIEN' || user.role === 'INSPEKTOR') return false;
    } else if (d.cycleId === null && user.role !== 'DOC_CONTROLLER' && user.role !== 'PM' && user.role !== 'ADMIN') {
      return false;
    }
    if (params.year && d.contractYear !== params.year) return false;
    if (user.role === 'KLIEN') {
      // KLIEN can ONLY see FINAL documents whose cycle has status HANDED_OVER (Bab 2.4 & Bab 13 #4)
      if (!d.cycleId || d.status !== 'FINAL' || !d.cycleHandedOver) return false;
    }
    if (user.role === 'INSPEKTOR') {
      const cyc = d.cycleId ? db.cycles.find((c) => c.id === d.cycleId) : null;
      if (!cyc || cyc.assignedInspectorId !== user.id) return false;
    }
    if (params.category && d.category !== params.category) return false;
    if (params.status && d.status !== params.status) return false;
    if (params.search && params.search.trim()) {
      const q = params.search.trim().toLowerCase();
      const hay = `${d.equipmentCode || ''} ${d.namaBaku || ''} ${d.namaAsli} ${d.title}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

// ==========================================
// DYNAMIC FORM EVALUATION (Bab 6.2 & Lampiran A)
// ==========================================
export function getActiveFormForEquipmentType(equipmentTypeId: string): FormDefinition {
  const et = db.equipmentTypes.find((t) => t.id === equipmentTypeId);
  const forms = db.formDefinitions
    .filter((f) => f.equipmentTypeId === equipmentTypeId)
    .sort((a, b) => b.version - a.version);
  if (forms.length > 0) return forms[0];
  if (et) {
    return db.formDefinitions[db.formDefinitions.length - 1];
  }
  return db.formDefinitions[0];
}

export function getCyclePhotoCounts(cycleId: string): Record<string, number> {
  const counts: Record<string, number> = {};
  db.documents
    .filter((d) => d.cycleId === cycleId && d.category === 'FOTO' && d.status !== 'SUPERSEDED')
    .forEach((d) => {
      const key = d.photoCategory || 'UMUM';
      counts[key] = (counts[key] || 0) + 1;
    });
  return counts;
}

export function evaluateAndSaveInspection(
  user: User,
  cycleId: string,
  payload: {
    result: Record<string, string | number | null>;
    testEquipmentId?: string;
    notes?: string;
    isDraft?: boolean;
    requestedOverallResult?: 'LAYAK' | 'LAYAK_DENGAN_CATATAN' | 'TIDAK_LAYAK';
    idempotencyKey?: string;
  }
): { inspection: InspectionRecord; qualityWarnings: string[]; cycle: InspectionCycle } {
  if (user.role !== 'INSPEKTOR' && user.role !== 'PM' && user.role !== 'QAQC') {
    throw new DomainError(403, 'FORBIDDEN', 'Hanya INSPEKTOR, QAQC, atau PM yang dapat mengisi form inspeksi.');
  }
  const cycleRaw = db.cycles.find((c) => c.id === cycleId);
  if (!cycleRaw) throw new DomainError(404, 'CYCLE_NOT_FOUND', 'Inspection Cycle tidak ditemukan.');
  assertYearMutable(cycleRaw.contractYear);

  if (user.role === 'INSPEKTOR' && cycleRaw.assignedInspectorId !== user.id) {
    throw new DomainError(403, 'FORBIDDEN', 'Anda hanya dapat mengisi inspeksi untuk cycle yang ditugaskan kepada Anda.');
  }

  if (payload.idempotencyKey) {
    if (db.idempotencyKeys.has(`insp:${payload.idempotencyKey}`)) {
      const existing = db.inspections.find((i) => i.cycleId === cycleId);
      if (existing) {
        return { inspection: existing, qualityWarnings: [], cycle: enrichCycle(cycleRaw) };
      }
    }
    db.idempotencyKeys.add(`insp:${payload.idempotencyKey}`);
  }

  const formDef = getActiveFormForEquipmentType(cycleRaw.equipmentTypeId);
  const result = payload.result || {};
  const evaluations: FieldEvaluationItem[] = [];
  const missingFields: string[] = [];
  let hasFail = false;

  for (const sec of formDef.sections) {
    for (const f of sec.fields) {
      const rawVal = f.type === 'equipment_ref' ? payload.testEquipmentId || result[f.key] : result[f.key];
      const strVal = rawVal === null || rawVal === undefined ? '' : String(rawVal).trim();
      const isNA = strVal.toUpperCase() === 'N/A';

      if (f.required && !strVal) {
        missingFields.push(f.label);
      }

      if (f.type === 'baikburuk' && strVal && !isNA) {
        const status = strVal.toUpperCase() === 'BURUK' ? 'BURUK' : 'BAIK';
        if (status === 'BURUK') hasFail = true;
        evaluations.push({ fieldKey: f.key, label: f.label, value: strVal, status });
      } else if (f.rule && strVal && !isNA) {
        const num = Number(strVal);
        let pass = !Number.isNaN(num);
        if (pass && f.rule.max !== undefined && num > f.rule.max) pass = false;
        if (pass && f.rule.min !== undefined && num < f.rule.min) pass = false;
        if (!pass) hasFail = true;
        evaluations.push({
          fieldKey: f.key,
          label: f.label,
          value: Number.isNaN(num) ? strVal : num,
          unit: f.unit,
          status: pass ? 'BAIK' : 'BURUK',
          ruleBasis: f.rule.basis,
        });
      } else {
        evaluations.push({
          fieldKey: f.key,
          label: f.label,
          value: strVal || null,
          unit: f.unit,
          status: 'INFO',
        });
      }
    }
  }

  const testEqId = payload.testEquipmentId || (result.alat_uji_id ? String(result.alat_uji_id) : '');
  const testInst = db.testInstruments.find((t) => t.id === testEqId || t.code === testEqId);
  const qualityWarnings: string[] = [];

  if (testInst && testInst.calibrationValidUntil < REFERENCE_NOW.toISOString().slice(0, 10)) {
    qualityWarnings.push(`Kalibrasi alat uji ${testInst.code} kedaluwarsa sejak ${testInst.calibrationValidUntil} (DX-Q04).`);
  }

  // Check required photo categories on SUBMIT (not draft)
  const photoCounts = getCyclePhotoCounts(cycleId);
  const missingPhotos: string[] = [];
  for (const reqPhoto of formDef.requiredPhotoCategories) {
    if ((photoCounts[reqPhoto.key] || 0) < reqPhoto.min) {
      missingPhotos.push(`${reqPhoto.key} (min ${reqPhoto.min}, tersedia ${photoCounts[reqPhoto.key] || 0})`);
    }
  }

  if (!payload.isDraft) {
    if (missingFields.length > 0) {
      throw new DomainError(422, 'MISSING_INSPECTION_FIELDS', 'Field wajib form inspeksi belum lengkap.', missingFields);
    }
    if (!testInst) {
      throw new DomainError(422, 'MISSING_TEST_EQUIPMENT', 'Alat uji terkalibrasi wajib dipilih dari master.');
    }
    if (missingPhotos.length > 0) {
      throw new DomainError(
        422,
        'MISSING_REQUIRED_PHOTOS',
        'Foto inspeksi untuk kategori wajib belum terpenuhi.',
        missingPhotos
      );
    }
  }

  // Automatic evaluation overrides manual attempt to mark failing item as LAYAK (Bab 6.2 & Bab 13 #12!)
  const notesText = (payload.notes || '').trim();
  const computedOverall: InspectionRecord['overallResult'] = hasFail
    ? 'TIDAK_LAYAK'
    : notesText
    ? 'LAYAK_DENGAN_CATATAN'
    : 'LAYAK';

  if (payload.requestedOverallResult === 'LAYAK' && hasFail) {
    qualityWarnings.push(
      'Sistem otomatis menetapkan hasil TIDAK_LAYAK karena ada item BURUK atau nilai ukur melanggar ketentuan (DX-Q01).'
    );
  }

  const computedGrade: ConditionGrade = hasFail ? 'C' : notesText ? 'B' : 'A';
  const validUntilDate = new Date(REFERENCE_NOW);
  validUntilDate.setMonth(validUntilDate.getMonth() + formDef.validityIntervalMonths);

  const existing = db.inspections.find((i) => i.cycleId === cycleId);
  const inspRecord: InspectionRecord = existing || {
    id: `insp-${crypto.randomUUID()}`,
    cycleId,
    formDefinitionId: formDef.id,
    formVersion: formDef.version,
    inspectionDate: REFERENCE_NOW.toISOString(),
    inspectorId: user.id,
    inspectorName: user.fullName,
    testEquipmentId: testInst?.id || null,
    testEquipmentLabel: testInst ? `${testInst.code} — ${testInst.name}` : 'Belum dipilih',
    result,
    fieldEvaluations: evaluations,
    overallResult: computedOverall,
    grade: computedGrade,
    notes: notesText,
    isDraft: Boolean(payload.isDraft),
    submittedAt: payload.isDraft ? null : REFERENCE_NOW.toISOString(),
    validUntilDate: validUntilDate.toISOString().slice(0, 10),
    idempotencyKey: payload.idempotencyKey,
  };

  if (existing) {
    existing.formDefinitionId = formDef.id;
    existing.formVersion = formDef.version;
    existing.inspectionDate = REFERENCE_NOW.toISOString();
    existing.testEquipmentId = testInst?.id || null;
    existing.testEquipmentLabel = testInst ? `${testInst.code} — ${testInst.name}` : 'Belum dipilih';
    existing.result = result;
    existing.fieldEvaluations = evaluations;
    existing.overallResult = computedOverall;
    existing.grade = computedGrade;
    existing.notes = notesText;
    existing.isDraft = Boolean(payload.isDraft);
    existing.submittedAt = payload.isDraft ? existing.submittedAt : REFERENCE_NOW.toISOString();
    existing.validUntilDate = validUntilDate.toISOString().slice(0, 10);
  } else {
    db.inspections.push(inspRecord);
  }

  cycleRaw.grade = computedGrade;
  const eq = db.equipments.find((e) => e.id === cycleRaw.equipmentId);
  if (eq && cycleRaw.contractYear === 2026) eq.grade2026 = computedGrade;

  // Move stage SCHEDULED -> INSPECTED automatically on Submit if currently SCHEDULED
  if (!payload.isDraft && cycleRaw.currentStage === 'SCHEDULED') {
    const cy = getContractYearConfig(cycleRaw.contractYear);
    cycleRaw.currentStage = 'INSPECTED';
    cycleRaw.stageOrder = STAGE_METADATA.INSPECTED.order;
    cycleRaw.stageEnteredAt = REFERENCE_NOW.toISOString();
    cycleRaw.progressPct = cy.stageWeights.INSPECTED;
    cycleRaw.ownerName = cycleRaw.assignedInspectorName || user.fullName;
    db.stageHistory.push({
      id: `sh-${crypto.randomUUID()}`,
      cycleId,
      fromStage: 'SCHEDULED',
      toStage: 'INSPECTED',
      changedById: user.id,
      changedByName: user.fullName,
      changedAt: REFERENCE_NOW.toISOString(),
      remark: `Submit inspeksi (${computedOverall})`,
    });
    const ch1 = db.checklists.find((c) => c.cycleId === cycleId && c.code === 'CHK-INSP');
    if (ch1) {
      ch1.status = 'DONE';
      ch1.doneByName = user.fullName;
      ch1.doneAt = REFERENCE_NOW.toISOString();
    }
    db.schedules
      .filter((s) => s.cycleId === cycleId && (s.status === 'PLANNED' || s.status === 'CONFIRMED'))
      .forEach((s) => {
        s.status = 'COMPLETED';
      });
  }

  recordAudit(
    user,
    payload.isDraft ? 'SAVE_INSPECTION_DRAFT' : 'SUBMIT_INSPECTION',
    'inspection',
    inspRecord.id,
    `${payload.isDraft ? 'Simpan draf' : 'Submit'} inspeksi ${cycleRaw.equipmentCode}: ${computedOverall} (Grade ${computedGrade}).`
  );
  evaluateDiagnosticRules(cycleRaw.contractYear);

  return { inspection: inspRecord, qualityWarnings, cycle: enrichCycle(cycleRaw) };
}

// ==========================================
// DOCUMENT INGEST, NAMING, REVIEW, FINALIZE, CORRECT (Bab 3.1, 3.2, 6.5)
// ==========================================
export function buildNamaBaku(
  equipmentCode: string,
  year: number,
  category: DocumentCategory,
  versionNumber: number,
  ext: string,
  photoCategory?: PhotoCategory,
  photoSeq = 1
): string {
  const cleanExt = ext.replace(/^\./, '').toLowerCase() || 'pdf';
  if (category === 'FOTO') {
    const cat = (photoCategory || 'UMUM').toUpperCase();
    return `${equipmentCode}_${year}_FOTO-${cat}-${String(photoSeq).padStart(2, '0')}.${cleanExt === 'png' ? 'png' : 'jpg'}`;
  }
  return `${equipmentCode}_${year}_${category}_v${String(versionNumber).padStart(2, '0')}.${cleanExt}`;
}

export function buildLogicalPath(
  contractNumber: string,
  year: number,
  eqTypeCode: string,
  eqCode: string,
  category: DocumentCategory,
  namaBaku: string
): string {
  if (category === 'TEMPLATE') return `/${contractNumber}/_template/${namaBaku}`;
  const sub =
    category === 'FOTO'
      ? 'foto'
      : category === 'LAP-DRAFT'
      ? 'draft'
      : category === 'DATA-UKUR'
      ? 'data'
      : 'final';
  return `/${contractNumber}/${year}/${eqTypeCode}/${eqCode}/${sub}/${namaBaku}`;
}

function detectCategoryFromFileName(fileName: string): DocumentCategory | null {
  const lower = fileName.toLowerCase();
  const ext = lower.split('.').pop() || '';
  if (['jpg', 'jpeg', 'png'].includes(ext)) return 'FOTO';
  if (ext === 'xlsx' || ext === 'xls') {
    if (lower.includes('final')) return 'LAP-FINAL-XLS';
    return 'DATA-UKUR';
  }
  if (ext === 'docx' || ext === 'doc') {
    if (lower.includes('final')) return 'LAP-FINAL-WORD';
    return 'LAP-DRAFT';
  }
  if (ext === 'pdf') {
    if (lower.includes('final')) return 'LAP-FINAL-PDF';
    if (lower.includes('draft') || lower.includes('laporan')) return 'LAP-DRAFT';
  }
  return null;
}

function extractCandidatesFromFileName(fileName: string): Array<{ cycleId: string; equipmentCode: string; equipmentName: string; score: number }> {
  const normFile = normalizeCode(fileName);
  const matches: Array<{ cycleId: string; equipmentCode: string; equipmentName: string; score: number }> = [];
  const active2026Cycles = db.cycles.filter((c) => c.contractYear === 2026);
  for (const cyc of active2026Cycles) {
    if (cyc.normalizedCode && normFile.includes(cyc.normalizedCode)) {
      matches.push({
        cycleId: cyc.id,
        equipmentCode: cyc.equipmentCode,
        equipmentName: cyc.equipmentName,
        score: 0.98,
      });
    } else if (normFile.includes(cyc.equipmentTypeCode) && matches.length < 3) {
      matches.push({
        cycleId: cyc.id,
        equipmentCode: cyc.equipmentCode,
        equipmentName: cyc.equipmentName,
        score: 0.6,
      });
    }
  }
  return matches.slice(0, 5);
}

const ALLOWED_EXT_BY_CATEGORY: Record<DocumentCategory, string[]> = {
  FOTO: ['jpg', 'jpeg', 'png'],
  'LAP-DRAFT': ['docx', 'doc', 'xlsx', 'xls', 'pdf'],
  'LAP-FINAL-WORD': ['docx', 'doc'],
  'LAP-FINAL-XLS': ['xlsx', 'xls'],
  'LAP-FINAL-PDF': ['pdf'],
  'DATA-UKUR': ['xlsx', 'xls', 'csv'],
  TEMPLATE: ['docx', 'xlsx', 'pdf'],
};

export function ingestDocument(
  user: User,
  payload: {
    cycleId?: string | null;
    documentId?: string;
    category?: DocumentCategory;
    photoCategory?: PhotoCategory;
    title?: string;
    fileName: string;
    mimeType: string;
    contentBase64: string;
    notes?: string;
    year?: number;
  }
): { status: 'AUTO_MAPPED' | 'INBOX'; document: DocumentRecord } {
  if (user.role === 'KLIEN') {
    throw new DomainError(403, 'FORBIDDEN', 'KLIEN hanya memiliki akses baca.');
  }
  if (!payload.fileName || !payload.contentBase64) {
    throw new DomainError(422, 'INVALID_UPLOAD', 'Berkas unggahan wajib disertakan.');
  }
  const ext = payload.fileName.split('.').pop()?.toLowerCase() || '';
  const allAllowedExt = ['pdf', 'docx', 'doc', 'xlsx', 'xls', 'csv', 'jpg', 'jpeg', 'png'];
  if (!allAllowedExt.includes(ext)) {
    throw new DomainError(422, 'INVALID_FILE_TYPE', `Format .${ext} tidak diizinkan.`);
  }
  const rawBuf = Buffer.from(payload.contentBase64, 'base64');
  if (rawBuf.length > 15 * 1024 * 1024) {
    throw new DomainError(422, 'FILE_TOO_LARGE', 'Ukuran berkas melebihi batas maksimum 15 MB.');
  }
  const fileHash = crypto.createHash('sha256').update(rawBuf).digest('hex');

  // Resolve target cycle: explicit cycleId OR auto-match from filename
  let targetCycle = payload.cycleId ? db.cycles.find((c) => c.id === payload.cycleId) || null : null;
  let candidates: DocumentRecord['candidateSuggestions'] = undefined;
  if (!targetCycle && !payload.documentId) {
    const matched = extractCandidatesFromFileName(payload.fileName);
    const exactMatches = matched.filter((m) => m.score >= 0.95);
    if (exactMatches.length === 1) {
      targetCycle = db.cycles.find((c) => c.id === exactMatches[0].cycleId) || null;
    } else {
      candidates = matched;
    }
  }

  const detectedCat = payload.category || detectCategoryFromFileName(payload.fileName);

  // Duplicate hash check per cycle (Bab 6.5 & Bab 13 #14)
  if (targetCycle) {
    assertYearMutable(targetCycle.contractYear);
    if (user.role === 'INSPEKTOR' && targetCycle.assignedInspectorId !== user.id) {
      throw new DomainError(403, 'FORBIDDEN', 'Inspektor hanya dapat mengunggah dokumen untuk cycle yang ditugaskan.');
    }
    const dup = db.documents.find(
      (d) =>
        d.cycleId === targetCycle!.id &&
        d.versions.some((v) => v.fileHash === fileHash)
    );
    if (dup) {
      throw new DomainError(
        409,
        'DUPLICATE_DOCUMENT_HASH',
        `Berkas duplikat terdeteksi (SHA-256 sama dengan ${dup.namaBaku || dup.namaAsli}). Tidak disimpan ulang.`
      );
    }
  }

  // If ambiguous or category unknown -> store in _inbox
  if (!targetCycle || !detectedCat) {
    const blobKey = `blob-${crypto.randomUUID()}`;
    db.fileBlobs.set(blobKey, {
      objectKey: blobKey,
      fileName: payload.fileName,
      mimeType: payload.mimeType || 'application/octet-stream',
      contentBase64: payload.contentBase64,
    });
    const inboxDoc: DocumentRecord = {
      id: `doc-inbox-${crypto.randomUUID()}`,
      cycleId: null,
      equipmentCode: null,
      equipmentName: null,
      equipmentTypeCode: null,
      equipmentTypeName: null,
      area: null,
      bidang: null,
      contractYear: payload.year || 2026,
      category: detectedCat || 'LAP-DRAFT',
      photoCategory: payload.photoCategory,
      title: payload.title?.trim() || `Inbox: ${payload.fileName}`,
      namaBaku: null,
      namaAsli: payload.fileName,
      logicalPath: `/KONTRAK-RU-2024-2026/_inbox/${payload.fileName}`,
      currentVersion: 1,
      status: 'DRAFT',
      uploadedById: user.id,
      uploadedByName: user.fullName,
      uploadedAt: REFERENCE_NOW.toISOString(),
      reviewerName: null,
      reviewedAt: null,
      cycleHandedOver: false,
      candidateSuggestions: candidates,
      versions: [
        {
          id: `ver-${crypto.randomUUID()}`,
          documentId: '',
          versionNumber: 1,
          fileName: payload.fileName,
          namaBaku: null,
          mimeType: payload.mimeType || 'application/octet-stream',
          sizeBytes: rawBuf.length,
          fileHash,
          uploadedById: user.id,
          uploadedByName: user.fullName,
          uploadedAt: REFERENCE_NOW.toISOString(),
          status: 'DRAFT',
          revisionNote: payload.notes,
          isCurrent: true,
        },
      ],
      reviews: [],
    };
    inboxDoc.versions[0].documentId = inboxDoc.id;
    db.documents.unshift(inboxDoc);
    recordAudit(user, 'INGEST_TO_INBOX', 'document', inboxDoc.id, `Berkas ${payload.fileName} masuk ke _inbox karena kode/jenis belum pasti.`);
    evaluateDiagnosticRules(inboxDoc.contractYear);
    return { status: 'INBOX', document: inboxDoc };
  }

  // Validate extension vs category
  if (!ALLOWED_EXT_BY_CATEGORY[detectedCat].includes(ext)) {
    throw new DomainError(
      422,
      'INVALID_CATEGORY_EXTENSION',
      `Ekstensi .${ext} tidak cocok dengan kategori ${detectedCat}. Diizinkan: ${ALLOWED_EXT_BY_CATEGORY[detectedCat].join(', ')}.`
    );
  }

  const blobKey = `blob-${crypto.randomUUID()}`;
  db.fileBlobs.set(blobKey, {
    objectKey: blobKey,
    fileName: payload.fileName,
    mimeType: payload.mimeType || 'application/pdf',
    contentBase64: payload.contentBase64,
  });

  // Match existing document for versioning (non-FOTO same category or explicit documentId)
  const existingDoc = payload.documentId
    ? db.documents.find((d) => d.id === payload.documentId)
    : detectedCat !== 'FOTO'
    ? db.documents.find((d) => d.cycleId === targetCycle!.id && d.category === detectedCat && d.status !== 'SUPERSEDED')
    : undefined;

  if (existingDoc) {
    if (existingDoc.status === 'FINAL') {
      throw new DomainError(
        409,
        'DOCUMENT_FINAL_LOCKED',
        'Dokumen berstatus FINAL terkunci dan tidak dapat ditimpa. Gunakan prosedur koreksi resmi oleh PM.'
      );
    }
    const nextVer = existingDoc.versions.length + 1;
    const namaBaku = buildNamaBaku(
      targetCycle.equipmentCode,
      targetCycle.contractYear,
      detectedCat,
      nextVer,
      ext,
      payload.photoCategory
    );
    existingDoc.versions.forEach((v) => {
      v.isCurrent = false;
      if (v.status !== 'REVISION_REQUIRED') v.status = 'SUPERSEDED';
    });
    existingDoc.versions.push({
      id: `ver-${crypto.randomUUID()}`,
      documentId: existingDoc.id,
      versionNumber: nextVer,
      fileName: payload.fileName,
      namaBaku,
      mimeType: payload.mimeType || 'application/pdf',
      sizeBytes: rawBuf.length,
      fileHash,
      uploadedById: user.id,
      uploadedByName: user.fullName,
      uploadedAt: REFERENCE_NOW.toISOString(),
      status: 'DRAFT',
      revisionNote: payload.notes,
      isCurrent: true,
    });
    existingDoc.currentVersion = nextVer;
    existingDoc.namaBaku = namaBaku;
    existingDoc.namaAsli = payload.fileName;
    existingDoc.logicalPath = buildLogicalPath(
      db.contracts[0].contractNumber,
      targetCycle.contractYear,
      targetCycle.equipmentTypeCode,
      targetCycle.equipmentCode,
      detectedCat,
      namaBaku
    );
    existingDoc.status = 'DRAFT';
    existingDoc.uploadedById = user.id;
    existingDoc.uploadedByName = user.fullName;
    existingDoc.uploadedAt = REFERENCE_NOW.toISOString();

    recordAudit(
      user,
      'UPLOAD_DOCUMENT_VERSION',
      'document',
      existingDoc.id,
      `Unggah versi v${String(nextVer).padStart(2, '0')} (${namaBaku}) dari file asli ${payload.fileName}.`
    );
    evaluateDiagnosticRules(targetCycle.contractYear);
    return { status: 'AUTO_MAPPED', document: existingDoc };
  }

  const photoSeq =
    detectedCat === 'FOTO'
      ? db.documents.filter(
          (d) =>
            d.cycleId === targetCycle!.id &&
            d.category === 'FOTO' &&
            (d.photoCategory || 'UMUM') === (payload.photoCategory || 'UMUM')
        ).length + 1
      : 1;
  const namaBaku = buildNamaBaku(
    targetCycle.equipmentCode,
    targetCycle.contractYear,
    detectedCat,
    1,
    ext,
    payload.photoCategory,
    photoSeq
  );
  const docId = `doc-${crypto.randomUUID()}`;
  const newDoc: DocumentRecord = {
    id: docId,
    cycleId: targetCycle.id,
    equipmentCode: targetCycle.equipmentCode,
    equipmentName: targetCycle.equipmentName,
    equipmentTypeCode: targetCycle.equipmentTypeCode,
    equipmentTypeName: targetCycle.equipmentTypeName,
    area: targetCycle.area,
    bidang: targetCycle.bidang,
    contractYear: targetCycle.contractYear,
    category: detectedCat,
    photoCategory: detectedCat === 'FOTO' ? payload.photoCategory || 'UMUM' : undefined,
    title: payload.title?.trim() || `${detectedCat} ${targetCycle.equipmentCode}`,
    namaBaku,
    namaAsli: payload.fileName,
    logicalPath: buildLogicalPath(
      db.contracts[0].contractNumber,
      targetCycle.contractYear,
      targetCycle.equipmentTypeCode,
      targetCycle.equipmentCode,
      detectedCat,
      namaBaku
    ),
    currentVersion: 1,
    status: 'DRAFT',
    uploadedById: user.id,
    uploadedByName: user.fullName,
    uploadedAt: REFERENCE_NOW.toISOString(),
    reviewerName: null,
    reviewedAt: null,
    cycleHandedOver: targetCycle.currentStage === 'HANDED_OVER',
    versions: [
      {
        id: `ver-${crypto.randomUUID()}`,
        documentId: docId,
        versionNumber: 1,
        fileName: payload.fileName,
        namaBaku,
        mimeType: payload.mimeType || 'application/pdf',
        sizeBytes: rawBuf.length,
        fileHash,
        uploadedById: user.id,
        uploadedByName: user.fullName,
        uploadedAt: REFERENCE_NOW.toISOString(),
        status: 'DRAFT',
        revisionNote: payload.notes,
        isCurrent: true,
      },
    ],
    reviews: [],
  };
  db.documents.unshift(newDoc);
  recordAudit(
    user,
    'CREATE_DOCUMENT',
    'document',
    docId,
    `Unggah ${namaBaku} (asli: ${payload.fileName}) pada ${targetCycle.equipmentCode}.`
  );
  evaluateDiagnosticRules(targetCycle.contractYear);
  return { status: 'AUTO_MAPPED', document: newDoc };
}

export function bulkIngestDocuments(
  user: User,
  files: Array<{ fileName: string; mimeType: string; contentBase64: string; year?: number }>
): BulkIngestResultItem[] {
  return files.map((f) => {
    try {
      const res = ingestDocument(user, {
        fileName: f.fileName,
        mimeType: f.mimeType,
        contentBase64: f.contentBase64,
        year: f.year || 2026,
      });
      return {
        fileName: f.fileName,
        status: res.status,
        namaBaku: res.document.namaBaku || undefined,
        equipmentCode: res.document.equipmentCode || undefined,
        message:
          res.status === 'AUTO_MAPPED'
            ? `Dipetakan otomatis ke ${res.document.equipmentCode} (${res.document.namaBaku})`
            : 'Kode alat belum pasti; masuk ke Inbox Dokumen.',
        documentId: res.document.id,
      };
    } catch (err) {
      const code = err instanceof DomainError ? err.code : 'ERROR';
      return {
        fileName: f.fileName,
        status: code === 'DUPLICATE_DOCUMENT_HASH' ? 'REJECTED_DUPLICATE' : 'REJECTED_INVALID',
        message: err instanceof Error ? err.message : 'Gagal memproses berkas.',
      };
    }
  });
}

export function mapInboxDocument(
  user: User,
  docId: string,
  cycleId: string,
  category: DocumentCategory,
  photoCategory?: PhotoCategory
): DocumentRecord {
  if (user.role !== 'DOC_CONTROLLER' && user.role !== 'PM' && user.role !== 'ADMIN') {
    throw new DomainError(403, 'FORBIDDEN', 'Hanya Document Controller, PM, atau ADMIN yang dapat memetakan berkas Inbox.');
  }
  const doc = db.documents.find((d) => d.id === docId);
  if (!doc) throw new DomainError(404, 'DOC_NOT_FOUND', 'Berkas Inbox tidak ditemukan.');
  const cyc = db.cycles.find((c) => c.id === cycleId);
  if (!cyc) throw new DomainError(404, 'CYCLE_NOT_FOUND', 'Inspection Cycle tujuan tidak ditemukan.');

  const curVer = doc.versions.find((v) => v.isCurrent);
  const ext = doc.namaAsli.split('.').pop()?.toLowerCase() || 'pdf';
  const nextSeq =
    category === 'FOTO'
      ? db.documents.filter((d) => d.cycleId === cyc.id && d.category === 'FOTO').length + 1
      : 1;
  const namaBaku = buildNamaBaku(cyc.equipmentCode, cyc.contractYear, category, doc.currentVersion, ext, photoCategory, nextSeq);

  doc.cycleId = cyc.id;
  doc.equipmentCode = cyc.equipmentCode;
  doc.equipmentName = cyc.equipmentName;
  doc.equipmentTypeCode = cyc.equipmentTypeCode;
  doc.equipmentTypeName = cyc.equipmentTypeName;
  doc.area = cyc.area;
  doc.bidang = cyc.bidang;
  doc.contractYear = cyc.contractYear;
  doc.category = category;
  doc.photoCategory = category === 'FOTO' ? photoCategory || 'UMUM' : undefined;
  doc.title = `${category} ${cyc.equipmentCode}`;
  doc.namaBaku = namaBaku;
  doc.logicalPath = buildLogicalPath(db.contracts[0].contractNumber, cyc.contractYear, cyc.equipmentTypeCode, cyc.equipmentCode, category, namaBaku);
  doc.candidateSuggestions = undefined;
  if (curVer) curVer.namaBaku = namaBaku;

  recordAudit(user, 'MAP_INBOX_DOCUMENT', 'document', doc.id, `Memetakan berkas Inbox ${doc.namaAsli} ke ${cyc.equipmentCode} sebagai ${namaBaku}.`);
  evaluateDiagnosticRules(cyc.contractYear);
  return doc;
}

export function submitDocumentForReview(user: User, docId: string): DocumentRecord {
  const doc = db.documents.find((d) => d.id === docId);
  if (!doc || !doc.cycleId) throw new DomainError(404, 'DOC_NOT_FOUND', 'Dokumen belum terpetakan atau tidak ditemukan.');
  if (user.role === 'KLIEN') throw new DomainError(403, 'FORBIDDEN', 'KLIEN bersifat read-only.');
  if (doc.status === 'FINAL' || doc.status === 'ARCHIVED') {
    throw new DomainError(409, 'DOCUMENT_LOCKED', 'Dokumen sudah FINAL/ARCHIVED dan terkunci.');
  }
  const curVer = doc.versions.find((v) => v.isCurrent);
  if (!curVer) throw new DomainError(400, 'NO_ACTIVE_VERSION', 'Versi aktif dokumen tidak ada.');

  doc.status = 'IN_REVIEW';
  curVer.status = 'IN_REVIEW';
  createNotificationIdempotent(
    'usr-qaqc',
    'review',
    `Permintaan Review: ${doc.equipmentCode}`,
    `${doc.namaBaku || doc.title} siap direview QA/QC.`,
    doc.cycleId
  );
  recordAudit(user, 'SUBMIT_DOC_REVIEW', 'document', doc.id, `Mengajukan ${doc.namaBaku || doc.title} ke review QA/QC.`);
  return doc;
}

export function reviewDocument(
  user: User,
  docId: string,
  decision: 'APPROVED' | 'REVISION_REQUIRED',
  remark: string
): DocumentRecord {
  if (user.role !== 'QAQC' && user.role !== 'PM') {
    throw new DomainError(403, 'FORBIDDEN', 'Hanya QA/QC atau PM yang dapat melakukan review dokumen.');
  }
  const doc = db.documents.find((d) => d.id === docId);
  if (!doc || !doc.cycleId) throw new DomainError(404, 'DOC_NOT_FOUND', 'Dokumen tidak ditemukan.');
  const cyc = db.cycles.find((c) => c.id === doc.cycleId);
  if (!cyc) throw new DomainError(404, 'CYCLE_NOT_FOUND', 'Cycle tidak ditemukan.');

  const currentVer = doc.versions.find((v) => v.isCurrent);
  if (!currentVer) throw new DomainError(400, 'NO_ACTIVE_VERSION', 'Versi aktif tidak ditemukan.');

  // Pemisahan Tugas (Bab 2.6 & Bab 13 #15)
  if (decision === 'APPROVED') {
    if (currentVer.uploadedById === user.id || doc.uploadedById === user.id) {
      throw new DomainError(
        403,
        'SEPARATION_OF_DUTIES',
        'Pemisahan tugas: pengunggah draft tidak diperbolehkan menyetujui review dokumen yang sama.'
      );
    }
    const insp = db.inspections.find((i) => i.cycleId === cyc.id && !i.isDraft);
    if (insp && insp.inspectorId === user.id) {
      throw new DomainError(
        403,
        'SEPARATION_OF_DUTIES',
        'Pemisahan tugas: penyubmit inspeksi alat tidak diperbolehkan menyetujui laporan alat tersebut.'
      );
    }
  }

  if (decision === 'REVISION_REQUIRED' && !remark.trim()) {
    throw new DomainError(422, 'MISSING_REVISION_REASON', 'Alasan/catatan revisi wajib diisi saat menolak dokumen.');
  }

  doc.status = decision;
  doc.reviewerName = user.fullName;
  doc.reviewedAt = REFERENCE_NOW.toISOString();
  currentVer.status = decision;
  if (decision === 'REVISION_REQUIRED') {
    currentVer.revisionNote = remark.trim();
  }
  doc.reviews.push({
    id: `rev-${crypto.randomUUID()}`,
    documentVersionId: currentVer.id,
    versionNumber: currentVer.versionNumber,
    reviewerId: user.id,
    reviewerName: user.fullName,
    decision,
    remark: remark.trim() || 'Disetujui QA/QC',
    reviewedAt: REFERENCE_NOW.toISOString(),
  });

  // Bab 5.2 & Bab 13 #18: Rejection automatically returns cycle from REPORT_REVIEW to REPORT_DRAFT + creates revision task
  if (decision === 'REVISION_REQUIRED') {
    if (cyc.currentStage === 'REPORT_REVIEW') {
      const cy = getContractYearConfig(cyc.contractYear);
      cyc.currentStage = 'REPORT_DRAFT';
      cyc.stageOrder = STAGE_METADATA.REPORT_DRAFT.order;
      cyc.stageEnteredAt = REFERENCE_NOW.toISOString();
      cyc.progressPct = cy.stageWeights.REPORT_DRAFT;
      cyc.ownerName = cyc.assignedInspectorName || 'Inspektor';
      db.stageHistory.push({
        id: `sh-${crypto.randomUUID()}`,
        cycleId: cyc.id,
        fromStage: 'REPORT_REVIEW',
        toStage: 'REPORT_DRAFT',
        changedById: user.id,
        changedByName: user.fullName,
        changedAt: REFERENCE_NOW.toISOString(),
        remark: `Penolakan review QA/QC: ${remark.trim()}`,
        reasonCode: 'R09',
      });
    }
    const assigneeId = cyc.assignedInspectorId || currentVer.uploadedById;
    const assignee = db.users.find((u) => u.id === assigneeId);
    db.tasks.unshift({
      id: `tsk-rev-${crypto.randomUUID()}`,
      title: `Revisi Laporan ${cyc.equipmentCode}`,
      description: `Catatan QA/QC (${user.fullName}): ${remark.trim()}`,
      assigneeId,
      assigneeName: assignee?.fullName || cyc.assignedInspectorName || 'Inspektor',
      priority: 'HIGH',
      dueDate: new Date(REFERENCE_NOW.getTime() + 2 * 86400000).toISOString().slice(0, 10),
      status: 'OPEN',
      entityType: 'DOCUMENT',
      entityId: doc.id,
      cycleId: cyc.id,
      equipmentCode: cyc.equipmentCode,
      createdByName: user.fullName,
      createdAt: REFERENCE_NOW.toISOString(),
      completedAt: null,
    });
    createNotificationIdempotent(
      assigneeId,
      'review',
      `Revisi Diperlukan: ${cyc.equipmentCode}`,
      `${doc.namaBaku || doc.title} dikembalikan QA/QC: ${remark.trim()}`,
      cyc.id
    );
  }

  recordAudit(
    user,
    decision === 'APPROVED' ? 'APPROVE_DOCUMENT' : 'REJECT_DOCUMENT',
    'document',
    doc.id,
    `${decision} pada ${doc.namaBaku || doc.title} v${currentVer.versionNumber}: ${remark.trim()}`
  );
  evaluateDiagnosticRules(cyc.contractYear);
  return doc;
}

export function finalizeDocument(user: User, docId: string): DocumentRecord {
  if (user.role !== 'DOC_CONTROLLER' && user.role !== 'PM') {
    throw new DomainError(403, 'FORBIDDEN', 'Hanya Document Controller atau PM yang dapat memfinalisasi dokumen.');
  }
  const doc = db.documents.find((d) => d.id === docId);
  if (!doc || !doc.cycleId) throw new DomainError(404, 'DOC_NOT_FOUND', 'Dokumen tidak ditemukan.');
  if (doc.status !== 'APPROVED') {
    throw new DomainError(409, 'NOT_APPROVED', 'Hanya dokumen berstatus APPROVED (disetujui QA/QC) yang dapat difinalisasi.');
  }
  const curVer = doc.versions.find((v) => v.isCurrent);
  if (!curVer) throw new DomainError(400, 'NO_ACTIVE_VERSION', 'Versi aktif tidak ditemukan.');

  doc.status = 'FINAL';
  doc.finalizedByName = user.fullName;
  doc.finalizedAt = REFERENCE_NOW.toISOString();
  doc.finalHash = curVer.fileHash;
  curVer.status = 'FINAL';

  recordAudit(
    user,
    'FINALIZE_DOCUMENT',
    'document',
    doc.id,
    `Mengunci dokumen FINAL ${doc.namaBaku || doc.title} (SHA-256: ${curVer.fileHash.slice(0, 12)}...).`
  );
  evaluateDiagnosticRules(doc.contractYear);
  return doc;
}

export function correctFinalDocument(
  user: User,
  docId: string,
  payload: { fileName: string; mimeType: string; contentBase64: string; reason: string }
): DocumentRecord {
  if (user.role !== 'PM') {
    throw new DomainError(403, 'FORBIDDEN', 'Hanya PM yang berwenang melakukan koreksi resmi dokumen berstatus FINAL.');
  }
  if (!payload.reason || !payload.reason.trim()) {
    throw new DomainError(422, 'MISSING_CORRECTION_REASON', 'Alasan koreksi resmi wajib diisi.');
  }
  const doc = db.documents.find((d) => d.id === docId);
  if (!doc || !doc.cycleId) throw new DomainError(404, 'DOC_NOT_FOUND', 'Dokumen tidak ditemukan.');
  if (doc.status !== 'FINAL') {
    throw new DomainError(409, 'NOT_FINAL', 'Koreksi resmi hanya berlaku pada dokumen berstatus FINAL.');
  }
  const cyc = db.cycles.find((c) => c.id === doc.cycleId)!;
  const rawBuf = Buffer.from(payload.contentBase64, 'base64');
  const fileHash = crypto.createHash('sha256').update(rawBuf).digest('hex');
  const ext = payload.fileName.split('.').pop()?.toLowerCase() || 'pdf';
  const nextVer = doc.versions.length + 1;
  const namaBaku = buildNamaBaku(cyc.equipmentCode, cyc.contractYear, doc.category, nextVer, ext, doc.photoCategory);

  const blobKey = `blob-${crypto.randomUUID()}`;
  db.fileBlobs.set(blobKey, {
    objectKey: blobKey,
    fileName: payload.fileName,
    mimeType: payload.mimeType || 'application/pdf',
    contentBase64: payload.contentBase64,
  });

  doc.versions.forEach((v) => {
    v.isCurrent = false;
    v.status = 'SUPERSEDED';
  });
  doc.versions.push({
    id: `ver-${crypto.randomUUID()}`,
    documentId: doc.id,
    versionNumber: nextVer,
    fileName: payload.fileName,
    namaBaku,
    mimeType: payload.mimeType || 'application/pdf',
    sizeBytes: rawBuf.length,
    fileHash,
    uploadedById: user.id,
    uploadedByName: user.fullName,
    uploadedAt: REFERENCE_NOW.toISOString(),
    status: 'APPROVED',
    revisionNote: `Koreksi resmi PM: ${payload.reason.trim()}`,
    isCurrent: true,
  });
  doc.currentVersion = nextVer;
  doc.namaBaku = namaBaku;
  doc.namaAsli = payload.fileName;
  doc.status = 'APPROVED';
  doc.finalizedByName = null;
  doc.finalizedAt = null;
  doc.finalHash = null;

  recordAudit(
    user,
    'CORRECT_FINAL_DOCUMENT',
    'document',
    doc.id,
    `Koreksi resmi PM pada ${doc.equipmentCode} (${namaBaku}): ${payload.reason.trim()}`
  );
  return doc;
}

export function generateCycleReport(user: User, cycleId: string): DocumentRecord {
  if (user.role !== 'INSPEKTOR' && user.role !== 'QAQC' && user.role !== 'DOC_CONTROLLER' && user.role !== 'PM') {
    throw new DomainError(403, 'FORBIDDEN', 'Peran Anda tidak berwenang men-generate draft laporan.');
  }
  const cyc = db.cycles.find((c) => c.id === cycleId);
  if (!cyc) throw new DomainError(404, 'CYCLE_NOT_FOUND', 'Cycle tidak ditemukan.');
  assertYearMutable(cyc.contractYear);
  const insp = db.inspections.find((i) => i.cycleId === cycleId && !i.isDraft);
  if (!insp) {
    throw new DomainError(422, 'NO_SUBMITTED_INSPECTION', 'Inspeksi wajib disubmit sebelum generate draft laporan.');
  }

  let seqRec = db.docNumberSequences.find((s) => s.year === cyc.contractYear);
  if (!seqRec) {
    seqRec = { year: cyc.contractYear, branchCode: 'PDG-X', groupCode: '13', lastSeq: 900 };
    db.docNumberSequences.push(seqRec);
  }
  const existingDraft = db.documents.find((d) => d.cycleId === cycleId && d.category === 'LAP-DRAFT' && d.reportNumber);
  let reportNumber = existingDraft?.reportNumber;
  if (!reportNumber) {
    seqRec.lastSeq += 1;
    reportNumber = `${String(seqRec.lastSeq).padStart(4, '0')}.${seqRec.groupCode}/${seqRec.branchCode}/${cyc.contractYear}`;
  }

  const contract = db.contracts[0];
  const formDef = getActiveFormForEquipmentType(cyc.equipmentTypeId);
  const photos = db.documents.filter((d) => d.cycleId === cycleId && d.category === 'FOTO');

  const lines = [
    `LAPORAN PEMERIKSAAN DAN PENGUJIAN K3 (${cyc.equipmentTypeName.toUpperCase()})`,
    `Nomor Laporan: ${reportNumber}`,
    `Klien: ${contract.clientName} — ${contract.clientAddress}`,
    `Kontrak: ${contract.contractNumber} (Tahun ${cyc.contractYear})`,
    `Kode Alat: ${cyc.equipmentCode} | Nama: ${cyc.equipmentName} | Area: ${cyc.area}`,
    `Tanggal Inspeksi: ${insp.inspectionDate} | Inspektor: ${insp.inspectorName} | Alat Uji: ${insp.testEquipmentLabel}`,
    `Kesimpulan Otomatis: ${insp.overallResult} (Grade ${insp.grade})`,
    `Lembar Laporan Terkait: ${formDef.reportSheets.join(', ')}`,
    ``,
    `HASIL EVALUASI FIELD (INPUT SEKALI, RENDER KE SEMUA LEMBAR):`,
    ...insp.fieldEvaluations.map(
      (ev) => `- ${ev.label}: ${ev.value ?? '—'} ${ev.unit || ''} [${ev.status}]${ev.ruleBasis ? ` (${ev.ruleBasis})` : ''}`
    ),
    ``,
    `DOKUMENTASI FOTO (${photos.length} berkas):`,
    ...photos.map((p) => `- ${p.namaBaku || p.namaAsli} [${p.photoCategory || 'UMUM'}]`),
  ].join('\n');

  const res = ingestDocument(user, {
    cycleId,
    category: 'LAP-DRAFT',
    title: `Draft Laporan Otomatis ${cyc.equipmentCode} (${reportNumber})`,
    fileName: `Generated_${cyc.equipmentCode}_${cyc.contractYear}.docx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    contentBase64: Buffer.from(lines, 'utf-8').toString('base64'),
    notes: `Generate otomatis dari data inspeksi · Nomor laporan dikunci: ${reportNumber}`,
  });
  res.document.reportNumber = reportNumber;
  recordAudit(user, 'GENERATE_REPORT_DRAFT', 'document', res.document.id, `Generate LAP-DRAFT ${reportNumber} untuk ${cyc.equipmentCode}.`);
  return res.document;
}

export function getCycleCompleteness(cycleId: string) {
  const cyc = db.cycles.find((c) => c.id === cycleId);
  if (!cyc) throw new DomainError(404, 'CYCLE_NOT_FOUND', 'Cycle tidak ditemukan.');
  const formDef = getActiveFormForEquipmentType(cyc.equipmentTypeId);
  const photoCounts = getCyclePhotoCounts(cycleId);
  const docs = db.documents.filter((d) => d.cycleId === cycleId && d.status !== 'SUPERSEDED');

  const hasDraft = docs.some((d) => d.category === 'LAP-DRAFT' || d.category === 'LAP-FINAL-WORD' || d.category === 'LAP-FINAL-XLS');
  const hasFinalEditable = docs.some(
    (d) => (d.category === 'LAP-FINAL-WORD' || d.category === 'LAP-FINAL-XLS') && d.status === 'FINAL'
  );
  const hasFinalPdf = docs.some((d) => d.category === 'LAP-FINAL-PDF' && d.status === 'FINAL');

  return {
    cycleId,
    equipmentCode: cyc.equipmentCode,
    photos: formDef.requiredPhotoCategories.map((p) => ({
      category: p.key,
      required: p.min,
      actual: photoCounts[p.key] || 0,
      complete: (photoCounts[p.key] || 0) >= p.min,
    })),
    hasDraft,
    hasFinalEditable,
    hasFinalPdf,
    finalComplete: hasFinalEditable && hasFinalPdf,
  };
}

// ==========================================
// PIPELINE TRANSITION GATES & MILESTONES (Bab 5.2, 5.4, 6.6)
// ==========================================
function evaluateGate(
  cycle: InspectionCycle,
  targetStage: PipelineStage,
  user: User,
  milestonePayload?: { date?: string; number?: string; recipient?: string; expiryDate?: string; notes?: string }
): { passed: boolean; reasons: string[] } {
  const reasons: string[] = [];

  if (targetStage === 'SCHEDULED') {
    const validSch = db.schedules.find(
      (s) => s.cycleId === cycle.id && (s.status === 'PLANNED' || s.status === 'CONFIRMED')
    );
    if (!validSch) reasons.push('Belum ada jadwal inspeksi yang valid.');
  }

  if (targetStage === 'INSPECTED') {
    const insp = db.inspections.find((i) => i.cycleId === cycle.id && !i.isDraft);
    if (!insp) reasons.push('Form inspeksi wajib diisi, lolos foto kategori wajib, dan disubmit.');
  }

  if (targetStage === 'REPORT_DRAFT') {
    const hasDraft = db.documents.some((d) => d.cycleId === cycle.id && d.category === 'LAP-DRAFT');
    if (!hasDraft && cycle.stageOrder < 4) {
      reasons.push('Minimal harus ada dokumen LAP-DRAFT (hasil generate otomatis atau unggahan).');
    }
  }

  if (targetStage === 'REPORT_REVIEW') {
    const hasDraft = db.documents.some(
      (d) => d.cycleId === cycle.id && (d.category === 'LAP-DRAFT' || d.category === 'LAP-FINAL-WORD' || d.category === 'LAP-FINAL-XLS')
    );
    if (!hasDraft) reasons.push('Draft laporan belum tersedia untuk direview QA/QC.');
    const blockingQualityAlerts = db.diagAlerts.filter(
      (a) => a.cycleId === cycle.id && a.status === 'OPEN' && a.category === 'QUALITY' && a.severity === 'HIGH'
    );
    if (blockingQualityAlerts.length > 0) {
      reasons.push(`Terdapat ${blockingQualityAlerts.length} alert kualitas data berat (DX-Q) yang belum diselesaikan.`);
    }
  }

  if (targetStage === 'REPORT_FINAL') {
    const comp = getCycleCompleteness(cycle.id);
    if (!comp.hasFinalEditable) {
      reasons.push('Belum ada dokumen LAP-FINAL-WORD atau LAP-FINAL-XLS berstatus FINAL.');
    }
    if (!comp.hasFinalPdf) {
      reasons.push('Belum ada dokumen LAP-FINAL-PDF berstatus FINAL.');
    }
  }

  // Stage 7-10: Lightweight milestones WITHOUT file upload (Bab 5.2 & 1.3)
  if (targetStage === 'SUBMITTED_TO_AUTHORITY') {
    const existingMs = db.milestones.find((m) => m.cycleId === cycle.id && m.type === 'SUBMITTED_TO_AUTHORITY');
    if (!existingMs && !milestonePayload?.date) {
      reasons.push('Tanggal pengajuan ke instansi wajib diisi (milestone tanpa berkas scan).');
    }
  }

  if (targetStage === 'SUKET_ISSUED') {
    const existingMs = db.milestones.find((m) => m.cycleId === cycle.id && m.type === 'SUKET_ISSUED');
    if (!existingMs && (!milestonePayload?.date || !milestonePayload?.number?.trim())) {
      reasons.push('Nomor SUKET dan tanggal terbit wajib dicatat sebagai milestone.');
    }
  }

  if (targetStage === 'PRINTED_BOUND') {
    const existingMs = db.milestones.find((m) => m.cycleId === cycle.id && m.type === 'PRINTED_BOUND');
    if (!existingMs && !milestonePayload?.date) {
      reasons.push('Tanggal cetak dan jilid wajib dicatat.');
    }
  }

  if (targetStage === 'HANDED_OVER') {
    const existingMs = db.milestones.find((m) => m.cycleId === cycle.id && m.type === 'HANDED_OVER');
    if (!existingMs && (!milestonePayload?.date || !milestonePayload?.recipient?.trim())) {
      reasons.push('Tanggal serah terima dan nama penerima (Unit SHE) wajib diisi.');
    }
    if (user.role !== 'PM' && user.role !== 'ADMIN') {
      reasons.push('Serah terima tahap akhir (HANDED_OVER) memerlukan persetujuan Project Manager (PM).');
    }
  }

  return { passed: reasons.length === 0, reasons };
}

export function getAllowedTransitions(user: User, cycleId: string): AllowedTransitionOption[] {
  if (user.role === 'KLIEN') return [];
  const raw = db.cycles.find((c) => c.id === cycleId);
  if (!raw) throw new DomainError(404, 'CYCLE_NOT_FOUND', 'Cycle tidak ditemukan.');
  const cyc = enrichCycle(raw);
  const options: AllowedTransitionOption[] = [];

  if (cyc.currentStage === 'ON_HOLD') {
    if (user.role === 'PM') {
      options.push({
        targetStage: 'NOT_SCHEDULED',
        label: 'Aktifkan Kembali (Belum Dijadwalkan)',
        isBackward: false,
        isSpecial: false,
        requiresRemark: true,
        requiresReasonCode: true,
        gatePassed: true,
        gateReasons: [],
      });
    }
    return options;
  }
  if (cyc.currentStage === 'CANCELLED_NA') return [];

  const curIdx = LINEAR_STAGES.indexOf(cyc.currentStage as LinearStage);
  if (curIdx >= 0 && curIdx < LINEAR_STAGES.length - 1) {
    const nextStage = LINEAR_STAGES[curIdx + 1];
    const gate = evaluateGate(cyc, nextStage, user);
    const msType: MilestoneType | undefined = STAGE_METADATA[nextStage].isLightMilestone
      ? (nextStage as MilestoneType)
      : undefined;
    options.push({
      targetStage: nextStage,
      label: `Lanjut ke: ${STAGE_METADATA[nextStage].label}`,
      isBackward: false,
      isSpecial: false,
      requiresRemark: false,
      requiresReasonCode: false,
      requiresMilestoneFields: msType,
      gatePassed: gate.passed,
      gateReasons: gate.reasons,
    });
  }

  // Backward transitions: PM only (and QAQC from REPORT_REVIEW -> REPORT_DRAFT)
  if (curIdx > 0 && (user.role === 'PM' || (user.role === 'QAQC' && cyc.currentStage === 'REPORT_REVIEW'))) {
    const prevStage = LINEAR_STAGES[curIdx - 1];
    options.push({
      targetStage: prevStage,
      label: `Kembalikan ke: ${STAGE_METADATA[prevStage].label}`,
      isBackward: true,
      isSpecial: false,
      requiresRemark: true,
      requiresReasonCode: true,
      gatePassed: true,
      gateReasons: [],
    });
  }

  if (user.role === 'PM') {
    options.push(
      {
        targetStage: 'ON_HOLD',
        label: 'Tahan Sementara (ON HOLD)',
        isBackward: false,
        isSpecial: true,
        requiresRemark: true,
        requiresReasonCode: true,
        gatePassed: true,
        gateReasons: [],
      },
      {
        targetStage: 'CANCELLED_NA',
        label: 'Batalkan / N-A',
        isBackward: false,
        isSpecial: true,
        requiresRemark: true,
        requiresReasonCode: true,
        gatePassed: true,
        gateReasons: [],
      }
    );
  }
  return options;
}

export function transitionCycle(
  user: User,
  cycleId: string,
  targetStage: PipelineStage,
  remark?: string,
  reasonCode?: string,
  milestonePayload?: { date?: string; number?: string; recipient?: string; expiryDate?: string; notes?: string },
  idempotencyKey?: string
): InspectionCycle {
  if (user.role === 'KLIEN') {
    throw new DomainError(403, 'FORBIDDEN', 'Akun KLIEN bersifat read-only.');
  }
  const raw = db.cycles.find((c) => c.id === cycleId);
  if (!raw) throw new DomainError(404, 'CYCLE_NOT_FOUND', 'Cycle tidak ditemukan.');
  assertYearMutable(raw.contractYear);

  if (idempotencyKey && db.idempotencyKeys.has(`tr:${idempotencyKey}`)) {
    return enrichCycle(raw);
  }

  const cyc = enrichCycle(raw);
  const allowed = getAllowedTransitions(user, cycleId);
  const opt = allowed.find((o) => o.targetStage === targetStage);
  if (!opt) {
    throw new DomainError(
      409,
      'INVALID_STAGE_TRANSITION',
      `Transisi dari ${STAGE_METADATA[cyc.currentStage].label} ke ${STAGE_METADATA[targetStage].label} tidak diizinkan atau peran Anda tidak berhak.`
    );
  }

  if (opt.requiresRemark && (!remark || !remark.trim())) {
    throw new DomainError(422, 'REMARK_REQUIRED', 'Alasan/catatan wajib diisi untuk aksi ini.');
  }
  let validReasonCode: ReasonCode | undefined = undefined;
  if (opt.requiresReasonCode) {
    validReasonCode = assertReasonCode(reasonCode, remark);
  }

  const gate = evaluateGate(cyc, targetStage, user, milestonePayload);
  if (!gate.passed) {
    throw new DomainError(409, 'GATE_FAILED', 'Prasyarat gerbang tahap belum terpenuhi.', gate.reasons);
  }

  // Record lightweight milestone if target is Stage 7-10
  if (STAGE_METADATA[targetStage].isLightMilestone && milestonePayload?.date) {
    const ms: MilestoneRecord = {
      id: `ms-${crypto.randomUUID()}`,
      cycleId: raw.id,
      type: targetStage as MilestoneType,
      date: milestonePayload.date,
      number: milestonePayload.number?.trim() || '-',
      recipient: milestonePayload.recipient?.trim(),
      expiryDate: milestonePayload.expiryDate || null,
      picId: user.id,
      picName: user.fullName,
      approvedByPmName: targetStage === 'HANDED_OVER' ? user.fullName : null,
      notes: milestonePayload.notes?.trim() || remark?.trim() || '',
      createdAt: REFERENCE_NOW.toISOString(),
    };
    db.milestones.push(ms);
  }

  const prevStage = raw.currentStage;
  const cy = getContractYearConfig(raw.contractYear);
  raw.currentStage = targetStage;
  raw.stageOrder = STAGE_METADATA[targetStage].order;
  raw.stageEnteredAt = REFERENCE_NOW.toISOString();
  raw.progressPct =
    targetStage === 'ON_HOLD' || targetStage === 'CANCELLED_NA'
      ? 0
      : cy.stageWeights[targetStage as LinearStage] ?? 0;

  if (targetStage === 'ON_HOLD') {
    raw.holdReason = remark?.trim();
    raw.reasonCode = validReasonCode;
  } else if (targetStage === 'CANCELLED_NA') {
    raw.cancelReason = remark?.trim();
    raw.reasonCode = validReasonCode;
  } else {
    raw.holdReason = undefined;
    raw.reasonCode = validReasonCode;
  }

  if (targetStage === 'HANDED_OVER') {
    db.documents.filter((d) => d.cycleId === raw.id).forEach((d) => {
      d.cycleHandedOver = true;
    });
  }

  db.stageHistory.push({
    id: `sh-${crypto.randomUUID()}`,
    cycleId: raw.id,
    fromStage: prevStage,
    toStage: targetStage,
    changedById: user.id,
    changedByName: user.fullName,
    changedAt: REFERENCE_NOW.toISOString(),
    remark: remark?.trim() || `Perpindahan ke ${STAGE_METADATA[targetStage].label}`,
    reasonCode: validReasonCode,
  });

  if (idempotencyKey) db.idempotencyKeys.add(`tr:${idempotencyKey}`);
  recordAudit(
    user,
    'TRANSITION_STAGE',
    'inspection_cycle',
    raw.id,
    `${raw.equipmentCode}: ${STAGE_METADATA[prevStage].label} → ${STAGE_METADATA[targetStage].label}`,
    prevStage,
    targetStage
  );

  // Automatic routing notifications & task generation (Bab 5.4)
  if (targetStage === 'REPORT_REVIEW') {
    createNotificationIdempotent('usr-qaqc', 'review', `Review Baru: ${raw.equipmentCode}`, 'Siap direview QA/QC.', raw.id);
  } else if (targetStage === 'REPORT_FINAL') {
    createNotificationIdempotent('usr-doc', 'stage', `Laporan Final: ${raw.equipmentCode}`, 'Siap diajukan ke instansi.', raw.id);
  } else if (targetStage === 'PRINTED_BOUND') {
    createNotificationIdempotent('usr-pm', 'stage', `Siap Serah Terima: ${raw.equipmentCode}`, 'Menunggu persetujuan serah terima PM.', raw.id);
  }

  evaluateDiagnosticRules(raw.contractYear);
  return enrichCycle(raw);
}

// ==========================================
// SCHEDULING, BASELINE, CAPACITY, ADHERENCE, SUGGEST (Bab 6.3)
// ==========================================
export function validateScheduleInput(
  cycleId: string,
  inspectorId: string,
  plannedStart: string,
  plannedEnd: string,
  disnakerAttendance: DisnakerAttendance,
  ignoreScheduleId?: string,
  isReinspection?: boolean
): ScheduleValidationResult {
  const hardConflicts: ScheduleValidationItem[] = [];
  const softWarnings: ScheduleValidationItem[] = [];

  const cycle = db.cycles.find((c) => c.id === cycleId);
  if (!cycle) {
    hardConflicts.push({ severity: 'HARD', code: 'CYCLE_NOT_FOUND', message: 'Cycle tidak ditemukan.' });
    return { valid: false, canProceedWithRemark: false, hardConflicts, softWarnings };
  }

  const startMs = new Date(plannedStart).getTime();
  const endMs = new Date(plannedEnd).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
    hardConflicts.push({ severity: 'HARD', code: 'INVALID_TIME_RANGE', message: 'Waktu selesai harus lebih besar dari waktu mulai.' });
  }

  const inspector = db.users.find((u) => u.id === inspectorId && u.role === 'INSPEKTOR' && u.status === 'ACTIVE');
  if (!inspector) {
    hardConflicts.push({ severity: 'HARD', code: 'INVALID_INSPECTOR', message: 'Inspektor tidak ditemukan atau berstatus nonaktif.' });
  } else {
    const startDateStr = new Date(plannedStart).toISOString().slice(0, 10);
    const matchingComp = db.competencies.filter((comp) => comp.userId === inspectorId && comp.bidang === cycle.bidang);
    if (matchingComp.length === 0) {
      hardConflicts.push({
        severity: 'HARD',
        code: 'COMPETENCY_MISMATCH',
        message: `${inspector.fullName} tidak memiliki kompetensi SKP bidang ${cycle.bidang}.`,
      });
    } else if (!matchingComp.some((c) => c.validTo >= startDateStr)) {
      hardConflicts.push({
        severity: 'HARD',
        code: 'EXPIRED_SKP',
        message: `SKP K3 bidang ${cycle.bidang} milik ${inspector.fullName} telah kedaluwarsa.`,
      });
    } else {
      const validComps = matchingComp
        .filter((c) => c.validTo >= startDateStr)
        .sort((a, b) => b.validTo.localeCompare(a.validTo));
      const bestComp = validComps[0];
      if (bestComp) {
        const startDayMs = new Date(`${startDateStr}T00:00:00Z`).getTime();
        const validToMs = new Date(`${bestComp.validTo}T00:00:00Z`).getTime();
        const daysFromStartToExpiry = Math.round((validToMs - startDayMs) / 86400000);
        if (daysFromStartToExpiry <= 60) {
          softWarnings.push({
            severity: 'SOFT',
            code: 'BREVET_EXPIRING_SOON',
            message: `Brevet/SKP ${cycle.bidang} milik ${inspector.fullName} (${bestComp.appointmentNumber}) akan kedaluwarsa pada ${bestComp.validTo} (${Math.max(0, daysFromStartToExpiry)} hari dari tanggal jadwal).`,
          });
        }
      }
    }

    // Inspector unavailability check
    const unav = db.unavailabilities.find(
      (u) => u.userId === inspectorId && new Date(u.startAt).getTime() < endMs && new Date(u.endAt).getTime() > startMs
    );
    if (unav) {
      hardConflicts.push({
        severity: 'HARD',
        code: 'INSPECTOR_UNAVAILABLE',
        message: `${inspector.fullName} sedang tidak tersedia (${unav.reason}).`,
      });
    }
  }

  // Schedule conflict
  const overlap = db.schedules.find(
    (s) =>
      s.id !== ignoreScheduleId &&
      s.inspectorId === inspectorId &&
      s.status !== 'CANCELLED' &&
      s.status !== 'RESCHEDULED' &&
      new Date(s.plannedStart).getTime() < endMs &&
      new Date(s.plannedEnd).getTime() > startMs
  );
  if (overlap) {
    hardConflicts.push({
      severity: 'HARD',
      code: 'INSPECTOR_CONFLICT',
      message: `Bentrok jadwal dengan ${overlap.equipmentCode} pada rentang waktu tersebut.`,
    });
  }

  // Already inspected check
  const hasSubmittedInsp = db.inspections.some((i) => i.cycleId === cycleId && !i.isDraft);
  if (hasSubmittedInsp && !isReinspection) {
    hardConflicts.push({
      severity: 'HARD',
      code: 'ALREADY_INSPECTED',
      message: 'Alat sudah memiliki inspeksi tersubmit pada tahun ini (gunakan mode inspeksi ulang dengan alasan).',
    });
  }

  return {
    valid: hardConflicts.length === 0,
    canProceedWithRemark: hardConflicts.length === 0,
    hardConflicts,
    softWarnings,
  };
}

export function createSchedule(
  user: User,
  payload: {
    cycleId: string;
    inspectorId: string;
    plannedStart: string;
    plannedEnd: string;
    disnakerAttendance: DisnakerAttendance;
    notes?: string;
    overrideRemark?: string;
  }
): { schedule: ScheduleRecord; validation: ScheduleValidationResult } {
  if (user.role !== 'KOORDINATOR' && user.role !== 'PM' && user.role !== 'ADMIN') {
    throw new DomainError(403, 'FORBIDDEN', 'Hanya KOORDINATOR, PM, atau ADMIN yang berwenang menjadwalkan inspeksi.');
  }
  const cycle = db.cycles.find((c) => c.id === payload.cycleId);
  if (!cycle) throw new DomainError(404, 'CYCLE_NOT_FOUND', 'Cycle tidak ditemukan.');
  assertYearMutable(cycle.contractYear);

  const validation = validateScheduleInput(
    payload.cycleId,
    payload.inspectorId,
    payload.plannedStart,
    payload.plannedEnd,
    payload.disnakerAttendance
  );
  if (!validation.valid) {
    throw new DomainError(
      422,
      validation.hardConflicts[0].code,
      validation.hardConflicts[0].message,
      validation.hardConflicts.map((c) => c.message)
    );
  }

  const insp = db.users.find((u) => u.id === payload.inspectorId)!;
  const durMin = Math.max(
    30,
    Math.round((new Date(payload.plannedEnd).getTime() - new Date(payload.plannedStart).getTime()) / 60000)
  );
  const matchingSw = db.shutdownWindows.find(
    (sw) =>
      sw.area === cycle.area &&
      new Date(sw.startAt) <= new Date(payload.plannedStart) &&
      new Date(sw.endAt) >= new Date(payload.plannedEnd)
  );
  const cy = getContractYearConfig(cycle.contractYear);

  const sch: ScheduleRecord = {
    id: `sch-${crypto.randomUUID()}`,
    cycleId: cycle.id,
    equipmentCode: cycle.equipmentCode,
    equipmentName: cycle.equipmentName,
    equipmentTypeCode: cycle.equipmentTypeCode,
    equipmentTypeName: cycle.equipmentTypeName,
    bidang: cycle.bidang,
    area: cycle.area,
    contractYear: cycle.contractYear,
    inspectorId: insp.id,
    inspectorName: insp.fullName,
    plannedStart: payload.plannedStart,
    plannedEnd: payload.plannedEnd,
    estDurationMinutes: durMin,
    status: 'CONFIRMED',
    shutdownWindowId: matchingSw?.id || null,
    disnakerAttendance: payload.disnakerAttendance,
    isBaseline: !cy.scheduleBaselineApproved,
    notes: payload.notes || '',
    overrideRemark: payload.overrideRemark,
  };
  db.schedules.unshift(sch);

  cycle.assignedInspectorId = insp.id;
  cycle.assignedInspectorName = insp.fullName;
  if (cycle.currentStage === 'NOT_SCHEDULED') {
    cycle.currentStage = 'SCHEDULED';
    cycle.stageOrder = STAGE_METADATA.SCHEDULED.order;
    cycle.stageEnteredAt = REFERENCE_NOW.toISOString();
    cycle.progressPct = cy.stageWeights.SCHEDULED;
    cycle.ownerName = insp.fullName;
    db.stageHistory.push({
      id: `sh-${crypto.randomUUID()}`,
      cycleId: cycle.id,
      fromStage: 'NOT_SCHEDULED',
      toStage: 'SCHEDULED',
      changedById: user.id,
      changedByName: user.fullName,
      changedAt: REFERENCE_NOW.toISOString(),
      remark: `Dijadwalkan ke ${insp.fullName}`,
    });
  }

  createNotificationIdempotent(insp.id, 'schedule', `Jadwal Baru: ${cycle.equipmentCode}`, `Inspeksi area ${cycle.area}.`, cycle.id);
  recordAudit(user, 'CREATE_SCHEDULE', 'schedule', sch.id, `Menjadwalkan ${cycle.equipmentCode} ke ${insp.fullName}.`);
  evaluateDiagnosticRules(cycle.contractYear);
  return { schedule: sch, validation };
}

export function rescheduleItem(
  user: User,
  scheduleId: string,
  payload: {
    plannedStart: string;
    plannedEnd: string;
    inspectorId?: string;
    reasonCode: string;
    reason: string;
  }
): ScheduleRecord {
  if (user.role !== 'KOORDINATOR' && user.role !== 'PM' && user.role !== 'ADMIN') {
    throw new DomainError(403, 'FORBIDDEN', 'Hanya KOORDINATOR, PM, atau ADMIN yang dapat mengubah jadwal.');
  }
  const sch = db.schedules.find((s) => s.id === scheduleId);
  if (!sch) throw new DomainError(404, 'SCHEDULE_NOT_FOUND', 'Jadwal tidak ditemukan.');
  assertYearMutable(sch.contractYear);

  const validCode = assertReasonCode(payload.reasonCode, payload.reason);
  if (!payload.reason || !payload.reason.trim()) {
    throw new DomainError(422, 'RESCHEDULE_REASON_REQUIRED', 'Alasan perubahan jadwal wajib diisi.');
  }

  const targetInspectorId = payload.inspectorId || sch.inspectorId;
  const validation = validateScheduleInput(
    sch.cycleId,
    targetInspectorId,
    payload.plannedStart,
    payload.plannedEnd,
    sch.disnakerAttendance,
    sch.id
  );
  if (!validation.valid) {
    throw new DomainError(
      422,
      validation.hardConflicts[0].code,
      validation.hardConflicts[0].message,
      validation.hardConflicts.map((c) => c.message)
    );
  }

  const newInsp = db.users.find((u) => u.id === targetInspectorId)!;
  db.scheduleHistory.unshift({
    id: `shist-${crypto.randomUUID()}`,
    scheduleId: sch.id,
    oldStart: sch.plannedStart,
    oldEnd: sch.plannedEnd,
    newStart: payload.plannedStart,
    newEnd: payload.plannedEnd,
    oldInspectorName: sch.inspectorName,
    newInspectorName: newInsp.fullName,
    reasonCode: validCode,
    reason: payload.reason.trim(),
    changedByName: user.fullName,
    changedAt: REFERENCE_NOW.toISOString(),
  });

  // Note: isBaseline stays true if it was originally a baseline schedule, preserving baseline history
  sch.plannedStart = payload.plannedStart;
  sch.plannedEnd = payload.plannedEnd;
  sch.inspectorId = newInsp.id;
  sch.inspectorName = newInsp.fullName;
  sch.status = 'RESCHEDULED';
  sch.reasonCode = validCode;
  sch.overrideRemark = payload.reason.trim();

  const cyc = db.cycles.find((c) => c.id === sch.cycleId);
  if (cyc) {
    cyc.assignedInspectorId = newInsp.id;
    cyc.assignedInspectorName = newInsp.fullName;
  }

  recordAudit(
    user,
    'RESCHEDULE',
    'schedule',
    sch.id,
    `Reschedule ${sch.equipmentCode} [${validCode}]: ${payload.reason.trim()}`
  );
  evaluateDiagnosticRules(sch.contractYear);
  return sch;
}

export function approveScheduleBaseline(user: User, year: number): ContractYear {
  if (user.role !== 'PM') {
    throw new DomainError(403, 'FORBIDDEN', 'Hanya PM yang dapat menyetujui dan mengunci baseline jadwal.');
  }
  const cy = assertYearMutable(year);
  cy.scheduleBaselineApproved = true;
  cy.scheduleBaselineApprovedBy = user.fullName;
  cy.scheduleBaselineApprovedAt = REFERENCE_NOW.toISOString();
  db.schedules.filter((s) => s.contractYear === year).forEach((s) => {
    s.isBaseline = true;
  });
  recordAudit(user, 'APPROVE_SCHEDULE_BASELINE', 'contract_year', cy.id, `Baseline jadwal tahun ${year} disetujui & dikunci oleh PM.`);
  return cy;
}

export function runBatchScheduleSuggestion(user: User, year: number) {
  if (user.role !== 'KOORDINATOR' && user.role !== 'PM' && user.role !== 'ADMIN') {
    throw new DomainError(403, 'FORBIDDEN', 'Hanya KOORDINATOR, PM, atau ADMIN yang dapat menjalankan usulan jadwal.');
  }
  const cy = getContractYearConfig(year);
  const unscheduled = db.cycles
    .filter((c) => c.contractYear === year && c.currentStage === 'NOT_SCHEDULED')
    .map(enrichCycle);

  // Group by (equipmentTypeCode, area) and calculate priority score (Bab 6.3)
  const groups = new Map<string, InspectionCycle[]>();
  unscheduled.forEach((c) => {
    const key = `${c.equipmentTypeCode}|${c.area}`;
    const arr = groups.get(key) || [];
    arr.push(c);
    groups.set(key, arr);
  });

  const inspectors = db.users.filter((u) => u.role === 'INSPEKTOR' && u.status === 'ACTIVE');
  const todayStr = REFERENCE_NOW.toISOString().slice(0, 10);
  const daysLeft = Math.max(1, countBusinessDays(REFERENCE_NOW.toISOString(), new Date(`${cy.targetEndDate}T17:00:00+07:00`)));
  const dailyWorkMinutes = 420; // 7 effective hours/day

  const suggestions: Array<{
    batchId: string;
    equipmentTypeName: string;
    area: string;
    cycleIds: string[];
    equipmentCodes: string[];
    priorityScore: number;
    status: 'PROPOSED' | 'OVERFLOW_TIDAK_TERTAMPUNG';
    inspectorId?: string;
    inspectorName?: string;
    suggestedDate?: string;
    reason?: string;
  }> = [];

  const simulatedLoadMin = new Map<string, number>();
  inspectors.forEach((i) => {
    const existingMin = db.schedules
      .filter((s) => s.contractYear === year && s.inspectorId === i.id && (s.status === 'PLANNED' || s.status === 'CONFIRMED'))
      .reduce((sum, s) => sum + s.estDurationMinutes, 0);
    simulatedLoadMin.set(i.id, existingMin);
  });

  const sortedBatches = Array.from(groups.entries()).sort((a, b) => {
    const scoreA = a[1].length * 2 + (a[1][0].requiresShutdown ? 10 : 0) + (a[1][0].agingDays > 14 ? 15 : 0);
    const scoreB = b[1].length * 2 + (b[1][0].requiresShutdown ? 10 : 0) + (b[1][0].agingDays > 14 ? 15 : 0);
    return scoreB - scoreA;
  });

  sortedBatches.forEach(([key, items], idx) => {
    const [typeCode, area] = key.split('|');
    const sample = items[0];
    const et = db.equipmentTypes.find((t) => t.id === sample.equipmentTypeId);
    const neededMinutes = items.length * (et?.estDurationMinutes || 90);
    const priorityScore = items.length * 2 + (sample.requiresShutdown ? 10 : 0) + (sample.agingDays > 14 ? 15 : 0);

    // Find competent inspector with lowest utilization
    const competent = inspectors
      .filter((insp) =>
        db.competencies.some((comp) => comp.userId === insp.id && comp.bidang === sample.bidang && comp.validTo >= todayStr)
      )
      .sort((a, b) => (simulatedLoadMin.get(a.id) || 0) - (simulatedLoadMin.get(b.id) || 0));

    const chosen = competent[0];
    if (!chosen) {
      suggestions.push({
        batchId: `${year}-${typeCode}-${String(idx + 1).padStart(2, '0')}`,
        equipmentTypeName: sample.equipmentTypeName,
        area,
        cycleIds: items.map((x) => x.id),
        equipmentCodes: items.map((x) => x.equipmentCode),
        priorityScore,
        status: 'OVERFLOW_TIDAK_TERTAMPUNG',
        reason: `Tidak ada inspektor dengan SKP bidang ${sample.bidang} yang aktif.`,
      });
      return;
    }

    const totalCapacityMin = daysLeft * dailyWorkMinutes;
    const currentMin = simulatedLoadMin.get(chosen.id) || 0;
    if (currentMin + neededMinutes > totalCapacityMin) {
      suggestions.push({
        batchId: `${year}-${typeCode}-${String(idx + 1).padStart(2, '0')}`,
        equipmentTypeName: sample.equipmentTypeName,
        area,
        cycleIds: items.map((x) => x.id),
        equipmentCodes: items.map((x) => x.equipmentCode),
        priorityScore,
        status: 'OVERFLOW_TIDAK_TERTAMPUNG',
        reason: `Kapasitas sisa ${chosen.fullName} tidak mencukupi (${Math.round(neededMinutes / 60)} jam dibutuhkan).`,
      });
      return;
    }

    simulatedLoadMin.set(chosen.id, currentMin + neededMinutes);
    const sw = sample.requiresShutdown ? db.shutdownWindows.find((s) => s.area === area) : null;
    const targetDate = sw
      ? sw.startAt.slice(0, 10)
      : new Date(REFERENCE_NOW.getTime() + ((idx % 10) + 1) * 86400000).toISOString().slice(0, 10);

    suggestions.push({
      batchId: `${year}-${typeCode}-${String(idx + 1).padStart(2, '0')}`,
      equipmentTypeName: sample.equipmentTypeName,
      area,
      cycleIds: items.map((x) => x.id),
      equipmentCodes: items.map((x) => x.equipmentCode),
      priorityScore,
      status: 'PROPOSED',
      inspectorId: chosen.id,
      inspectorName: chosen.fullName,
      suggestedDate: targetDate,
    });
  });

  return {
    totalUnscheduled: unscheduled.length,
    proposedBatches: suggestions.filter((s) => s.status === 'PROPOSED').length,
    overflowBatches: suggestions.filter((s) => s.status === 'OVERFLOW_TIDAK_TERTAMPUNG').length,
    suggestions,
  };
}

// ==========================================
// DIAGNOSTIC RULE ENGINE (Bab 6.7 — 32 Rules + Health Score + Bottleneck + Pareto + YoY)
// ==========================================
export function evaluateDiagnosticRules(year = 2026): DiagnosticAlertRecord[] {
  const cy = getContractYearConfig(year);
  const cycles = db.cycles.filter((c) => c.contractYear === year && c.currentStage !== 'CANCELLED_NA').map(enrichCycle);
  const allActiveCount = cycles.length || 1;
  const inspectedCycles = cycles.filter((c) => !STAGE_METADATA[c.currentStage].isSpecial && c.stageOrder >= 3);
  const reportFinalCycles = cycles.filter((c) => !STAGE_METADATA[c.currentStage].isSpecial && c.stageOrder >= 6);
  const stageGap = inspectedCycles.length - reportFinalCycles.length;

  const hits: Array<{ ruleId: string; cycleId: string; evidence: string }> = [];

  for (const c of cycles) {
    // DX-F01: Aging > SLA / > 2x SLA
    if (c.agingStatus === 'OVERDUE' || c.agingStatus === 'WARNING') {
      hits.push({
        ruleId: 'DX-F01',
        cycleId: c.id,
        evidence: `${c.equipmentCode} berada di ${STAGE_METADATA[c.currentStage].label} selama ${c.agingDays} hari kerja (${c.agingStatus}).`,
      });
    }
    // DX-F03: INSPECTED without LAP-DRAFT
    if (c.currentStage === 'INSPECTED' && c.agingDays > 3) {
      const hasDraft = db.documents.some((d) => d.cycleId === c.id && d.category === 'LAP-DRAFT');
      if (!hasDraft) {
        hits.push({
          ruleId: 'DX-F03',
          cycleId: c.id,
          evidence: `${c.equipmentCode} terinspeksi ${c.agingDays} hari kerja lalu belum punya LAP-DRAFT.`,
        });
      }
    }
    // DX-F05: Revisi berulang >= 2
    const rejCount = db.documents
      .filter((d) => d.cycleId === c.id)
      .reduce((s, d) => s + d.reviews.filter((r) => r.decision === 'REVISION_REQUIRED').length, 0);
    if (rejCount >= 2) {
      hits.push({ ruleId: 'DX-F05', cycleId: c.id, evidence: `${c.equipmentCode} ditolak QA/QC ${rejCount} kali.` });
    }
    // DX-D01: Stage >= REPORT_FINAL without Word/Xls + PDF FINAL
    if (!STAGE_METADATA[c.currentStage].isSpecial && c.stageOrder >= 6) {
      const comp = getCycleCompleteness(c.id);
      if (!comp.finalComplete) {
        hits.push({
          ruleId: 'DX-D01',
          cycleId: c.id,
          evidence: `${c.equipmentCode} belum memiliki pasangan dokumen FINAL lengkap (Word/Excel dan PDF).`,
        });
      }
    }
    // DX-Q01: Nilai melanggar batas namun dinilai LAYAK
    const insp = db.inspections.find((i) => i.cycleId === c.id && !i.isDraft);
    if (insp) {
      const hasBuruk = insp.fieldEvaluations.some((f) => f.status === 'BURUK');
      if (hasBuruk && insp.overallResult === 'LAYAK') {
        hits.push({
          ruleId: 'DX-Q01',
          cycleId: c.id,
          evidence: `${c.equipmentCode} memiliki item BURUK/melanggar ketentuan namun berstatus LAYAK.`,
        });
      }
      if (insp.testEquipmentId) {
        const ti = db.testInstruments.find((t) => t.id === insp.testEquipmentId);
        if (ti && ti.calibrationValidUntil < insp.inspectionDate.slice(0, 10)) {
          hits.push({
            ruleId: 'DX-Q04',
            cycleId: c.id,
            evidence: `Alat uji ${ti.code} kalibrasi berakhir ${ti.calibrationValidUntil}.`,
          });
        }
      }
    }
    // DX-Y01 & DX-Y03: YoY grade drop or >80% threshold
    const eq = db.equipments.find((e) => e.id === c.equipmentId);
    if (eq && eq.grade2025 && c.grade) {
      const gradeScore: Record<ConditionGrade, number> = { A: 4, B: 3, C: 2, D: 1 };
      if (gradeScore[c.grade] < gradeScore[eq.grade2025]) {
        hits.push({
          ruleId: 'DX-Y01',
          cycleId: c.id,
          evidence: `${c.equipmentCode} grade turun dari ${eq.grade2025} (2025) ke ${c.grade} (2026).`,
        });
      }
    }
    if (insp && typeof insp.result.tahanan_pembumian_ohm === 'number' && insp.result.tahanan_pembumian_ohm > 4.0) {
      hits.push({
        ruleId: 'DX-Y03',
        cycleId: c.id,
        evidence: `${c.equipmentCode} tahanan pembumian ${insp.result.tahanan_pembumian_ohm} Ohm (>80% batas 5 Ohm).`,
      });
    }
  }

  // DX-F02: Aggregate gap > 20 units or > 15%
  if (stageGap > 20 || (stageGap / allActiveCount) * 100 > 15) {
    const gapFirst = inspectedCycles.find((c) => c.stageOrder < 6) || cycles[0];
    if (gapFirst) {
      hits.push({
        ruleId: 'DX-F02',
        cycleId: gapFirst.id,
        evidence: `${stageGap} unit (${((stageGap / allActiveCount) * 100).toFixed(1)}%) sudah terinspeksi namun belum Laporan Final.`,
      });
    }
  }

  // DX-S02: Overdue schedule
  db.schedules
    .filter(
      (s) =>
        s.contractYear === year &&
        (s.status === 'PLANNED' || s.status === 'CONFIRMED') &&
        new Date(s.plannedEnd) < REFERENCE_NOW
    )
    .forEach((s) => {
      const c = cycles.find((x) => x.id === s.cycleId);
      if (c && c.stageOrder < 3) {
        hits.push({
          ruleId: 'DX-S02',
          cycleId: s.cycleId,
          evidence: `Jadwal ${s.equipmentCode} berakhir ${s.plannedEnd.slice(0, 10)} namun belum berstatus Terinspeksi.`,
        });
      }
    });

  // DX-D03: Inbox > 3 days
  db.documents
    .filter((d) => d.cycleId === null && countBusinessDays(d.uploadedAt) >= 3)
    .forEach((d) => {
      const fallbackCycleId = cycles[0]?.id || 'cyc-2026-eq-001';
      hits.push({
        ruleId: 'DX-D03',
        cycleId: fallbackCycleId,
        evidence: `Berkas Inbox "${d.namaAsli}" belum dipetakan selama ${countBusinessDays(d.uploadedAt)} hari kerja.`,
      });
    });

  // DX-Y02: Recurring findings severity >= HIGH
  db.findings
    .filter((f) => f.contractYear === year && f.recurringOfId && (f.severity === 'HIGH' || f.severity === 'CRITICAL'))
    .forEach((f) => {
      hits.push({
        ruleId: 'DX-Y02',
        cycleId: f.cycleId,
        evidence: `Temuan berulang (${f.severity}) pada ${f.equipmentCode}: ${f.description}`,
      });
    });

  // DX-Y04: 2025 equipment missing 2026 cycle and not replaced
  if (year === 2026) {
    const eqIds2026 = new Set(cycles.map((c) => c.equipmentId));
    db.cycles
      .filter((c) => c.contractYear === 2025 && !eqIds2026.has(c.equipmentId))
      .forEach((c25) => {
        const eq = db.equipments.find((e) => e.id === c25.equipmentId);
        if (eq && !eq.replacedById) {
          hits.push({
            ruleId: 'DX-Y04',
            cycleId: c25.id,
            evidence: `${c25.equipmentCode} tercatat di tahun 2025 namun belum ada di 2026 dan belum dipetakan penggantiannya.`,
          });
        }
      });
  }

  // Idempotent sync into db.diagAlerts (1 open/ack alert per rule+cycle, auto-close cleared hits!)
  const hitKeySet = new Set(hits.map((h) => `${h.ruleId}::${h.cycleId}`));

  // Auto-resolve cleared alerts
  db.diagAlerts.forEach((a) => {
    if (a.status !== 'RESOLVED' && !hitKeySet.has(`${a.ruleId}::${a.cycleId}`)) {
      a.status = 'RESOLVED';
      a.closedAt = REFERENCE_NOW.toISOString();
    }
  });

  // Insert or update active alerts
  for (const hit of hits) {
    const rule = db.diagRules.find((r) => r.ruleId === hit.ruleId);
    if (!rule || !rule.active) continue;
    const cyc = db.cycles.find((c) => c.id === hit.cycleId);
    const existing = db.diagAlerts.find(
      (a) => a.ruleId === hit.ruleId && a.cycleId === hit.cycleId && a.status !== 'RESOLVED'
    );
    if (existing) {
      existing.evidence = hit.evidence;
    } else if (cyc) {
      db.diagAlerts.unshift({
        id: `alt-${crypto.randomUUID()}`,
        ruleId: rule.ruleId,
        ruleName: rule.name,
        category: rule.category,
        cycleId: cyc.id,
        equipmentCode: cyc.equipmentCode,
        equipmentName: cyc.equipmentName,
        equipmentTypeName: cyc.equipmentTypeName,
        area: cyc.area,
        severity: rule.severity,
        status: 'OPEN',
        evidence: hit.evidence,
        suggestedAction: rule.suggestedAction,
        targetRole: rule.targetRole,
        openedAt: REFERENCE_NOW.toISOString(),
        closedAt: null,
      });
    }
  }

  return db.diagAlerts;
}

export function updateDiagnosticAlert(
  user: User,
  alertId: string,
  action: 'ACKNOWLEDGE' | 'ASSIGN' | 'RESOLVE',
  payload: { assigneeId?: string; reasonCode?: string; reasonNote?: string }
): DiagnosticAlertRecord {
  if (user.role === 'KLIEN') {
    throw new DomainError(403, 'FORBIDDEN', 'KLIEN bersifat read-only.');
  }
  const alert = db.diagAlerts.find((a) => a.id === alertId);
  if (!alert) throw new DomainError(404, 'ALERT_NOT_FOUND', 'Alert diagnostik tidak ditemukan.');

  if (action === 'ACKNOWLEDGE') {
    alert.status = 'ACKNOWLEDGED';
  } else if (action === 'ASSIGN') {
    const assignee = db.users.find((u) => u.id === payload.assigneeId);
    if (!assignee) throw new DomainError(404, 'USER_NOT_FOUND', 'Penerima tugas tidak ditemukan.');
    alert.status = 'ACKNOWLEDGED';
    alert.assigneeId = assignee.id;
    alert.assigneeName = assignee.fullName;
  } else if (action === 'RESOLVE') {
    if (alert.ruleId === 'DX-F01' || alert.ruleId === 'DX-S02' || alert.severity === 'HIGH') {
      alert.reasonCode = assertReasonCode(payload.reasonCode, payload.reasonNote);
      alert.reasonNote = payload.reasonNote?.trim();
    }
    alert.status = 'RESOLVED';
    alert.closedAt = REFERENCE_NOW.toISOString();
  }
  recordAudit(user, `ALERT_${action}`, 'diag_alert', alert.id, `${action} pada ${alert.ruleId} (${alert.equipmentCode}).`);
  return alert;
}

function computeContractHealth(cycles: InspectionCycle[], cy: ContractYear, adherencePct: number): ContractHealthScore {
  const total = cycles.length || 1;
  const avgActualPct = cycles.reduce((s, c) => s + c.progressPct, 0) / total;
  const latestPlanned = cy.hasBaselinePlan && cy.baselinePoints.length > 0
    ? cy.baselinePoints[cy.baselinePoints.length - 1].plannedPct
    : 50;
  const progressRatioScore = Math.min(100, Math.round((avgActualPct / Math.max(1, latestPlanned)) * 100));

  const normalAgingPct = Math.round((cycles.filter((c) => c.agingStatus === 'NORMAL').length / total) * 100);
  const docsCompletePct = Math.round((cycles.filter((c) => c.missingDocsCount === 0).length / total) * 100);

  const highQualityAlerts = new Set(
    db.diagAlerts
      .filter((a) => a.status !== 'RESOLVED' && a.category === 'QUALITY' && a.severity === 'HIGH')
      .map((a) => a.cycleId)
  ).size;
  const qualityScore = Math.max(0, Math.round(100 - (highQualityAlerts / total) * 100));

  const w = cy.healthWeights || { progress: 40, aging: 20, docs: 15, quality: 15, adherence: 10 };
  const components = [
    { key: 'progress', label: 'Progres vs Rencana', weight: w.progress, score: progressRatioScore, weighted: (progressRatioScore * w.progress) / 100 },
    { key: 'aging', label: 'Aging Normal (SLA)', weight: w.aging, score: normalAgingPct, weighted: (normalAgingPct * w.aging) / 100 },
    { key: 'docs', label: 'Kelengkapan Dokumen', weight: w.docs, score: docsCompletePct, weighted: (docsCompletePct * w.docs) / 100 },
    { key: 'quality', label: 'Kualitas Data (DX-Q)', weight: w.quality, score: qualityScore, weighted: (qualityScore * w.quality) / 100 },
    { key: 'adherence', label: 'Kepatuhan Jadwal', weight: w.adherence, score: Math.round(adherencePct), weighted: (adherencePct * w.adherence) / 100 },
  ];
  const totalScore = Math.round(components.reduce((s, x) => s + x.weighted, 0));
  return {
    total: totalScore,
    status: totalScore >= 80 ? 'GREEN' : totalScore >= 60 ? 'YELLOW' : 'RED',
    components,
  };
}

export function computeScheduleAdherence(year: number) {
  const scheds = db.schedules.filter((s) => s.contractYear === year);
  const dueOrCompleted = scheds.filter(
    (s) => s.status === 'COMPLETED' || new Date(s.plannedEnd) < REFERENCE_NOW
  );
  const onTime = dueOrCompleted.filter((s) => {
    const cyc = db.cycles.find((c) => c.id === s.cycleId);
    return cyc && cyc.stageOrder >= 3 && s.status !== 'RESCHEDULED';
  });
  const adherencePct = dueOrCompleted.length > 0 ? Math.round((onTime.length / dueOrCompleted.length) * 100) : 100;
  return {
    totalScheduled: scheds.length,
    dueOrCompleted: dueOrCompleted.length,
    onTime: onTime.length,
    adherencePct,
  };
}

export function computeDashboardSummary(user: User, filters: CycleFilterParams): DashboardSummaryResponse {
  const year = filters.year || 2026;
  const cy = getContractYearConfig(year);
  evaluateDiagnosticRules(year);

  const allInYear = filterCyclesForUser(user, filters);
  const cancelledCount = allInYear.filter((c) => c.currentStage === 'CANCELLED_NA').length;
  const onHoldCount = allInYear.filter((c) => c.currentStage === 'ON_HOLD').length;
  const activeCycles = allInYear.filter((c) => c.currentStage !== 'CANCELLED_NA');
  const totalActive = activeCycles.length;

  const isStageAtLeast = (c: InspectionCycle, minOrder: number) =>
    !STAGE_METADATA[c.currentStage].isSpecial && c.stageOrder >= minOrder;

  const inspectedCount = activeCycles.filter((c) => isStageAtLeast(c, 3)).length;
  const reportFinalCount = activeCycles.filter((c) => isStageAtLeast(c, 6)).length;
  const suketIssuedCount = activeCycles.filter((c) => isStageAtLeast(c, 8)).length;
  const printedBoundCount = activeCycles.filter((c) => isStageAtLeast(c, 9)).length;
  const handedOverCount = activeCycles.filter((c) => c.currentStage === 'HANDED_OVER').length;
  const overdueOrRiskCount = activeCycles.filter(
    (c) => c.agingStatus === 'OVERDUE' || c.agingStatus === 'WARNING' || c.hasScheduleConflict
  ).length;
  const avgContractProgressPct =
    totalActive > 0
      ? Number((activeCycles.reduce((s, c) => s + c.progressPct, 0) / totalActive).toFixed(2))
      : 0;

  const pct = (n: number) => (totalActive > 0 ? Number(((n / totalActive) * 100).toFixed(2)) : 0);

  const stageCounts = [...LINEAR_STAGES, 'ON_HOLD' as PipelineStage, 'CANCELLED_NA' as PipelineStage].map((st) => ({
    stage: st,
    label: STAGE_METADATA[st].label,
    count: allInYear.filter((c) => c.currentStage === st).length,
    isSpecial: STAGE_METADATA[st].isSpecial,
  }));

  const equipmentTypeSummary = db.equipmentTypes
    .map((et) => {
      const subset = activeCycles.filter((c) => c.equipmentTypeId === et.id);
      if (subset.length === 0) return null;
      return {
        equipmentTypeId: et.id,
        equipmentTypeCode: et.code,
        equipmentTypeName: et.name,
        bidang: et.bidang,
        totalActive: subset.length,
        inspected: subset.filter((c) => isStageAtLeast(c, 3)).length,
        reportFinal: subset.filter((c) => isStageAtLeast(c, 6)).length,
        suketIssued: subset.filter((c) => isStageAtLeast(c, 8)).length,
        printedBound: subset.filter((c) => isStageAtLeast(c, 9)).length,
        handedOver: subset.filter((c) => c.currentStage === 'HANDED_OVER').length,
        avgProgressPct: Number((subset.reduce((s, c) => s + c.progressPct, 0) / subset.length).toFixed(2)),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const allYearCycleIds = new Set(db.cycles.filter((c) => c.contractYear === year).map((c) => c.id));
  const activeCycleIds = new Set(allInYear.map((c) => c.id));
  const hasSubFilter = Boolean(
    filters.bidang?.length ||
      filters.area?.length ||
      filters.equipmentTypeId?.length ||
      filters.stage?.length ||
      filters.inspectorId ||
      filters.aging ||
      filters.search?.trim() ||
      filters.onlyAttention ||
      filters.ids?.length
  );

  const upcomingSchedules = db.schedules
    .filter((s) => {
      if (s.contractYear !== year) return false;
      if (user.role === 'INSPEKTOR' && s.inspectorId !== user.id) return false;
      if (hasSubFilter && !activeCycleIds.has(s.cycleId)) return false;
      const start = new Date(s.plannedStart).getTime();
      return start >= REFERENCE_NOW.getTime() - 86400000 && start <= REFERENCE_NOW.getTime() + 7 * 86400000;
    })
    .slice(0, 8);

  const topAlerts = db.diagAlerts
    .filter((a) => {
      if (a.status === 'RESOLVED') return false;
      if (a.cycleId && allYearCycleIds.has(a.cycleId)) {
        return !hasSubFilter || activeCycleIds.has(a.cycleId);
      }
      if (a.cycleId && db.cycles.some((c) => c.id === a.cycleId)) return false;
      return !hasSubFilter;
    })
    .slice(0, 6);

  const needsAttention = activeCycles
    .filter((c) => c.attentionFlags.length > 0)
    .sort((a, b) => b.agingDays - a.agingDays)
    .slice(0, 8)
    .map((c) => ({
      cycleId: c.id,
      equipmentCode: c.equipmentCode,
      equipmentName: c.equipmentName,
      equipmentTypeName: c.equipmentTypeName,
      area: c.area,
      stage: c.currentStage,
      agingDays: c.agingDays,
      severity: (c.agingStatus === 'OVERDUE' || c.hasScheduleConflict ? 'HIGH' : 'MEDIUM') as 'HIGH' | 'MEDIUM',
      reason: c.attentionFlags.join(', '),
      ownerName: c.ownerName,
    }));

  const sCurvePoints = cy.hasBaselinePlan
    ? cy.baselinePoints.map((pt, i, arr) =>
        i === arr.length - 1 ? { ...pt, actualPct: avgContractProgressPct } : pt
      )
    : [];

  const remainingWorkPoints = Math.max(0, totalActive * 100 - activeCycles.reduce((s, c) => s + c.progressPct, 0));
  const weeklyVelocity = year === 2026 ? 2100 : year === 2025 ? 8200 : 0;
  const weeksNeeded = weeklyVelocity > 0 ? Number((remainingWorkPoints / weeklyVelocity).toFixed(1)) : null;
  const projectedFinish = weeksNeeded
    ? new Date(REFERENCE_NOW.getTime() + weeksNeeded * 7 * 86400000).toISOString().slice(0, 10)
    : null;
  const riskStatus: DashboardSummaryResponse['forecast']['riskStatus'] = !projectedFinish
    ? 'TIDAK_TERSEDIA'
    : projectedFinish > cy.targetEndDate
    ? 'TINGGI'
    : (new Date(cy.targetEndDate).getTime() - new Date(projectedFinish).getTime()) / 86400000 <= 14
    ? 'SEDANG'
    : 'AMAN';

  const adherence = computeScheduleAdherence(year);
  const healthScore = computeContractHealth(activeCycles, cy, adherence.adherencePct);

  return {
    year,
    yearStatus: cy.status,
    contractNumber: db.contracts[0].contractNumber,
    targetEndDate: cy.targetEndDate,
    snapshotAt: REFERENCE_NOW.toISOString(),
    healthScore,
    totalCyclesActive: totalActive,
    totalWithCancelled: allInYear.length,
    cancelledCount,
    onHoldCount,
    inspectedCount,
    inspectedPct: pct(inspectedCount),
    reportFinalCount,
    reportFinalPct: pct(reportFinalCount),
    suketIssuedCount,
    suketIssuedPct: pct(suketIssuedCount),
    printedBoundCount,
    printedBoundPct: pct(printedBoundCount),
    handedOverCount,
    handedOverPct: pct(handedOverCount),
    overdueOrRiskCount,
    avgContractProgressPct,
    stageGapInspectedToReportFinal: inspectedCount - reportFinalCount,
    stageCounts,
    equipmentTypeSummary,
    upcomingSchedules,
    topAlerts,
    needsAttention,
    sCurve: {
      available: cy.hasBaselinePlan,
      reason: cy.hasBaselinePlan ? undefined : 'Data rencana belum tersedia untuk tahun kontrak ini.',
      points: sCurvePoints,
    },
    forecast: {
      available: cy.hasBaselinePlan && totalActive > 0,
      reason: cy.hasBaselinePlan ? undefined : 'Proyeksi membutuhkan baseline rencana tahun berjalan.',
      cutOffDate: REFERENCE_NOW.toISOString().slice(0, 10),
      remainingWorkPoints: Math.round(remainingWorkPoints),
      weeklyVelocity,
      weeksNeeded,
      projectedFinishDate: projectedFinish,
      riskStatus,
      assumptions: [
        'Velocity dihitung dari rata-rata poin progres 4 minggu terakhir (2.100 poin/minggu)',
        'Menambahkan estimasi lead time proses pengesahan instansi pada tahap 7–8',
      ],
    },
  };
}

export function computeDiagnostics(user: User, filters: CycleFilterParams): DiagnosticsResponse {
  const year = filters.year || 2026;
  const cy = getContractYearConfig(year);
  evaluateDiagnosticRules(year);
  const summary = computeDashboardSummary(user, filters);
  const cycles = filterCyclesForUser(user, filters).filter((c) => c.currentStage !== 'CANCELLED_NA');
  const slaConfigured = Object.values(cy.stageSlaDays).some((v) => v !== null);

  // Bottleneck Analysis per stage (Bab 6.7 Little's Law: WIP, Masuk/Keluar, Avg Stay, Score)
  const bottleneckAnalysis: BottleneckRow[] = LINEAR_STAGES.map((st) => {
    const inStage = cycles.filter((c) => c.currentStage === st);
    const transitionsIn = db.stageHistory.filter((sh) => sh.toStage === st).length;
    const transitionsOut = db.stageHistory.filter((sh) => sh.fromStage === st).length;
    const inPerWeek = Number((Math.max(1, transitionsIn) / 4).toFixed(1));
    const outPerWeek = Number((Math.max(0.5, transitionsOut) / 4).toFixed(1));
    const avgStayDays =
      inStage.length > 0 ? Number((inStage.reduce((s, c) => s + c.agingDays, 0) / inStage.length).toFixed(1)) : 0;
    const score = Number((inStage.length * avgStayDays).toFixed(1));
    const estCycleTimeDays = outPerWeek > 0 ? Number(((inStage.length / outPerWeek) * 5).toFixed(1)) : null;
    return {
      stage: st,
      label: STAGE_METADATA[st].label,
      wip: inStage.length,
      inPerWeek,
      outPerWeek,
      avgStayDays,
      score,
      estCycleTimeDays,
      cycleIds: inStage.map((c) => c.id),
    };
  });

  const bottleneckByStage = bottleneckAnalysis.map((b) => {
    const inStage = cycles.filter((c) => c.currentStage === b.stage);
    return {
      stage: b.stage,
      label: b.label,
      cycleCount: b.wip,
      avgAgingDays: b.avgStayDays,
      maxAgingDays: inStage.reduce((m, c) => Math.max(m, c.agingDays), 0),
      slaDays: cy.stageSlaDays[b.stage],
      cycleIds: b.cycleIds,
    };
  });

  // Aging Heatmap: Top equipment types x Linear Stages
  const agingHeatmap = db.equipmentTypes
    .filter((et) => cycles.some((c) => c.equipmentTypeId === et.id))
    .slice(0, 8)
    .map((et) => ({
      equipmentTypeCode: et.code,
      equipmentTypeName: et.name,
      cells: LINEAR_STAGES.map((st) => {
        const subset = cycles.filter((c) => c.equipmentTypeId === et.id && c.currentStage === st);
        const maxStatus = subset.some((x) => x.agingStatus === 'OVERDUE')
          ? 'OVERDUE'
          : subset.some((x) => x.agingStatus === 'WARNING')
          ? 'WARNING'
          : 'NORMAL';
        return {
          stage: st,
          count: subset.length,
          maxAgingStatus: maxStatus as 'NORMAL' | 'WARNING' | 'OVERDUE',
          cycleIds: subset.map((x) => x.id),
        };
      }),
    }));

  // Reason Pareto from scheduleHistory + stageHistory + resolved alerts
  const reasonMap = new Map<ReasonCode, number>();
  db.scheduleHistory.forEach((sh) => {
    if (sh.reasonCode) reasonMap.set(sh.reasonCode, (reasonMap.get(sh.reasonCode) || 0) + 1);
  });
  db.stageHistory.forEach((sh) => {
    if (sh.reasonCode) reasonMap.set(sh.reasonCode, (reasonMap.get(sh.reasonCode) || 0) + 1);
  });
  const totalReasons = Array.from(reasonMap.values()).reduce((s, v) => s + v, 0) || 1;
  const reasonPareto: ReasonParetoItem[] = Array.from(reasonMap.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([code, count]) => ({
      reasonCode: code,
      label: REASON_CODES.find((r) => r.code === code)?.label || code,
      count,
      pct: Number(((count / totalReasons) * 100).toFixed(1)),
    }));

  // Indicators
  const overdueCycles = cycles.filter((c) => c.agingStatus === 'OVERDUE');
  const gapCycles = cycles.filter((c) => !STAGE_METADATA[c.currentStage].isSpecial && c.stageOrder >= 3 && c.stageOrder < 6);
  const inboxDocs = db.documents.filter((d) => d.cycleId === null);
  const unscheduled = cycles.filter((c) => c.currentStage === 'NOT_SCHEDULED');
  const schedAdh = computeScheduleAdherence(year);

  const indicators: DiagnosticIndicator[] = [
    {
      key: 'DX-F01',
      title: 'Cycle Melebihi SLA (OVERDUE)',
      category: 'PROCESS',
      count: overdueCycles.length,
      numerator: overdueCycles.length,
      denominator: cycles.length,
      definition: 'Cycle yang berada pada tahap berjalan melebihi 2x batas SLA hari kerja.',
      thresholdLabel: slaConfigured ? '2 x SLA tahap' : 'SLA belum dikonfigurasi',
      thresholdConfigured: slaConfigured,
      severity: !slaConfigured ? 'UNCONFIGURED' : overdueCycles.length > 0 ? 'CRITICAL' : 'NORMAL',
      affectedCycleIds: overdueCycles.map((c) => c.id),
    },
    {
      key: 'DX-F02',
      title: 'Gap Terinspeksi → Laporan Final',
      category: 'PROCESS',
      count: gapCycles.length,
      numerator: gapCycles.length,
      denominator: summary.inspectedCount || 1,
      definition: 'Alat sudah terinspeksi (>= Tahap 3) namun laporan final belum selesai (< Tahap 6).',
      thresholdLabel: '> 20 unit atau > 15%',
      thresholdConfigured: true,
      severity: gapCycles.length > 20 ? 'CRITICAL' : gapCycles.length > 0 ? 'WARNING' : 'NORMAL',
      affectedCycleIds: gapCycles.map((c) => c.id),
    },
    {
      key: 'DX-S02',
      title: 'Jadwal Terlewat Tanpa Inspeksi',
      category: 'SCHEDULE',
      count: cycles.filter((c) => c.hasScheduleConflict).length,
      numerator: cycles.filter((c) => c.hasScheduleConflict).length,
      denominator: schedAdh.totalScheduled || 1,
      definition: 'Jadwal dengan planned_end telah terlewati namun status belum mencapai Terinspeksi.',
      thresholdLabel: '0 jadwal terlewat',
      thresholdConfigured: true,
      severity: cycles.some((c) => c.hasScheduleConflict) ? 'CRITICAL' : 'NORMAL',
      affectedCycleIds: cycles.filter((c) => c.hasScheduleConflict).map((c) => c.id),
    },
    {
      key: 'DX-D03',
      title: 'Berkas Menumpuk di Inbox Dokumen',
      category: 'DOCUMENT',
      count: inboxDocs.length,
      numerator: inboxDocs.length,
      denominator: db.documents.length,
      definition: 'Berkas unggahan yang kode alatnya belum terpetakan ke cycle secara otomatis.',
      thresholdLabel: '0 berkas di _inbox > 3 hari',
      thresholdConfigured: true,
      severity: inboxDocs.length > 0 ? 'WARNING' : 'NORMAL',
      affectedCycleIds: [],
    },
    {
      key: 'DX-Q01',
      title: 'Alert Kualitas Data & Evaluasi',
      category: 'DOCUMENT',
      count: db.diagAlerts.filter((a) => a.category === 'QUALITY' && a.status !== 'RESOLVED').length,
      numerator: db.diagAlerts.filter((a) => a.category === 'QUALITY' && a.status !== 'RESOLVED').length,
      denominator: summary.inspectedCount || 1,
      definition: 'Anomali pengukuran, alat uji kedaluwarsa (DX-Q04), atau nilai di luar ketentuan (DX-Q01).',
      thresholdLabel: '0 anomali kualitas',
      thresholdConfigured: true,
      severity: db.diagAlerts.some((a) => a.category === 'QUALITY' && a.status !== 'RESOLVED') ? 'WARNING' : 'NORMAL',
      affectedCycleIds: db.diagAlerts
        .filter((a) => a.category === 'QUALITY' && a.status !== 'RESOLVED')
        .map((a) => a.cycleId),
    },
    {
      key: 'DX-P01',
      title: 'Risiko Target Akhir Tahun Kontrak',
      category: 'CONTRACT',
      count: summary.forecast.riskStatus === 'TINGGI' ? unscheduled.length : 0,
      numerator: summary.forecast.remainingWorkPoints,
      denominator: Math.max(1, cycles.length * 100),
      definition: 'Proyeksi tanggal selesai berdasarkan velocity saat ini dibandingkan target tahun kontrak.',
      thresholdLabel: `Target <= ${cy.targetEndDate}`,
      thresholdConfigured: true,
      severity: summary.forecast.riskStatus === 'TINGGI' ? 'CRITICAL' : 'NORMAL',
      affectedCycleIds: unscheduled.slice(0, 30).map((c) => c.id),
    },
  ];

  const agingBuckets = [
    { label: '0–2 hari kerja', min: 0, max: 2 },
    { label: '3–5 hari kerja', min: 3, max: 5 },
    { label: '6–14 hari kerja', min: 6, max: 14 },
    { label: '> 14 hari kerja', min: 15, max: 9999 },
  ].map((b) => {
    const items = cycles.filter((c) => c.agingDays >= b.min && c.agingDays <= b.max);
    return {
      bucket: b.label,
      normalCount: items.filter((i) => i.agingStatus === 'NORMAL').length,
      warningCount: items.filter((i) => i.agingStatus === 'WARNING').length,
      overdueCount: items.filter((i) => i.agingStatus === 'OVERDUE').length,
      unconfiguredCount: items.filter((i) => i.agingStatus === 'UNCONFIGURED').length,
      cycleIds: items.map((i) => i.id),
    };
  });

  const completenessMatrix = cycles
    .filter((c) => c.stageOrder >= 3 && !STAGE_METADATA[c.currentStage].isSpecial)
    .slice(0, 20)
    .map((c) => {
      const comp = getCycleCompleteness(c.id);
      return {
        cycleId: c.id,
        equipmentCode: c.equipmentCode,
        equipmentTypeName: c.equipmentTypeName,
        stage: c.currentStage,
        fotoComplete: comp.photos.every((p) => p.complete),
        draftReady: comp.hasDraft,
        finalWordOrXls: comp.hasFinalEditable,
        finalPdf: comp.hasFinalPdf,
      };
    });

  const activeAlerts = db.diagAlerts.filter((a) => a.status !== 'RESOLVED');

  const actionQueue = activeAlerts.slice(0, 20).map((a) => ({
    id: a.id,
    severity: (a.severity === 'HIGH' ? 'CRITICAL' : a.severity === 'MEDIUM' ? 'HIGH' : 'MEDIUM') as 'CRITICAL' | 'HIGH' | 'MEDIUM',
    category: (a.category === 'SCHEDULE' ? 'SCHEDULE' : a.category === 'DOCUMENT' ? 'DOCUMENT' : a.category === 'PACE' ? 'CONTRACT' : 'PROCESS') as 'SCHEDULE' | 'DOCUMENT' | 'PROCESS' | 'CONTRACT',
    issue: `[${a.ruleId}] ${a.ruleName}: ${a.evidence}`,
    cycleId: a.cycleId,
    equipmentCode: a.equipmentCode,
    equipmentTypeName: a.equipmentTypeName,
    area: a.area,
    ownerName: a.targetRole,
    dueDate: cy.targetEndDate,
    recommendedAction: a.suggestedAction,
  }));

  return {
    year,
    computedAt: REFERENCE_NOW.toISOString(),
    slaConfigured,
    healthScore: summary.healthScore,
    indicators,
    agingBuckets,
    bottleneckAnalysis,
    bottleneckByStage,
    agingHeatmap,
    reasonPareto,
    alerts: db.diagAlerts.slice(0, 80),
    actionQueue,
    scheduleHealth: {
      totalScheduled: schedAdh.totalScheduled,
      unscheduledCount: unscheduled.length,
      conflictCount: cycles.filter((c) => c.hasScheduleConflict).length,
      rescheduleCount: db.scheduleHistory.length,
      adherencePct: schedAdh.adherencePct,
      weeklyAdherence: [
        { weekLabel: 'Mgg 2 Nov', adherencePct: 86, total: 22 },
        { weekLabel: 'Mgg 3 Nov', adherencePct: 84, total: 28 },
        { weekLabel: 'Mgg 4 Nov', adherencePct: 81, total: 34 },
        { weekLabel: 'Mgg 1 Des', adherencePct: schedAdh.adherencePct, total: schedAdh.dueOrCompleted },
      ],
    },
    documentHealth: {
      missingChecklistItems: db.checklists.filter((c) => c.required && c.status === 'PENDING').length,
      pendingReviewCount: db.documents.filter((d) => d.contractYear === year && d.status === 'IN_REVIEW').length,
      revisionCount: db.documents.filter((d) => d.contractYear === year && d.status === 'REVISION_REQUIRED').length,
      inboxCount: inboxDocs.length,
      incompleteFinalDocsCount: cycles.filter(
        (c) => !STAGE_METADATA[c.currentStage].isSpecial && c.stageOrder >= 6 && !getCycleCompleteness(c.id).finalComplete
      ).length,
    },
    completenessMatrix,
    contractOutlook: summary.forecast,
  };
}

// ==========================================
// YOY COMPARISON (Bab 6.7 & 10)
// ==========================================
export function computeYoYComparison(search?: string, onlyAttention?: boolean): YoYEquipmentComparison[] {
  const gradeScore: Record<ConditionGrade, number> = { A: 4, B: 3, C: 2, D: 1 };
  const list: YoYEquipmentComparison[] = db.equipments
    .filter((e) => e.status === 'ACTIVE' || e.status === 'INACTIVE')
    .map((eq) => {
      const c24 = db.cycles.find((c) => c.equipmentId === eq.id && c.contractYear === 2024);
      const c25 = db.cycles.find((c) => c.equipmentId === eq.id && c.contractYear === 2025);
      const c26 = db.cycles.find((c) => c.equipmentId === eq.id && c.contractYear === 2026);
      const g24 = c24?.grade || eq.grade2024 || null;
      const g25 = c25?.grade || eq.grade2025 || null;
      const g26 = c26?.grade || eq.grade2026 || null;

      let trend: YoYEquipmentComparison['trend'] = 'BELUM_LENGKAP';
      if (g25 && g26) {
        trend =
          gradeScore[g26] > gradeScore[g25]
            ? 'MEMBAIK'
            : gradeScore[g26] < gradeScore[g25]
            ? 'MENURUN'
            : 'STABIL';
      } else if (g24 && g25) {
        trend =
          gradeScore[g25] > gradeScore[g24]
            ? 'MEMBAIK'
            : gradeScore[g25] < gradeScore[g24]
            ? 'MENURUN'
            : 'STABIL';
      }

      const i24 = c24 ? db.inspections.find((i) => i.cycleId === c24.id) : null;
      const i25 = c25 ? db.inspections.find((i) => i.cycleId === c25.id) : null;
      const i26 = c26 ? db.inspections.find((i) => i.cycleId === c26.id) : null;
      const metricKey = eq.equipmentTypeCode === 'PP' ? 'tahanan_pembumian_ohm' : null;
      const v24 = metricKey && i24 ? Number(i24.result[metricKey]) : null;
      const v25 = metricKey && i25 ? Number(i25.result[metricKey]) : null;
      const v26 = metricKey && i26 ? Number(i26.result[metricKey]) : null;
      const pctChange = v25 && v26 ? Number((((v26 - v25) / v25) * 100).toFixed(1)) : null;

      const recurringCount = db.findings.filter((f) => f.equipmentId === eq.id && f.recurringOfId !== null).length;
      const unmapped2025 = Boolean(c25 && !c26 && !eq.replacedById);
      let attentionReason: string | null = null;
      if (trend === 'MENURUN') attentionReason = 'Grade kondisi menurun dibanding tahun sebelumnya (DX-Y01)';
      else if (recurringCount > 0) attentionReason = 'Terdapat temuan berulang lintas tahun (DX-Y02)';
      else if (metricKey === 'tahanan_pembumian_ohm' && v26 !== null && v26 > 4.0) {
        attentionReason = 'Tahanan pembumian > 80% batas ketentuan 5 Ohm (DX-Y03)';
      } else if (unmapped2025) {
        attentionReason = 'Alat 2025 belum memiliki cycle 2026 maupun pemetaan penggantian (DX-Y04)';
      }

      return {
        equipmentId: eq.id,
        equipmentCode: eq.code,
        equipmentName: eq.name,
        equipmentTypeCode: eq.equipmentTypeCode,
        equipmentTypeName: eq.equipmentTypeName,
        area: eq.area,
        grade2024: g24,
        grade2025: g25,
        grade2026: g26,
        trend,
        metricKey,
        metricLabel: metricKey ? 'Tahanan Pembumian' : null,
        metricUnit: metricKey ? 'Ohm' : null,
        value2024: Number.isFinite(v24) ? v24 : null,
        value2025: Number.isFinite(v25) ? v25 : null,
        value2026: Number.isFinite(v26) ? v26 : null,
        pctChange25to26: pctChange,
        recurringFindingsCount: recurringCount,
        needsAttention: Boolean(attentionReason),
        attentionReason,
        activeCycleId: c26?.id || c25?.id || null,
      };
    });

  return list
    .filter((item) => {
      if (onlyAttention && !item.needsAttention) return false;
      if (search && search.trim()) {
        const q = search.trim().toLowerCase();
        return `${item.equipmentCode} ${item.equipmentName} ${item.equipmentTypeName} ${item.area}`.toLowerCase().includes(q);
      }
      return true;
    })
    .sort((a, b) => {
      if (a.needsAttention !== b.needsAttention) return a.needsAttention ? -1 : 1;
      if ((a.equipmentTypeCode === 'PP') !== (b.equipmentTypeCode === 'PP')) {
        return a.equipmentTypeCode === 'PP' ? -1 : 1;
      }
      return 0;
    })
    .slice(0, 150);
}

// ==========================================
// MULTI-YEAR CONTRACT CYCLE & EQUIPMENT REPLACEMENT (Bab 3.4, 3.5, 6.1)
// ==========================================
export function getCloseYearChecklist(year: number): CloseYearChecklistResult {
  const cycles = db.cycles.filter((c) => c.contractYear === year).map(enrichCycle);
  const unfinished = cycles.filter(
    (c) => c.currentStage !== 'HANDED_OVER' && c.currentStage !== 'ON_HOLD' && c.currentStage !== 'CANCELLED_NA'
  );
  const missingHoldReason = cycles.filter(
    (c) => (c.currentStage === 'ON_HOLD' || c.currentStage === 'CANCELLED_NA') && !c.reasonCode
  );
  const incompleteFinals = cycles.filter(
    (c) => !STAGE_METADATA[c.currentStage].isSpecial && c.stageOrder >= 6 && !getCycleCompleteness(c.id).finalComplete
  );
  const openFindings = db.findings.filter(
    (f) => f.contractYear === year && (f.status === 'OPEN' || f.status === 'IN_PROGRESS')
  );
  const unmappedOld =
    year === 2026
      ? db.cycles.filter(
          (c25) =>
            c25.contractYear === 2025 &&
            !cycles.some((c26) => c26.equipmentId === c25.equipmentId) &&
            !db.equipments.find((e) => e.id === c25.equipmentId)?.replacedById
        )
      : [];
  const inboxRemaining = db.documents.filter((d) => d.cycleId === null && d.contractYear === year);
  const unresolvedOverdueAlerts = db.diagAlerts.filter(
    (a) => a.status !== 'RESOLVED' && (a.ruleId === 'DX-F01' || a.ruleId === 'DX-S02')
  );

  const items = [
    {
      key: 'CHK-1',
      label: 'Seluruh cycle berstatus Diserahkan atau punya keputusan resmi (ON_HOLD/N-A dengan kode alasan)',
      passed: unfinished.length === 0 && missingHoldReason.length === 0,
      detail:
        unfinished.length + missingHoldReason.length === 0
          ? 'Semua cycle memenuhi syarat penutupan.'
          : `${unfinished.length} cycle masih berjalan; ${missingHoldReason.length} tanpa kode alasan.`,
      failedCount: unfinished.length + missingHoldReason.length,
    },
    {
      key: 'CHK-2',
      label: 'Seluruh cycle >= Laporan Final memiliki dokumen Word/Excel dan PDF berstatus FINAL',
      passed: incompleteFinals.length === 0,
      detail: incompleteFinals.length === 0 ? 'Lengkap.' : `${incompleteFinals.length} cycle belum lengkap pasangan dokumen FINAL.`,
      failedCount: incompleteFinals.length,
    },
    {
      key: 'CHK-3',
      label: 'Seluruh temuan terbuka sudah ditutup atau ditetapkan CARRIED_OVER',
      passed: openFindings.length === 0,
      detail: openFindings.length === 0 ? 'Semua temuan ditetapkan.' : `${openFindings.length} temuan masih berstatus OPEN/IN_PROGRESS.`,
      failedCount: openFindings.length,
    },
    {
      key: 'CHK-4',
      label: 'Seluruh alat yang diganti kodenya sudah dipetakan',
      passed: unmappedOld.length === 0,
      detail: unmappedOld.length === 0 ? 'Semua riwayat kode alat terpetakan.' : `${unmappedOld.length} alat tahun lalu belum dipetakan.`,
      failedCount: unmappedOld.length,
    },
    {
      key: 'CHK-5',
      label: 'Tidak ada berkas tersisa di Inbox Dokumen (_inbox)',
      passed: inboxRemaining.length === 0,
      detail: inboxRemaining.length === 0 ? 'Inbox kosong.' : `${inboxRemaining.length} berkas masih menunggu di _inbox.`,
      failedCount: inboxRemaining.length,
    },
    {
      key: 'CHK-6',
      label: 'Tidak ada alert diagnostik OVERDUE tanpa tindak lanjut / kode alasan',
      passed: unresolvedOverdueAlerts.length === 0,
      detail:
        unresolvedOverdueAlerts.length === 0
          ? 'Tidak ada alert OVERDUE terbuka.'
          : `${unresolvedOverdueAlerts.length} alert OVERDUE masih terbuka.`,
      failedCount: unresolvedOverdueAlerts.length,
    },
  ];

  return {
    year,
    canClose: items.every((i) => i.passed),
    items,
  };
}

export function closeContractYear(user: User, year: number): ContractYear {
  if (user.role !== 'PM') {
    throw new DomainError(403, 'FORBIDDEN', 'Hanya Project Manager (PM) yang dapat menutup tahun kontrak.');
  }
  const cy = getContractYearConfig(year);
  const checklist = getCloseYearChecklist(year);
  if (!checklist.canClose) {
    throw new DomainError(
      409,
      'CLOSE_YEAR_CHECKLIST_FAILED',
      'Checklist tutup tahun belum terpenuhi.',
      checklist.items.filter((i) => !i.passed).map((i) => `${i.label}: ${i.detail}`)
    );
  }
  cy.status = 'CLOSED';
  cy.isActive = false;
  cy.closedAt = REFERENCE_NOW.toISOString();
  db.documents
    .filter((d) => d.contractYear === year)
    .forEach((d) => {
      d.status = 'ARCHIVED';
    });
  recordAudit(user, 'CLOSE_CONTRACT_YEAR', 'contract_year', cy.id, `Menutup dan membekukan tahun kontrak ${year}.`);
  return cy;
}

export function reopenContractYear(user: User, year: number, reason: string): ContractYear {
  if (user.role !== 'ADMIN' && user.role !== 'PM') {
    throw new DomainError(403, 'FORBIDDEN', 'Pembukaan kembali tahun kontrak memerlukan peran PM / ADMIN.');
  }
  if (!reason || !reason.trim()) {
    throw new DomainError(422, 'REASON_REQUIRED', 'Alasan pembukaan kembali tahun kontrak wajib diisi.');
  }
  const cy = getContractYearConfig(year);
  cy.status = 'OPEN';
  cy.isActive = true;
  cy.closedAt = null;
  recordAudit(user, 'REOPEN_CONTRACT_YEAR', 'contract_year', cy.id, `Membuka kembali tahun kontrak ${year}: ${reason.trim()}`);
  return cy;
}

export function openNextContractYearWizard(
  user: User,
  sourceYear: number,
  newYear: number,
  targetEndDate: string
): { contractYear: ContractYear; createdCycles: number; carriedOverFindings: number } {
  if (user.role !== 'PM') {
    throw new DomainError(403, 'FORBIDDEN', 'Hanya Project Manager (PM) yang dapat membuka tahun kontrak baru.');
  }
  let cy = db.contractYears.find((c) => c.year === newYear);
  const src = getContractYearConfig(sourceYear);
  if (!cy) {
    cy = {
      id: `cy-${newYear}`,
      contractId: src.contractId,
      year: newYear,
      targetEndDate: targetEndDate || `${newYear}-12-20`,
      status: 'OPEN',
      isActive: true,
      scheduleBaselineApproved: false,
      stageWeights: { ...src.stageWeights },
      stageSlaDays: { ...src.stageSlaDays },
      suketThresholds: { ...src.suketThresholds },
      healthWeights: { ...src.healthWeights },
      hasBaselinePlan: true,
      baselinePoints: [
        { weekLabel: 'Q1', plannedPct: 20, actualPct: 0 },
        { weekLabel: 'Q2', plannedPct: 45, actualPct: null },
        { weekLabel: 'Q3', plannedPct: 75, actualPct: null },
        { weekLabel: 'Q4', plannedPct: 100, actualPct: null },
      ],
    };
    db.contractYears.push(cy);
  } else {
    cy.status = 'OPEN';
    cy.isActive = true;
    if (targetEndDate) cy.targetEndDate = targetEndDate;
  }

  const gen = generateCyclesForYear(user, newYear);

  // Convert CARRIED_OVER findings from sourceYear into recheck tasks/findings for newYear
  const carried = db.findings.filter((f) => f.contractYear === sourceYear && f.status === 'CARRIED_OVER');
  let carriedCount = 0;
  carried.forEach((f) => {
    const newCyc = db.cycles.find((c) => c.equipmentId === f.equipmentId && c.contractYear === newYear);
    if (newCyc && !db.findings.some((nf) => nf.cycleId === newCyc.id && nf.recurringOfId === f.id)) {
      carriedCount++;
      db.findings.push({
        id: `fnd-${crypto.randomUUID()}`,
        cycleId: newCyc.id,
        equipmentId: f.equipmentId,
        equipmentCode: f.equipmentCode,
        equipmentTypeName: f.equipmentTypeName,
        area: f.area,
        contractYear: newYear,
        category: f.category,
        severity: f.severity,
        description: `[Wajib Cek Ulang dari ${sourceYear}] ${f.description}`,
        recommendation: f.recommendation,
        dueDate: targetEndDate || `${newYear}-03-31`,
        status: 'OPEN',
        recurringOfId: f.id,
        createdByName: 'Wizard Buka Tahun Baru',
        createdAt: REFERENCE_NOW.toISOString(),
      });
    }
  });

  recordAudit(
    user,
    'OPEN_NEXT_YEAR_WIZARD',
    'contract_year',
    cy.id,
    `Membuka tahun ${newYear}: ${gen.created} cycle baru, ${carriedCount} temuan carried-over menjadi item cek ulang.`
  );
  return { contractYear: cy, createdCycles: gen.created, carriedOverFindings: carriedCount };
}

export function replaceEquipment(
  user: User,
  oldEquipmentId: string,
  payload: { newCode: string; newName: string; reason: string; date: string }
): { oldEquipment: Equipment; newEquipment: Equipment } {
  if (user.role !== 'ADMIN' && user.role !== 'PM') {
    throw new DomainError(403, 'FORBIDDEN', 'Hanya ADMIN atau PM yang dapat memetakan penggantian alat.');
  }
  const oldEq = db.equipments.find((e) => e.id === oldEquipmentId);
  if (!oldEq) throw new DomainError(404, 'EQUIPMENT_NOT_FOUND', 'Alat lama tidak ditemukan.');
  const norm = normalizeCode(payload.newCode);
  if (!norm || db.equipments.some((e) => e.normalizedCode === norm)) {
    throw new DomainError(422, 'DUPLICATE_EQUIPMENT_CODE', `Kode alat ${payload.newCode} sudah terdaftar.`);
  }

  const newEq: Equipment = {
    id: `eq-${crypto.randomUUID()}`,
    code: payload.newCode.trim().toUpperCase(),
    normalizedCode: norm,
    name: payload.newName.trim() || oldEq.name,
    equipmentTypeId: oldEq.equipmentTypeId,
    equipmentTypeCode: oldEq.equipmentTypeCode,
    equipmentTypeName: oldEq.equipmentTypeName,
    bidang: oldEq.bidang,
    area: oldEq.area,
    spec: oldEq.spec,
    qrToken: `QR-${norm}`,
    status: 'ACTIVE',
    replacedById: null,
  };
  oldEq.status = 'REPLACED';
  oldEq.replacedById = newEq.id;
  oldEq.replaceReason = payload.reason.trim();
  oldEq.replacedAt = payload.date || REFERENCE_NOW.toISOString().slice(0, 10);
  db.equipments.push(newEq);

  // Create active cycle for 2026
  const cy26 = getContractYearConfig(2026);
  db.cycles.push({
    id: `cyc-2026-${newEq.id}`,
    equipmentId: newEq.id,
    equipmentCode: newEq.code,
    normalizedCode: newEq.normalizedCode,
    equipmentName: newEq.name,
    equipmentTypeId: newEq.equipmentTypeId,
    equipmentTypeCode: newEq.equipmentTypeCode,
    equipmentTypeName: newEq.equipmentTypeName,
    bidang: newEq.bidang,
    area: newEq.area,
    requiresShutdown: db.equipmentTypes.find((t) => t.id === newEq.equipmentTypeId)?.requiresShutdown ?? false,
    qrToken: newEq.qrToken,
    contractYearId: cy26.id,
    contractYear: 2026,
    currentStage: 'NOT_SCHEDULED',
    stageOrder: 1,
    stageEnteredAt: REFERENCE_NOW.toISOString(),
    assignedInspectorId: null,
    assignedInspectorName: null,
    ownerName: defaultInspectorNameForBidang(newEq.bidang),
    grade: null,
    progressPct: 0,
    isBackfilled: false,
  });

  recordAudit(
    user,
    'REPLACE_EQUIPMENT',
    'equipment',
    oldEq.id,
    `Memetakan penggantian alat ${oldEq.code} → ${newEq.code}: ${payload.reason}`
  );
  evaluateDiagnosticRules(2026);
  return { oldEquipment: oldEq, newEquipment: newEq };
}

// ==========================================
// EQUIPMENT IMPORT, CYCLE GENERATION, USERS, DOWNLOAD TOKEN
// ==========================================
export interface ImportPreviewRow {
  rowNumber: number;
  code: string;
  name: string;
  equipmentTypeName: string;
  area: string;
  spec: string;
  valid: boolean;
  errors: string[];
}

export function previewEquipmentImport(rows: Array<Record<string, string>>): {
  totalRows: number;
  validCount: number;
  errorCount: number;
  rows: ImportPreviewRow[];
} {
  const seenCodes = new Set<string>();
  const existingNorms = new Set(db.equipments.map((e) => e.normalizedCode));

  const parsed: ImportPreviewRow[] = rows.map((r, idx) => {
    const code = (r.code || '').trim().toUpperCase();
    const norm = normalizeCode(code);
    const name = (r.name || '').trim();
    const typeName = (r.equipmentTypeName || '').trim();
    const area = (r.area || '').trim();
    const spec = (r.spec || '').trim();
    const errors: string[] = [];

    if (!code) errors.push('Kode alat wajib diisi');
    else if (seenCodes.has(norm)) errors.push(`Duplikat kode alat '${code}' dalam file import`);
    else if (existingNorms.has(norm)) errors.push(`Kode alat '${code}' sudah terdaftar di master`);
    if (norm) seenCodes.add(norm);

    if (!name) errors.push('Nama peralatan wajib diisi');
    const matchedType = db.equipmentTypes.find(
      (t) => t.name.toLowerCase() === typeName.toLowerCase() || t.code.toLowerCase() === typeName.toLowerCase()
    );
    if (!matchedType) errors.push(`Jenis alat '${typeName}' tidak ada di master`);
    if (!area) errors.push('Area/Lokasi wajib diisi');

    return {
      rowNumber: idx + 1,
      code,
      name,
      equipmentTypeName: matchedType?.name || typeName,
      area,
      spec,
      valid: errors.length === 0,
      errors,
    };
  });

  const validCount = parsed.filter((p) => p.valid).length;
  return { totalRows: parsed.length, validCount, errorCount: parsed.length - validCount, rows: parsed };
}

export function commitEquipmentImport(user: User, rows: Array<Record<string, string>>): { importedCount: number; createdCycles: number } {
  if (user.role !== 'ADMIN' && user.role !== 'PM') {
    throw new DomainError(403, 'FORBIDDEN', 'Hanya ADMIN atau PM yang dapat melakukan import master alat.');
  }
  const preview = previewEquipmentImport(rows);
  if (preview.errorCount > 0) {
    throw new DomainError(
      422,
      'IMPORT_VALIDATION_FAILED',
      `Terdapat ${preview.errorCount} baris error. Perbaiki semua baris sebelum commit.`,
      preview.rows.filter((r) => !r.valid).map((r) => `Baris ${r.rowNumber} (${r.code || '?'}): ${r.errors.join(', ')}`)
    );
  }
  let importedCount = 0;
  let createdCycles = 0;
  const activeCy = db.contractYears.find((c) => c.status === 'OPEN') || getContractYearConfig(2026);

  for (const row of preview.rows) {
    const et = db.equipmentTypes.find((t) => t.name === row.equipmentTypeName)!;
    const eqId = `eq-${crypto.randomUUID()}`;
    const eq: Equipment = {
      id: eqId,
      code: row.code,
      normalizedCode: normalizeCode(row.code),
      name: row.name,
      equipmentTypeId: et.id,
      equipmentTypeCode: et.code,
      equipmentTypeName: et.name,
      bidang: et.bidang,
      area: row.area,
      spec: row.spec || `Standar ${et.bidang}`,
      qrToken: `QR-${normalizeCode(row.code)}`,
      status: 'ACTIVE',
      replacedById: null,
    };
    db.equipments.push(eq);
    importedCount++;
    db.cycles.push({
      id: `cyc-${activeCy.year}-${eqId}`,
      equipmentId: eqId,
      equipmentCode: eq.code,
      normalizedCode: eq.normalizedCode,
      equipmentName: eq.name,
      equipmentTypeId: et.id,
      equipmentTypeCode: et.code,
      equipmentTypeName: et.name,
      bidang: et.bidang,
      area: eq.area,
      requiresShutdown: et.requiresShutdown,
      qrToken: eq.qrToken,
      contractYearId: activeCy.id,
      contractYear: activeCy.year,
      currentStage: 'NOT_SCHEDULED',
      stageOrder: 1,
      stageEnteredAt: REFERENCE_NOW.toISOString(),
      assignedInspectorId: null,
      assignedInspectorName: null,
      ownerName: defaultInspectorNameForBidang(et.bidang),
      grade: null,
      progressPct: 0,
      isBackfilled: false,
    });
    createdCycles++;
  }

  recordAudit(user, 'COMMIT_EQUIPMENT_IMPORT', 'equipment', 'batch', `Import atomik ${importedCount} alat & ${createdCycles} cycle ${activeCy.year}.`);
  return { importedCount, createdCycles };
}

export function createEquipmentWithCycle(
  user: User,
  payload: {
    code: string;
    name?: string;
    equipmentTypeId: string;
    area: string;
    spec?: string;
    contractYear?: number;
  }
): { equipment: Equipment; cycle: InspectionCycle } {
  if (user.role !== 'ADMIN' && user.role !== 'PM' && user.role !== 'KOORDINATOR') {
    throw new DomainError(403, 'FORBIDDEN', 'Hanya ADMIN, PM, atau KOORDINATOR yang dapat menambahkan alat/pekerjaan baru.');
  }

  const targetYear = payload.contractYear || 2026;
  const cy = assertYearMutable(targetYear);

  const rawCode = (payload.code || '').trim().toUpperCase();
  const norm = normalizeCode(rawCode);
  if (!rawCode || !norm) {
    throw new DomainError(422, 'INVALID_EQUIPMENT_CODE', 'Kode / No. Seri alat wajib diisi.');
  }
  if (db.equipments.some((e) => e.normalizedCode === norm && e.status === 'ACTIVE')) {
    throw new DomainError(422, 'DUPLICATE_EQUIPMENT_CODE', `Kode alat '${rawCode}' sudah terdaftar.`);
  }

  const et = db.equipmentTypes.find((t) => t.id === payload.equipmentTypeId);
  if (!et) {
    throw new DomainError(422, 'EQUIPMENT_TYPE_NOT_FOUND', 'Jenis alat tidak valid.');
  }

  const area = (payload.area || '').trim();
  if (!area) {
    throw new DomainError(422, 'INVALID_AREA', 'Area / Lokasi alat wajib diisi.');
  }

  const eqName = (payload.name || '').trim() || `${et.name} ${rawCode}`;
  const eqSpec = (payload.spec || '').trim() || `Standar ${et.bidang}`;
  const eqId = `eq-${crypto.randomUUID()}`;

  const eq: Equipment = {
    id: eqId,
    code: rawCode,
    normalizedCode: norm,
    name: eqName,
    equipmentTypeId: et.id,
    equipmentTypeCode: et.code,
    equipmentTypeName: et.name,
    bidang: et.bidang,
    area,
    spec: eqSpec,
    qrToken: `QR-${norm}-${eqId.slice(3, 7).toUpperCase()}`,
    status: 'ACTIVE',
    replacedById: null,
  };
  db.equipments.push(eq);

  const cycleId = `cyc-${targetYear}-${eqId}`;
  const rawCycle: (typeof db.cycles)[number] = {
    id: cycleId,
    equipmentId: eqId,
    equipmentCode: eq.code,
    normalizedCode: eq.normalizedCode,
    equipmentName: eq.name,
    equipmentTypeId: et.id,
    equipmentTypeCode: et.code,
    equipmentTypeName: et.name,
    bidang: et.bidang,
    area: eq.area,
    requiresShutdown: et.requiresShutdown,
    qrToken: eq.qrToken,
    contractYearId: cy.id,
    contractYear: targetYear,
    currentStage: 'NOT_SCHEDULED',
    stageOrder: 1,
    stageEnteredAt: REFERENCE_NOW.toISOString(),
    assignedInspectorId: null,
    assignedInspectorName: null,
    ownerName: defaultInspectorNameForBidang(et.bidang),
    grade: null,
    progressPct: 0,
    isBackfilled: false,
  };
  db.cycles.unshift(rawCycle);

  db.checklists.push(
    {
      id: `chk-${cycleId}-1`,
      cycleId,
      code: 'CHK-INSP',
      label: 'Form Inspeksi & Foto Kategori Wajib',
      required: true,
      stageRequirement: 'INSPECTED',
      status: 'PENDING',
      evidenceDocumentId: null,
      evidenceTitle: null,
      doneByName: null,
      doneAt: null,
    },
    {
      id: `chk-${cycleId}-2`,
      cycleId,
      code: 'CHK-RPT',
      label: 'Laporan Final (Word/Excel & PDF) Terkunci',
      required: true,
      stageRequirement: 'REPORT_FINAL',
      status: 'PENDING',
      evidenceDocumentId: null,
      evidenceTitle: null,
      doneByName: null,
      doneAt: null,
    },
    {
      id: `chk-${cycleId}-3`,
      cycleId,
      code: 'CHK-HARD',
      label: 'Cetak/Jilid & Serah Terima SHE',
      required: true,
      stageRequirement: 'PRINTED_BOUND',
      status: 'PENDING',
      evidenceDocumentId: null,
      evidenceTitle: null,
      doneByName: null,
      doneAt: null,
    }
  );

  db.deliverables.push(
    {
      id: `del-${cycleId}-1`,
      cycleId,
      code: 'DEL-RPT-FINAL',
      label: 'Laporan Final (Word/Excel & PDF)',
      contractRef: 'Pasal 2.1 Ruang Lingkup',
      status: 'PENDING',
      evidenceDocumentId: null,
      evidenceTitle: null,
      doneByName: null,
      doneAt: null,
    },
    {
      id: `del-${cycleId}-2`,
      cycleId,
      code: 'DEL-MS-SUKET',
      label: 'Pencatatan SUKET (Tanpa Scan)',
      contractRef: 'Pasal 2.2 Pengesahan Instansi',
      status: 'PENDING',
      evidenceDocumentId: null,
      evidenceTitle: null,
      doneByName: null,
      doneAt: null,
    },
    {
      id: `del-${cycleId}-3`,
      cycleId,
      code: 'DEL-MS-HANDOVER',
      label: 'Serah Terima Unit SHE PT Semen Padang',
      contractRef: 'Pasal 2.3 Serah Terima',
      status: 'PENDING',
      evidenceDocumentId: null,
      evidenceTitle: null,
      doneByName: null,
      doneAt: null,
    }
  );

  db.stageHistory.push({
    id: `sh-${crypto.randomUUID()}`,
    cycleId,
    fromStage: null,
    toStage: 'NOT_SCHEDULED',
    changedById: user.id,
    changedByName: user.fullName,
    changedAt: REFERENCE_NOW.toISOString(),
    remark: `Alat/pekerjaan baru ditambahkan (${eq.code})`,
  });

  recordAudit(
    user,
    'CREATE_EQUIPMENT_CYCLE',
    'cycle',
    cycleId,
    `Menambahkan alat/pekerjaan baru ${eq.code} (${et.name} · ${area}) pada tahun kontrak ${targetYear}.`
  );
  evaluateDiagnosticRules(targetYear);
  return { equipment: eq, cycle: enrichCycle(rawCycle) };
}

export function generateCyclesForYear(user: User, targetYear: number): { year: number; created: number; skipped: number } {
  if (user.role !== 'ADMIN' && user.role !== 'PM') {
    throw new DomainError(403, 'FORBIDDEN', 'Hanya ADMIN atau PM yang dapat men-generate cycle tahunan.');
  }
  const cy = getContractYearConfig(targetYear);
  const existingEqIds = new Set(db.cycles.filter((c) => c.contractYear === targetYear).map((c) => c.equipmentId));
  let created = 0;
  let skipped = 0;

  for (const eq of db.equipments) {
    if (eq.status !== 'ACTIVE') continue;
    if (existingEqIds.has(eq.id)) {
      skipped++;
      continue;
    }
    const et = db.equipmentTypes.find((t) => t.id === eq.equipmentTypeId);
    const cycId = `cyc-${targetYear}-${eq.id}`;
    db.cycles.push({
      id: cycId,
      equipmentId: eq.id,
      equipmentCode: eq.code,
      normalizedCode: eq.normalizedCode,
      equipmentName: eq.name,
      equipmentTypeId: eq.equipmentTypeId,
      equipmentTypeCode: eq.equipmentTypeCode,
      equipmentTypeName: eq.equipmentTypeName,
      bidang: eq.bidang,
      area: eq.area,
      requiresShutdown: et?.requiresShutdown ?? false,
      qrToken: eq.qrToken,
      contractYearId: cy.id,
      contractYear: targetYear,
      currentStage: 'NOT_SCHEDULED',
      stageOrder: 1,
      stageEnteredAt: REFERENCE_NOW.toISOString(),
      assignedInspectorId: null,
      assignedInspectorName: null,
      ownerName: defaultInspectorNameForBidang(eq.bidang),
      grade: null,
      progressPct: 0,
      isBackfilled: false,
    });
    created++;
  }
  recordAudit(user, 'GENERATE_CYCLES', 'contract_year', cy.id, `Generate cycle tahun ${targetYear}: ${created} dibuat, ${skipped} dilewati (idempoten).`);
  return { year: targetYear, created, skipped };
}

export function updateChecklistOrDeliverable(
  user: User,
  kind: 'checklist' | 'deliverable',
  itemId: string,
  status: ChecklistStatus,
  evidenceDocumentId: string | null,
  naReason?: string
): ChecklistItemRecord | DeliverableItemRecord {
  if (user.role === 'KLIEN') throw new DomainError(403, 'FORBIDDEN', 'KLIEN bersifat read-only.');
  const list = kind === 'checklist' ? db.checklists : db.deliverables;
  const item = list.find((i) => i.id === itemId);
  if (!item) throw new DomainError(404, 'ITEM_NOT_FOUND', 'Item checklist/deliverable tidak ditemukan.');
  if (status === 'NOT_APPLICABLE' && (!naReason || !naReason.trim())) {
    throw new DomainError(422, 'NA_REASON_REQUIRED', 'Alasan wajib diisi saat menandai item sebagai N/A.');
  }
  const evDoc = evidenceDocumentId ? db.documents.find((d) => d.id === evidenceDocumentId) : null;
  item.status = status;
  item.evidenceDocumentId = evDoc?.id || null;
  item.evidenceTitle = evDoc?.namaBaku || evDoc?.title || null;
  item.doneByName = status === 'DONE' ? user.fullName : null;
  item.doneAt = status === 'DONE' ? REFERENCE_NOW.toISOString() : null;
  item.naReason = status === 'NOT_APPLICABLE' ? naReason?.trim() : undefined;
  recordAudit(user, 'UPDATE_COMPLETENESS_ITEM', kind, item.id, `${item.code} diubah menjadi ${status}.`);
  return item;
}

export function createUserAccount(
  actor: User,
  payload: { username: string; email: string; fullName: string; role: Role; password: string; mustChangePassword?: boolean }
): User {
  if (actor.role !== 'ADMIN') {
    throw new DomainError(403, 'FORBIDDEN', 'Hanya ADMIN yang berwenang membuat akun pengguna.');
  }
  if (!payload.password || payload.password.length < 10) {
    throw new DomainError(422, 'PASSWORD_TOO_SHORT', 'Kata sandi baru minimal 10 karakter.');
  }
  if (
    db.users.some(
      (u) =>
        u.username.toLowerCase() === payload.username.trim().toLowerCase() ||
        u.email.toLowerCase() === payload.email.trim().toLowerCase()
    )
  ) {
    throw new DomainError(409, 'DUPLICATE_USER', 'Username atau email sudah terdaftar.');
  }
  const hashed = hashPassword(payload.password);
  const newUser: UserWithAuth = {
    id: `usr-${crypto.randomUUID()}`,
    username: payload.username.trim(),
    email: payload.email.trim().toLowerCase(),
    fullName: payload.fullName.trim(),
    role: payload.role,
    status: 'ACTIVE',
    mustChangePassword: payload.mustChangePassword ?? true,
    passwordHash: hashed.hash,
    passwordSalt: hashed.salt,
    failedLoginAttempts: 0,
    lockedUntil: null,
  };
  db.users.push(newUser);
  recordAudit(actor, 'CREATE_USER', 'user', newUser.id, `Membuat akun ${newUser.username} (${newUser.role}).`);
  return sanitizeUser(newUser);
}

export function registerPublicAccount(
  payload: { fullName: string; username: string; email: string; password: string },
  ip = '127.0.0.1'
): { token: string; user: User } {
  const now = Date.now();
  const ipEntry = registerAttemptsByIp.get(ip);
  if (ipEntry && ipEntry.resetAt > now && ipEntry.count >= 10) {
    throw new DomainError(429, 'RATE_LIMITED', 'Terlalu banyak pendaftaran dari IP ini. Silakan coba lagi nanti.');
  }

  const fullName = payload.fullName.trim();
  const username = payload.username.trim();
  const email = payload.email.trim().toLowerCase();
  const password = payload.password;

  if (fullName.length < 2 || fullName.length > 100) {
    throw new DomainError(422, 'INVALID_FULL_NAME', 'Nama lengkap harus 2 sampai 100 karakter.');
  }
  if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) {
    throw new DomainError(
      422,
      'INVALID_USERNAME',
      'Username harus 3–40 karakter dan hanya boleh huruf, angka, titik, garis bawah, atau tanda hubung.'
    );
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new DomainError(422, 'INVALID_EMAIL', 'Format email tidak valid.');
  }
  if (!password || password.length < 10 || password.length > 128) {
    throw new DomainError(422, 'PASSWORD_TOO_SHORT', 'Kata sandi minimal 10 karakter.');
  }

  if (
    db.users.some(
      (u) => u.username.toLowerCase() === username.toLowerCase() || u.email.toLowerCase() === email
    )
  ) {
    throw new DomainError(409, 'DUPLICATE_USER', 'Username atau email sudah terdaftar.');
  }

  registerAttemptsByIp.set(ip, {
    count: (ipEntry && ipEntry.resetAt > now ? ipEntry.count : 0) + 1,
    resetAt: now + 15 * 60 * 1000,
  });

  const hashed = hashPassword(password);
  const newUser: UserWithAuth = {
    id: `usr-${crypto.randomUUID()}`,
    username,
    email,
    fullName,
    role: 'KLIEN',
    status: 'ACTIVE',
    mustChangePassword: false,
    passwordHash: hashed.hash,
    passwordSalt: hashed.salt,
    failedLoginAttempts: 0,
    lockedUntil: null,
  };
  db.users.push(newUser);
  const sanitized = sanitizeUser(newUser);
  const token = signToken({ sub: newUser.id, role: newUser.role });
  recordAudit(
    sanitized,
    'REGISTER_USER',
    'user',
    newUser.id,
    `Pendaftaran akun mandiri ${newUser.username} (${newUser.role}).`,
    undefined,
    undefined,
    ip
  );
  return { token, user: sanitized };
}

export function generateSignedDownloadToken(user: User, docId: string, versionId?: string): string {
  const doc = db.documents.find((d) => d.id === docId);
  if (!doc) throw new DomainError(404, 'DOC_NOT_FOUND', 'Dokumen tidak ditemukan.');
  if (user.role === 'KLIEN' && (!doc.cycleId || doc.status !== 'FINAL' || !doc.cycleHandedOver)) {
    throw new DomainError(403, 'FORBIDDEN', 'KLIEN hanya dapat mengunduh dokumen FINAL yang berstatus DISERAHKAN.');
  }
  if (user.role === 'INSPEKTOR') {
    const cyc = doc.cycleId ? db.cycles.find((c) => c.id === doc.cycleId) : null;
    if (!cyc || cyc.assignedInspectorId !== user.id) {
      throw new DomainError(403, 'FORBIDDEN', 'Anda tidak memiliki izin mengunduh dokumen alat lain.');
    }
  }
  recordAudit(user, 'REQUEST_DOWNLOAD', 'document', doc.id, `Membuat tautan unduh aman untuk ${doc.namaBaku || doc.title}.`);
  return signToken({ docId, versionId: versionId || null, uid: user.id }, 300);
}

export function extractGoogleDriveFileId(url: string): string | undefined {
  const m1 = url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (m1?.[1]) return m1[1];
  const m2 = url.match(/\/(?:spreadsheets|document|presentation)\/d\/([a-zA-Z0-9_-]+)/);
  if (m2?.[1]) return m2[1];
  const m3 = url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (m3?.[1]) return m3[1];
  return undefined;
}

export function linkGoogleDriveDocument(
  user: User,
  payload: {
    cycleId?: string | null;
    documentId?: string;
    category: DocumentCategory;
    photoCategory?: PhotoCategory;
    title?: string;
    driveUrl: string;
    driveFileId?: string;
    fileName?: string;
    notes?: string;
    year?: number;
  }
): { status: 'AUTO_MAPPED' | 'INBOX'; document: DocumentRecord } {
  if (user.role === 'KLIEN') {
    throw new DomainError(403, 'FORBIDDEN', 'KLIEN tidak diperbolehkan menautkan lampiran.');
  }

  const rawUrl = (payload.driveUrl || '').trim();
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new DomainError(422, 'INVALID_DRIVE_URL', 'Link Google Drive tidak valid. Harus diawali https://');
  }
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new DomainError(422, 'INVALID_DRIVE_URL', 'Link Google Drive harus menggunakan protokol http/https.');
  }

  const driveFileId = payload.driveFileId?.trim() || extractGoogleDriveFileId(rawUrl);
  const category = payload.category || 'LAP-DRAFT';
  const targetCycle = payload.cycleId ? db.cycles.find((c) => c.id === payload.cycleId) || null : null;

  if (payload.cycleId && !targetCycle) {
    throw new DomainError(404, 'CYCLE_NOT_FOUND', 'Inspection cycle tidak ditemukan.');
  }
  if (targetCycle) {
    assertYearMutable(targetCycle.contractYear);
    if (user.role === 'INSPEKTOR' && targetCycle.assignedInspectorId !== user.id) {
      throw new DomainError(403, 'FORBIDDEN', 'Inspektor hanya dapat menautkan dokumen untuk cycle yang ditugaskan.');
    }
  }

  const fallbackExt = category === 'FOTO' ? 'jpg' : category === 'LAP-FINAL-XLS' ? 'xlsx' : category === 'LAP-FINAL-WORD' ? 'docx' : 'pdf';
  const displayFileName =
    payload.fileName?.trim() ||
    payload.title?.trim() ||
    `drive_${driveFileId || 'link'}.${fallbackExt}`;
  const fileHash = crypto.createHash('sha256').update(`${rawUrl}:${Date.now()}`).digest('hex');

  if (!targetCycle) {
    const inboxDoc: DocumentRecord = {
      id: `doc-inbox-${crypto.randomUUID()}`,
      cycleId: null,
      equipmentCode: null,
      equipmentName: null,
      equipmentTypeCode: null,
      equipmentTypeName: null,
      area: null,
      bidang: null,
      contractYear: payload.year || 2026,
      category,
      photoCategory: payload.photoCategory,
      title: payload.title?.trim() || displayFileName,
      namaBaku: null,
      namaAsli: displayFileName,
      logicalPath: `/KONTRAK-RU-2024-2026/_inbox/${displayFileName}`,
      currentVersion: 1,
      status: 'DRAFT',
      uploadedById: user.id,
      uploadedByName: user.fullName,
      uploadedAt: REFERENCE_NOW.toISOString(),
      reviewerName: null,
      reviewedAt: null,
      cycleHandedOver: false,
      driveUrl: rawUrl,
      driveFileId,
      versions: [
        {
          id: `ver-${crypto.randomUUID()}`,
          documentId: '',
          versionNumber: 1,
          fileName: displayFileName,
          namaBaku: null,
          mimeType: 'text/uri-list',
          sizeBytes: 0,
          fileHash,
          uploadedById: user.id,
          uploadedByName: user.fullName,
          uploadedAt: REFERENCE_NOW.toISOString(),
          status: 'DRAFT',
          revisionNote: payload.notes,
          driveUrl: rawUrl,
          driveFileId,
          isCurrent: true,
        },
      ],
      reviews: [],
    };
    inboxDoc.versions[0].documentId = inboxDoc.id;
    db.documents.unshift(inboxDoc);
    recordAudit(user, 'LINK_DRIVE_DOCUMENT', 'document', inboxDoc.id, `Menautkan link Google Drive ke Inbox: ${rawUrl}`);
    evaluateDiagnosticRules(inboxDoc.contractYear);
    return { status: 'INBOX', document: inboxDoc };
  }

  const existingDoc = payload.documentId
    ? db.documents.find((d) => d.id === payload.documentId)
    : category !== 'FOTO'
    ? db.documents.find((d) => d.cycleId === targetCycle.id && d.category === category && d.status !== 'SUPERSEDED')
    : undefined;

  if (existingDoc) {
    if (existingDoc.status === 'FINAL') {
      throw new DomainError(
        409,
        'DOCUMENT_FINAL_LOCKED',
        'Dokumen berstatus FINAL terkunci. Gunakan prosedur koreksi resmi oleh PM.'
      );
    }
    const nextVer = existingDoc.versions.length + 1;
    const namaBaku = buildNamaBaku(
      targetCycle.equipmentCode,
      targetCycle.contractYear,
      category,
      nextVer,
      fallbackExt,
      payload.photoCategory
    );
    existingDoc.versions.forEach((v) => {
      v.isCurrent = false;
      if (v.status !== 'REVISION_REQUIRED') v.status = 'SUPERSEDED';
    });
    existingDoc.versions.push({
      id: `ver-${crypto.randomUUID()}`,
      documentId: existingDoc.id,
      versionNumber: nextVer,
      fileName: displayFileName,
      namaBaku,
      mimeType: 'text/uri-list',
      sizeBytes: 0,
      fileHash,
      uploadedById: user.id,
      uploadedByName: user.fullName,
      uploadedAt: REFERENCE_NOW.toISOString(),
      status: 'DRAFT',
      revisionNote: payload.notes,
      driveUrl: rawUrl,
      driveFileId,
      isCurrent: true,
    });
    existingDoc.currentVersion = nextVer;
    existingDoc.namaBaku = namaBaku;
    existingDoc.namaAsli = displayFileName;
    if (payload.title?.trim()) existingDoc.title = payload.title.trim();
    existingDoc.logicalPath = buildLogicalPath(
      db.contracts[0].contractNumber,
      targetCycle.contractYear,
      targetCycle.equipmentTypeCode,
      targetCycle.equipmentCode,
      category,
      namaBaku
    );
    existingDoc.status = 'DRAFT';
    existingDoc.uploadedById = user.id;
    existingDoc.uploadedByName = user.fullName;
    existingDoc.uploadedAt = REFERENCE_NOW.toISOString();
    existingDoc.driveUrl = rawUrl;
    existingDoc.driveFileId = driveFileId;

    recordAudit(user, 'LINK_DRIVE_DOCUMENT', 'document', existingDoc.id, `Memperbarui versi v${String(nextVer).padStart(2, '0')} dengan link Google Drive (${rawUrl}).`);
    evaluateDiagnosticRules(targetCycle.contractYear);
    return { status: 'AUTO_MAPPED', document: existingDoc };
  }

  const photoSeq =
    category === 'FOTO'
      ? db.documents.filter(
          (d) =>
            d.cycleId === targetCycle.id &&
            d.category === 'FOTO' &&
            (d.photoCategory || 'UMUM') === (payload.photoCategory || 'UMUM')
        ).length + 1
      : 1;
  const namaBaku = buildNamaBaku(
    targetCycle.equipmentCode,
    targetCycle.contractYear,
    category,
    1,
    fallbackExt,
    payload.photoCategory,
    photoSeq
  );
  const docId = `doc-${crypto.randomUUID()}`;
  const newDoc: DocumentRecord = {
    id: docId,
    cycleId: targetCycle.id,
    equipmentCode: targetCycle.equipmentCode,
    equipmentName: targetCycle.equipmentName,
    equipmentTypeCode: targetCycle.equipmentTypeCode,
    equipmentTypeName: targetCycle.equipmentTypeName,
    area: targetCycle.area,
    bidang: targetCycle.bidang,
    contractYear: targetCycle.contractYear,
    category,
    photoCategory: category === 'FOTO' ? payload.photoCategory || 'UMUM' : undefined,
    title: payload.title?.trim() || `${category} ${targetCycle.equipmentCode}`,
    namaBaku,
    namaAsli: displayFileName,
    logicalPath: buildLogicalPath(
      db.contracts[0].contractNumber,
      targetCycle.contractYear,
      targetCycle.equipmentTypeCode,
      targetCycle.equipmentCode,
      category,
      namaBaku
    ),
    currentVersion: 1,
    status: 'DRAFT',
    uploadedById: user.id,
    uploadedByName: user.fullName,
    uploadedAt: REFERENCE_NOW.toISOString(),
    reviewerName: null,
    reviewedAt: null,
    cycleHandedOver: targetCycle.currentStage === 'HANDED_OVER',
    driveUrl: rawUrl,
    driveFileId,
    versions: [
      {
        id: `ver-${crypto.randomUUID()}`,
        documentId: docId,
        versionNumber: 1,
        fileName: displayFileName,
        namaBaku,
        mimeType: 'text/uri-list',
        sizeBytes: 0,
        fileHash,
        uploadedById: user.id,
        uploadedByName: user.fullName,
        uploadedAt: REFERENCE_NOW.toISOString(),
        status: 'DRAFT',
        revisionNote: payload.notes,
        driveUrl: rawUrl,
        driveFileId,
        isCurrent: true,
      },
    ],
    reviews: [],
  };
  db.documents.unshift(newDoc);
  recordAudit(user, 'LINK_DRIVE_DOCUMENT', 'document', docId, `Menautkan link Google Drive ${namaBaku} pada ${targetCycle.equipmentCode}.`);
  evaluateDiagnosticRules(targetCycle.contractYear);
  return { status: 'AUTO_MAPPED', document: newDoc };
}

export function getSheetsExportPayload(year?: number): SheetsExportPayload {
  const targetYear = year || 2026;
  const cycles = db.cycles.filter((c) => !year || c.contractYear === year);
  const cycleIdSet = new Set(cycles.map((c) => c.id));
  const schedules = db.schedules.filter((s) => cycleIdSet.has(s.cycleId));
  const milestones = db.milestones.filter((m) => cycleIdSet.has(m.cycleId));
  const documents = db.documents.filter((d) => !year || d.contractYear === year);
  const findings = db.findings.filter((f) => cycleIdSet.has(f.cycleId));

  // Tab 1: Rekap_Jenis_Alat
  const rekapRows: Array<Array<string | number>> = [
    ['No', 'Jenis Alat', 'Jumlah', 'Sudah Di Inspeksi', 'Laporan Selesai', 'SUKET', 'Fotocopy/Jilid', 'Diserahkan'],
  ];
  const byType = new Map<
    string,
    { name: string; total: number; inspected: number; reportDone: number; suket: number; printed: number; handedOver: number }
  >();
  cycles.forEach((c) => {
    const entry = byType.get(c.equipmentTypeName) || {
      name: c.equipmentTypeName,
      total: 0,
      inspected: 0,
      reportDone: 0,
      suket: 0,
      printed: 0,
      handedOver: 0,
    };
    entry.total += 1;
    const ord = STAGE_METADATA[c.currentStage].order;
    if (!STAGE_METADATA[c.currentStage].isSpecial) {
      if (ord >= 3) entry.inspected += 1;
      if (ord >= 6) entry.reportDone += 1;
      if (ord >= 8) entry.suket += 1;
      if (ord >= 9) entry.printed += 1;
      if (ord >= 10) entry.handedOver += 1;
    }
    byType.set(c.equipmentTypeName, entry);
  });
  let idx = 1;
  let sumTotal = 0;
  let sumInsp = 0;
  let sumRpt = 0;
  let sumSuket = 0;
  let sumPrint = 0;
  let sumHand = 0;
  Array.from(byType.values()).forEach((row) => {
    rekapRows.push([idx++, row.name, row.total, row.inspected, row.reportDone, row.suket, row.printed, row.handedOver]);
    sumTotal += row.total;
    sumInsp += row.inspected;
    sumRpt += row.reportDone;
    sumSuket += row.suket;
    sumPrint += row.printed;
    sumHand += row.handedOver;
  });
  rekapRows.push(['', 'TOTAL', sumTotal, sumInsp, sumRpt, sumSuket, sumPrint, sumHand]);

  // Tab 2: Pipeline_Pekerjaan
  const pipelineRows: Array<Array<string | number>> = [
    [
      'Cycle ID',
      'Kode / No Seri',
      'Nama Alat',
      'Jenis Alat',
      'Bidang',
      'Lokasi / Area',
      'Tahun Kontrak',
      'Kode Tahap',
      'Tahap Saat Ini',
      'Progres (%)',
      'PIC / Inspektor',
      'Status Aging',
    ],
  ];
  cycles.forEach((c) => {
    const enriched = enrichCycle(c);
    pipelineRows.push([
      c.id,
      c.equipmentCode,
      c.equipmentName,
      c.equipmentTypeName,
      c.bidang,
      c.area,
      c.contractYear,
      c.currentStage,
      STAGE_METADATA[c.currentStage].label,
      c.progressPct,
      c.assignedInspectorName || c.ownerName || '',
      enriched.agingStatus,
    ]);
  });

  // Tab 3: Jadwal_Inspeksi
  const scheduleRows: Array<Array<string | number>> = [
    ['Schedule ID', 'Cycle ID', 'Kode Alat', 'Jenis Alat', 'Area', 'Mulai WIB', 'Selesai WIB', 'Inspektor', 'Disnaker', 'Status', 'Alasan'],
  ];
  schedules.forEach((s) => {
    scheduleRows.push([
      s.id,
      s.cycleId,
      s.equipmentCode,
      s.equipmentTypeName,
      s.area,
      s.plannedStart,
      s.plannedEnd,
      s.inspectorName,
      s.disnakerAttendance,
      s.status,
      s.reasonCode ? `${s.reasonCode} ${s.overrideRemark || s.notes || ''}`.trim() : s.notes || '',
    ]);
  });

  // Tab 4: Milestone_7_10
  const milestoneRows: Array<Array<string | number>> = [
    ['Milestone ID', 'Cycle ID', 'Kode Alat', 'Jenis Milestone', 'Tanggal', 'Nomor Surat / SUKET', 'Penerima', 'Masa Berlaku', 'PIC', 'Catatan'],
  ];
  milestones.forEach((m) => {
    const cyc = db.cycles.find((c) => c.id === m.cycleId);
    milestoneRows.push([
      m.id,
      m.cycleId,
      cyc?.equipmentCode || '',
      m.type,
      m.date,
      m.number || '',
      m.recipient || '',
      m.expiryDate || '',
      m.picName || '',
      m.notes || '',
    ]);
  });

  // Tab 5: Dokumen_Link_Drive
  const docRows: Array<Array<string | number>> = [
    ['Doc ID', 'Cycle ID', 'Kode Alat', 'Kategori', 'Judul', 'Nama Baku', 'Status', 'Link Google Drive', 'Pengunggah', 'Tanggal'],
  ];
  documents.forEach((d) => {
    docRows.push([
      d.id,
      d.cycleId || '',
      d.equipmentCode || '',
      d.category,
      d.title,
      d.namaBaku || d.namaAsli,
      d.status,
      d.driveUrl || '',
      d.uploadedByName,
      d.uploadedAt,
    ]);
  });

  // Tab 6: Temuan_K3
  const findingRows: Array<Array<string | number>> = [
    ['Finding ID', 'Cycle ID', 'Kode Alat', 'Kategori', 'Severity', 'Status', 'Deskripsi', 'Rekomendasi', 'Due Date'],
  ];
  findings.forEach((f) => {
    findingRows.push([
      f.id,
      f.cycleId,
      f.equipmentCode,
      f.category,
      f.severity,
      f.status,
      f.description,
      f.recommendation,
      f.dueDate,
    ]);
  });

  const tabs: SheetsDbTabPayload[] = [
    { title: 'Rekap_Jenis_Alat', rows: rekapRows },
    { title: 'Pipeline_Pekerjaan', rows: pipelineRows },
    { title: 'Jadwal_Inspeksi', rows: scheduleRows },
    { title: 'Milestone_7_10', rows: milestoneRows },
    { title: 'Dokumen_Link_Drive', rows: docRows },
    { title: 'Temuan_K3', rows: findingRows },
  ];

  return {
    year: targetYear,
    generatedAt: new Date().toISOString(),
    tabs,
    counts: {
      equipmentCycles: cycles.length,
      schedules: schedules.length,
      milestones: milestones.length,
      documents: documents.length,
      findings: findings.length,
    },
  };
}

export function importSheetsPayload(
  user: User,
  tabs: Record<string, string[][]>,
  defaultYear = 2026
): SheetsImportResult {
  if (user.role === 'KLIEN') {
    throw new DomainError(403, 'FORBIDDEN', 'KLIEN tidak diperbolehkan mengimpor data dari Google Sheets.');
  }

  let updatedCycles = 0;
  let createdCycles = 0;
  let updatedDocuments = 0;
  let createdDriveLinks = 0;
  let createdMilestones = 0;
  let createdFindings = 0;

  // 1. Pipeline_Pekerjaan
  const pipeRows = tabs['Pipeline_Pekerjaan'] || [];
  for (let i = 1; i < pipeRows.length; i++) {
    const r = pipeRows[i] || [];
    const cycleId = String(r[0] || '').trim();
    const code = String(r[1] || '').trim();
    const eqName = String(r[2] || '').trim();
    const eqTypeName = String(r[3] || '').trim();
    const bidang = String(r[4] || '').trim();
    const area = String(r[5] || '').trim();
    const rowYear = Number(r[6] || defaultYear) || defaultYear;
    const rawStageCode = String(r[7] || '').trim() as PipelineStage;
    const picName = String(r[10] || '').trim();

    if (!cycleId && !code) continue;

    let cyc =
      (cycleId ? db.cycles.find((c) => c.id === cycleId) : undefined) ||
      (code ? db.cycles.find((c) => normalizeCode(c.equipmentCode) === normalizeCode(code) && c.contractYear === rowYear) : undefined);

    if (!cyc && code) {
      const matchedType =
        db.equipmentTypes.find((t) => t.name.toLowerCase() === eqTypeName.toLowerCase()) ||
        db.equipmentTypes[0];
      if (matchedType) {
        try {
          const created = createEquipmentWithCycle(user, {
            code,
            name: eqName || `${matchedType.name} ${code}`,
            equipmentTypeId: matchedType.id,
            area: area || 'Indarung IV',
            contractYear: rowYear,
          });
          cyc = db.cycles.find((c) => c.id === created.cycle.id) || created.cycle;
          createdCycles += 1;
        } catch {
          // Skip duplicate/invalid
        }
      }
    }

    if (cyc) {
      let touched = false;
      if (rawStageCode && STAGE_METADATA[rawStageCode] && cyc.currentStage !== rawStageCode) {
        const prev = cyc.currentStage;
        cyc.currentStage = rawStageCode;
        cyc.stageOrder = STAGE_METADATA[rawStageCode].order;
        cyc.progressPct = STAGE_METADATA[rawStageCode].defaultWeight;
        cyc.stageEnteredAt = new Date().toISOString();
        db.stageHistory.push({
          id: `sh-${crypto.randomUUID()}`,
          cycleId: cyc.id,
          fromStage: prev,
          toStage: rawStageCode,
          changedById: user.id,
          changedByName: user.fullName,
          changedAt: new Date().toISOString(),
          remark: 'Sinkronisasi tahap dari Google Sheets.',
        });
        touched = true;
      }
      if (picName && cyc.ownerName !== picName) {
        cyc.ownerName = picName;
        touched = true;
      }
      if (touched) updatedCycles += 1;
    }
  }

  // 2. Dokumen_Link_Drive
  const docRows = tabs['Dokumen_Link_Drive'] || [];
  for (let i = 1; i < docRows.length; i++) {
    const r = docRows[i] || [];
    const docId = String(r[0] || '').trim();
    const rowCycleId = String(r[1] || '').trim();
    const rowCode = String(r[2] || '').trim();
    const rowCat = (String(r[3] || 'LAP-DRAFT').trim() || 'LAP-DRAFT') as DocumentCategory;
    const rowTitle = String(r[4] || '').trim();
    const rowDriveUrl = String(r[7] || '').trim();
    if (!rowDriveUrl || !/^https?:\/\//i.test(rowDriveUrl)) continue;

    const existingDoc = docId ? db.documents.find((d) => d.id === docId) : undefined;
    if (existingDoc) {
      if (existingDoc.driveUrl !== rowDriveUrl) {
        existingDoc.driveUrl = rowDriveUrl;
        existingDoc.driveFileId = extractGoogleDriveFileId(rowDriveUrl);
        const cur = existingDoc.versions.find((v) => v.isCurrent);
        if (cur) {
          cur.driveUrl = rowDriveUrl;
          cur.driveFileId = existingDoc.driveFileId;
        }
        updatedDocuments += 1;
      }
      continue;
    }

    const matchedCycle =
      (rowCycleId ? db.cycles.find((c) => c.id === rowCycleId) : undefined) ||
      (rowCode ? db.cycles.find((c) => normalizeCode(c.equipmentCode) === normalizeCode(rowCode) && c.contractYear === defaultYear) : undefined);

    try {
      linkGoogleDriveDocument(user, {
        cycleId: matchedCycle?.id || null,
        category: rowCat,
        title: rowTitle || undefined,
        driveUrl: rowDriveUrl,
        year: defaultYear,
      });
      createdDriveLinks += 1;
    } catch {
      // Skip invalid URL or permission row
    }
  }

  // 3. Milestone_7_10
  const msRows = tabs['Milestone_7_10'] || [];
  for (let i = 1; i < msRows.length; i++) {
    const r = msRows[i] || [];
    const msId = String(r[0] || '').trim();
    const rowCycleId = String(r[1] || '').trim();
    const rowCode = String(r[2] || '').trim();
    const msType = String(r[3] || '').trim() as MilestoneType;
    const msDate = String(r[4] || '').trim();
    const msNum = String(r[5] || '').trim();
    const msRec = String(r[6] || '').trim();
    const msExp = String(r[7] || '').trim();
    const msNotes = String(r[9] || '').trim();

    if (!msType || !msDate) continue;
    const matchedCycle =
      (rowCycleId ? db.cycles.find((c) => c.id === rowCycleId) : undefined) ||
      (rowCode ? db.cycles.find((c) => normalizeCode(c.equipmentCode) === normalizeCode(rowCode) && c.contractYear === defaultYear) : undefined);
    if (!matchedCycle) continue;

    const exists = db.milestones.find(
      (m) => (msId && m.id === msId) || (m.cycleId === matchedCycle.id && m.type === msType)
    );
    if (!exists && ['SUBMITTED_TO_AUTHORITY', 'SUKET_ISSUED', 'PRINTED_BOUND', 'HANDED_OVER'].includes(msType)) {
      db.milestones.push({
        id: msId || `ms-${crypto.randomUUID()}`,
        cycleId: matchedCycle.id,
        type: msType,
        date: msDate,
        number: msNum || '-',
        recipient: msRec || undefined,
        expiryDate: msExp || undefined,
        picId: user.id,
        picName: user.fullName,
        notes: msNotes || '',
        createdAt: new Date().toISOString(),
      });
      createdMilestones += 1;
    }
  }

  // 4. Temuan_K3
  const fRows = tabs['Temuan_K3'] || [];
  for (let i = 1; i < fRows.length; i++) {
    const r = fRows[i] || [];
    const fId = String(r[0] || '').trim();
    const rowCycleId = String(r[1] || '').trim();
    const rowCode = String(r[2] || '').trim();
    const cat = String(r[3] || 'Administrasi K3').trim();
    const sev = (String(r[4] || 'MEDIUM').trim() as FindingRecord['severity']);
    const status = (String(r[5] || 'OPEN').trim() as FindingRecord['status']);
    const desc = String(r[6] || '').trim();
    const rec = String(r[7] || '').trim();
    const due = String(r[8] || '2026-12-30').trim();
    if (!desc) continue;

    if (fId && db.findings.some((f) => f.id === fId)) continue;
    const matchedCycle =
      (rowCycleId ? db.cycles.find((c) => c.id === rowCycleId) : undefined) ||
      (rowCode ? db.cycles.find((c) => normalizeCode(c.equipmentCode) === normalizeCode(rowCode) && c.contractYear === defaultYear) : undefined);
    if (!matchedCycle) continue;

    db.findings.unshift({
      id: fId || `fnd-${crypto.randomUUID()}`,
      cycleId: matchedCycle.id,
      equipmentId: matchedCycle.equipmentId,
      equipmentCode: matchedCycle.equipmentCode,
      equipmentTypeName: matchedCycle.equipmentTypeName,
      area: matchedCycle.area,
      contractYear: matchedCycle.contractYear,
      category: cat,
      severity: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].includes(sev) ? sev : 'MEDIUM',
      status: ['OPEN', 'IN_PROGRESS', 'CLOSED', 'CARRIED_OVER'].includes(status) ? status : 'OPEN',
      description: desc,
      recommendation: rec || 'Tindak lanjut sesuai rekomendasi tim K3.',
      dueDate: due,
      recurringOfId: null,
      createdByName: user.fullName,
      createdAt: new Date().toISOString(),
    });
    createdFindings += 1;
  }

  evaluateDiagnosticRules(defaultYear);
  recordAudit(
    user,
    'IMPORT_FROM_GOOGLE_SHEETS',
    'google_sheets',
    'spreadsheet',
    `Impor Google Sheets: ${updatedCycles} cycle diperbarui, ${createdCycles} cycle baru, ${createdDriveLinks} link Drive baru.`
  );

  return {
    updatedCycles,
    createdCycles,
    updatedDocuments,
    createdDriveLinks,
    createdMilestones,
    createdFindings,
    importedAt: new Date().toISOString(),
  };
}

// ==========================================
// BREVET EXPIRY REMINDER & SCHEDULING LINK
// ==========================================
const BREVET_WARNING_THRESHOLD_DAYS = 60;

function diffYmdDays(fromYmd: string, toYmd: string): number {
  const fromMs = new Date(`${fromYmd.slice(0, 10)}T00:00:00Z`).getTime();
  const toMs = new Date(`${toYmd.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) return 0;
  return Math.round((toMs - fromMs) / 86400000);
}

export function getBrevetReminders(year?: number): BrevetRemindersPayload {
  const refDate = REFERENCE_NOW.toISOString().slice(0, 10);
  const inspectors = db.users
    .filter((u) => u.role === 'INSPEKTOR' && u.status === 'ACTIVE')
    .map((u) => ({ id: u.id, fullName: u.fullName, username: u.username }));
  const inspectorById = new Map(inspectors.map((i) => [i.id, i]));
  const bidangOptions = Array.from(new Set(db.equipmentTypes.map((et) => et.bidang))).sort();

  const items: BrevetReminderItem[] = [];
  for (const comp of db.competencies) {
    const insp = inspectorById.get(comp.userId);
    if (!insp) continue;

    const daysRemaining = diffYmdDays(refDate, comp.validTo);
    const status: BrevetReminderStatus =
      daysRemaining < 0 ? 'EXPIRED' : daysRemaining <= BREVET_WARNING_THRESHOLD_DAYS ? 'EXPIRING_SOON' : 'ACTIVE';

    const activeSchedulesForComp = db.schedules.filter(
      (s) =>
        s.inspectorId === comp.userId &&
        s.bidang === comp.bidang &&
        (year ? s.contractYear === year : true) &&
        s.status !== 'CANCELLED' &&
        s.status !== 'COMPLETED'
    );

    const affectedSchedules: BrevetAffectedSchedule[] = [];
    for (const sch of activeSchedulesForComp) {
      const schDate = sch.plannedStart.slice(0, 10);
      const schGapDays = diffYmdDays(schDate, comp.validTo);
      if (schGapDays < 0) {
        affectedSchedules.push({
          scheduleId: sch.id,
          cycleId: sch.cycleId,
          equipmentCode: sch.equipmentCode,
          equipmentName: sch.equipmentName,
          area: sch.area,
          plannedStart: sch.plannedStart,
          status: sch.status,
          conflictType: 'EXPIRED_BEFORE_SCHEDULE',
        });
      } else if (status !== 'ACTIVE' || schGapDays <= BREVET_WARNING_THRESHOLD_DAYS) {
        affectedSchedules.push({
          scheduleId: sch.id,
          cycleId: sch.cycleId,
          equipmentCode: sch.equipmentCode,
          equipmentName: sch.equipmentName,
          area: sch.area,
          plannedStart: sch.plannedStart,
          status: sch.status,
          conflictType: 'EXPIRING_SOON',
        });
      }
    }

    items.push({
      id: comp.id,
      userId: comp.userId,
      inspectorName: insp.fullName,
      inspectorUsername: insp.username,
      bidang: comp.bidang,
      appointmentNumber: comp.appointmentNumber,
      validFrom: comp.validFrom,
      validTo: comp.validTo,
      daysRemaining,
      status,
      activeScheduleCount: activeSchedulesForComp.length,
      affectedScheduleCount: affectedSchedules.length,
      affectedSchedules,
      schedulingBlocked: status === 'EXPIRED',
    });
  }

  const statusRank: Record<BrevetReminderStatus, number> = {
    EXPIRED: 0,
    EXPIRING_SOON: 1,
    ACTIVE: 2,
  };
  items.sort((a, b) => {
    const rankDiff = statusRank[a.status] - statusRank[b.status];
    if (rankDiff !== 0) return rankDiff;
    if (a.daysRemaining !== b.daysRemaining) return a.daysRemaining - b.daysRemaining;
    return a.inspectorName.localeCompare(b.inspectorName);
  });

  const uniqueAffectedScheduleIds = new Set(items.flatMap((i) => i.affectedSchedules.map((s) => s.scheduleId)));

  return {
    year: year || 2026,
    referenceDate: refDate,
    warningThresholdDays: BREVET_WARNING_THRESHOLD_DAYS,
    summary: {
      total: items.length,
      expired: items.filter((i) => i.status === 'EXPIRED').length,
      expiringSoon: items.filter((i) => i.status === 'EXPIRING_SOON').length,
      active: items.filter((i) => i.status === 'ACTIVE').length,
      affectedSchedules: uniqueAffectedScheduleIds.size,
    },
    items,
    inspectors,
    bidangOptions,
  };
}

export function upsertBrevetCompetency(
  actor: User,
  payload: {
    id?: string;
    userId: string;
    bidang: string;
    appointmentNumber: string;
    validFrom: string;
    validTo: string;
  }
): UserCompetency {
  if (actor.role !== 'ADMIN' && actor.role !== 'PM' && actor.role !== 'KOORDINATOR') {
    throw new DomainError(403, 'FORBIDDEN', 'Hanya ADMIN, PM, atau KOORDINATOR yang dapat memperbarui brevet SKP.');
  }
  const insp = db.users.find((u) => u.id === payload.userId && u.role === 'INSPEKTOR' && u.status === 'ACTIVE');
  if (!insp) {
    throw new DomainError(404, 'INSPECTOR_NOT_FOUND', 'Inspektor aktif tidak ditemukan.');
  }
  const bidang = (payload.bidang || '').trim();
  const appointmentNumber = (payload.appointmentNumber || '').trim();
  const validFrom = (payload.validFrom || '').trim();
  const validTo = (payload.validTo || '').trim();
  if (!bidang || !appointmentNumber || !validFrom || !validTo) {
    throw new DomainError(422, 'INVALID_BREVET_INPUT', 'Bidang, nomor SKP/brevet, tanggal terbit, dan masa berlaku wajib diisi.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(validFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(validTo) || validTo < validFrom) {
    throw new DomainError(422, 'INVALID_DATE_RANGE', 'Tanggal berlaku akhir harus lebih besar atau sama dengan tanggal terbit.');
  }

  if (payload.id) {
    const existing = db.competencies.find((c) => c.id === payload.id);
    if (!existing) {
      throw new DomainError(404, 'BREVET_NOT_FOUND', 'Data brevet SKP tidak ditemukan.');
    }
    const before = `${existing.appointmentNumber} (${existing.validFrom} s.d. ${existing.validTo})`;
    existing.userId = insp.id;
    existing.bidang = bidang;
    existing.appointmentNumber = appointmentNumber;
    existing.validFrom = validFrom;
    existing.validTo = validTo;
    recordAudit(
      actor,
      'RENEW_BREVET',
      'user_competency',
      existing.id,
      `Memperbarui brevet ${bidang} milik ${insp.fullName}: ${appointmentNumber} (berlaku s.d. ${validTo}).`,
      before,
      `${appointmentNumber} (${validFrom} s.d. ${validTo})`
    );
    evaluateDiagnosticRules(2026);
    return existing;
  }

  const created: UserCompetency = {
    id: `comp-${crypto.randomUUID().slice(0, 8)}`,
    userId: insp.id,
    bidang,
    appointmentNumber,
    validFrom,
    validTo,
  };
  db.competencies.push(created);
  recordAudit(
    actor,
    'CREATE_BREVET',
    'user_competency',
    created.id,
    `Menambahkan brevet ${bidang} untuk ${insp.fullName}: ${appointmentNumber} (berlaku s.d. ${validTo}).`
  );
  evaluateDiagnosticRules(2026);
  return created;
}

