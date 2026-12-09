import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createServer as createViteServer } from 'vite';
import { db, hashPassword } from './server/db.ts';
import {
  approveScheduleBaseline,
  assertYearMutable,
  authenticateUser,
  bulkIngestDocuments,
  canAccessCycle,
  changeUserPassword,
  closeContractYear,
  commitEquipmentImport,
  computeDashboardSummary,
  computeDiagnostics,
  computeScheduleAdherence,
  computeYoYComparison,
  correctFinalDocument,
  countBusinessDays,
  createEquipmentWithCycle,
  createSchedule,
  createUserAccount,
  DomainError,
  enrichCycle,
  evaluateAndSaveInspection,
  evaluateDiagnosticRules,
  filterCyclesForUser,
  filterDocumentsForUser,
  finalizeDocument,
  generateCycleReport,
  generateCyclesForYear,
  generateSignedDownloadToken,
  getActiveFormForEquipmentType,
  getAllowedTransitions,
  getBrevetReminders,
  getCloseYearChecklist,
  getContractYearConfig,
  getCycleCompleteness,
  getSheetsExportPayload,
  importSheetsPayload,
  ingestDocument,
  linkGoogleDriveDocument,
  mapInboxDocument,
  openNextContractYearWizard,
  previewEquipmentImport,
  recordAudit,
  REFERENCE_NOW,
  registerPublicAccount,
  reopenContractYear,
  replaceEquipment,
  rescheduleItem,
  resolveUserFromToken,
  reviewDocument,
  runBatchScheduleSuggestion,
  sanitizeUser,
  submitDocumentForReview,
  transitionCycle,
  updateChecklistOrDeliverable,
  updateDiagnosticAlert,
  upsertBrevetCompetency,
  validateScheduleInput,
  verifyToken,
} from './server/services.ts';
import {
  type ChecklistStatus,
  type DisnakerAttendance,
  type DocumentCategory,
  type FindingSeverity,
  type FindingStatus,
  type FormDefinition,
  type LinearStage,
  type MilestoneRecord,
  type MilestoneType,
  type PhotoCategory,
  type PipelineStage,
  REASON_CODES,
  type ReportJobRecord,
  type Role,
  STAGE_METADATA,
  type TaskPriority,
  type TaskStatus,
  type User,
} from './shared/types.ts';

declare global {
  namespace Express {
    interface Request {
      authUser?: User;
    }
  }
}

const app = express();
app.use(express.json({ limit: '20mb' }));

function sendEnvelope<T>(
  res: Response,
  data: T,
  metaOverrides: Partial<{ page: number; pageSize: number; total: number; filters: Record<string, unknown> }> = {}
) {
  res.json({
    data,
    meta: {
      page: metaOverrides.page ?? 1,
      pageSize: metaOverrides.pageSize ?? 25,
      total: metaOverrides.total ?? (Array.isArray(data) ? data.length : 1),
      filters: metaOverrides.filters ?? {},
      generatedAt: new Date().toISOString(),
    },
    errors: [],
  });
}

function extractBearer(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return undefined;
}

const PASSWORD_EXEMPT_PATHS = new Set([
  '/api/auth/change-password',
  '/api/auth/logout',
  '/api/auth/me',
  '/api/me',
  '/api/meta/options',
]);

function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = extractBearer(req);
    const user = resolveUserFromToken(token);
    if (!user) {
      throw new DomainError(401, 'UNAUTHORIZED', 'Sesi tidak valid atau telah berakhir. Silakan login kembali.');
    }
    if (user.mustChangePassword && !PASSWORD_EXEMPT_PATHS.has(req.path)) {
      throw new DomainError(
        403,
        'MUST_CHANGE_PASSWORD',
        'Anda wajib mengganti kata sandi default sebelum mengakses workspace.'
      );
    }
    req.authUser = user;
    next();
  } catch (err) {
    next(err);
  }
}

