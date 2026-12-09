import type { PipelineStage } from '../shared/types.ts';

export interface SeedEquipmentSpec {
  code: string;
  rawSerial: string;
  typeId: string;
  area: string;
  locationDetail: string;
  stage2026: PipelineStage;
  inspectionDate?: string;
  inspectorTeam?: string;
  clientEscort?: string;
  reportDoneDate?: string;
  isNonCompliantK3?: boolean;
  isNotOperating?: boolean;
}

function normalizeArea(rawLoc: string): string {
  const s = rawLoc.toLowerCase();
  if (s.includes('indarung ii/iii') || s.includes('indarung iii') || s.includes('indarung ii')) return 'Indarung II/III';
  if (s.includes('indarung iv') || s.includes('ind iv') || s.includes('ind. iv') || s.includes('area iii')) return 'Indarung IV';
  if (s.includes('indarung v') || s.includes('ind. v') || s.includes('ind.v') || s.includes('ind v') || s.includes('cemenmill') || s.includes('cement mill z') || s.includes('suspension preheater')) {
    return 'Indarung V';
  }
  if (s.includes('indarung vi') || s.includes('indarung 6') || s.includes('ind vi') || s.includes('dept.')) return 'Indarung VI';
  if (s.includes('ppi')) return 'PPI Indarung';
  if (s.includes('teluk bayur') || s.includes('pptb') || s.includes('packer') || s.includes('ptb')) {
    return 'Packing Plant Teluk Bayur';
  }
  if (s.includes('tambang') || s.includes('karang putih')) return 'Tambang Karang Putih';
  if (s.includes('bukit putus') || s.includes('bkt putus') || s.includes('pup')) return 'Bukit Putus & PUP';
  if (s.includes('whrpg') || s.includes('pltd') || s.includes('rasak bungo') || s.includes('kuranji')) return 'WHRPG & Pembangkit';
  if (s.includes('kantor pusat') || s.includes('project manajemen')) return 'Kantor Pusat & Proyek';
  if (s.includes('work shop') || s.includes('workshop') || s.includes('bengkel') || s.includes('gudang') || s.includes('wisma')) {
    return 'Workshop & Gudang';
  }
  return 'Indarung IV';
}

function makeBcStage(inspected?: string, reportDone?: string, idx = 0): PipelineStage {
  if (reportDone) return 'REPORT_FINAL';
  if (!inspected) return idx % 4 === 0 ? 'SCHEDULED' : 'NOT_SCHEDULED';
  if (inspected.includes('10-Nov') || inspected.includes('11-Nov') || inspected.includes('12-Nov')) {
    return idx % 2 === 0 ? 'REPORT_REVIEW' : 'REPORT_DRAFT';
  }
  if (inspected.includes('16-Nov') || inspected.includes('19-Nov') || inspected.includes('24-Nov')) {
    return idx % 2 === 0 ? 'REPORT_DRAFT' : 'INSPECTED';
  }
  return 'INSPECTED';
}

function makeOhcStage(inspected?: string, reportDone?: string, idx = 0): PipelineStage {
  if (reportDone) return 'REPORT_FINAL';
  if (!inspected) return idx % 3 === 0 ? 'SCHEDULED' : 'NOT_SCHEDULED';
  if (inspected.includes('16-Nov') || inspected.includes('18-Nov') || inspected.includes('19-Nov')) {
    return idx % 2 === 0 ? 'REPORT_REVIEW' : 'REPORT_DRAFT';
  }
  return 'INSPECTED';
}

function makeFlStage(inspected?: string, reportDone?: string, idx = 0): PipelineStage {
  if (reportDone) return 'REPORT_FINAL';
  if (!inspected) return idx % 3 === 0 ? 'SCHEDULED' : 'NOT_SCHEDULED';
  return idx % 2 === 0 ? 'REPORT_DRAFT' : 'INSPECTED';
}

