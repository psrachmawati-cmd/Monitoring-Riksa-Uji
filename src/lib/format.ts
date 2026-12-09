import {
  DocumentStatus,
  FindingSeverity,
  MilestoneType,
  PipelineStage,
  Role,
  STAGE_METADATA,
} from '../../shared/types';

export function formatWibDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const formatted = new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  }).format(d);
  return `${formatted} WIB`;
}

export function formatWibDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(d);
}

export function formatWibTimeRange(startIso: string, endIso: string): string {
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return '—';
  const datePart = new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(s);
  const startT = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  }).format(s);
  const endT = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  }).format(e);
  return `${datePart}, ${startT}–${endT} WIB`;
}

export function formatPercent(val: number, decimals = 2): string {
  return `${val.toFixed(decimals).replace('.', ',')}%`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getStageLabel(stage: PipelineStage): string {
  return STAGE_METADATA[stage]?.label || stage;
}

export function getDocStatusLabel(status: DocumentStatus): string {
  const map: Record<DocumentStatus, string> = {
    DRAFT: 'Draft',
    IN_REVIEW: 'Menunggu Review',
    APPROVED: 'Disetujui QA/QC',
    REVISION_REQUIRED: 'Perlu Revisi',
    FINAL: 'Final (Terkunci)',
    SUPERSEDED: 'Digantikan (Superseded)',
    ARCHIVED: 'Diarsipkan',
  };
  return map[status] || status;
}

export function getMilestoneLabel(type: MilestoneType): string {
  const map: Record<MilestoneType, string> = {
    SUBMITTED_TO_AUTHORITY: 'Pengajuan ke Instansi (Disnaker)',
    SUKET_ISSUED: 'Penerbitan SUKET',
    PRINTED_BOUND: 'Cetak & Jilid Laporan',
    HANDED_OVER: 'Serah Terima ke Unit SHE',
  };
  return map[type] || type;
}

export function getSeverityLabel(severity: FindingSeverity): string {
  const map: Record<FindingSeverity, string> = {
    LOW: 'Rendah',
    MEDIUM: 'Sedang',
    HIGH: 'Tinggi',
    CRITICAL: 'Kritis',
  };
  return map[severity] || severity;
}

export function getRoleLabel(role: Role): string {
  const map: Record<Role, string> = {
    ADMIN: 'Administrator Sistem',
    PM: 'Project Manager',
    KOORDINATOR: 'Koordinator Penjadwalan',
    INSPEKTOR: 'Inspektor (Ahli K3)',
    QAQC: 'QA/QC Reviewer',
    DOC_CONTROLLER: 'Document Controller',
    KLIEN: 'Klien (Unit SHE PT Semen Padang)',
  };
  return map[role] || role;
}

export function getDefaultRouteForRole(role: Role): string {
  switch (role) {
    case 'ADMIN':
      return '/users';
    case 'PM':
      return '/dashboard';
    case 'KOORDINATOR':
      return '/scheduling';
    case 'INSPEKTOR':
      return '/tasks';
    case 'QAQC':
      return '/documents?tab=review';
    case 'DOC_CONTROLLER':
      return '/documents?tab=inbox';
    case 'KLIEN':
      return '/dashboard';
    default:
      return '/dashboard';
  }
}