function parseListParam(val: unknown): string[] {
  if (!val) return [];
  if (Array.isArray(val)) return val.flatMap((v) => String(v).split(',')).filter(Boolean);
  return String(val)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function strVal(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function parseCsvToRows(csvText: string): Array<Record<string, string>> {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const sep = lines[0].includes(';') ? ';' : ',';
  const headers = lines[0].split(sep).map((h) => h.replace(/^"|"$/g, '').trim().toLowerCase());
  return lines.slice(1).map((line) => {
    const cols = line.split(sep).map((c) => c.replace(/^"|"$/g, '').trim());
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => {
      const val = cols[i] || '';
      if (h.includes('kode') || h === 'code') obj.code = val;
      else if (h.includes('nama') || h === 'name') obj.name = val;
      else if (h.includes('jenis') || h.includes('type')) obj.equipmentTypeName = val;
      else if (h.includes('area') || h.includes('lokasi')) obj.area = val;
      else if (h.includes('spek') || h === 'spec') obj.spec = val;
      else obj[h] = val;
    });
    return obj;
  });
}

// ==========================================
// HEALTH & AUTHENTICATION
// ==========================================
app.get('/api/health', (_req, res) => {
  sendEnvelope(res, { status: 'ok', timestamp: new Date().toISOString() });
});

app.post('/api/auth/login', (req, res, next) => {
  try {
    const body = (req.body || {}) as { identifier?: unknown; password?: unknown };
    const identifier = strVal(body.identifier);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!identifier || !password) {
      throw new DomainError(400, 'MISSING_CREDENTIALS', 'Username/email dan kata sandi wajib diisi.');
    }
    const clientIp = req.ip || '127.0.0.1';
    const result = authenticateUser(identifier, password, clientIp);
    sendEnvelope(res, result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/register', (req, res, next) => {
  try {
    const body = (req.body || {}) as {
      fullName?: unknown;
      username?: unknown;
      email?: unknown;
      password?: unknown;
    };
    const result = registerPublicAccount(
      {
        fullName: strVal(body.fullName),
        username: strVal(body.username),
        email: strVal(body.email),
        password: typeof body.password === 'string' ? body.password : '',
      },
      req.ip || '127.0.0.1'
    );
    res.status(201);
    sendEnvelope(res, result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/change-password', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as { currentPassword?: unknown; newPassword?: unknown };
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    const updated = changeUserPassword(req.authUser!, currentPassword, newPassword, req.ip || '127.0.0.1');
    sendEnvelope(res, updated);
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  recordAudit(req.authUser!, 'LOGOUT', 'auth_session', req.authUser!.id, `Pengguna ${req.authUser!.username} keluar.`, undefined, undefined, req.ip || '127.0.0.1');
  sendEnvelope(res, { loggedOut: true });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  sendEnvelope(res, req.authUser!);
});

app.get('/api/me', requireAuth, (req, res) => {
  sendEnvelope(res, req.authUser!);
});

// ==========================================
// METADATA & OPTIONS
// ==========================================
app.get('/api/meta/options', requireAuth, (req, res) => {
  const user = req.authUser!;
  const areas = Array.from(new Set(db.equipments.map((e) => e.area))).sort();
  const bidang = Array.from(new Set(db.equipmentTypes.map((t) => t.bidang))).sort();
  const inspectors = db.users
    .filter((u) => u.role === 'INSPEKTOR' && u.status === 'ACTIVE')
    .map((u) => ({
      ...sanitizeUser(u),
      competencies: db.competencies.filter((c) => c.userId === u.id),
    }));

  sendEnvelope(res, {
    contract: db.contracts[0],
    contractYears: db.contractYears.map((cy) => ({
      id: cy.id,
      year: cy.year,
      targetEndDate: cy.targetEndDate,
      status: cy.status,
      isActive: cy.isActive,
      scheduleBaselineApproved: cy.scheduleBaselineApproved,
      scheduleBaselineApprovedBy: cy.scheduleBaselineApprovedBy,
      scheduleBaselineApprovedAt: cy.scheduleBaselineApprovedAt,
      closedAt: cy.closedAt || null,
    })),
    equipmentTypes: db.equipmentTypes,
    areas,
    bidang,
    inspectors: user.role === 'KLIEN' ? [] : inspectors,
    testInstruments: user.role === 'KLIEN' ? [] : db.testInstruments,
    shutdownWindows: user.role === 'KLIEN' ? [] : db.shutdownWindows,
    formDefinitions: db.formDefinitions,
    diagRules: db.diagRules,
    reasonCodes: REASON_CODES,
  });
});

// ==========================================
// EXECUTIVE DASHBOARD
// ==========================================
app.get('/api/dashboard/summary', requireAuth, (req, res, next) => {
  try {
    const year = req.query.year ? Number(req.query.year) : 2026;
    const filters = {
      year,
      bidang: parseListParam(req.query.bidang),
      area: parseListParam(req.query.area),
      equipmentTypeId: parseListParam(req.query.equipmentTypeId),
      search: req.query.search ? String(req.query.search) : undefined,
      onlyAttention: req.query.onlyAttention === 'true',
    };
    const summary = computeDashboardSummary(req.authUser!, filters);
    sendEnvelope(res, summary, { filters });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// PIPELINE, CYCLES, FORMS & MILESTONES
// ==========================================
app.get('/api/cycles', requireAuth, (req, res, next) => {
  try {
    const year = req.query.year ? Number(req.query.year) : 2026;
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(400, Math.max(1, Number(req.query.pageSize || 25)));
    const sortBy = String(req.query.sortBy || 'equipmentCode');
    const sortDir = req.query.sortDir === 'desc' ? -1 : 1;

    const filters = {
      year,
      bidang: parseListParam(req.query.bidang),
      area: parseListParam(req.query.area),
      equipmentTypeId: parseListParam(req.query.equipmentTypeId),
      stage: parseListParam(req.query.stage) as PipelineStage[],
      inspectorId: req.query.inspectorId ? String(req.query.inspectorId) : undefined,
      aging: req.query.aging ? String(req.query.aging) : undefined,
      search: req.query.search ? String(req.query.search) : undefined,
      onlyAttention: req.query.onlyAttention === 'true',
      ids: parseListParam(req.query.ids),
    };

    const minStageOrder = req.query.minStageOrder ? Number(req.query.minStageOrder) : null;
    let items = filterCyclesForUser(req.authUser!, filters);
    if (minStageOrder !== null) {
      items = items.filter((c) => !STAGE_METADATA[c.currentStage].isSpecial && c.stageOrder >= minStageOrder);
    }

    items.sort((a, b) => {
      if (sortBy === 'agingDays') return (a.agingDays - b.agingDays) * sortDir;
      if (sortBy === 'progressPct') return (a.progressPct - b.progressPct) * sortDir;
      if (sortBy === 'stageOrder') return (a.stageOrder - b.stageOrder) * sortDir;
      return a.equipmentCode.localeCompare(b.equipmentCode) * sortDir;
    });

    const total = items.length;
    const start = (page - 1) * pageSize;
    const paged = items.slice(start, start + pageSize);
    sendEnvelope(res, paged, { page, pageSize, total, filters });
  } catch (err) {
    next(err);
  }
});

app.post('/api/cycles', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as {
      code?: unknown;
      name?: unknown;
      equipmentTypeId?: unknown;
      area?: unknown;
      spec?: unknown;
      contractYear?: unknown;
    };
    const result = createEquipmentWithCycle(req.authUser!, {
      code: strVal(body.code),
      name: strVal(body.name) || undefined,
      equipmentTypeId: strVal(body.equipmentTypeId),
      area: strVal(body.area),
      spec: strVal(body.spec) || undefined,
      contractYear: body.contractYear ? Number(body.contractYear) : 2026,
    });
    sendEnvelope(res, result);
  } catch (err) {
    next(err);
  }
});

app.get('/api/cycles/:id', requireAuth, (req, res, next) => {
  try {
    const raw = db.cycles.find((c) => c.id === req.params.id);
    if (!raw) throw new DomainError(404, 'CYCLE_NOT_FOUND', 'Inspection Cycle tidak ditemukan.');
    const cycle = enrichCycle(raw);
    if (!canAccessCycle(req.authUser!, cycle)) {
      throw new DomainError(403, 'FORBIDDEN', 'Anda tidak memiliki izin mengakses cycle ini.');
    }

    const equipment = db.equipments.find((e) => e.id === cycle.equipmentId) || null;
    const otherCycles = db.cycles
      .filter((c) => c.equipmentId === cycle.equipmentId)
      .map(enrichCycle)
      .sort((a, b) => b.contractYear - a.contractYear);

    const allowedTransitions = getAllowedTransitions(req.authUser!, cycle.id);
    const stageHistory = db.stageHistory
      .filter((sh) => sh.cycleId === cycle.id)
      .sort((a, b) => new Date(a.changedAt).getTime() - new Date(b.changedAt).getTime());

    const schedules = db.schedules.filter((s) => s.cycleId === cycle.id);
    const scheduleIds = new Set(schedules.map((s) => s.id));
    const scheduleHistory = db.scheduleHistory.filter((sh) => scheduleIds.has(sh.scheduleId));
    const inspection = db.inspections.find((i) => i.cycleId === cycle.id) || null;
    const formDefinition = getActiveFormForEquipmentType(cycle.equipmentTypeId);
    const completeness = getCycleCompleteness(cycle.id);
    const milestones = db.milestones.filter((m) => m.cycleId === cycle.id);
    const findings = db.findings.filter((f) => f.cycleId === cycle.id);
    const documents = filterDocumentsForUser(req.authUser!, {}).filter((d) => d.cycleId === cycle.id);
    const checklists = db.checklists.filter((c) => c.cycleId === cycle.id);
    const deliverables = db.deliverables.filter((d) => d.cycleId === cycle.id);
    const discussions = db.discussions.filter((d) => d.cycleId === cycle.id);
    const alerts = db.diagAlerts.filter((a) => a.cycleId === cycle.id);

    sendEnvelope(res, {
      cycle,
      equipment,
      multiYearCycles: otherCycles,
      allowedTransitions,
      stageHistory,
      schedules,
      scheduleHistory,
      inspection,
      formDefinition,
      completeness,
      milestones,
      findings,
      documents,
      checklists,
      deliverables,
      discussions,
      alerts,
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/cycles/:id/previous-year-summary', requireAuth, (req, res, next) => {
  try {
    const raw = db.cycles.find((c) => c.id === req.params.id);
    if (!raw) throw new DomainError(404, 'CYCLE_NOT_FOUND', 'Cycle tidak ditemukan.');
    const prevCycle = db.cycles
      .filter((c) => c.equipmentId === raw.equipmentId && c.contractYear < raw.contractYear)
      .sort((a, b) => b.contractYear - a.contractYear)[0];

    if (!prevCycle) {
      return sendEnvelope(res, {
        available: false,
        previousYear: raw.contractYear - 1,
        cycle: null,
        inspection: null,
        findings: [],
        milestones: [],
      });
    }

    sendEnvelope(res, {
      available: true,
      previousYear: prevCycle.contractYear,
      cycle: enrichCycle(prevCycle),
      inspection: db.inspections.find((i) => i.cycleId === prevCycle.id) || null,
      findings: db.findings.filter((f) => f.cycleId === prevCycle.id),
      milestones: db.milestones.filter((m) => m.cycleId === prevCycle.id),
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/cycles/:id/allowed-transitions', requireAuth, (req, res, next) => {
  try {
    sendEnvelope(res, getAllowedTransitions(req.authUser!, req.params.id));
  } catch (err) {
    next(err);
  }
});

app.post('/api/cycles/:id/transition', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as {
      targetStage?: PipelineStage;
      remark?: string;
      reasonCode?: string;
      milestonePayload?: { date?: string; number?: string; recipient?: string; expiryDate?: string; notes?: string };
      idempotencyKey?: string;
    };
    if (!body.targetStage || !STAGE_METADATA[body.targetStage]) {
      throw new DomainError(400, 'INVALID_STAGE', 'Target tahap tidak valid.');
    }
    const updated = transitionCycle(
      req.authUser!,
      req.params.id,
      body.targetStage,
      body.remark,
      body.reasonCode,
      body.milestonePayload,
      body.idempotencyKey
    );
    sendEnvelope(res, updated);
  } catch (err) {
    next(err);
  }
});

app.post('/api/cycles/bulk-transition', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as {
      cycleIds?: string[];
      targetStage?: PipelineStage;
      remark?: string;
      reasonCode?: string;
    };
    if (!Array.isArray(body.cycleIds) || body.cycleIds.length === 0 || !body.targetStage) {
      throw new DomainError(400, 'INVALID_BULK_REQUEST', 'Daftar cycleIds dan targetStage wajib diisi.');
    }
    const results = body.cycleIds.map((cycleId) => {
      const cyc = db.cycles.find((c) => c.id === cycleId);
      try {
        const updated = transitionCycle(req.authUser!, cycleId, body.targetStage!, body.remark, body.reasonCode);
        return {
          cycleId,
          equipmentCode: updated.equipmentCode,
          success: true,
          message: `Berhasil dipindah ke ${STAGE_METADATA[body.targetStage!].label}`,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Gagal transisi';
        const details = err instanceof DomainError && err.details ? err.details.join('; ') : '';
        return {
          cycleId,
          equipmentCode: cyc?.equipmentCode || cycleId,
          success: false,
          message: details ? `${msg}: ${details}` : msg,
        };
      }
    });
    sendEnvelope(res, { results });
  } catch (err) {
    next(err);
  }
});

app.post('/api/cycles/:id/inspection', requireAuth, (req, res, next) => {
  try {
    const result = evaluateAndSaveInspection(req.authUser!, req.params.id, req.body || {});
    sendEnvelope(res, result);
  } catch (err) {
    next(err);
  }
});

app.get('/api/cycles/:id/completeness', requireAuth, (req, res, next) => {
  try {
    sendEnvelope(res, getCycleCompleteness(req.params.id));
  } catch (err) {
    next(err);
  }
});

app.post('/api/cycles/:id/reports/generate', requireAuth, (req, res, next) => {
  try {
    const doc = generateCycleReport(req.authUser!, req.params.id);
    sendEnvelope(res, doc);
  } catch (err) {
    next(err);
  }
});

app.post('/api/cycles/:id/milestones', requireAuth, (req, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'DOC_CONTROLLER' && user.role !== 'PM' && user.role !== 'ADMIN') {
      throw new DomainError(403, 'FORBIDDEN', 'Hanya Document Controller, PM, atau ADMIN yang dapat mencatat milestone tahap 7–10.');
    }
    const cyc = db.cycles.find((c) => c.id === req.params.id);
    if (!cyc) throw new DomainError(404, 'CYCLE_NOT_FOUND', 'Cycle tidak ditemukan.');
    assertYearMutable(cyc.contractYear);

    const body = (req.body || {}) as {
      type?: MilestoneType;
      date?: string;
      number?: string;
      recipient?: string;
      expiryDate?: string;
      notes?: string;
    };
    const allowedTypes: MilestoneType[] = ['SUBMITTED_TO_AUTHORITY', 'SUKET_ISSUED', 'PRINTED_BOUND', 'HANDED_OVER'];
    if (!body.type || !allowedTypes.includes(body.type)) {
      throw new DomainError(422, 'INVALID_MILESTONE_TYPE', 'Jenis milestone tidak valid.');
    }
    const date = strVal(body.date);
    if (!date) throw new DomainError(422, 'MISSING_MILESTONE_DATE', 'Tanggal milestone wajib diisi.');
    if (body.type === 'SUKET_ISSUED' && !strVal(body.number)) {
      throw new DomainError(422, 'MISSING_SUKET_NUMBER', 'Nomor SUKET wajib diisi untuk milestone SUKET terbit.');
    }
    if (body.type === 'HANDED_OVER' && !strVal(body.recipient)) {
      throw new DomainError(422, 'MISSING_RECIPIENT', 'Nama penerima Unit SHE wajib diisi untuk milestone serah terima.');
    }

    const existing = db.milestones.find((m) => m.cycleId === cyc.id && m.type === body.type);
    if (existing) {
      existing.date = date;
      existing.number = strVal(body.number) || existing.number || '-';
      existing.recipient = strVal(body.recipient) || existing.recipient;
      existing.expiryDate = strVal(body.expiryDate) || existing.expiryDate || null;
      existing.notes = strVal(body.notes) || existing.notes;
      recordAudit(user, 'UPDATE_MILESTONE', 'milestone', existing.id, `Perbarui milestone ${body.type} pada ${cyc.equipmentCode}.`);
      return sendEnvelope(res, existing);
    }

    const ms: MilestoneRecord = {
      id: `ms-${crypto.randomUUID()}`,
      cycleId: cyc.id,
      type: body.type,
      date,
      number: strVal(body.number) || '-',
      recipient: strVal(body.recipient) || undefined,
      expiryDate: strVal(body.expiryDate) || null,
      picId: user.id,
      picName: user.fullName,
      approvedByPmName: body.type === 'HANDED_OVER' && user.role === 'PM' ? user.fullName : null,
      notes: strVal(body.notes),
      createdAt: new Date().toISOString(),
    };
    db.milestones.push(ms);
    recordAudit(user, 'CREATE_MILESTONE', 'milestone', ms.id, `Catat milestone ${body.type} (tanpa scan) pada ${cyc.equipmentCode}.`);
    sendEnvelope(res, ms);
  } catch (err) {
    next(err);
  }
});

app.post('/api/cycles/:id/discussions', requireAuth, (req, res, next) => {
  try {
    const cycleRaw = db.cycles.find((c) => c.id === req.params.id);
    if (!cycleRaw) throw new DomainError(404, 'CYCLE_NOT_FOUND', 'Cycle tidak ditemukan.');
    if (req.authUser!.role === 'KLIEN') {
      throw new DomainError(403, 'FORBIDDEN', 'KLIEN bersifat read-only.');
    }
    const content = strVal((req.body || {}).content);
    if (!content) {
      throw new DomainError(422, 'EMPTY_COMMENT', 'Isi komentar tidak boleh kosong.');
    }
    const comment = {
      id: `disc-${crypto.randomUUID()}`,
      cycleId: cycleRaw.id,
      authorId: req.authUser!.id,
      authorName: req.authUser!.fullName,
      authorRole: req.authUser!.role,
      content,
      createdAt: new Date().toISOString(),
    };
    db.discussions.push(comment);
    sendEnvelope(res, comment);
  } catch (err) {
    next(err);
  }
});

app.post('/api/sync/batch', requireAuth, (req, res, next) => {
  try {
    const items = (req.body || {}).items;
    if (!Array.isArray(items)) {
      throw new DomainError(400, 'INVALID_SYNC_BATCH', 'Payload items harus berupa array.');
    }
    const results = items.map((item: { type: string; cycleId: string; idempotencyKey?: string; payload?: Record<string, unknown> }) => {
      try {
        if (item.type === 'INSPECTION') {
          const resInsp = evaluateAndSaveInspection(req.authUser!, item.cycleId, {
            ...(item.payload || {}),
            idempotencyKey: item.idempotencyKey,
          } as Parameters<typeof evaluateAndSaveInspection>[2]);
          return { idempotencyKey: item.idempotencyKey, status: 'SYNCED', data: resInsp.inspection };
        }
        if (item.type === 'TRANSITION') {
          const p = (item.payload || {}) as {
            targetStage: PipelineStage;
            remark?: string;
            reasonCode?: string;
          };
          const cyc = transitionCycle(
            req.authUser!,
            item.cycleId,
            p.targetStage,
            p.remark,
            p.reasonCode,
            undefined,
            item.idempotencyKey
          );
          return { idempotencyKey: item.idempotencyKey, status: 'SYNCED', data: cyc };
        }
        return { idempotencyKey: item.idempotencyKey, status: 'SKIPPED', message: 'Tipe sinkronisasi tidak dikenal.' };
      } catch (err) {
        return {
          idempotencyKey: item.idempotencyKey,
          status: 'FAILED',
          message: err instanceof Error ? err.message : 'Gagal sinkronisasi',
        };
      }
    });
    sendEnvelope(res, { results });
  } catch (err) {
    next(err);
  }
});

// ==========================================
// EQUIPMENT MASTER, QR & DYNAMIC FORMS
// ==========================================
app.get('/api/equipment', requireAuth, (req, res) => {
  const search = req.query.search ? String(req.query.search).toLowerCase() : '';
  const area = req.query.area ? String(req.query.area) : '';
  const equipmentTypeId = req.query.equipmentTypeId ? String(req.query.equipmentTypeId) : '';
  const status = req.query.status ? String(req.query.status) : '';
  const page = Math.max(1, Number(req.query.page || 1));
  const pageSize = Math.min(200, Math.max(1, Number(req.query.pageSize || 25)));

  const filtered = db.equipments.filter((e) => {
    if (search && !e.code.toLowerCase().includes(search) && !e.name.toLowerCase().includes(search) && !e.qrToken.toLowerCase().includes(search)) {
      return false;
    }
    if (area && e.area !== area) return false;
    if (equipmentTypeId && e.equipmentTypeId !== equipmentTypeId) return false;
    if (status && e.status !== status) return false;
    return true;
  });

  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);
  sendEnvelope(res, paged, { page, pageSize, total: filtered.length });
});

app.get('/api/equipment/by-qr/:token', requireAuth, (req, res, next) => {
  try {
    const token = req.params.token.trim().toLowerCase();
    const eq = db.equipments.find(
      (e) => e.qrToken.toLowerCase() === token || e.code.toLowerCase() === token || e.normalizedCode.toLowerCase() === token
    );
    if (!eq) throw new DomainError(404, 'QR_NOT_FOUND', `Label QR "${req.params.token}" tidak ditemukan di master peralatan.`);
    const activeCycleRaw =
      db.cycles.find((c) => c.equipmentId === eq.id && c.contractYear === 2026) ||
      db.cycles.find((c) => c.equipmentId === eq.id);
    const activeCycle = activeCycleRaw ? enrichCycle(activeCycleRaw) : null;
    if (activeCycle && !canAccessCycle(req.authUser!, activeCycle)) {
      throw new DomainError(403, 'FORBIDDEN', 'Alat ini tidak ditugaskan kepada Anda pada tahun kontrak berjalan.');
    }
    sendEnvelope(res, { equipment: eq, activeCycle });
  } catch (err) {
    next(err);
  }
});

app.get('/api/equipment/:id/history', requireAuth, (req, res, next) => {
  try {
    const eq = db.equipments.find((e) => e.id === req.params.id);
    if (!eq) throw new DomainError(404, 'EQUIPMENT_NOT_FOUND', 'Equipment tidak ditemukan.');

    const relatedIds = new Set<string>([eq.id]);
    db.equipments.forEach((other) => {
      if (other.replacedById === eq.id) relatedIds.add(other.id);
    });
    if (eq.replacedById) relatedIds.add(eq.replacedById);

    const relatedEquipments = db.equipments.filter((e) => relatedIds.has(e.id));
    const cycles = db.cycles
      .filter((c) => relatedIds.has(c.equipmentId))
      .map(enrichCycle)
      .sort((a, b) => b.contractYear - a.contractYear);
    const findings = db.findings.filter((f) => relatedIds.has(f.equipmentId));
    const milestones = db.milestones.filter((m) => cycles.some((c) => c.id === m.cycleId));

    sendEnvelope(res, { equipment: eq, relatedEquipments, cycles, findings, milestones });
  } catch (err) {
    next(err);
  }
});

app.post('/api/equipment/:id/replace', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as { newCode?: unknown; newName?: unknown; reason?: unknown; date?: unknown };
    const result = replaceEquipment(req.authUser!, req.params.id, {
      newCode: strVal(body.newCode),
      newName: strVal(body.newName),
      reason: strVal(body.reason) || 'Penggantian unit',
      date: strVal(body.date) || new Date().toISOString().slice(0, 10),
    });
    sendEnvelope(res, result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/equipment/import/preview', requireAuth, (req, res, next) => {
  try {
    if (req.authUser!.role !== 'ADMIN' && req.authUser!.role !== 'PM') {
      throw new DomainError(403, 'FORBIDDEN', 'Akses import dibatasi untuk ADMIN dan PM.');
    }
    const body = (req.body || {}) as { rows?: Array<Record<string, string>>; csvText?: string };
    const rows = Array.isArray(body.rows) ? body.rows : parseCsvToRows(strVal(body.csvText));
    if (rows.length === 0) {
      throw new DomainError(422, 'EMPTY_IMPORT', 'Data baris CSV kosong atau format header tidak valid.');
    }
    sendEnvelope(res, previewEquipmentImport(rows));
  } catch (err) {
    next(err);
  }
});

app.post('/api/equipment/import/commit', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as { rows?: Array<Record<string, string>>; csvText?: string };
    const rows = Array.isArray(body.rows) ? body.rows : parseCsvToRows(strVal(body.csvText));
    if (rows.length === 0) {
      throw new DomainError(422, 'EMPTY_IMPORT', 'Data baris CSV kosong atau format header tidak valid.');
    }
    sendEnvelope(res, commitEquipmentImport(req.authUser!, rows));
  } catch (err) {
    next(err);
  }
});

app.get('/api/equipment-types/:id/form', requireAuth, (req, res) => {
  sendEnvelope(res, getActiveFormForEquipmentType(req.params.id));
});

app.get('/api/equipment-types/:id/form-definitions', requireAuth, (req, res) => {
  const list =
    req.params.id === 'all'
      ? db.formDefinitions
      : db.formDefinitions.filter((f) => f.equipmentTypeId === req.params.id);
  sendEnvelope(res, list);
});

app.post('/api/equipment-types/:id/form-definitions', requireAuth, (req, res, next) => {
  try {
    if (req.authUser!.role !== 'ADMIN' && req.authUser!.role !== 'PM') {
      throw new DomainError(403, 'FORBIDDEN', 'Hanya ADMIN atau PM yang dapat memperbarui versi form inspeksi.');
    }
    const et = db.equipmentTypes.find((t) => t.id === req.params.id);
    if (!et) throw new DomainError(404, 'TYPE_NOT_FOUND', 'Jenis alat tidak ditemukan.');
    const existing = db.formDefinitions
      .filter((f) => f.equipmentTypeId === et.id)
      .sort((a, b) => b.version - a.version)[0];
    const nextVersion = (existing?.version || 0) + 1;
    const body = (req.body || {}) as {
      overallRuleDescription?: string;
      validityIntervalMonths?: number;
      sections?: FormDefinition['sections'];
    };
    const newForm = {
      id: `frm-${et.code.toLowerCase()}-v${nextVersion}`,
      equipmentTypeId: et.id,
      equipmentTypeCode: et.code,
      equipmentTypeName: et.name,
      version: nextVersion,
      validityIntervalMonths: body.validityIntervalMonths || et.validityIntervalMonths,
      effectiveFrom: new Date().toISOString().slice(0, 10),
      sections: body.sections || existing?.sections || db.formDefinitions[db.formDefinitions.length - 1].sections,
      requiredPhotoCategories: existing?.requiredPhotoCategories || [{ key: 'UMUM' as PhotoCategory, min: 1 }],
      overallRuleDescription:
        strVal(body.overallRuleDescription) ||
        existing?.overallRuleDescription ||
        'Evaluasi otomatis: jika ada item BURUK maka TIDAK_LAYAK.',
      reportSheets: existing?.reportSheets || ['Cover', 'Pemeriksaan Visual', 'Pengujian', 'Dokumentasi Foto'],
    };
    et.activeFormVersion = nextVersion;
    db.formDefinitions.push(newForm);
    recordAudit(req.authUser!, 'CREATE_FORM_VERSION', 'form_definition', newForm.id, `Membuat Form ${et.code} v${nextVersion}.`);
    sendEnvelope(res, newForm);
  } catch (err) {
    next(err);
  }
});

// ==========================================
// SCHEDULING, BASELINE, CAPACITY & ADHERENCE
// ==========================================
app.get('/api/schedules', requireAuth, (req, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role === 'KLIEN') {
      throw new DomainError(403, 'FORBIDDEN', 'Role KLIEN tidak memiliki akses ke modul Scheduling.');
    }
    const year = req.query.year ? Number(req.query.year) : 2026;
    const inspectorId = req.query.inspectorId ? String(req.query.inspectorId) : undefined;
    const areas = parseListParam(req.query.area);
    const bidang = parseListParam(req.query.bidang);
    const cy = getContractYearConfig(year);

    const list = db.schedules.filter((s) => {
      if (s.contractYear !== year) return false;
      if (user.role === 'INSPEKTOR' && s.inspectorId !== user.id) return false;
      if (inspectorId && s.inspectorId !== inspectorId) return false;
      if (areas.length > 0 && !areas.includes(s.area)) return false;
      if (bidang.length > 0 && !bidang.includes(s.bidang)) return false;
      return true;
    });

    const inspectors = db.users.filter((u) => u.role === 'INSPEKTOR' && u.status === 'ACTIVE');
    const daysLeft = Math.max(
      1,
      countBusinessDays(REFERENCE_NOW.toISOString(), new Date(`${cy.targetEndDate}T17:00:00+07:00`))
    );
    const totalCapMinutes = daysLeft * 420; // 7 effective hours/day

    const workload = inspectors
      .filter((i) => (user.role === 'INSPEKTOR' ? i.id === user.id : true))
      .map((insp) => {
        const inspSchedules = db.schedules.filter(
          (s) => s.contractYear === year && s.inspectorId === insp.id && s.status !== 'CANCELLED'
        );
        const activeSchedules = inspSchedules.filter((s) => s.status !== 'COMPLETED');
        const activeMinutes = activeSchedules.reduce((sum, s) => sum + s.estDurationMinutes, 0);
        const utilizationPct = Math.min(100, Math.round((activeMinutes / Math.max(420, totalCapMinutes)) * 100));
        return {
          inspectorId: insp.id,
          inspectorName: insp.fullName,
          totalSchedules: inspSchedules.length,
          activeUpcoming: activeSchedules.length,
          activeMinutes,
          utilizationPct,
          completed: inspSchedules.filter((s) => s.status === 'COMPLETED').length,
          competencies: db.competencies.filter((c) => c.userId === insp.id),
        };
      });

    const adherence = computeScheduleAdherence(year);
    const unscheduledCycles = db.cycles
      .filter((c) => c.contractYear === year && c.currentStage === 'NOT_SCHEDULED')
      .map(enrichCycle);

    sendEnvelope(res, {
      schedules: list,
      workload,
      adherence,
      shutdownWindows: db.shutdownWindows,
      unavailabilities: db.unavailabilities,
      scheduleHistory: db.scheduleHistory.slice(0, 50),
      baselineApproved: cy.scheduleBaselineApproved,
      baselineApprovedBy: cy.scheduleBaselineApprovedBy || null,
      baselineApprovedAt: cy.scheduleBaselineApprovedAt || null,
      unscheduledCycles,
    });
  } catch (err) {
    next(err);
  }
});

app.post('/api/schedules/validate', requireAuth, (req, res, next) => {
  try {
    if (req.authUser!.role === 'KLIEN') throw new DomainError(403, 'FORBIDDEN', 'Akses ditolak.');
    const body = (req.body || {}) as {
      cycleId?: string;
      inspectorId?: string;
      plannedStart?: string;
      plannedEnd?: string;
      disnakerAttendance?: DisnakerAttendance;
      ignoreScheduleId?: string;
      isReinspection?: boolean;
    };
    const result = validateScheduleInput(
      strVal(body.cycleId),
      strVal(body.inspectorId),
      strVal(body.plannedStart),
      strVal(body.plannedEnd),
      body.disnakerAttendance || 'NOT_NEEDED',
      body.ignoreScheduleId,
      body.isReinspection
    );
    sendEnvelope(res, result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/schedules', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as {
      cycleId?: string;
      inspectorId?: string;
      plannedStart?: string;
      plannedEnd?: string;
      disnakerAttendance?: DisnakerAttendance;
      notes?: string;
      overrideRemark?: string;
    };
    const result = createSchedule(req.authUser!, {
      cycleId: strVal(body.cycleId),
      inspectorId: strVal(body.inspectorId),
      plannedStart: strVal(body.plannedStart),
      plannedEnd: strVal(body.plannedEnd),
      disnakerAttendance: body.disnakerAttendance || 'NOT_NEEDED',
      notes: strVal(body.notes),
      overrideRemark: strVal(body.overrideRemark) || undefined,
    });
    sendEnvelope(res, result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/schedules/bulk', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as {
      cycleIds?: string[];
      inspectorId?: string;
      date?: string;
      startTime?: string;
      disnakerAttendance?: DisnakerAttendance;
      overrideRemark?: string;
    };
    if (!Array.isArray(body.cycleIds) || body.cycleIds.length === 0 || !strVal(body.inspectorId) || !strVal(body.date)) {
      throw new DomainError(400, 'INVALID_BULK_SCHEDULE', 'Daftar cycle, inspektor, dan tanggal wajib dipilih.');
    }
    const startHr = strVal(body.startTime) || '08:00';
    const results = body.cycleIds.map((cycleId, idx) => {
      const cyc = db.cycles.find((c) => c.id === cycleId);
      const baseDate = new Date(`${strVal(body.date)}T${startHr}:00+07:00`);
      const sDt = new Date(baseDate.getTime() + idx * 2 * 3600000);
      const eDt = new Date(sDt.getTime() + 2 * 3600000);
      try {
        const resItem = createSchedule(req.authUser!, {
          cycleId,
          inspectorId: strVal(body.inspectorId),
          plannedStart: sDt.toISOString(),
          plannedEnd: eDt.toISOString(),
          disnakerAttendance: body.disnakerAttendance || 'NOT_NEEDED',
          overrideRemark: strVal(body.overrideRemark) || undefined,
        });
        return {
          cycleId,
          equipmentCode: cyc?.equipmentCode || cycleId,
          success: true,
          message: `Terjadwal ${sDt.toISOString().slice(11, 16)}–${eDt.toISOString().slice(11, 16)} WIB`,
          warnings: resItem.validation.softWarnings.map((w) => w.message),
        };
      } catch (err) {
        return {
          cycleId,
          equipmentCode: cyc?.equipmentCode || cycleId,
          success: false,
          message: err instanceof Error ? err.message : 'Gagal menjadwalkan',
          warnings: [],
        };
      }
    });
    sendEnvelope(res, { results });
  } catch (err) {
    next(err);
  }
});

app.post('/api/schedules/suggest-batch', requireAuth, (req, res, next) => {
  try {
    const year = Number((req.body || {}).year || 2026);
    sendEnvelope(res, runBatchScheduleSuggestion(req.authUser!, year));
  } catch (err) {
    next(err);
  }
});

app.post('/api/schedules/suggest', requireAuth, (req, res, next) => {
  try {
    const year = Number((req.body || {}).year || 2026);
    sendEnvelope(res, runBatchScheduleSuggestion(req.authUser!, year));
  } catch (err) {
    next(err);
  }
});

app.put('/api/schedules/:id/reschedule', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as {
      plannedStart?: string;
      plannedEnd?: string;
      inspectorId?: string;
      reasonCode?: string;
      reason?: string;
    };
    const updated = rescheduleItem(req.authUser!, req.params.id, {
      plannedStart: strVal(body.plannedStart),
      plannedEnd: strVal(body.plannedEnd),
      inspectorId: strVal(body.inspectorId) || undefined,
      reasonCode: strVal(body.reasonCode),
      reason: strVal(body.reason),
    });
    sendEnvelope(res, updated);
  } catch (err) {
    next(err);
  }
});

