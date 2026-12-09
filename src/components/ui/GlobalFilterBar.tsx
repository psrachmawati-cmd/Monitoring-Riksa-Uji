import { useState } from 'react';
import { Filter, Search, X, ChevronDown } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { GlobalFilters } from '../../hooks/useGlobalFilters';
import { PipelineStage, STAGE_METADATA } from '../../../shared/types';

function MultiSelectDropdown({
  label,
  options,
  selected,
  onChange,
}: {
  label: string;
  options: Array<{ value: string; label: string }>;
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);

  const toggle = (val: string) => {
    if (selected.includes(val)) onChange(selected.filter((s) => s !== val));
    else onChange([...selected, val]);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((p) => !p)}
        className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
          selected.length > 0
            ? 'border-[#2F80C0] bg-[#2F80C0]/5 text-[#123B63]'
            : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
        }`}
      >
        <span>{label}</span>
        {selected.length > 0 && (
          <span className="font-mono text-[11px] font-semibold text-[#2F80C0]">({selected.length})</span>
        )}
        <ChevronDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute left-0 mt-1.5 w-60 max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg z-40 p-1.5">
            {options.map((opt) => {
              const checked = selected.includes(opt.value);
              return (
                <label
                  key={opt.value}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-md hover:bg-slate-50 cursor-pointer text-xs text-slate-700"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(opt.value)}
                    className="rounded border-slate-300 text-[#123B63] focus:ring-[#2F80C0]"
                  />
                  <span className="truncate">{opt.label}</span>
                </label>
              );
            })}
            {selected.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  onChange([]);
                  setOpen(false);
                }}
                className="w-full mt-1 pt-1.5 border-t border-slate-100 text-center text-xs text-[#176B87] hover:underline py-1"
              >
                Hapus pilihan
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function GlobalFilterBar({
  filters,
  onUpdate,
  onReset,
  showStageFilter = false,
  showAttentionToggle = false,
}: {
  filters: GlobalFilters;
  onUpdate: (patch: Partial<GlobalFilters>) => void;
  onReset: () => void;
  showStageFilter?: boolean;
  showAttentionToggle?: boolean;
}) {
  const { meta } = useAuth();
  const years = meta?.contractYears.map((c) => c.year) || [2024, 2025, 2026];
  const bidangOpts = (meta?.bidang || []).map((b) => ({ value: b, label: b }));
  const areaOpts = (meta?.areas || []).map((a) => ({ value: a, label: a }));
  const typeOpts = (meta?.equipmentTypes || []).map((t) => ({ value: t.id, label: t.name }));
  const stageOpts = (Object.keys(STAGE_METADATA) as PipelineStage[]).map((st) => ({
    value: st,
    label: STAGE_METADATA[st].label,
  }));

  const hasActiveFilters =
    filters.bidang.length > 0 ||
    filters.area.length > 0 ||
    filters.equipmentTypeId.length > 0 ||
    filters.stage.length > 0 ||
    filters.search.trim().length > 0 ||
    filters.onlyAttention;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2.5">
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600 pr-1">
          <Filter className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          <span>Filter</span>
        </div>

        <div>
          <label htmlFor="filter-year" className="sr-only">
            Tahun Kontrak
          </label>
          <select
            id="filter-year"
            value={filters.year}
            onChange={(e) => onUpdate({ year: Number(e.target.value) })}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-[#123B63] focus:outline-none focus:border-[#2F80C0]"
          >
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>

        <MultiSelectDropdown
          label="Bidang"
          options={bidangOpts}
          selected={filters.bidang}
          onChange={(bidang) => onUpdate({ bidang })}
        />

        <MultiSelectDropdown
          label="Area"
          options={areaOpts}
          selected={filters.area}
          onChange={(area) => onUpdate({ area })}
        />

        <MultiSelectDropdown
          label="Jenis Alat"
          options={typeOpts}
          selected={filters.equipmentTypeId}
          onChange={(equipmentTypeId) => onUpdate({ equipmentTypeId })}
        />

        {showStageFilter && (
          <MultiSelectDropdown
            label="Tahap"
            options={stageOpts}
            selected={filters.stage}
            onChange={(stage) => onUpdate({ stage: stage as PipelineStage[] })}
          />
        )}

        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="text"
            value={filters.search}
            onChange={(e) => onUpdate({ search: e.target.value })}
            placeholder="Cari kode alat, nama, atau nomor SUKET..."
            aria-label="Cari kode alat, nama, atau nomor SUKET"
            className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2F80C0]"
          />
        </div>

        {showAttentionToggle && (
          <label className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 cursor-pointer hover:bg-slate-50 whitespace-nowrap">
            <input
              type="checkbox"
              checked={filters.onlyAttention}
              onChange={(e) => onUpdate({ onlyAttention: e.target.checked })}
              className="rounded border-slate-300 text-[#123B63] focus:ring-[#2F80C0]"
            />
            <span>Hanya perlu tindakan</span>
          </label>
        )}

        {hasActiveFilters && (
          <button
            type="button"
            onClick={onReset}
            className="h-9 px-3 rounded-lg text-xs font-medium text-[#B42318] hover:bg-[#B42318]/5 transition-colors whitespace-nowrap"
          >
            Reset Filter
          </button>
        )}
      </div>

      {hasActiveFilters && (
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
          <span className="text-[11px] text-slate-500 mr-1">Filter aktif:</span>
          {filters.bidang.map((b) => (
            <button
              key={`b-${b}`}
              type="button"
              onClick={() => onUpdate({ bidang: filters.bidang.filter((x) => x !== b) })}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-xs text-slate-700"
            >
              <span>Bidang: {b}</span>
              <X className="w-3 h-3" />
            </button>
          ))}
          {filters.area.map((a) => (
            <button
              key={`a-${a}`}
              type="button"
              onClick={() => onUpdate({ area: filters.area.filter((x) => x !== a) })}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-xs text-slate-700"
            >
              <span>Area: {a}</span>
              <X className="w-3 h-3" />
            </button>
          ))}
          {filters.equipmentTypeId.map((id) => {
            const label = meta?.equipmentTypes.find((t) => t.id === id)?.name || id;
            return (
              <button
                key={`t-${id}`}
                type="button"
                onClick={() => onUpdate({ equipmentTypeId: filters.equipmentTypeId.filter((x) => x !== id) })}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-xs text-slate-700"
              >
                <span>Jenis: {label}</span>
                <X className="w-3 h-3" />
              </button>
            );
          })}
          {filters.stage.map((st) => (
            <button
              key={`st-${st}`}
              type="button"
              onClick={() => onUpdate({ stage: filters.stage.filter((x) => x !== st) })}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-xs text-slate-700"
            >
              <span>Tahap: {STAGE_METADATA[st]?.label || st}</span>
              <X className="w-3 h-3" />
            </button>
          ))}
          {filters.search.trim() && (
            <button
              type="button"
              onClick={() => onUpdate({ search: '' })}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-xs text-slate-700"
            >
              <span>Cari: {filters.search}</span>
              <X className="w-3 h-3" />
            </button>
          )}
          {filters.onlyAttention && (
            <button
              type="button"
              onClick={() => onUpdate({ onlyAttention: false })}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#B7791F]/10 hover:bg-[#B7791F]/20 text-xs text-[#8F5B12]"
            >
              <span>Hanya perlu tindakan</span>
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