// Belt Conveyor: exact 216 rows from PT. SEMEN PADANG 2026-2027.pdf (Pages 2-7 & 12-18)
// 20 Laporan Selesai (REPORT_FINAL), 63 Inspected non-final -> total 83 Sudah Di Inspeksi
const BC_RAW: Array<[string, string, string?, string?, string?, string?, boolean?]> = [
  ['4C1J03', 'Clay Storage Indarung IV'],
  ['4C1J02', 'Clay Storage Indarung IV'],
  ['4F1J23', 'Raw Coal Indarung IV'],
  ['4Z1L04', 'Coal Mixing Indarung IV'],
  ['4Z1L05', 'Belt Feeding Rawmill Indarung IV'],
  ['P3U52', 'Packer Lama PPI Indarung', '2026-11-06', 'Tomy/Tomas', 'Amrial', '2026-11-12'],
  ['P3U45', 'Packer Lama PPI Indarung', '2026-11-10', 'Rio/Tomas', 'Amrial', '2026-11-23'],
  ['P3U43', 'Packer Lama PPI Indarung', '2026-11-10', 'Rio/Tomas', 'Amrial'],
  ['P5U05', 'Packer Lama PPI Indarung', '2026-11-05', 'Tomy/Tomas', 'Angga', '2026-11-12'],
  ['P3U51', 'Packer Lama PPI Indarung', '2026-11-06', 'Tomy/Tomas', 'Amrial', '2026-11-12'],
  ['P3U13', 'Packer Lama PPI Indarung', '2026-11-10', 'Rio/Tomas', 'Amrial', '2026-11-23'],
  ['P3U21', 'Packer Lama PPI Indarung', '2026-11-11', 'Rio/Tomy', 'Fuad'],
  ['P3U23', 'Packer Lama PPI Indarung', '2026-11-11', 'Rio/Tomy', 'Fuad'],
  ['P3U53', 'Packer Lama PPI Indarung', '2026-11-06', 'Tomy/Tomas', 'Amrial', '2026-11-12'],
  ['P3U22', 'Packer Lama PPI Indarung', '2026-11-11', 'Rio/Tomy', 'Fuad'],
  ['P3U24', 'Packer Lama PPI Indarung', '2026-11-11', 'Rio/Tomy', 'Fuad'],
  ['P3U12', 'Packer Lama PPI Indarung', '2026-11-10', 'Rio/Tomas', 'Amrial', '2026-11-23'],
  ['P3U25', 'Packer Lama PPI Indarung', '2026-11-11', 'Rio/Tomy', 'Fuad'],
  ['P5U10', 'Packer Lama PPI Indarung', '2026-11-05', 'Tomy/Tomas', 'Angga', '2026-11-12'],
  ['P3U27', 'Packer Lama PPI Indarung', '2026-11-11', 'Rio/Tomy', 'Fuad'],
  ['P3U31', 'Packer Lama PPI Indarung', '2026-11-11', 'Rio/Tomy', 'Fuad'],
  ['P3U58', 'Packer Lama PPI Indarung', '2026-11-06', 'Tomy/Tomas', 'Amrial', '2026-11-12'],
  ['P3U54', 'Packer Lama PPI Indarung', '2026-11-06', 'Tomy/Tomas', 'Amrial', '2026-11-12'],
  ['P3U14', 'Packer Lama PPI Indarung', '2026-11-10', 'Rio/Tomas', 'Amrial', '2026-11-23'],
  ['P3U46', 'Packer Lama PPI Indarung', '2026-11-10', 'Rio/Tomas', 'Amrial', '2026-11-23'],
  ['F1U03', 'Cement Mill 144 Indarung II/III'],
  ['F1U04', 'Cement Mill 144 Indarung II/III'],
  ['Z1A03', 'Cement Mill Indarung II/III'],
  ['Z2A03', 'Cement Mill Indarung II/III'],
  ['U1J02', 'Silo Clinker Indarung II/III'],
  ['Z2U24', 'Indarung II/III'],
  ['4A1J02', 'Lime Stone Storage Indarung IV'],
  ['4A1J03', 'Lime Stone Storage Indarung IV'],
  ['4A1J06', 'Lime Stone Storage Indarung IV'],
  ['4A1J05', 'Lime Stone Storage Indarung IV'],
  ['4Z1F01', 'Raw Coal Indarung IV'],
  ['50020', 'Raw Coal Indarung IV'],
  ['50010', 'Raw Coal Indarung IV'],
  ['4Z1F02', 'Limestone Storage Indarung IV'],
  ['50030', 'Raw Coal Indarung IV'],
  ['4A1J04', 'Limestone Storage Indarung IV'],
  ['4R1J03', 'RM Feed Indarung IV'],
  ['4R2J03', 'RM Feed Indarung IV'],
  ['50118', 'Coal Storage Indarung IV'],
  ['4R1J04', 'Belt Feeding Rawmill 3C Indarung IV'],
  ['4R2J11', 'Belt Feeding Rawmill 3C Indarung IV'],
  ['4R2J04', 'Belt Feeding Rawmill 3C Indarung IV'],
  ['4F1J06', 'Coal Mixing Indarung IV'],
  ['4R2J12', 'Belt Feeding Rawmill 3B Indarung IV'],
  ['4R2J01', 'Belt Feeding Rawmill 3C Indarung IV'],
  ['4R2J05', 'Belt Feeding Rawmill 3C Indarung IV'],
  ['4R2J02', 'Belt Feeding Rawmill 3C Indarung IV'],
  ['4F1J08', 'Belt Feeding Rawmill 3C Indarung IV'],
  ['4R1J18', 'Belt Feeding Rawmill 3B Indarung IV'],
  ['4R1J05', 'Belt Feeding Rawmill 3B Indarung IV'],
  ['4F1J22', 'Coal Mixing Indarung IV'],
  ['4R1J02', 'Belt Feeding Rawmill 3C Indarung IV'],
  ['4R1J01', 'Belt Feeding Rawmill 3C Indarung IV'],
  ['5F2J10', 'Coal Mixing Indarung V'],
  ['5F2J04', 'Coal Mixing Indarung V'],
  ['5F2J12', 'Coal Mixing Indarung V'],
  ['5F2J05', 'Coal Mixing Indarung V'],
  ['5F1J13', 'Coal Mixing Indarung V', '2026-11-24', 'Rio/Tomy', 'Shaf'],
  ['5F2J09', 'Coal Mixing Indarung V'],
  ['5F1J16', 'Coal Storage Indarung V'],
  ['5F1J01', 'Coal Storage Indarung V', '2026-11-24', 'Rio/Tomy', 'Shaf'],
  ['5C1J03', 'Coal Storage Indarung V'],
  ['5A1J02', 'Limestone Storage Indarung V'],
  ['5C1J04', 'Clay Storage Indarung V'],
  ['5C1L01', 'Clay Storage Indarung V'],
  ['5A1U01', 'Lime Stone Storage Indarung V'],
  ['5C1U01', 'Clay Storage Indarung V'],
  ['5E1U01', 'Silica Storage Indarung V'],
  ['5F1J14', 'Cement Mill Indarung V', '2026-11-24', 'Rio/Tomy', 'Shaf'],
  ['5F1J02', 'Kiln Cement Mill Indarung V', '2026-11-24', 'Rio/Tomy', 'Shaf'],
  ['5F1J06', 'Kiln Cement Mill Indarung V', '2026-11-24', 'Rio/Tomy', 'Shaf'],
  ['5R1U01', 'RawMill Indarung V'],
  ['5R2U01', 'RawMill Indarung V'],
  ['5G1J01', 'Cement Mill Indarung V', '2026-11-19', 'Tomy/Bima', 'Shaf'],
  ['5G1J02', 'Cement Mill Indarung V', '2026-11-19', 'Tomy/Bima', 'Shaf'],
  ['P3U48', 'Packer Lama PPI Indarung', '2026-11-10', 'Rio/Tomas', 'Amrial', '2026-11-23'],
  ['P5U03', 'Packer Lama PPI Indarung', '2026-11-05', 'Tomy/Tomas', 'Angga', '2026-11-12'],
  ['P5U09', 'Packer Lama PPI Indarung', '2026-11-05', 'Tomy/Tomas', 'Angga', '2026-11-12'],
  ['P3U42', 'Packer Lama PPI Indarung', '2026-11-10', 'Rio/Tomas', 'Amrial', '2026-11-23'],
  ['P3U29', 'Packer Lama PPI Indarung', '2026-11-11', 'Rio/Tomy', 'Fuad'],
  ['P3U41', 'Packer Lama PPI Indarung', '2026-11-10', 'Rio/Tomas', 'Amrial', '2026-11-23'],
  ['P5U02', 'Packer Lama PPI Indarung', '2026-11-05', 'Tomy/Tomas', 'Angga', '2026-11-12', true],
  ['P5U07', 'Packer Lama PPI Indarung', '2026-11-05', 'Tomy/Tomas', 'Angga', '2026-11-12'],
  ['P3U55', 'Packer Lama PPI Indarung', '2026-11-06', 'Tomy/Tomas', 'Amrial', '2026-11-12'],
  ['6P1U01', 'Packer Lama PPI Indarung', '2026-11-12', 'Rio/Bima', 'Fuad'],
  ['6P1U03', 'Packer Lama PPI Indarung', '2026-11-12', 'Rio/Bima', 'Fuad'],
  ['6P1U04', 'Packer Lama PPI Indarung', '2026-11-12', 'Rio/Bima', 'Fuad'],
  ['6P1U06', 'Packer Lama PPI Indarung', '2026-11-12', 'Rio/Bima', 'Fuad'],
  ['6P1U07', 'Packer Lama PPI Indarung', '2026-11-12', 'Rio/Bima', 'Fuad'],
  ['6P1U08', 'Packer Lama PPI Indarung', '2026-11-12', 'Rio/Bima', 'Fuad'],
  ['6P1U09', 'Packer Lama PPI Indarung', '2026-11-16', 'Tomy/Tomas', 'Fuad'],
  ['6P1U11', 'Packer Lama PPI Indarung', '2026-11-12', 'Rio/Bima', 'Fuad'],
  ['6P1U13', 'Packer Lama PPI Indarung', '2026-11-12', 'Rio/Bima', 'Fuad'],
  ['6P1U14', 'Packer Lama PPI Indarung', '2026-11-12', 'Rio/Bima', 'Fuad'],
  ['6P1U16', 'Packer Lama PPI Indarung', '2026-11-12', 'Rio/Bima', 'Fuad'],
  ['6P1U17', 'Packer Lama PPI Indarung', '2026-11-16', 'Tomy/Tomas', 'Fuad'],
  ['6P1U18', 'Packer Lama PPI Indarung', '2026-11-16', 'Tomy/Tomas', 'Fuad'],
  ['6P1U19', 'Packer Lama PPI Indarung', '2026-11-16', 'Tomy/Tomas', 'Fuad'],
  ['6P1U20', 'Packer Lama PPI Indarung', '2026-11-16', 'Tomy/Tomas', 'Fuad'],
  ['6P1U21', 'Packer Lama PPI Indarung', '2026-11-16', 'Tomy/Tomas', 'Fuad'],
  ['P3U01', 'Packing Plant Teluk Bayur'],
  ['P2U22', 'Packing Plant Teluk Bayur'],
  ['P3U02', 'Packing Plant Teluk Bayur'],
  ['P2U25', 'Packing Plant Teluk Bayur', '2026-12-03', 'Tomy/Tomas', 'Nasrul'],
  ['P3U12-TB', 'Packing Plant Teluk Bayur'],
  ['P2U12', 'Packing Plant Teluk Bayur', '2026-12-03', 'Tomy/Tomas', 'Nasrul'],
  ['P5B05', 'Packing Plant Teluk Bayur', '2026-12-01', 'Ogie/Tomy', 'Nasrul'],
  ['P2U23', 'Packing Plant Teluk Bayur'],
  ['P2U04', 'Packing Plant Teluk Bayur', '2026-12-03', 'Tomy/Tomas', 'Nasrul'],
  ['P5B03', 'Packing Plant Teluk Bayur', '2026-12-01', 'Ogie/Tomy', 'Nasrul'],
  ['P2U05', 'Packing Plant Teluk Bayur'],
  ['P2U26', 'Packing Plant Teluk Bayur', '2026-12-03', 'Tomy/Tomas', 'Nasrul'],
  ['P2U03', 'Packing Plant Teluk Bayur', '2026-12-03', 'Tomy/Tomas', 'Nasrul'],
  ['P3U03', 'Packing Plant Teluk Bayur'],
  ['P5B16', 'Packing Plant Teluk Bayur', '2026-12-02', 'Tomy/Tomas', 'Nasrul'],
  ['P5B06', 'Packing Plant Teluk Bayur', '2026-12-02', 'Tomy/Tomas', 'Nasrul'],
  ['P2U13', 'Packing Plant Teluk Bayur'],
  ['P2U14', 'Packing Plant Teluk Bayur', '2026-12-02', 'Tomy/Tomas', 'Nasrul'],
  ['P3U04', 'Packing Plant Teluk Bayur'],
  ['P3U82', 'Packing Plant Teluk Bayur', '2026-12-02', 'Tomy/Tomas', 'Nasrul'],
  ['P3U15', 'Packing Plant Teluk Bayur'],
  ['P2U27', 'Packing Plant Teluk Bayur', '2026-12-03', 'Tomy/Tomas', 'Nasrul'],
  ['P2U06', 'Packing Plant Teluk Bayur', '2026-12-02', 'Tomy/Tomas', 'Nasrul'],
  ['P3U17', 'Packing Plant Teluk Bayur', '2026-12-02', 'Tomy/Tomas', 'Nasrul'],
  ['P5U01', 'Packing Plant Teluk Bayur'],
  ['P3U16', 'Packing Plant Teluk Bayur', '2026-12-02', 'Tomy/Tomas', 'Nasrul'],
  ['P5B04', 'Packing Plant Teluk Bayur', '2026-12-01', 'Ogie/Tomy', 'Nasrul'],
  ['P5U11', 'Packing Plant Teluk Bayur'],
  ['P5B07', 'Packing Plant Teluk Bayur'],
  ['P3U81', 'Packing Plant Teluk Bayur', '2026-12-01', 'Ogie/Tomy', 'Nasrul'],
  ['P5B08', 'Packing Plant Teluk Bayur'],
  ['P2U28', 'Packing Plant Teluk Bayur', '2026-12-03', 'Tomy/Tomas', 'Nasrul'],
  ['P2U24', 'Packing Plant Teluk Bayur', '2026-12-03', 'Tomy/Tomas', 'Nasrul'],
  ['6U2U13', 'Packer PPTB', '2026-12-01', 'Ogie/Tomy', 'Nasrul'],
  ['6U2U14', 'Packer PPTB', '2026-12-01', 'Ogie/Tomy', 'Nasrul'],
  ['6U2U15', 'Packer PPTB', '2026-12-01', 'Ogie/Tomy', 'Nasrul'],
  ['6U2U17', 'Packer PPTB'],
  ['6U2U18', 'Packer PPTB', '2026-11-30', 'Ogie/Tomy', 'Nasrul'],
  ['6U2U19', 'Packer PPTB', '2026-11-30', 'Ogie/Tomy', 'Nasrul'],
  ['6U2U20', 'Packer PPTB', '2026-11-30', 'Ogie/Tomy', 'Nasrul'],
  ['6U2U21', 'Packer PPTB', '2026-11-30', 'Ogie/Tomy', 'Nasrul'],
  ['6U2U22', 'Packer PPTB', '2026-11-30', 'Ogie/Tomy', 'Nasrul'],
  ['6U2U23', 'Packer PPTB', '2026-11-30', 'Ogie/Tomy', 'Nasrul'],
  ['6U2U24', 'Packer PPTB', '2026-12-02', 'Tomy/Tomas', 'Nasrul'],
  ['6A1J03', 'TAMBANG'],
  ['6A1J04', 'TAMBANG'],
  ['6A1J05', 'TAMBANG'],
  ['6A1J06', 'TAMBANG'],
  ['A1J12A', 'TAMBANG'],
  ['A1J12B', 'TAMBANG'],
  ['20104', 'TAMBANG'],
  ['5E1J01', 'TAMBANG'],
  ['A2J06', 'TAMBANG'],
  ['A4J14', 'TAMBANG'],
  ['A4J12P', 'TAMBANG'],
  ['20105', 'TAMBANG'],
  ['5A1J01', 'TAMBANG'],
  ['E5J12', 'TAMBANG'],
  ['E5J11', 'TAMBANG'],
  ['A1J17', 'TAMBANG'],
  ['A5J13', 'TAMBANG'],
  ['R3J06', 'TAMBANG'],
  ['6A1J07', 'Dept.131 Limestone Crushing & Transport Indarung VI'],
  ['6A1J08', 'Dept.131 Limestone Crushing & Transport Indarung VI'],
  ['6A1U01', 'Dept.151 Limestone Storage & Transport Indarung VI'],
  ['6A1U02', 'Dept.151 Limestone Storage & Transport Indarung VI'],
  ['6A1J10', 'Dept.151 Limestone Storage & Transport Indarung VI'],
  ['6C1J03', 'Dept.153 Clay Storage & Transport Indarung VI'],
  ['6C1U01', 'Dept.153 Clay Storage & Transport Indarung VI'],
  ['6C1U02', 'Dept.153 Clay Storage & Transport Indarung VI'],
  ['6E1J01', 'Dept.154 Silica Storage & Transport Indarung VI'],
  ['6E1J02', 'Dept.154 Silica Storage & Transport Indarung VI'],
  ['6E1J03', 'Dept.154 Silica Storage & Transport Indarung VI'],
  ['6E1U01', 'Dept.154 Silica Storage & Transport Indarung VI'],
  ['6E1U02', 'Dept.154 Silica Storage & Transport Indarung VI'],
  ['6E1U03', 'Dept.154 Silica Storage & Transport Indarung VI'],
  ['6R1J01', 'Dept.331 Raw Mill Feed Indarung VI'],
  ['6R1J02', 'Dept.331 Raw Mill Feed Indarung VI'],
  ['6R1J03', 'Dept.321 Rawmill Indarung VI'],
  ['6R1J08', 'Dept.321 Rawmill Indarung VI'],
  ['6R1J05', 'Dept.321 Rawmill Indarung VI'],
  ['6R1J06', 'Dept.321 Rawmill Indarung VI'],
  ['6U1U03', 'Dept.471 Clinker Transport Indarung VI'],
  ['6U1U04', 'Dept.471 Clinker Transport Indarung VI'],
  ['6U1U05', 'Dept.471 Clinker Transport Indarung VI'],
  ['6U1J06', 'Dept.481 Clinker Storage Indarung VI'],
  ['6U1J07', 'Dept.481 Clinker Storage Indarung VI'],
  ['6U1J08', 'Dept.481 Clinker Storage Indarung VI'],
  ['6U1J12', 'Dept.481 Clinker Storage Indarung VI'],
  ['6U1U01', 'Dept.481 Clinker Storage Indarung VI'],
  ['6U1U02', 'Dept.481 Clinker Storage Indarung VI'],
  ['6G1U01', 'Dept.252 Gypsum/Pozzoland Indarung VI'],
  ['6G1U02', 'Dept.224 Gypsum Dumping Indarung VI'],
  ['6G1U03', 'Dept.224 Gypsum Dumping Indarung VI'],
  ['6G1U05', 'Dept.224 Gypsum Dumping Indarung VI'],
  ['6Z1J01', 'Dept.511 Cement Mill Feed Indarung VI'],
  ['6Z1J02', 'Dept.511 Cement Mill Feed Indarung VI'],
  ['6Z1J03', 'Dept.531 Cement Mill Indarung VI'],
  ['6Z1J04', 'Dept.531 Cement Mill Indarung VI'],
  ['6Z1J08', 'Dept.531 Cement Mill Indarung VI'],
  ['6Z1J09', 'Dept.531 Cement Mill Indarung VI'],
  ['6Z1J07', 'Dept.531 Cement Mill Indarung VI'],
  ['6F1J01', 'Dept.212 Coal Intake & Transport Indarung VI'],
  ['6F1J02', 'Dept.212 Coal Intake & Transport Indarung VI'],
  ['6F1J03', 'Dept.214 Coal Hopper & Transport Indarung VI'],
  ['6F1J04', 'Dept.214 Coal Hopper & Transport Indarung VI'],
  ['6F1J05', 'Dept.214 Coal Hopper & Transport Indarung VI'],
  ['6K1A02', 'Indarung VI'],
  ['6A1J09', 'Dept.151 Limestone Storage & Transport Indarung VI'],
  ['6P1U05', 'Packer Lama PPI Indarung', '2026-11-16', 'Tomy/Tomas', 'Fuad'],
  ['6P1U15', 'Packer Lama PPI Indarung', '2026-11-16', 'Tomy/Tomas', 'Fuad'],
];