app.post('/api/schedule-baselines/:year/approve', requireAuth, (req, res, next) => {
  try {
    const cy = approveScheduleBaseline(req.authUser!, Number(req.params.year));
    sendEnvelope(res, cy);
  } catch (err) {
    next(err);
  }
});

app.get('/api/schedules/adherence', requireAuth, (req, res, next) => {
  try {
    if (req.authUser!.role === 'KLIEN') throw new DomainError(403, 'FORBIDDEN', 'Akses ditolak.');
    sendEnvelope(res, computeScheduleAdherence(Number(req.query.year || 2026)));
  } catch (err) {
    next(err);
  }
});

// ==========================================
// BREVET EXPIRY REMINDER & COMPETENCY ROUTES
// ==========================================
app.get('/api/brevet-reminders', requireAuth, (req, res, next) => {
  try {
    if (req.authUser!.role === 'KLIEN') {
      throw new DomainError(403, 'FORBIDDEN', 'Role KLIEN tidak memiliki akses ke Reminder Brevet.');
    }
    const year = req.query.year ? Number(req.query.year) : 2026;
    sendEnvelope(res, getBrevetReminders(year));
  } catch (err) {
    next(err);
  }
});

app.post('/api/brevet-reminders', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as {
      userId?: string;
      bidang?: string;
      appointmentNumber?: string;
      validFrom?: string;
      validTo?: string;
    };
    const item = upsertBrevetCompetency(req.authUser!, {
      userId: strVal(body.userId),
      bidang: strVal(body.bidang),
      appointmentNumber: strVal(body.appointmentNumber),
      validFrom: strVal(body.validFrom),
      validTo: strVal(body.validTo),
    });
    sendEnvelope(res, item);
  } catch (err) {
    next(err);
  }
});

