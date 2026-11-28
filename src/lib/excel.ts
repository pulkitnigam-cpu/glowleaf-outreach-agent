// Excel parsing + upload validation (spec §6). All errors are collected, then reported together.
import * as XLSX from "xlsx";

export const CREATOR_COLS = ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"] as const;
export const INVITE_COLS = ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"] as const;
export const MAX_BYTES = 5 * 1024 * 1024;

export interface ParsedCreator { creator_id: string; name: string; email: string; niche: string; standard_fee: number; max_fee: number }
export interface ParsedInvite { invite_id: string; creator_id: string; campaign: string; deliverables: string; post_deadline: string; manager_email: string; row_order: number }

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  creators: ParsedCreator[];
  invites: ParsedInvite[];
  /** Valid manager emails found in Invitations — the upload-failed email goes to these. */
  managerEmails: string[];
}

const EMAIL_RE = /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[^\s@<>()[\],;:"]{2,}$/;
export const isEmail = (s: string) => EMAIL_RE.test(s);
const INVITE_ID_RE = /^INV-[A-Za-z0-9_-]+$/;

const str = (v: unknown) => (v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v)).trim();

function parseFee(v: unknown): number | null {
  if (typeof v === "number") return v;
  const s = str(v).replace(/[,₹\s]/g, "");
  if (!s || !/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

function parseDate(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    // SheetJS gives local-midnight dates; read the calendar date in local time.
    const y = v.getFullYear(), m = v.getMonth() + 1, d = v.getDate();
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  if (typeof v === "number") {
    const p = XLSX.SSF.parse_date_code(v);
    if (!p) return null;
    return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
  }
  const s = str(v);
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // DD/MM/YYYY (India)
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

function isValidCalendarDate(iso: string) {
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

/** Today's date in India (Glowleaf is in Mumbai). */
export function todayIST(now = new Date()) {
  return new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
}

export function validateWorkbook(fileName: string, bytes: Uint8Array, now = new Date()): ValidationResult {
  const fail = (errors: string[]): ValidationResult => ({ ok: false, errors, creators: [], invites: [], managerEmails: [] });

  if (!/\.xlsx$/i.test(fileName)) return fail([`File: "${fileName}" is not an .xlsx file`]);
  if (bytes.byteLength > MAX_BYTES) return fail([`File: ${(bytes.byteLength / 1048576).toFixed(1)} MB is over the 5 MB limit`]);

  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(bytes, { type: "array", cellDates: true });
  } catch {
    return fail(["File: could not be read as an Excel workbook"]);
  }

  const errors: string[] = [];
  const findSheet = (name: string) => wb.SheetNames.find((n) => n.trim().toLowerCase() === name.toLowerCase());
  const cName = findSheet("Creators");
  const iName = findSheet("Invitations");
  if (!cName) errors.push('Sheet "Creators" is missing');
  if (!iName) errors.push('Sheet "Invitations" is missing');

  const readSheet = (name: string | undefined, cols: readonly string[], label: string) => {
    if (!name) return null;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: null, blankrows: false });
    const header = (rows[0] ?? []).map((h) => str(h).toLowerCase());
    const missing = cols.filter((c) => !header.includes(c));
    if (missing.length) {
      errors.push(`Sheet "${label}": missing column${missing.length > 1 ? "s" : ""} ${missing.join(", ")}`);
      return null;
    }
    return rows
      .slice(1)
      .map((r, i) => ({ excelRow: i + 2, rec: Object.fromEntries(cols.map((c) => [c, r[header.indexOf(c)]])) as Record<string, unknown> }))
      .filter(({ rec }) => Object.values(rec).some((v) => str(v) !== ""));
  };

  const cRows = readSheet(cName, CREATOR_COLS, "Creators");
  const iRows = readSheet(iName, INVITE_COLS, "Invitations");

  // ---- Creators ----
  const creators: ParsedCreator[] = [];
  const creatorIds = new Set<string>();
  if (cRows) {
    if (cRows.length === 0) errors.push('Sheet "Creators" has no rows');
    const seen = new Map<string, number>();
    for (const { excelRow, rec } of cRows) {
      const at = `Creators row ${excelRow}`;
      const id = str(rec.creator_id);
      const email = str(rec.email);
      const std = parseFee(rec.standard_fee);
      const max = parseFee(rec.max_fee);
      let rowOk = true;
      if (!id) { errors.push(`${at}: creator_id is blank`); rowOk = false; }
      else if (seen.has(id)) { errors.push(`${at}: creator ${id} is a duplicate of row ${seen.get(id)}`); rowOk = false; }
      else seen.set(id, excelRow);
      if (!str(rec.name)) { errors.push(`${at}: creator ${id || "?"} has no name`); rowOk = false; }
      if (!email) { errors.push(`${at}: creator ${id || "?"} has no email`); rowOk = false; }
      else if (!isEmail(email)) { errors.push(`${at}: creator ${id || "?"} has an invalid email "${email}"`); rowOk = false; }
      for (const [col, val, raw] of [["standard_fee", std, rec.standard_fee], ["max_fee", max, rec.max_fee]] as const) {
        if (str(raw) === "") { errors.push(`${at}: ${col} is blank`); rowOk = false; }
        else if (val === null) { errors.push(`${at}: ${col} "${str(raw)}" is not a number`); rowOk = false; }
        else if (val <= 0) { errors.push(`${at}: ${col} must be more than 0`); rowOk = false; }
        else if (!Number.isInteger(val)) { errors.push(`${at}: ${col} must be a whole rupee amount`); rowOk = false; }
      }
      if (std !== null && max !== null && std > 0 && max > 0 && max < std) {
        errors.push(`${at}: max_fee ${max} is below standard_fee ${std}`);
        rowOk = false;
      }
      if (id) creatorIds.add(id);
      if (rowOk) creators.push({ creator_id: id, name: str(rec.name), email: email.toLowerCase(), niche: str(rec.niche), standard_fee: std!, max_fee: max! });
    }
  }

  // ---- Invitations ----
  const invites: ParsedInvite[] = [];
  const managerEmails = new Set<string>();
  if (iRows) {
    if (iRows.length === 0) errors.push('Sheet "Invitations" has no rows');
    const seenInvite = new Map<string, number>();
    const seenPair = new Map<string, number>();
    const today = todayIST(now);
    iRows.forEach(({ excelRow, rec }, idx) => {
      const at = `Invitations row ${excelRow}`;
      const id = str(rec.invite_id);
      const cid = str(rec.creator_id);
      const campaign = str(rec.campaign);
      const mgr = str(rec.manager_email);
      const deliverables = str(rec.deliverables);
      const deadline = parseDate(rec.post_deadline);
      let rowOk = true;
      if (!id) { errors.push(`${at}: invite_id is blank`); rowOk = false; }
      else if (seenInvite.has(id)) { errors.push(`${at}: invite ${id} is a duplicate of row ${seenInvite.get(id)}`); rowOk = false; }
      else {
        seenInvite.set(id, excelRow);
        if (!INVITE_ID_RE.test(id)) { errors.push(`${at}: invite_id "${id}" must look like INV-001`); rowOk = false; }
      }
      if (!cid) { errors.push(`${at}: creator_id is blank`); rowOk = false; }
      else if (cRows && !creatorIds.has(cid)) { errors.push(`${at}: creator ${cid} not in Creators`); rowOk = false; }
      if (!campaign) { errors.push(`${at}: campaign is blank`); rowOk = false; }
      if (!mgr) { errors.push(`${at}: invite ${id || "?"} has no manager_email`); rowOk = false; }
      else if (!isEmail(mgr)) { errors.push(`${at}: manager_email "${mgr}" is invalid`); rowOk = false; }
      else managerEmails.add(mgr.toLowerCase());
      if (!deliverables) { errors.push(`${at}: deliverables is blank`); rowOk = false; }
      if (str(rec.post_deadline) === "") { errors.push(`${at}: post_deadline is missing`); rowOk = false; }
      else if (!deadline || !isValidCalendarDate(deadline)) { errors.push(`${at}: post_deadline "${str(rec.post_deadline)}" is not a date`); rowOk = false; }
      else if (deadline < today) { errors.push(`${at}: post_deadline ${deadline} is in the past`); rowOk = false; }
      if (cid && campaign) {
        const key = `${cid}::${campaign.toLowerCase()}`;
        if (seenPair.has(key)) { errors.push(`${at}: creator ${cid} is already invited to "${campaign}" in row ${seenPair.get(key)}`); rowOk = false; }
        else seenPair.set(key, excelRow);
      }
      if (rowOk) invites.push({ invite_id: id, creator_id: cid, campaign, deliverables, post_deadline: deadline!, manager_email: mgr.toLowerCase(), row_order: idx });
    });
  }

  return { ok: errors.length === 0, errors, creators, invites, managerEmails: [...managerEmails] };
}