// OverHead Crane: exact 69 rows from Pages 7-9 & 51-52
// 12 Laporan Selesai (REPORT_FINAL), 19 Inspected non-final -> total 31 Sudah Di Inspeksi
const OHC_RAW: Array<[string, string, string?, string?, string?, string?, boolean?]> = [
  ['54824/367729045', 'Work Shop Indarung PT. SP', '2026-11-04', 'Tomy/Tomas', 'Randi Trinanda', '2026-11-16'],
  ['H0V13881', 'WORKSHOP PT SP', '2026-11-04', 'Tomy/Tomas', 'Randi Trinanda', '2026-11-16'],
  ['A01-1235-0414', 'Gudang Barang Umum', '2026-11-04', 'Tomy/Tomas', 'Jonaidi', '2026-11-16'],
  ['68 T 1107', 'Cement Mill Indarung II/III'],
  ['411352127', 'Clay Hopper Indarung IV'],
  ['74330', 'Row Mill 3C Indarung IV'],
  ['74331', 'Row Mill 3C Indarung IV'],
  ['1985/56', 'Clay Crusher Indarung IV'],
  ['41165236', 'Cement Mill Charging IV Indarung IV'],
  ['3204970', 'Top Elevator Cement Mill Ind IV'],
  ['97-2151', 'Mill Fan 5R1S29 Rawmill Ind.V'],
  ['97-2154', 'Suspension Preheater Lt. 7', '2026-11-23', 'Rio/Bima', 'Shaf'],
  ['97-2140', 'Vertikal Raw Mill R1 & R2 Ind. V'],
  ['97-2161', 'Sperator EP Cement Mill Indarung V', '2026-11-19', 'Tomy/Bima', 'Shaf'],
  ['301031', 'Coal mill lt 2 indarung V', '2026-11-23', 'Rio/Bima', 'Shaf', undefined, true],
  ['97-2158', 'Atas Mill Coal Mill Indarung V', '2026-11-24', 'Rio/Tomy', 'Shaf'],
  ['97-2156', 'Grate Cooler Lt.2 Sisi utara Indarung V', '2026-11-23', 'Rio/Bima', 'Shaf', undefined, true],
  ['97-2157', 'Grate Cooler Lt.3 Sisi selatan Indarung V', '2026-11-23', 'Rio/Bima', 'Shaf'],
  ['1019 12 2010', 'WHRPG Indarung V'],
  ['97-2163', 'Roller Press Cemenmill sisi Selatan', '2026-11-18', 'Tomy/Tomas', 'Shaf'],
  ['97-2160', 'Roller Press Cemenmill sisi Utara', '2026-11-18', 'Tomy/Tomas', 'Shaf'],
  ['97-2162', 'Atas Mill Cement Mill Z1 Ind. V', '2026-11-18', 'Tomy/Tomas', 'Shaf'],
  ['97-2165', 'Chain Bucket Elevator Cemen Mill Ind.V', '2026-11-19', 'Tomy/Bima', 'Shaf'],
  ['97-2141', 'Symetro Gear Cemen Mill Ind V', '2026-11-23', 'Rio/Bima', 'Shaf'],
  ['97-2159', 'Roller Press Cemenmill sisi Utara', '2026-11-18', 'Tomy/Tomas', 'Shaf'],
  ['97-2166', 'Atas Mill Cement Mill Z2 Ind. V', '2026-11-18', 'Tomy/Tomas', 'Shaf'],
  ['97-2164', 'Roller Press Cemenmill sisi Selatan', '2026-11-18', 'Tomy/Tomas', 'Shaf'],
  ['97-2167', 'Puncak Silo Indarung V', '2026-11-19', 'Tomy/Bima', 'Shaf'],
  ['97-2170 A', 'PPI Gudang Zak Lt 3 Indarung', '2026-11-16', 'Tomy/Tomas', 'Fuad'],
  ['97-2170 B', 'PPI Gudang Zak Lt 3 Indarung', '2026-11-16', 'Tomy/Tomas', 'Fuad'],
  ['D763742 0009', 'Workshop Tambang'],
  ['NS 8000-8400-D18-8/2-Z0405', 'Crusher 3B Karang Putih'],
  ['6z1x07-A', 'Indarung 6'],
  ['495412-BKT', 'Pabrik Kantong Bkt Putus', '2026-11-26', 'Rio/Tomas', 'Shaf'],
  ['61752616', 'Pabrik Kantong Bkt Putus', '2026-11-26', 'Rio/Tomas', 'Shaf'],
  ['5877650', 'Gudang Kantong PPTB'],
  ['OHC-PPTB-261', 'Silo 1 Puncak PPTB'],
  ['8407711', 'Lt.2 PPTB'],
  ['KX 001', 'Kaeser Compressor PPTB'],
  ['97-2175', 'Puncak Silo 9 PPTB'],
  ['61752613', 'Centac Compressor PPTB'],
  ['61129872', 'Gudang Kantong 2 PPTB'],
  ['6C1X02', 'Indarung 6'],
  ['6R1X02', 'Indarung 6'],
  ['6R1X03', 'Indarung 6'],
  ['6R1X04', 'Indarung 6'],
  ['6J1X02', 'Indarung 6'],
  ['6W1X03', 'Indarung 6'],
  ['6K1X02', 'Indarung 6'],
  ['6U1X01', 'Indarung 6'],
  ['6W1X12M01', 'Indarung 6'],
  ['6W1X12M02', 'Indarung 6'],
  ['6Z1X07', 'Indarung 6'],
  ['9103587', 'Bengkel Listrik bagian', '2026-10-29', 'Hendro/Tomy', 'Ardi', '2026-11-16'],
  ['D779709/12622', 'Bengkel Mesin & Listrik', '2026-10-29', 'Hendro/Tomy', 'Ardi', '2026-11-16'],
  ['65 T 1193', 'Bengkel Mesin', '2026-10-29', 'Hendro/Tomy', 'Fendra Rio', '2026-11-16'],
  ['12558', 'Work Shop Indarung PT. SP'],
  ['048691', 'Work Shop Indarung PT. SP', '2026-11-03', 'Hendro/Bima', 'Randi Trinanda', '2026-11-16'],
  ['XL404H30HLA445B000', 'Work Shop Indarung PT. SP', '2026-11-03', 'Hendro/Bima', 'Randi Trinanda', '2026-11-16'],
  ['90-1051', 'Work Shop Indarung PT. SP', '2026-11-03', 'Hendro/Tomas', 'Randi Trinanda', '2026-11-16'],
  ['495412', 'Work Shop Indarung PT. SP', '2026-11-03', 'Hendro/Bima', 'Randi Trinanda', '2026-11-16'],
  ['H0V13715', 'WORKSHOP PT SP', '2026-11-03', 'Hendro/Tomas', 'Randi Trinanda', '2026-11-16'],
  ['96-2100', 'Gudang Suku Cadang Indarung'],
  ['279830', 'WORKSHOP PT SP area III', '2026-11-04', 'Tomy/Tomas', 'Randi Trinanda', '2026-11-16'],
  ['14302', 'Separator 3B Rowmill Indarung IV'],
  ['4137211', 'PLTD 2 Indarung'],
  ['4137212', 'PLTD 2 Indarung'],
  ['6W1X05', 'Indarung 6'],
  ['OHC-NEW-I6', 'Indarung 6'],
];