app.put('/api/brevet-reminders/:id', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as {
      userId?: string;
      bidang?: string;
      appointmentNumber?: string;
      validFrom?: string;
      validTo?: string;
    };
    const item = upsertBrevetCompetency(req.authUser!, {
      id: req.params.id,
      userId: strVal(body.userId),
      bidang: strVal(body.bidang),
      appointmentNumber: strVal(body.appointmentNumber),
      validFrom: strVal(body.validFrom),
      validTo: strVal(body.validTo),
    });
    sendEnvelope(res, item);
  } catch (err) {
    next(err);
  }
});

app.get('/api/unavailability', requireAuth, (req, res) => {
  sendEnvelope(res, db.unavailabilities);
});

app.post('/api/unavailability', requireAuth, (req, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'INSPEKTOR' && user.role !== 'KOORDINATOR' && user.role !== 'PM' && user.role !== 'ADMIN') {
      throw new DomainError(403, 'FORBIDDEN', 'Peran Anda tidak dapat mencatat ketidaktersediaan inspektor.');
    }
    const body = (req.body || {}) as { userId?: string; startAt?: string; endAt?: string; reason?: string };
    const targetUserId = user.role === 'INSPEKTOR' ? user.id : strVal(body.userId) || user.id;
    const targetUser = db.users.find((u) => u.id === targetUserId);
    if (!targetUser) throw new DomainError(404, 'USER_NOT_FOUND', 'Inspektor tidak ditemukan.');
    const startAt = strVal(body.startAt);
    const endAt = strVal(body.endAt);
    const reason = strVal(body.reason);
    if (!startAt || !endAt || !reason) {
      throw new DomainError(422, 'MISSING_FIELDS', 'Tanggal mulai, selesai, dan alasan ketidaktersediaan wajib diisi.');
    }
    const rec = {
      id: `unav-${crypto.randomUUID()}`,
      userId: targetUser.id,
      userName: targetUser.fullName,
      startAt,
      endAt,
      reason,
      createdAt: new Date().toISOString(),
    };
    db.unavailabilities.unshift(rec);
    recordAudit(user, 'CREATE_UNAVAILABILITY', 'unavailability', rec.id, `${targetUser.fullName} tidak tersedia (${reason}).`);
    sendEnvelope(res, rec);
  } catch (err) {
    next(err);
  }
});

