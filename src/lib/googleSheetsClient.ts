import { SheetsDbTabPayload } from '../../shared/types';
import { clearCachedGoogleAccessToken } from './googleWorkspaceAuth';

export interface SpreadsheetMeta {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheetTitles: string[];
}

export class GoogleApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function googleFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401) {
    clearCachedGoogleAccessToken();
    throw new GoogleApiError(401, 'Sesi Google Anda telah berakhir. Silakan Sign in with Google kembali.');
  }

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = json?.error?.message || `Google API error (${res.status})`;
    throw new GoogleApiError(res.status, errMsg);
  }
  return json as T;
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMeta> {
  const data = await googleFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties: { title: string };
    sheets: Array<{ properties: { title: string } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties.title`,
    accessToken
  );

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Google Spreadsheet',
    spreadsheetUrl:
      data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheetTitles: (data.sheets || []).map((s) => s.properties.title),
  };
}

export async function createDatabaseSpreadsheet(
  accessToken: string,
  title: string,
  tabTitles: string[]
): Promise<SpreadsheetMeta> {
  const data = await googleFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    properties: { title: string };
    sheets: Array<{ properties: { title: string } }>;
  }>('https://sheets.googleapis.com/v4/spreadsheets', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      properties: { title },
      sheets: tabTitles.map((t, idx) => ({
        properties: {
          title: t,
          gridProperties: { frozenRowCount: 1 },
          index: idx,
        },
      })),
    }),
  });

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || title,
    spreadsheetUrl:
      data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheetTitles: (data.sheets || []).map((s) => s.properties.title),
  };
}

export async function pushTabsToSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  tabs: SheetsDbTabPayload[]
): Promise<SpreadsheetMeta> {
  // Always inspect existing sheet metadata first instead of assuming tab names exist
  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const missingTabs = tabs.filter((t) => !meta.sheetTitles.includes(t.title));

  if (missingTabs.length > 0) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requests: missingTabs.map((t) => ({
            addSheet: {
              properties: {
                title: t.title,
                gridProperties: { frozenRowCount: 1 },
              },
            },
          })),
        }),
      }
    );
  }

  // Clear existing values across target tabs first
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ranges: tabs.map((t) => `'${t.title.replace(/'/g, "''")}'!A:Z`),
      }),
    }
  );

  // Batch update all tabs
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: tabs.map((t) => ({
          range: `'${t.title.replace(/'/g, "''")}'!A1`,
          majorDimension: 'ROWS',
          values: t.rows,
        })),
      }),
    }
  );

  return getSpreadsheetMetadata(accessToken, spreadsheetId);
}

export async function pullTabsFromSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  expectedTabTitles: string[]
): Promise<{ meta: SpreadsheetMeta; tabs: Record<string, string[][]> }> {
  // Inspect spreadsheet metadata first to determine actual available tab names
  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const availableTitles = expectedTabTitles.filter((t) => meta.sheetTitles.includes(t));
  const tabsToFetch = availableTitles.length > 0 ? availableTitles : meta.sheetTitles.slice(0, 6);

  if (tabsToFetch.length === 0) {
    return { meta, tabs: {} };
  }

  const rangesQuery = tabsToFetch
    .map((t) => `ranges=${encodeURIComponent(`'${t.replace(/'/g, "''")}'!A1:Z5000`)}`)
    .join('&');

  const data = await googleFetch<{
    valueRanges?: Array<{ range: string; values?: string[][] }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchGet?${rangesQuery}`,
    accessToken
  );

  const tabs: Record<string, string[][]> = {};
  (data.valueRanges || []).forEach((vr, idx) => {
    const title = tabsToFetch[idx];
    if (title) {
      tabs[title] = vr.values || [];
    }
  });

  return { meta, tabs };
}

export async function uploadFileToGoogleDrive(
  accessToken: string,
  file: File
): Promise<{ id: string; name: string; webViewLink: string }> {
  const metadata = {
    name: file.name,
    mimeType: file.type || 'application/octet-stream',
  };

  const boundary = `dmru_drive_${Date.now()}`;
  const metaPart =
    `--${boundary}\r\n` +
    'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
    `${JSON.stringify(metadata)}\r\n`;
  const fileHeader =
    `--${boundary}\r\n` +
    `Content-Type: ${file.type || 'application/octet-stream'}\r\n\r\n`;
  const closeDelim = `\r\n--${boundary}--`;

  const fileBytes = await file.arrayBuffer();
  const encoder = new TextEncoder();
  const metaBytes = encoder.encode(metaPart + fileHeader);
  const closeBytes = encoder.encode(closeDelim);

  const body = new Uint8Array(metaBytes.length + fileBytes.byteLength + closeBytes.length);
  body.set(metaBytes, 0);
  body.set(new Uint8Array(fileBytes), metaBytes.length);
  body.set(closeBytes, metaBytes.length + fileBytes.byteLength);

  const res = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );

  if (res.status === 401) {
    clearCachedGoogleAccessToken();
    throw new GoogleApiError(401, 'Sesi Google Anda telah berakhir. Silakan Sign in with Google kembali.');
  }

  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new GoogleApiError(res.status, json?.error?.message || `Gagal mengunggah ke Google Drive (${res.status})`);
  }

  return {
    id: json.id,
    name: json.name || file.name,
    webViewLink: json.webViewLink || `https://drive.google.com/file/d/${json.id}/view`,
  };
}