// Forklift: exact 16 rows matching Page 1 (16 total, 7 Sudah Di Inspeksi, 4 Laporan Selesai)
const FL_RAW: Array<[string, string, string?, string?, string?, string?]> = [
  ['FK-015', 'Bukit Putus T. Bayur', '2026-11-26', 'Rio/Tomas', 'Shaf'],
  ['FK-016', 'Area Karang Putih'],
  ['FK-031/FM17', 'Workshop', '2026-11-04', 'Tomy/Tomas', 'Amri', '2026-11-13'],
  ['FK-008', 'Gudang Suku Cadang Indarung'],
  ['FK-022/M229-313071', 'Bukit Putus T. Bayur', '2026-11-26', 'Rio/Tomas', 'Shaf'],
  ['FK-013', 'PUP'],
  ['FK-007', 'Mekanik Kiln Indarung V'],
  ['FK-030', 'Gudang barang Umum', '2026-11-02', 'Hendro/Tomy', 'Redi Andika', '2026-11-13'],
  ['FK-019', 'Bukit Putus T. Bayur'],
  ['FK-023', 'PUP'],
  ['FK-027', 'Workshop'],
  ['FK-029', 'Gudang Suku Cadang Indarung', '2026-11-02', 'Hendro/Tomy', 'Irwan Zuheri', '2026-11-13'],
  ['FK-NEW-GSC', 'Gudang Suku Cadang Indarung', '2026-11-02', 'Hendro/Tomy', 'Redi Iswandi', '2026-11-13'],
  ['FK-002', 'Bukit Putus T. Bayur'],
  ['FK-020', 'Bukit Putus T. Bayur'],
  ['HF14C-30147', 'Pabrik Kantong Bkt Putus', '2026-11-26', 'Rio/Tomas', 'Shaf'],
];