// ==========================================
// DOCUMENT MANAGEMENT v2.0 (NO SUKET SCAN)
// ==========================================
app.get('/api/documents', requireAuth, (req, res, next) => {
  try {
    const year = req.query.year ? Number(req.query.year) : 2026;
    const category = req.query.category ? (String(req.query.category) as DocumentCategory) : undefined;
    const status = req.query.status ? String(req.query.status) : undefined;
    const search = req.query.search ? String(req.query.search) : undefined;
    const inboxOnly = req.query.inboxOnly === 'true';

    const allYearDocs = filterDocumentsForUser(req.authUser!, { year });
    const docs = filterDocumentsForUser(req.authUser!, { year, category, status, search, inboxOnly });
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(200, Math.max(1, Number(req.query.pageSize || 40)));
    const paged = docs.slice((page - 1) * pageSize, page * pageSize);

    const inboxCount = db.documents.filter((d) => d.cycleId === null && d.contractYear === year).length;

    const kpi = {
      totalRegistered: allYearDocs.length,
      pendingReview: allYearDocs.filter((d) => d.status === 'IN_REVIEW').length,
      revisionRequested: allYearDocs.filter((d) => d.status === 'REVISION_REQUIRED').length,
      approvedOrFinal: allYearDocs.filter((d) => d.status === 'APPROVED' || d.status === 'FINAL').length,
      inboxCount: req.authUser!.role === 'KLIEN' || req.authUser!.role === 'INSPEKTOR' ? 0 : inboxCount,
      missingChecklists: db.checklists.filter((c) => c.required && c.status === 'PENDING').length,
    };

    sendEnvelope(res, { documents: paged, kpi }, { page, pageSize, total: docs.length });
  } catch (err) {
    next(err);
  }
});

app.get('/api/documents/inbox', requireAuth, (req, res, next) => {
  try {
    const year = req.query.year ? Number(req.query.year) : 2026;
    const docs = filterDocumentsForUser(req.authUser!, { year, inboxOnly: true });
    sendEnvelope(res, docs);
  } catch (err) {
    next(err);
  }
});

app.post('/api/cycles/:id/documents', requireAuth, (req, res, next) => {
  try {
    const resIngest = ingestDocument(req.authUser!, {
      ...(req.body || {}),
      cycleId: req.params.id,
    });
    sendEnvelope(res, resIngest.document);
  } catch (err) {
    next(err);
  }
});

app.post('/api/cycles/:id/documents/link-drive', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as {
      category?: DocumentCategory;
      photoCategory?: PhotoCategory;
      title?: string;
      driveUrl?: string;
      driveFileId?: string;
      fileName?: string;
      notes?: string;
      documentId?: string;
    };
    const result = linkGoogleDriveDocument(req.authUser!, {
      cycleId: req.params.id,
      documentId: body.documentId,
      category: (body.category || 'LAP-DRAFT') as DocumentCategory,
      photoCategory: body.photoCategory,
      title: strVal(body.title),
      driveUrl: strVal(body.driveUrl),
      driveFileId: strVal(body.driveFileId),
      fileName: strVal(body.fileName),
      notes: strVal(body.notes),
    });
    sendEnvelope(res, result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/documents/link-drive', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as {
      cycleId?: string | null;
      category?: DocumentCategory;
      photoCategory?: PhotoCategory;
      title?: string;
      driveUrl?: string;
      driveFileId?: string;
      fileName?: string;
      notes?: string;
      documentId?: string;
      year?: number;
    };
    const result = linkGoogleDriveDocument(req.authUser!, {
      cycleId: body.cycleId || null,
      documentId: body.documentId,
      category: (body.category || 'LAP-DRAFT') as DocumentCategory,
      photoCategory: body.photoCategory,
      title: strVal(body.title),
      driveUrl: strVal(body.driveUrl),
      driveFileId: strVal(body.driveFileId),
      fileName: strVal(body.fileName),
      notes: strVal(body.notes),
      year: body.year ? Number(body.year) : 2026,
    });
    sendEnvelope(res, result);
  } catch (err) {
    next(err);
  }
});

app.get('/api/sheets-db/export-payload', requireAuth, (req, res, next) => {
  try {
    const year = req.query.year ? Number(req.query.year) : undefined;
    sendEnvelope(res, getSheetsExportPayload(year));
  } catch (err) {
    next(err);
  }
});

app.post('/api/sheets-db/import-payload', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as { tabs?: Record<string, string[][]>; year?: number };
    if (!body.tabs || typeof body.tabs !== 'object') {
      throw new DomainError(400, 'INVALID_SHEETS_PAYLOAD', 'Data tab Google Sheets tidak valid.');
    }
    const result = importSheetsPayload(req.authUser!, body.tabs, body.year ? Number(body.year) : 2026);
    sendEnvelope(res, result);
  } catch (err) {
    next(err);
  }
});

app.post('/api/documents/ingest', requireAuth, (req, res, next) => {
  try {
    const resIngest = ingestDocument(req.authUser!, req.body || {});
    sendEnvelope(res, resIngest);
  } catch (err) {
    next(err);
  }
});

app.post('/api/documents/bulk-ingest', requireAuth, (req, res, next) => {
  try {
    const files = (req.body || {}).files;
    if (!Array.isArray(files) || files.length === 0) {
      throw new DomainError(422, 'EMPTY_FILES', 'Pilih minimal satu berkas untuk bulk ingest.');
    }
    const results = bulkIngestDocuments(req.authUser!, files);
    sendEnvelope(res, { results });
  } catch (err) {
    next(err);
  }
});

app.post('/api/documents/:id/map', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as { cycleId?: string; category?: DocumentCategory; photoCategory?: PhotoCategory };
    const doc = mapInboxDocument(
      req.authUser!,
      req.params.id,
      strVal(body.cycleId),
      body.category || 'LAP-DRAFT',
      body.photoCategory
    );
    sendEnvelope(res, doc);
  } catch (err) {
    next(err);
  }
});

app.post('/api/documents/:id/submit-review', requireAuth, (req, res, next) => {
  try {
    sendEnvelope(res, submitDocumentForReview(req.authUser!, req.params.id));
  } catch (err) {
    next(err);
  }
});

app.post('/api/documents/:id/approve', requireAuth, (req, res, next) => {
  try {
    const remark = strVal((req.body || {}).remark) || 'Disetujui QA/QC';
    sendEnvelope(res, reviewDocument(req.authUser!, req.params.id, 'APPROVED', remark));
  } catch (err) {
    next(err);
  }
});

app.post('/api/documents/:id/reject', requireAuth, (req, res, next) => {
  try {
    const remark = strVal((req.body || {}).remark);
    sendEnvelope(res, reviewDocument(req.authUser!, req.params.id, 'REVISION_REQUIRED', remark));
  } catch (err) {
    next(err);
  }
});

app.post('/api/documents/:id/request-revision', requireAuth, (req, res, next) => {
  try {
    const remark = strVal((req.body || {}).remark);
    sendEnvelope(res, reviewDocument(req.authUser!, req.params.id, 'REVISION_REQUIRED', remark));
  } catch (err) {
    next(err);
  }
});

app.post('/api/documents/:id/finalize', requireAuth, (req, res, next) => {
  try {
    sendEnvelope(res, finalizeDocument(req.authUser!, req.params.id));
  } catch (err) {
    next(err);
  }
});

app.post('/api/documents/:id/correct', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as { fileName?: string; mimeType?: string; contentBase64?: string; reason?: string };
    const doc = correctFinalDocument(req.authUser!, req.params.id, {
      fileName: strVal(body.fileName),
      mimeType: strVal(body.mimeType) || 'application/pdf',
      contentBase64: strVal(body.contentBase64),
      reason: strVal(body.reason),
    });
    sendEnvelope(res, doc);
  } catch (err) {
    next(err);
  }
});

app.post('/api/documents/:id/download-token', requireAuth, (req, res, next) => {
  try {
    const { versionId } = (req.body || {}) as { versionId?: string };
    const dlToken = generateSignedDownloadToken(req.authUser!, req.params.id, versionId);
    sendEnvelope(res, {
      downloadUrl: `/api/documents/${req.params.id}/download?token=${encodeURIComponent(dlToken)}`,
      expiresInSeconds: 300,
    });
  } catch (err) {
    next(err);
  }
});

app.get('/api/documents/:id/download', (req, res, next) => {
  try {
    const token = String(req.query.token || '');
    const parsed = verifyToken(token);
    if (!parsed || parsed.docId !== req.params.id) {
      throw new DomainError(403, 'INVALID_DOWNLOAD_TOKEN', 'Tautan unduh kedaluwarsa atau tidak valid.');
    }
    const doc = db.documents.find((d) => d.id === req.params.id);
    if (!doc) throw new DomainError(404, 'DOC_NOT_FOUND', 'Dokumen tidak ditemukan.');
    const ver =
      (parsed.versionId ? doc.versions.find((v) => v.id === parsed.versionId) : null) ||
      doc.versions.find((v) => v.isCurrent);
    if (!ver) throw new DomainError(404, 'VERSION_NOT_FOUND', 'Versi file tidak ditemukan.');

    let content: Buffer | string = `Dokumen: ${doc.title}\nNama Baku: ${doc.namaBaku || '-'}\nNama Asli: ${doc.namaAsli}\nPath Logis: ${doc.logicalPath}\nAlat: ${doc.equipmentCode || '-'} (${doc.equipmentName || '-'})\nVersi: v${ver.versionNumber}\nStatus: ${ver.status}\nChecksum SHA-256: ${ver.fileHash}\n`;
    for (const blob of db.fileBlobs.values()) {
      if (blob.fileName === ver.fileName) {
        content = Buffer.from(blob.contentBase64, 'base64');
        break;
      }
    }
    res.setHeader('Content-Disposition', `attachment; filename="${doc.namaBaku || ver.fileName}"`);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(content);
  } catch (err) {
    next(err);
  }
});

app.put('/api/checklist/:id', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as {
      status: ChecklistStatus;
      evidenceDocumentId?: string | null;
      naReason?: string;
    };
    const item = updateChecklistOrDeliverable(
      req.authUser!,
      'checklist',
      req.params.id,
      body.status,
      body.evidenceDocumentId || null,
      body.naReason
    );
    sendEnvelope(res, item);
  } catch (err) {
    next(err);
  }
});

app.put('/api/deliverable/:id', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as {
      status: ChecklistStatus;
      evidenceDocumentId?: string | null;
      naReason?: string;
    };
    const item = updateChecklistOrDeliverable(
      req.authUser!,
      'deliverable',
      req.params.id,
      body.status,
      body.evidenceDocumentId || null,
      body.naReason
    );
    sendEnvelope(res, item);
  } catch (err) {
    next(err);
  }
});

// ==========================================
// DIAGNOSTICS & YOY COMPARISON
// ==========================================
app.get('/api/diagnostics/summary', requireAuth, (req, res, next) => {
  try {
    const year = req.query.year ? Number(req.query.year) : 2026;
    const filters = {
      year,
      bidang: parseListParam(req.query.bidang),
      area: parseListParam(req.query.area),
      equipmentTypeId: parseListParam(req.query.equipmentTypeId),
      search: req.query.search ? String(req.query.search) : undefined,
    };
    sendEnvelope(res, computeDiagnostics(req.authUser!, filters), { filters });
  } catch (err) {
    next(err);
  }
});

app.get('/api/diagnostics/alerts', requireAuth, (req, res, next) => {
  try {
    const year = req.query.year ? Number(req.query.year) : 2026;
    evaluateDiagnosticRules(year);
    const status = req.query.status ? String(req.query.status) : '';
    const severity = req.query.severity ? String(req.query.severity) : '';
    const category = req.query.category ? String(req.query.category) : '';
    const alerts = db.diagAlerts.filter((a) => {
      if (status && a.status !== status) return false;
      if (severity && a.severity !== severity) return false;
      if (category && a.category !== category) return false;
      return true;
    });
    sendEnvelope(res, alerts);
  } catch (err) {
    next(err);
  }
});

app.patch('/api/diagnostics/alerts/:id', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as {
      action?: 'ACKNOWLEDGE' | 'ASSIGN' | 'RESOLVE';
      assigneeId?: string;
      reasonCode?: string;
      reasonNote?: string;
    };
    if (!body.action || !['ACKNOWLEDGE', 'ASSIGN', 'RESOLVE'].includes(body.action)) {
      throw new DomainError(400, 'INVALID_ACTION', 'Aksi alert harus ACKNOWLEDGE, ASSIGN, atau RESOLVE.');
    }
    const updated = updateDiagnosticAlert(req.authUser!, req.params.id, body.action, body);
    sendEnvelope(res, updated);
  } catch (err) {
    next(err);
  }
});

app.post('/api/diagnostics/evaluate', requireAuth, (req, res, next) => {
  try {
    if (req.authUser!.role === 'KLIEN') throw new DomainError(403, 'FORBIDDEN', 'KLIEN bersifat read-only.');
    const year = Number((req.body || {}).year || 2026);
    const alerts = evaluateDiagnosticRules(year);
    sendEnvelope(res, { year, totalAlerts: alerts.length, openAlerts: alerts.filter((a) => a.status !== 'RESOLVED').length });
  } catch (err) {
    next(err);
  }
});

app.get('/api/diagnostics/yoy', requireAuth, (req, res) => {
  const search = req.query.search ? String(req.query.search) : undefined;
  const onlyAttention = req.query.onlyAttention === 'true';
  sendEnvelope(res, computeYoYComparison(search, onlyAttention));
});

// ==========================================
// CONTRACT YEAR LIFECYCLE
// ==========================================
app.get('/api/contract-years/:year/close-checklist', requireAuth, (req, res, next) => {
  try {
    sendEnvelope(res, getCloseYearChecklist(Number(req.params.year)));
  } catch (err) {
    next(err);
  }
});

app.post('/api/contract-years/:year/close', requireAuth, (req, res, next) => {
  try {
    sendEnvelope(res, closeContractYear(req.authUser!, Number(req.params.year)));
  } catch (err) {
    next(err);
  }
});

app.post('/api/contract-years/:year/reopen', requireAuth, (req, res, next) => {
  try {
    const reason = strVal((req.body || {}).reason);
    sendEnvelope(res, reopenContractYear(req.authUser!, Number(req.params.year), reason));
  } catch (err) {
    next(err);
  }
});

app.post('/api/contract-years/:year/open-wizard', requireAuth, (req, res, next) => {
  try {
    const sourceYear = Number(req.params.year);
    const body = (req.body || {}) as { newYear?: number; targetEndDate?: string };
    const newYear = Number(body.newYear || sourceYear + 1);
    const targetEndDate = strVal(body.targetEndDate) || `${newYear}-12-20`;
    sendEnvelope(res, openNextContractYearWizard(req.authUser!, sourceYear, newYear, targetEndDate));
  } catch (err) {
    next(err);
  }
});

app.post('/api/contract-years/:year/generate-cycles', requireAuth, (req, res, next) => {
  try {
    sendEnvelope(res, generateCyclesForYear(req.authUser!, Number(req.params.year)));
  } catch (err) {
    next(err);
  }
});

// ==========================================
// TASKS, NOTIFICATIONS & FINDINGS
// ==========================================
app.get('/api/tasks', requireAuth, (req, res) => {
  const user = req.authUser!;
  const statusFilter = req.query.status ? String(req.query.status) : 'OPEN';
  const scope =
    req.query.scope === 'team' && (user.role === 'PM' || user.role === 'ADMIN' || user.role === 'KOORDINATOR')
      ? 'team'
      : 'mine';

  const list = db.tasks.filter((t) => {
    if (scope === 'mine' && t.assigneeId !== user.id) return false;
    if (statusFilter === 'OVERDUE') {
      const todayIso = REFERENCE_NOW.toISOString().slice(0, 10);
      return t.status !== 'COMPLETED' && t.status !== 'CANCELLED' && t.dueDate < todayIso;
    }
    if (statusFilter !== 'ALL' && t.status !== statusFilter) return false;
    return true;
  });

  sendEnvelope(res, list);
});

app.post('/api/tasks', requireAuth, (req, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role === 'KLIEN') throw new DomainError(403, 'FORBIDDEN', 'KLIEN bersifat read-only.');
    const body = (req.body || {}) as {
      title?: string;
      description?: string;
      assigneeId?: string;
      priority?: TaskPriority;
      dueDate?: string;
      cycleId?: string;
    };
    const title = strVal(body.title);
    const assigneeId = strVal(body.assigneeId);
    const dueDate = strVal(body.dueDate);
    if (!title || !assigneeId || !dueDate) {
      throw new DomainError(422, 'MISSING_FIELDS', 'Judul tugas, penanggung jawab, dan batas waktu wajib diisi.');
    }
    const assignee = db.users.find((u) => u.id === assigneeId);
    if (!assignee) throw new DomainError(404, 'USER_NOT_FOUND', 'Penanggung jawab tidak ditemukan.');
    const cyc = body.cycleId ? db.cycles.find((c) => c.id === body.cycleId) : undefined;
    const task = {
      id: `tsk-${crypto.randomUUID()}`,
      title,
      description: strVal(body.description),
      assigneeId: assignee.id,
      assigneeName: assignee.fullName,
      priority: body.priority || 'MEDIUM',
      dueDate,
      status: 'OPEN' as TaskStatus,
      entityType: 'CYCLE' as const,
      entityId: body.cycleId || 'general',
      cycleId: body.cycleId,
      equipmentCode: cyc?.equipmentCode,
      createdByName: user.fullName,
      createdAt: new Date().toISOString(),
      completedAt: null,
    };
    db.tasks.unshift(task);
    sendEnvelope(res, task);
  } catch (err) {
    next(err);
  }
});