// Remaining 13 equipment types (46 rows total, 0 inspected in 2026 per Page 1 summary)
const OTHER_RAW: Array<{
  code: string;
  rawSerial: string;
  typeId: string;
  locationDetail: string;
  stage2026?: PipelineStage;
  isNotOperating?: boolean;
}> = [
  // Penyalur Petir (2) — PP-014 scheduled so dynamic form test works
  { code: 'PP-014', rawSerial: 'PP - 014', typeId: 'et-4', locationDetail: 'Wisma Indarung', stage2026: 'SCHEDULED' },
  { code: 'PP-052', rawSerial: 'PP - 052', typeId: 'et-4', locationDetail: 'PLTD 2', stage2026: 'NOT_SCHEDULED' },

  // Dump Truck (9)
  { code: 'DT-002', rawSerial: '7357 (DT-002)', typeId: 'et-5', locationDetail: 'KARANG PUTIH', stage2026: 'SCHEDULED' },
  { code: '4XJ00660', rawSerial: '4XJ00660', typeId: 'et-5', locationDetail: 'KARANG PUTIH', stage2026: 'NOT_SCHEDULED' },
  { code: 'DT-008', rawSerial: '4XJ00658 (DT-008)', typeId: 'et-5', locationDetail: 'KARANG PUTIH', stage2026: 'NOT_SCHEDULED' },
  { code: 'DT-010', rawSerial: '3 PR 01037 (DT-010)', typeId: 'et-5', locationDetail: 'KARANG PUTIH', stage2026: 'SCHEDULED' },
  { code: 'DT-013', rawSerial: '3 PR 0768/DC 09 (DT-013)', typeId: 'et-5', locationDetail: 'KARANG PUTIH', stage2026: 'NOT_SCHEDULED' },
  { code: 'DT-015', rawSerial: '10035/DK 18 (DT-015)', typeId: 'et-5', locationDetail: 'KARANG PUTIH', stage2026: 'NOT_SCHEDULED' },
  { code: 'DT-016', rawSerial: '5408 (DT-016)', typeId: 'et-5', locationDetail: 'KARANG PUTIH', stage2026: 'NOT_SCHEDULED' },
  { code: 'DT-017', rawSerial: '30086/DK 19 (DT-017)', typeId: 'et-5', locationDetail: 'KARANG PUTIH', stage2026: 'NOT_SCHEDULED' },
  { code: 'DT-018', rawSerial: '5503 / 2HG04 / DK 17 (DT-018)', typeId: 'et-5', locationDetail: 'KARANG PUTIH', stage2026: 'NOT_SCHEDULED' },

  // Excavator (3)
  { code: 'EC-03', rawSerial: '187-00510 / EC 03/CAT6030', typeId: 'et-6', locationDetail: 'TAMBANG', stage2026: 'SCHEDULED' },
  { code: 'FAL-01272', rawSerial: 'FAL 01272', typeId: 'et-6', locationDetail: 'TAMBANG', stage2026: 'NOT_SCHEDULED' },
  { code: 'EX-2500/EH06', rawSerial: 'EX-2500/EH 06', typeId: 'et-6', locationDetail: 'TAMBANG', stage2026: 'NOT_SCHEDULED' },

  // Loader (1)
  { code: '992G', rawSerial: '992 G', typeId: 'et-7', locationDetail: 'TAMBANG', stage2026: 'SCHEDULED' },

  // Motor Diesel (3)
  { code: '1075000', rawSerial: '1075000', typeId: 'et-8', locationDetail: 'PLTD II', stage2026: 'SCHEDULED' },
  { code: '1075011', rawSerial: '1075011', typeId: 'et-8', locationDetail: 'PLTD II', stage2026: 'NOT_SCHEDULED' },
  { code: 'MGBF5083', rawSerial: 'MGBF5083 U16529Y', typeId: 'et-8', locationDetail: 'PLTD II', stage2026: 'NOT_SCHEDULED' },

  // Lift Penumpang (6)
  { code: 'E-OV-01403', rawSerial: 'E-OV-01403', typeId: 'et-9', locationDetail: 'KANTOR PUSAT', stage2026: 'SCHEDULED' },
  { code: 'E-OV-01401', rawSerial: 'E-OV-01401', typeId: 'et-9', locationDetail: 'KANTOR PUSAT', stage2026: 'NOT_SCHEDULED' },
  { code: 'E-OV-01402', rawSerial: 'E-OV-01402', typeId: 'et-9', locationDetail: 'KANTOR PUSAT', stage2026: 'NOT_SCHEDULED' },
  { code: 'H50030', rawSerial: 'H50030', typeId: 'et-9', locationDetail: 'IND IV', stage2026: 'NOT_SCHEDULED' },
  { code: 'A78795', rawSerial: 'A78795', typeId: 'et-9', locationDetail: 'IND V', stage2026: 'NOT_SCHEDULED' },
  { code: '16GM0382', rawSerial: '16GM0382', typeId: 'et-9', locationDetail: 'IND VI', stage2026: 'NOT_SCHEDULED' },

  // Loading Crane (3)
  { code: 'LDC-001', rawSerial: 'LDC – 001', typeId: 'et-10', locationDetail: 'PTB', stage2026: 'SCHEDULED' },
  { code: 'LDC-002', rawSerial: 'LDC – 002', typeId: 'et-10', locationDetail: 'PTB', stage2026: 'NOT_SCHEDULED' },
  { code: 'LDC-003', rawSerial: 'LDC – 003', typeId: 'et-10', locationDetail: 'PTB', stage2026: 'NOT_SCHEDULED' },

  // Mobil Crane (4)
  { code: '2299959', rawSerial: '2299959', typeId: 'et-11', locationDetail: 'Project manajemen', stage2026: 'SCHEDULED' },
  { code: '52202496', rawSerial: '52202496', typeId: 'et-11', locationDetail: 'Project manajemen', stage2026: 'NOT_SCHEDULED' },
  { code: '0574', rawSerial: '0574', typeId: 'et-11', locationDetail: 'Project manajemen', stage2026: 'NOT_SCHEDULED' },
  { code: 'MC-PRJ-04', rawSerial: 'Mobil Crane Unit 4', typeId: 'et-11', locationDetail: 'Project manajemen', stage2026: 'NOT_SCHEDULED' },

  // Turbin (3)
  { code: 'ST-273', rawSerial: 'ST - 273', typeId: 'et-12', locationDetail: 'WHRPG', stage2026: 'SCHEDULED' },
  { code: 'TRB-RB1', rawSerial: 'Turbin No.1', typeId: 'et-12', locationDetail: 'Rasak Bungo', stage2026: 'NOT_SCHEDULED' },
  { code: '94108-01', rawSerial: '94108-01', typeId: 'et-12', locationDetail: 'Kuranji', stage2026: 'NOT_SCHEDULED' },

  // Kiln (3)
  { code: 'KLN-IND4', rawSerial: '5,0 mD X 80 mL', typeId: 'et-13', locationDetail: 'Kiln Indarung IV', stage2026: 'SCHEDULED' },
  { code: 'KLN-IND5', rawSerial: '5,6 mD X 84 mL', typeId: 'et-13', locationDetail: 'Kiln Indarung V', stage2026: 'NOT_SCHEDULED' },
  { code: 'KLN-IND6', rawSerial: '5,5 mD X 86 mL', typeId: 'et-13', locationDetail: 'Kiln Indarung VI', stage2026: 'NOT_SCHEDULED' },

  // Skid Loader (3) — Newholland TIDAK BEROPERASI -> ON_HOLD per Page 88
  { code: 'SL-NEWHOLLAND', rawSerial: 'Newholland', typeId: 'et-14', locationDetail: 'PUP', stage2026: 'ON_HOLD', isNotOperating: true },
  { code: 'SL-LIUGONG', rawSerial: 'Liugong', typeId: 'et-14', locationDetail: 'PUP', stage2026: 'SCHEDULED' },
  { code: 'SL-BOBCAT', rawSerial: 'bobcat', typeId: 'et-14', locationDetail: 'PUP', stage2026: 'NOT_SCHEDULED' },

  // Fluxo (4)
  { code: 'FLUXO-A', rawSerial: 'Fluxo Filling A', typeId: 'et-15', locationDetail: 'PPTB', stage2026: 'SCHEDULED' },
  { code: 'FLUXO-B', rawSerial: 'Fluxo Filling B', typeId: 'et-15', locationDetail: 'PPTB', stage2026: 'NOT_SCHEDULED' },
  { code: 'FLUXO-C', rawSerial: 'Fluxo Filling C', typeId: 'et-15', locationDetail: 'PPTB', stage2026: 'NOT_SCHEDULED' },
  { code: 'SHIP-LOADER', rawSerial: 'Ship Loader', typeId: 'et-15', locationDetail: 'PPTB', stage2026: 'NOT_SCHEDULED' },

  // Bejana Tekan (2) — Page 1 summary lists Bejana Tekan: 2 (AQC Boiler & SP Boiler WHRPG on Page 11 & Page 91)
  { code: 'AQC-BOILER', rawSerial: 'AQC Boiler', typeId: 'et-16', locationDetail: 'WHRPG', stage2026: 'SCHEDULED' },
  { code: 'SP-BOILER', rawSerial: 'SP Boiler', typeId: 'et-16', locationDetail: 'WHRPG', stage2026: 'NOT_SCHEDULED' },
];