app.patch('/api/tasks/:id', requireAuth, (req, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role === 'KLIEN') throw new DomainError(403, 'FORBIDDEN', 'KLIEN bersifat read-only.');
    const task = db.tasks.find((t) => t.id === req.params.id);
    if (!task) throw new DomainError(404, 'TASK_NOT_FOUND', 'Tugas tidak ditemukan.');
    const { status } = (req.body || {}) as { status?: TaskStatus };
    if (!status) throw new DomainError(400, 'INVALID_STATUS', 'Status tugas wajib diisi.');
    task.status = status;
    task.completedAt = status === 'COMPLETED' ? new Date().toISOString() : null;
    sendEnvelope(res, task);
  } catch (err) {
    next(err);
  }
});

app.get('/api/notifications', requireAuth, (req, res) => {
  const list = db.notifications.filter((n) => n.userId === req.authUser!.id);
  sendEnvelope(res, list);
});

app.put('/api/notifications/:id/read', requireAuth, (req, res, next) => {
  try {
    const notif = db.notifications.find((n) => n.id === req.params.id && n.userId === req.authUser!.id);
    if (!notif) throw new DomainError(404, 'NOTIF_NOT_FOUND', 'Notifikasi tidak ditemukan.');
    notif.readAt = new Date().toISOString();
    sendEnvelope(res, notif);
  } catch (err) {
    next(err);
  }
});

app.get('/api/findings', requireAuth, (req, res) => {
  const year = req.query.year ? Number(req.query.year) : undefined;
  const severity = req.query.severity ? String(req.query.severity) : '';
  const status = req.query.status ? String(req.query.status) : '';

  const list = db.findings.filter((f) => {
    if (year && f.contractYear !== year) return false;
    if (severity && f.severity !== severity) return false;
    if (status && f.status !== status) return false;
    return true;
  });
  sendEnvelope(res, list);
});

app.post('/api/findings', requireAuth, (req, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role !== 'INSPEKTOR' && user.role !== 'PM' && user.role !== 'QAQC' && user.role !== 'ADMIN') {
      throw new DomainError(403, 'FORBIDDEN', 'Anda tidak berwenang mencatat temuan inspeksi.');
    }
    const body = (req.body || {}) as {
      cycleId?: string;
      category?: string;
      severity?: FindingSeverity;
      description?: string;
      recommendation?: string;
      dueDate?: string;
      recurringOfId?: string | null;
    };
    const cycleRaw = db.cycles.find((c) => c.id === body.cycleId);
    if (!cycleRaw) throw new DomainError(404, 'CYCLE_NOT_FOUND', 'Cycle tidak ditemukan.');
    assertYearMutable(cycleRaw.contractYear);
    const description = strVal(body.description);
    const recommendation = strVal(body.recommendation);
    const dueDate = strVal(body.dueDate);
    if (!description || !recommendation || !dueDate) {
      throw new DomainError(422, 'MISSING_FIELDS', 'Deskripsi, rekomendasi, dan batas waktu temuan wajib diisi.');
    }
    const finding = {
      id: `fnd-${crypto.randomUUID().slice(0, 8)}`,
      cycleId: cycleRaw.id,
      equipmentId: cycleRaw.equipmentId,
      equipmentCode: cycleRaw.equipmentCode,
      equipmentTypeName: cycleRaw.equipmentTypeName,
      area: cycleRaw.area,
      contractYear: cycleRaw.contractYear,
      category: strVal(body.category) || 'Korosi',
      severity: body.severity || 'MEDIUM',
      description,
      recommendation,
      dueDate,
      status: 'OPEN' as FindingStatus,
      recurringOfId: body.recurringOfId || null,
      createdByName: user.fullName,
      createdAt: new Date().toISOString(),
    };
    db.findings.unshift(finding);
    recordAudit(user, 'CREATE_FINDING', 'finding', finding.id, `Mencatat temuan ${finding.severity} pada ${cycleRaw.equipmentCode}.`);
    evaluateDiagnosticRules(cycleRaw.contractYear);
    sendEnvelope(res, finding);
  } catch (err) {
    next(err);
  }
});

app.patch('/api/findings/:id', requireAuth, (req, res, next) => {
  try {
    const user = req.authUser!;
    if (user.role === 'KLIEN') throw new DomainError(403, 'FORBIDDEN', 'KLIEN bersifat read-only.');
    const f = db.findings.find((item) => item.id === req.params.id);
    if (!f) throw new DomainError(404, 'FINDING_NOT_FOUND', 'Temuan tidak ditemukan.');
    assertYearMutable(f.contractYear);
    const { status } = (req.body || {}) as { status?: FindingStatus };
    if (status) f.status = status;
    recordAudit(user, 'UPDATE_FINDING', 'finding', f.id, `Ubah status temuan ${f.equipmentCode} menjadi ${f.status}.`);
    sendEnvelope(res, f);
  } catch (err) {
    next(err);
  }
});

// ==========================================
// REPORTS & PACKAGES (7 TYPES incl. PAKET_HANDOVER)
// ==========================================
app.get('/api/reports', requireAuth, (_req, res) => {
  sendEnvelope(res, db.reportJobs);
});

app.post('/api/reports', requireAuth, (req, res, next) => {
  try {
    const user = req.authUser!;
    const body = (req.body || {}) as {
      type?: ReportJobRecord['type'];
      format?: ReportJobRecord['format'];
      year?: number;
      filtersSummary?: string;
    };
    const jobYear = Number(body.year || 2026);
    const matching = filterCyclesForUser(user, { year: jobYear });
    const jobId = `rep-${crypto.randomUUID().slice(0, 8)}`;
    const job: ReportJobRecord = {
      id: jobId,
      type: body.type || 'REKAP_PROGRES',
      format: body.format || 'CSV_EXCEL',
      year: jobYear,
      filtersSummary: strVal(body.filtersSummary) || `Tahun Kontrak ${jobYear}`,
      status: 'QUEUED',
      createdByName: user.fullName,
      createdAt: new Date().toISOString(),
      completedAt: null,
      asOfDate: new Date().toISOString(),
      rowCount: matching.length,
    };
    db.reportJobs.unshift(job);

    setTimeout(() => {
      job.status = 'PROCESSING';
      setTimeout(() => {
        job.status = 'COMPLETED';
        job.completedAt = new Date().toISOString();
      }, 400);
    }, 250);

    recordAudit(user, 'EXPORT_REPORT', 'report_job', jobId, `Membuat laporan ${job.type} (${job.year}).`);
    sendEnvelope(res, job);
  } catch (err) {
    next(err);
  }
});

app.get('/api/reports/:id/download', requireAuth, (req, res, next) => {
  try {
    const job = db.reportJobs.find((r) => r.id === req.params.id);
    if (!job) throw new DomainError(404, 'REPORT_NOT_FOUND', 'Report job tidak ditemukan.');
    const cycles = filterCyclesForUser(req.authUser!, { year: job.year });

    if (job.format === 'HTML_PRINT') {
      const rowsHtml = cycles
        .slice(0, 200)
        .map(
          (c) =>
            `<tr><td>${c.equipmentCode}</td><td>${c.equipmentName}</td><td>${c.equipmentTypeName}</td><td>${c.area}</td><td>${STAGE_METADATA[c.currentStage].label}</td><td>${c.progressPct}%</td><td>${c.grade || '-'}</td></tr>`
        )
        .join('');
      const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${job.type} ${job.year}</title><style>body{font-family:sans-serif;padding:24px;color:#111}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #ccc;padding:6px 8px;font-size:12px;text-align:left}th{background:#123B63;color:#fff}</style></head><body><h1>PT Semen Padang — ${job.type} (${job.year})</h1><p>As Of: ${job.asOfDate} WIB | Dibuat oleh: ${job.createdByName}</p><table><thead><tr><th>Kode</th><th>Nama Alat</th><th>Jenis</th><th>Area</th><th>Tahap</th><th>Progres</th><th>Grade</th></tr></thead><tbody>${rowsHtml}</tbody></table></body></html>`;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${job.type}_${job.year}.html"`);
      return res.send(html);
    }

    let lines: string[];
    if (job.type === 'PAKET_HANDOVER') {
      const msByCycle = new Map(
        db.milestones.filter((m) => m.type === 'SUKET_ISSUED').map((m) => [m.cycleId, m])
      );
      const hoByCycle = new Map(
        db.milestones.filter((m) => m.type === 'HANDED_OVER').map((m) => [m.cycleId, m])
      );
      lines = [
        `"Paket Handover Multi-Tahun PT Semen Padang","Tahun ${job.year}"`,
        `"Kontrak","${db.contracts[0].contractNumber}"`,
        `"As Of (WIB)","${job.asOfDate}"`,
        '',
        'Kode Alat,Nama Alat,Jenis Alat,Area,Tahap Akhir,Grade,Nomor SUKET,Tgl Terbit SUKET,Masa Berlaku SUKET,Penerima SHE,Dokumen FINAL',
        ...cycles.map((c) => {
          const ms = msByCycle.get(c.id);
          const ho = hoByCycle.get(c.id);
          const finals = db.documents
            .filter((d) => d.cycleId === c.id && d.status === 'FINAL')
            .map((d) => d.namaBaku || d.title)
            .join(' | ');
          return `"${c.equipmentCode}","${c.equipmentName}","${c.equipmentTypeName}","${c.area}","${STAGE_METADATA[c.currentStage].label}","${c.grade || '-'}","${ms?.number || '-'}","${ms?.date || '-'}","${ms?.expiryDate || '-'}","${ho?.recipient || '-'}","${finals}"`;
        }),
      ];
    } else if (job.type === 'PERBANDINGAN_YOY') {
      const yoy = computeYoYComparison();
      lines = [
        `"Perbandingan Multi-Tahun (YoY) PT Semen Padang","As Of ${job.asOfDate}"`,
        '',
        'Kode Alat,Nama Alat,Jenis Alat,Area,Grade 2024,Grade 2025,Grade 2026,Tren,Temuan Berulang,Catatan Perhatian',
        ...yoy.map(
          (y) =>
            `"${y.equipmentCode}","${y.equipmentName}","${y.equipmentTypeName}","${y.area}","${y.grade2024 || '-'}","${y.grade2025 || '-'}","${y.grade2026 || '-'}","${y.trend}",${y.recurringFindingsCount},"${y.attentionReason || '-'}"`
        ),
      ];
    } else {
      lines = [
        `"Laporan","${job.type}"`,
        `"Tahun Kontrak","${job.year}"`,
        `"Filter","${job.filtersSummary}"`,
        `"Tanggal Data (WIB)","${job.asOfDate}"`,
        `"Dibuat Oleh","${job.createdByName}"`,
        '',
        'Kode Alat,Nama Alat,Jenis Alat,Bidang,Area,Tahun Kontrak,Tahap Saat Ini,Progress (%),Aging (Hari Kerja),Status Aging,Penanggung Jawab',
        ...cycles.map(
          (c) =>
            `"${c.equipmentCode}","${c.equipmentName}","${c.equipmentTypeName}","${c.bidang}","${c.area}",${c.contractYear},"${STAGE_METADATA[c.currentStage].label}",${c.progressPct},${c.agingDays},"${c.agingStatus}","${c.ownerName}"`
        ),
      ];
    }

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${job.type}_${job.year}_${job.id}.csv"`);
    res.send('\uFEFF' + lines.join('\r\n'));
  } catch (err) {
    next(err);
  }
});

// ==========================================
// ADMINISTRATION (USERS, SETTINGS, AUDIT)
// ==========================================
app.get('/api/users', requireAuth, (req, res, next) => {
  try {
    if (req.authUser!.role !== 'ADMIN' && req.authUser!.role !== 'PM') {
      throw new DomainError(403, 'FORBIDDEN', 'Akses manajemen user dibatasi untuk ADMIN dan PM.');
    }
    sendEnvelope(res, db.users.map(sanitizeUser));
  } catch (err) {
    next(err);
  }
});

app.post('/api/users', requireAuth, (req, res, next) => {
  try {
    const body = (req.body || {}) as {
      username?: string;
      email?: string;
      fullName?: string;
      role?: Role;
      password?: string;
      mustChangePassword?: boolean;
    };
    const created = createUserAccount(req.authUser!, {
      username: strVal(body.username),
      email: strVal(body.email),
      fullName: strVal(body.fullName),
      role: body.role || 'INSPEKTOR',
      password: typeof body.password === 'string' ? body.password : '',
      mustChangePassword: body.mustChangePassword ?? true,
    });
    sendEnvelope(res, created);
  } catch (err) {
    next(err);
  }
});

app.patch('/api/users/:id/status', requireAuth, (req, res, next) => {
  try {
    if (req.authUser!.role !== 'ADMIN') {
      throw new DomainError(403, 'FORBIDDEN', 'Hanya ADMIN yang dapat mengubah status akun.');
    }
    const u = db.users.find((item) => item.id === req.params.id);
    if (!u) throw new DomainError(404, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan.');
    const { status } = (req.body || {}) as { status: 'ACTIVE' | 'INACTIVE' };
    if (status !== 'ACTIVE' && status !== 'INACTIVE') {
      throw new DomainError(422, 'INVALID_STATUS', 'Status harus ACTIVE atau INACTIVE.');
    }
    u.status = status;
    recordAudit(req.authUser!, 'UPDATE_USER_STATUS', 'user', u.id, `Ubah status ${u.username} menjadi ${status}.`);
    sendEnvelope(res, sanitizeUser(u));
  } catch (err) {
    next(err);
  }
});

app.post('/api/users/:id/reset-password', requireAuth, (req, res, next) => {
  try {
    if (req.authUser!.role !== 'ADMIN') {
      throw new DomainError(403, 'FORBIDDEN', 'Hanya ADMIN yang dapat mereset kata sandi pengguna.');
    }
    const u = db.users.find((item) => item.id === req.params.id);
    if (!u) throw new DomainError(404, 'USER_NOT_FOUND', 'Pengguna tidak ditemukan.');
    const tempPassword = typeof (req.body || {}).tempPassword === 'string' && (req.body as { tempPassword: string }).tempPassword.length >= 10
      ? (req.body as { tempPassword: string }).tempPassword
      : 'RiksaUjiTemp2026!';
    const hashed = hashPassword(tempPassword);
    u.passwordHash = hashed.hash;
    u.passwordSalt = hashed.salt;
    u.mustChangePassword = true;
    u.lockedUntil = null;
    u.failedLoginAttempts = 0;
    recordAudit(req.authUser!, 'RESET_USER_PASSWORD', 'user', u.id, `Reset kata sandi ${u.username} (wajib ganti saat login).`);
    sendEnvelope(res, { user: sanitizeUser(u), tempPassword });
  } catch (err) {
    next(err);
  }
});

app.get('/api/settings', requireAuth, (req, res, next) => {
  try {
    if (req.authUser!.role !== 'ADMIN' && req.authUser!.role !== 'PM') {
      throw new DomainError(403, 'FORBIDDEN', 'Akses pengaturan kontrak dibatasi untuk ADMIN dan PM.');
    }
    sendEnvelope(res, {
      contract: db.contracts[0],
      contractYears: db.contractYears,
      diagRules: db.diagRules,
      formDefinitions: db.formDefinitions,
    });
  } catch (err) {
    next(err);
  }
});

app.put('/api/settings/:year', requireAuth, (req, res, next) => {
  try {
    if (req.authUser!.role !== 'ADMIN' && req.authUser!.role !== 'PM') {
      throw new DomainError(403, 'FORBIDDEN', 'Hanya ADMIN atau PM yang dapat mengubah konfigurasi kontrak.');
    }
    const cy = getContractYearConfig(Number(req.params.year));
    const body = (req.body || {}) as {
      stageWeights?: Record<LinearStage, number>;
      stageSlaDays?: Record<LinearStage, number | null>;
      suketThresholds?: { warningDays: number | null; criticalDays: number | null };
      healthWeights?: { progress: number; aging: number; docs: number; quality: number; adherence: number };
      targetEndDate?: string;
    };
    if (body.stageWeights) cy.stageWeights = body.stageWeights;
    if (body.stageSlaDays) cy.stageSlaDays = body.stageSlaDays;
    if (body.suketThresholds) cy.suketThresholds = body.suketThresholds;
    if (body.healthWeights) cy.healthWeights = body.healthWeights;
    if (body.targetEndDate) cy.targetEndDate = body.targetEndDate;

    recordAudit(
      req.authUser!,
      'UPDATE_CONTRACT_SETTINGS',
      'contract_year',
      cy.id,
      `Memperbarui bobot tahap, SLA, dan bobot Health Score tahun kontrak ${cy.year}.`
    );
    evaluateDiagnosticRules(cy.year);
    sendEnvelope(res, cy);
  } catch (err) {
    next(err);
  }
});

app.put('/api/settings/rules/:ruleId', requireAuth, (req, res, next) => {
  try {
    if (req.authUser!.role !== 'ADMIN' && req.authUser!.role !== 'PM') {
      throw new DomainError(403, 'FORBIDDEN', 'Hanya ADMIN atau PM yang dapat mengubah aturan diagnostik.');
    }
    const rule = db.diagRules.find((r) => r.ruleId === req.params.ruleId);
    if (!rule) throw new DomainError(404, 'RULE_NOT_FOUND', 'Aturan diagnostik tidak ditemukan.');
    const body = (req.body || {}) as { active?: boolean; severity?: 'HIGH' | 'MEDIUM' | 'LOW'; params?: Record<string, number> };
    if (typeof body.active === 'boolean') rule.active = body.active;
    if (body.severity) rule.severity = body.severity;
    if (body.params) rule.params = { ...rule.params, ...body.params };
    evaluateDiagnosticRules(2026);
    recordAudit(req.authUser!, 'UPDATE_DIAG_RULE', 'diag_rule', rule.ruleId, `Memperbarui aturan ${rule.ruleId} (active=${rule.active}).`);
    sendEnvelope(res, rule);
  } catch (err) {
    next(err);
  }
});

app.get('/api/audit-logs', requireAuth, (req, res, next) => {
  try {
    if (req.authUser!.role !== 'ADMIN' && req.authUser!.role !== 'PM') {
      throw new DomainError(403, 'FORBIDDEN', 'Audit log hanya dapat diakses oleh ADMIN dan PM.');
    }
    sendEnvelope(res, db.auditLogs.slice(0, 200));
  } catch (err) {
    next(err);
  }
});

// Catch unmatched /api/* endpoints as JSON so SPA fallback never serves HTML for API requests
app.all('/api/*', (req, res) => {
  res.status(404).json({
    data: null,
    meta: { generatedAt: new Date().toISOString() },
    errors: [{ code: 'API_NOT_FOUND', message: `Endpoint ${req.method} ${req.path} tidak ditemukan.` }],
  });
});

// Unified Error Handler
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof DomainError) {
    return res.status(err.status).json({
      data: null,
      meta: { generatedAt: new Date().toISOString() },
      errors: [{ code: err.code, message: err.message, details: err.details || [] }],
    });
  }
  if (err && typeof err === 'object' && 'type' in err && (err as { type?: string }).type === 'entity.parse.failed') {
    return res.status(400).json({
      data: null,
      meta: { generatedAt: new Date().toISOString() },
      errors: [{ code: 'INVALID_JSON_BODY', message: 'Format payload JSON tidak valid.' }],
    });
  }
  console.error('Unhandled API Error:', err);
  return res.status(500).json({
    data: null,
    meta: { generatedAt: new Date().toISOString() },
    errors: [{ code: 'INTERNAL_SERVER_ERROR', message: 'Terjadi kesalahan internal pada server.' }],
  });
});

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const distDir = path.resolve(process.cwd(), 'dist');
  const distIndex = path.join(distDir, 'index.html');
  const useStaticDist =
    process.env.NODE_ENV === 'production' ||
    (process.env.npm_lifecycle_event === 'start' && fs.existsSync(distIndex));

  if (!useStaticDist) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(distIndex);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT} (mode=${useStaticDist ? 'production' : 'dev'})`);
  });
}

startServer();