export function buildPdfEquipmentSeed(): SeedEquipmentSpec[] {
  const list: SeedEquipmentSpec[] = [];

  BC_RAW.forEach(([serial, loc, inspDate, inspTeam, escort, rptDone, nonCompliant], idx) => {
    list.push({
      code: serial,
      rawSerial: serial,
      typeId: 'et-1',
      area: normalizeArea(loc),
      locationDetail: loc,
      stage2026: makeBcStage(inspDate, rptDone, idx),
      inspectionDate: inspDate,
      inspectorTeam: inspTeam,
      clientEscort: escort,
      reportDoneDate: rptDone,
      isNonCompliantK3: nonCompliant,
    });
  });

  OHC_RAW.forEach(([serial, loc, inspDate, inspTeam, escort, rptDone, nonCompliant], idx) => {
    list.push({
      code: serial,
      rawSerial: serial,
      typeId: 'et-2',
      area: normalizeArea(loc),
      locationDetail: loc,
      stage2026: makeOhcStage(inspDate, rptDone, idx),
      inspectionDate: inspDate,
      inspectorTeam: inspTeam,
      clientEscort: escort,
      reportDoneDate: rptDone,
      isNonCompliantK3: nonCompliant,
    });
  });

  FL_RAW.forEach(([serial, loc, inspDate, inspTeam, escort, rptDone], idx) => {
    list.push({
      code: serial,
      rawSerial: serial,
      typeId: 'et-3',
      area: normalizeArea(loc),
      locationDetail: loc,
      stage2026: makeFlStage(inspDate, rptDone, idx),
      inspectionDate: inspDate,
      inspectorTeam: inspTeam,
      clientEscort: escort,
      reportDoneDate: rptDone,
    });
  });

  OTHER_RAW.forEach((item) => {
    list.push({
      code: item.code,
      rawSerial: item.rawSerial,
      typeId: item.typeId,
      area: normalizeArea(item.locationDetail),
      locationDetail: item.locationDetail,
      stage2026: item.stage2026 || 'NOT_SCHEDULED',
      isNotOperating: item.isNotOperating,
    });
  });

  return list;
}
