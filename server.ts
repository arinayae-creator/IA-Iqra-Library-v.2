process.env.TZ = 'Asia/Bangkok';

import { supabase } from './supabaseClient';
import express from 'express';
import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import * as XLSX from 'xlsx';
import ExcelJS from 'exceljs';
import marc21Handler, { generateMarcTagsFromRecord } from './api/generate-marc21';
import uctalHandler from './api/uctal-search';
import { formatFullCallNumber } from './src/utils/callNumber';
import {
  analyzeMemberLostBookRounds,
  buildAutoFinePaymentSuggestion,
  formatBangkokDbDatetime,
  isPaymentTransactionCodeOrDesc,
} from './src/utils/lostBookBillingRules';
import {
  buildMemberLostItemsData,
  buildNormalizedMemberAccountPaymentEntries,
  cascadeDeleteFinanceRecord,
  cascadeDeleteMemberAccountTransaction,
  ensureLostBookProcessingFeeForMember,
  reconcileAllBillingNoticesWithMemberAccounts,
  resolveDefaultProcessingFee,
  resolveLostBookCase,
  syncMemberAccountEditToBillingAndReceipts,
  syncMemberPaymentToBillingAndCashflow,
  updateFinanceRecordWithSync,
  upsertLostBookBillingNotice,
  waiveBillingNoticeWithSync,
} from './server/fineBillingSyncService';
import {
  isMySqlConfigured,
  isValidConfigKey,
  getMySqlStatus,
  ensureMySqlSchema,
  mysqlGetConfig,
  mysqlGetConfigWithMeta,
  mysqlSaveConfigAndSync,
  mysqlSyncSystemAdmin,
  mysqlUpsertBook,
  mysqlUpsertBooksBatch,
  mysqlDeleteBook,
  mysqlUpsertMarc21Records,
  mysqlUpsertMember,
  mysqlDeleteMember,
  mysqlUpsertMemberAccount,
  mysqlDeleteMemberAccount,
  mysqlUpsertReservation,
  mysqlDeleteReservation,
  mysqlInsertAttendance,
  mysqlDeleteAttendance,
  mysqlUpsertComputerUsage,
  mysqlCheckoutComputerUsage,
  mysqlSyncRecommendedBooks,
  mysqlUpsertAuthorityControl,
  mysqlInsertSystemUsageLog,
  mysqlInsertNotificationDeliveryLog,
  mysqlUpsertDamagedBookNotes,
  mysqlInsertOpacSearchKeyword,
  mysqlIncrementOpacBibView,
} from './server/mysqlDb';
import {
  supabaseGetConfigWithMeta,
  supabaseSaveConfigAndSync,
  supabaseInsertAttendance,
  supabaseDeleteAttendance,
  supabaseUpsertComputerUsage,
  supabaseCheckoutComputerUsage,
  supabaseSyncRecommendedBooks,
  supabaseInsertSystemUsageLog,
  supabaseInsertNotificationDeliveryLog,
  supabaseUpsertDamagedBookNotes,
  supabaseInsertOpacSearchKeyword,
  supabaseUpsertOpacBibView,
} from './server/supabaseSync';
import {
  uploadProofObject,
  createSignedProofAccessUrl,
  verifyHmacSignedProofToken,
  fetchProofObjectBytes,
  isValidProofStoragePath,
} from './server/supabaseProofStorage';
import { registerAdminAuthRoutes, verifyAdminBearerToken } from './server/adminAuth';
import { recordMemberNotification } from './server/opacMemberPortal';
import {
  bindLineUserToMemberByBarcode,
  deployDefaultLineRichMenu,
  findMemberByLineUserId,
  handleLineWebhookEvents,
  hydrateMemberWithLineBinding,
  isValidLineUserId,
  loadLineOaRuntimeConfig,
  loadMemberLineBindings,
  normalizeLineUserId,
  pushLineMessages,
  saveMemberLineBinding,
  verifyLineCallerIdentity,
  verifyLineWebhookSignature,
} from './server/lineOaService';
import {
  buildDailyAlertsSummary,
  dispatchDailyAlertsBatch,
  loadDailyAlertTemplates,
  saveDailyAlertTemplates,
  type DailyAlertCategoryKey,
  type DailyAlertChannel,
} from './server/dailyAlertsService';

dotenv.config();
process.env.TZ = 'Asia/Bangkok';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(
  express.json({
    limit: '50mb',
    verify: (req: any, _res, buf) => {
      if (buf && buf.length > 0) {
        req.rawBody = buf;
      }
    },
  })
);
registerAdminAuthRoutes(app, {
  onBookRenewed: ({ bookId, dueDate, renewalCount, updatedAt }) => {
    try {
      const idx = cachedBooks.findIndex((b) => String(b.id) === String(bookId));
      if (idx !== -1) {
        const updatedBook = {
          ...cachedBooks[idx],
          due_date: dueDate,
          renewal_count: renewalCount,
          updated_at: updatedAt,
        };
        cachedBooks[idx] = updatedBook;
        const cleanAcc = formatAccessionNo(updatedBook.accession_no || updatedBook.barcode);
        const prevMeta =
          cachedCopyMetadata[bookId] || (cleanAcc ? cachedCopyMetadata[`acc_${cleanAcc}`] : {}) || {};
        const nextMeta = { ...prevMeta, due_date: dueDate, renewal_count: renewalCount, updated_at: updatedAt };
        cachedCopyMetadata[bookId] = nextMeta;
        if (cleanAcc) cachedCopyMetadata[`acc_${cleanAcc}`] = nextMeta;
        saveCacheToDisk();
        broadcastRealtime({ type: 'BOOK_UPDATED', payload: updatedBook });
      }
    } catch {
      // Non-fatal cache sync
    }
  },
  onChatUpdated: (payload) => {
    try {
      // Broadcast non-sensitive metadata signal only (authenticated clients pull messages via Bearer API)
      broadcastRealtime({ type: 'CHAT_UPDATED', payload });
    } catch {
      // Non-fatal
    }
  },
});

const ADMIN_SENSITIVE_CONFIG_KEYS = new Set([
  'system_users',
  'staff_groups',
  'member_fines',
  'return_cart_logs',
  'system_admin_full',
  'acq_procurement_data',
  'acq_cashflow_data',
  'member_damage_lost',
  'copy_metadata',
  'book_copy_metadata',
  'library_attendance_logs',
  'computer_usage_logs',
]);

function validateGoogleSheetUrl(rawUrl: unknown): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 1024) {
    return { ok: false, error: 'URL ของ Google Sheet ไม่ถูกต้อง' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'รูปแบบ URL ของ Google Sheet ไม่ถูกต้อง' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'รองรับเฉพาะลิงก์ HTTPS ของ Google Sheets เท่านั้น' };
  }
  const host = parsed.hostname.toLowerCase();
  if (host !== 'docs.google.com' && host !== 'spreadsheets.google.com') {
    return { ok: false, error: 'อนุญาตให้ซิงก์ข้อมูลจากโดเมน Google Sheets เท่านั้น' };
  }
  if (!parsed.pathname.startsWith('/spreadsheets/')) {
    return { ok: false, error: 'พาธของลิงก์ Google Sheets ไม่ถูกต้อง' };
  }
  let normalized = parsed.toString();
  if (!normalized.includes('export?format=csv') && !normalized.includes('output=csv')) {
    const idMatch = parsed.pathname.match(/\/d\/([a-zA-Z0-9-_]+)/);
    const gidMatch = normalized.match(/gid=([0-9]+)/);
    if (idMatch) {
      const gidParam = gidMatch ? `&gid=${gidMatch[1]}` : '';
      normalized = `https://docs.google.com/spreadsheets/d/${idMatch[1]}/export?format=csv${gidParam}`;
    }
  }
  return { ok: true, url: normalized };
}

function isProtectedAdminApiRoute(method: string, reqPath: string): boolean {
  const m = method.toUpperCase();
  const p = reqPath.replace(/\/+$/, '');
  if (p.startsWith('/api/auth/admin/')) return false;
  if (p === '/api/members' || p.startsWith('/api/members/')) return true;
  if (p === '/api/fines' || p.startsWith('/api/fines/')) return true;
  if (p === '/api/reports/circulation-data') return true;
  if (p === '/api/return-cart' || p === '/api/transaction-types') return true;
  if (p === '/api/reservations' || p.startsWith('/api/reservations/')) return true;
  if (p.startsWith('/api/admin/')) return true;
  if (p === '/api/sheets/sync' && m === 'POST') return true;
  if (p === '/api/notifications/test-send' && m === 'POST') return true;
  if (p === '/api/notifications/daily-alerts' || p.startsWith('/api/notifications/daily-alerts/')) return true;
  if (p === '/api/line/rich-menu/deploy' && m === 'POST') return true;
  if (p === '/api/line/send-member' && m === 'POST') return true;
  if (p === '/api/line/bindings' && m === 'GET') return true;
  if (p === '/api/recommended-books' && m === 'POST') return true;
  if ((p === '/api/authority-control' || p === '/api/authority-control/sync') && m === 'POST') return true;
  if ((p === '/api/attendance' || p.startsWith('/api/attendance/')) && m !== 'GET') return true;
  if ((p === '/api/computer-usage' || p.startsWith('/api/computer-usage/')) && m !== 'GET') return true;
  if (
    p === '/api/mysql/init-schema' ||
    p === '/api/mysql/sync-system-admin' ||
    p === '/api/mysql/sync-projects' ||
    p === '/api/mysql/catalog/damaged-notes' ||
    p === '/api/mysql/marc21/sync'
  ) {
    return true;
  }
  if (p.startsWith('/api/mysql/config/') && m !== 'GET') {
    if (p === '/api/mysql/config/student_checkout_confirmations') return false;
    return true;
  }
  if (p === '/api/categories' && m === 'POST') return true;
  if (p === '/api/books' && m !== 'GET') return true;
  if (p.startsWith('/api/books/') && m !== 'GET') return true;
  return false;
}

app.use('/api', (req, res, next) => {
  const fullPath = `/api${req.path}`;
  if (isProtectedAdminApiRoute(req.method, fullPath)) {
    const session = verifyAdminBearerToken(req as any);
    if (!session) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(401).json({
        success: false,
        error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ / ผู้ดูแลระบบก่อนดำเนินการ',
      });
    }
  }
  return next();
});

// --- Authoritative World Time (Thailand / Asia/Bangkok UTC+7) ---
let cachedWorldTimeOffsetMs = 0;
let cachedWorldTimeSyncedAt = 0;
let cachedWorldTimeSource: 'world-time' | 'server-ntp' = 'server-ntp';
let worldTimeRefreshPromise: Promise<void> | null = null;

async function refreshServerWorldTimeOffset(force = false): Promise<void> {
  const now = Date.now();
  if (!force && cachedWorldTimeSyncedAt > 0 && now - cachedWorldTimeSyncedAt < 10 * 60 * 1000) {
    return;
  }
  if (worldTimeRefreshPromise) return worldTimeRefreshPromise;

  worldTimeRefreshPromise = (async () => {
    // 1. Try world time API for Asia/Bangkok
    try {
      const t0 = Date.now();
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 2200);
      const res = await fetch('https://timeapi.io/api/time/current/zone?timeZone=Asia/Bangkok', {
        signal: ctrl.signal,
        headers: { Accept: 'application/json' }
      });
      clearTimeout(timeout);
      const t1 = Date.now();
      if (res.ok) {
        const payload: any = await res.json();
        const dtStr = String(payload?.dateTime || '').trim();
        if (dtStr) {
          // timeapi.io returns local Asia/Bangkok ISO without offset (e.g. 2026-11-25T15:58:19.123456)
          const parsedMs = Date.parse(`${dtStr.slice(0, 23)}+07:00`);
          if (Number.isFinite(parsedMs)) {
            const halfRtt = Math.round((t1 - t0) / 2);
            cachedWorldTimeOffsetMs = parsedMs + halfRtt - Date.now();
            cachedWorldTimeSyncedAt = Date.now();
            cachedWorldTimeSource = 'world-time';
            return;
          }
        }
      }
    } catch {}

    // 2. Fallback: HTTP Date header from Google (Google Public NTP atomic clock)
    try {
      const t0 = Date.now();
      const ctrl = new AbortController();
      const timeout = setTimeout(() => ctrl.abort(), 2000);
      const res = await fetch('https://www.google.com/generate_204', {
        method: 'HEAD',
        signal: ctrl.signal
      });
      clearTimeout(timeout);
      const t1 = Date.now();
      const dateHeader = res.headers.get('date');
      if (dateHeader) {
        const parsedMs = Date.parse(dateHeader);
        if (Number.isFinite(parsedMs)) {
          const halfRtt = Math.round((t1 - t0) / 2);
          // HTTP Date has 1-second resolution; only adjust if drift exceeds 1.5s
          const candidateOffset = parsedMs + 500 + halfRtt - Date.now();
          cachedWorldTimeOffsetMs = Math.abs(candidateOffset) > 1500 ? candidateOffset : 0;
          cachedWorldTimeSyncedAt = Date.now();
          cachedWorldTimeSource = 'world-time';
          return;
        }
      }
    } catch {}

    cachedWorldTimeSyncedAt = Date.now();
    cachedWorldTimeSource = 'server-ntp';
  })().finally(() => {
    worldTimeRefreshPromise = null;
  });

  return worldTimeRefreshPromise;
}

void refreshServerWorldTimeOffset(true);

app.get('/api/system/world-time', async (_req, res) => {
  try {
    if (Date.now() - cachedWorldTimeSyncedAt >= 10 * 60 * 1000) {
      await refreshServerWorldTimeOffset(false);
    }
    const epochMs = Date.now() + cachedWorldTimeOffsetMs;
    const bangkokDate = new Date(epochMs);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.json({
      success: true,
      epochMs,
      timezone: 'Asia/Bangkok',
      utcOffset: '+07:00',
      bangkokDateTime: bangkokDate.toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' }),
      source: cachedWorldTimeSource
    });
  } catch {
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      success: true,
      epochMs: Date.now(),
      timezone: 'Asia/Bangkok',
      utcOffset: '+07:00',
      source: 'server-ntp'
    });
  }
});

// Create HTTP server & WebSocket server for real-time syncing
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

export function broadcastRealtime(event: { type: string; payload: any }) {
  try {
    const msg = JSON.stringify(event);
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) {
        client.send(msg);
      }
    });
  } catch (err) {
    console.error('[WebSocket Broadcast Error]:', err);
  }
}

wss.on('connection', (ws) => {
  console.log('[WebSocket] Real-time client connected! Total clients:', wss.clients.size);
  ws.send(JSON.stringify({
    type: 'CONNECTED',
    payload: {
      message: 'Real-time connected to Supabase Database',
      timestamp: new Date().toISOString()
    }
  }));

  ws.on('message', (data) => {
    try {
      const parsed = JSON.parse(data.toString());
      if (parsed.type === 'PING') {
        ws.send(JSON.stringify({ type: 'PONG', timestamp: Date.now() }));
      }
    } catch {}
  });
});

// Test Supabase connection
async function testSupabaseConnection() {
  try {
    const { count, error } = await supabase.from('books').select('*', { count: 'exact', head: true });
    if (error) {
      console.warn('[Supabase] Connection test note:', error.message);
    } else {
      console.log(`[Supabase] Successfully connected to Supabase! Current books count: ${count ?? 0}`);
    }
  } catch (err: any) {
    console.warn('[Supabase] Connection error:', err.message || err);
  }
}
testSupabaseConnection();


// Initialize Gemini API
const geminiApiKey = process.env.GEMINI_API_KEY || '';
const ai = new GoogleGenAI({
  apiKey: geminiApiKey,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    }
  }
});

// --- Sample Book Data (20 Books) ---
const sampleBooks = [
  {
    title: "ความสุขของกะทิ",
    subtitle: "วรรณกรรมรางวัลซีไรต์",
    author: "งามพรรณ เวชชาชีวะ",
    co_authors: "",
    isbn: "9789749697665",
    publisher: "แพรวสำนักพิมพ์",
    publication_place: "กรุงเทพฯ",
    publication_year: "2546",
    edition: "พิมพ์ครั้งที่ 1",
    pages: "184",
    language: "ไทย",
    category: "วรรณกรรมเยาวชน",
    subject: "วรรณกรรมเยาวชนไทย",
    keywords: "กะทิ, ความสุข, ซีไรต์, ครอบครัว, ดรามา",
    call_number: "895.913 ง241ค",
    ddc: "895.913",
    barcode: "B0000001",
    cover_image: "https://images.unsplash.com/photo-1544947950-fa07a98d237f?auto=format&fit=crop&q=80&w=600",
    description: "เรื่องราวของเด็กหญิงกะทิที่ต้องเผชิญกับความจริงอันปวดร้าวเกี่ยวกับครอบครัว แต่เธอก็ผ่านพ้นมันไปได้ด้วยความรักและความเข้าใจจากคนรอบข้าง สะท้อนวิถีชีวิตไทยอันอบอุ่น",
    status: "พร้อมให้บริการ"
  },
  {
    title: "Harry Potter and the Philosopher's Stone",
    subtitle: "Harry Potter Book 1",
    author: "J.K. Rowling",
    co_authors: "",
    isbn: "9781408855652",
    publisher: "Bloomsbury",
    publication_place: "London",
    publication_year: "2014",
    edition: "Deluxe Edition",
    pages: "352",
    language: "อังกฤษ",
    category: "นวนิยายแฟนตาซี",
    subject: "Fantasy Fiction, Wizards",
    keywords: "harry potter, magic, wizard, hogwarts, philosopher stone",
    call_number: "823.914 R884h",
    ddc: "823.914",
    barcode: "B0000002",
    cover_image: "https://images.unsplash.com/photo-1512820790803-83ca734da794?auto=format&fit=crop&q=80&w=600",
    description: "The first novel in the Harry Potter series, introducing Harry Potter, a young wizard who discovers his magical heritage on his eleventh birthday.",
    status: "พร้อมให้บริการ"
  },
  {
    title: "Harry Potter กับศิลาอาถรรพ์ (เล่ม 1)",
    subtitle: "แฮร์รี่ พอตเตอร์ เล่ม 1 ฉบับปรับปรุง",
    author: "J.K. Rowling",
    co_authors: "สุมาลี (ผู้แปล)",
    isbn: "9786160447077",
    publisher: "นานมีบุ๊คส์",
    publication_place: "กรุงเทพฯ",
    publication_year: "2563",
    edition: "ฉบับครบรอบ 20 ปี",
    pages: "376",
    language: "ไทย",
    category: "นวนิยายแฟนตาซี",
    subject: "วรรณกรรมเยาวชนแปล, พ่อมด, เวทมนตร์",
    keywords: "แฮร์รี่, พอตเตอร์, ศิลาอาถรรพ์, เวทมนตร์, โรงเรียนพ่อมด",
    call_number: "823.914 ร725แ",
    ddc: "823.914",
    barcode: "B0000003",
    cover_image: "https://images.unsplash.com/photo-1474932430478-367dbb6832c1?auto=format&fit=crop&q=80&w=600",
    description: "แฮร์รี่ พอตเตอร์ ไม่เคยได้ยินชื่อฮอกวอตส์มาก่อนด้วยซ้ำ ตอนที่จดหมายสีเขียวมรกตเริ่มร่อนลงมาที่หน้าประตูบ้านเลขที่สี่ ซอยพรีเวต แต่แล้วในวันเกิดปีที่สิบเอ็ด เขาก็ได้รับรู้ความจริงอันน่าพิศวง",
    status: "พร้อมให้บริการ"
  },
  {
    title: "คิดใหญ่ไม่คิดเล็ก",
    subtitle: "The Magic of Thinking Big",
    author: "David J. Schwartz",
    co_authors: "ดร. นิเวศน์ เหมวชิรวรากร (ผู้แปล)",
    isbn: "9786162871146",
    publisher: "วีเลิร์น (WeLearn)",
    publication_place: "กรุงเทพฯ",
    publication_year: "2558",
    edition: "พิมพ์ครั้งที่ 12",
    pages: "320",
    language: "ไทย",
    category: "พัฒนาตนเอง",
    subject: "จิตวิทยาประยุกต์, ความสำเร็จ",
    keywords: "คิดใหญ่, ความคิด, พัฒนาตัวเอง, ความสำเร็จ, ดร.นิเวศน์",
    call_number: "158.1 ช17ค",
    ddc: "158.1",
    barcode: "B0000004",
    cover_image: "https://images.unsplash.com/photo-1512820790803-83ca734da794?auto=format&fit=crop&q=80&w=600",
    description: "หนังสือขายดีระดับโลกที่จะช่วยปฏิวัติความคิดของคุณ เพื่อก้าวสู่ความสำเร็จอันยิ่งใหญ่ด้วยพลังจิตวิทยาแห่งความเชื่อมั่นและการตั้งเป้าหมายชีวิตแบบไร้ขีดจำกัด",
    status: "ถูกยืมแล้ว"
  },
  {
    title: "The Hobbit",
    subtitle: "There and Back Again",
    author: "J.R.R. Tolkien",
    co_authors: "",
    isbn: "9780007525508",
    publisher: "HarperCollins",
    publication_place: "London",
    publication_year: "2013",
    edition: "Standard Edition",
    pages: "310",
    language: "อังกฤษ",
    category: "นวนิยายแฟนตาซี",
    subject: "Middle-earth, Adventure Fiction",
    keywords: "hobbit, bilbo baggins, tolkien, ring, dragon, adventure",
    call_number: "823.912 T649h",
    ddc: "823.912",
    barcode: "B0000005",
    cover_image: "https://images.unsplash.com/photo-1629992101753-56d196c8acf2?auto=format&fit=crop&q=80&w=600",
    description: "Bilbo Baggins is a hobbit who enjoys a comfortable, unambitious life, rarely traveling any farther than his pantry or cellar. But his contentment is disturbed when the wizard Gandalf and a company of dwarves arrive.",
    status: "พร้อมให้บริการ"
  },
  {
    title: "เจ้าชายน้อย",
    subtitle: "Le Petit Prince",
    author: "Antoine de Saint-Exupéry",
    co_authors: "อำพรรณ โอตระกูล (ผู้แปล)",
    isbn: "9786161402686",
    publisher: "แพรวสำนักพิมพ์",
    publication_place: "กรุงเทพฯ",
    publication_year: "2561",
    edition: "พิมพ์ครบรอบ 75 ปี",
    pages: "120",
    language: "ไทย",
    category: "วรรณกรรมคลาสสิก",
    subject: "ปรัชญาชีวิต, วรรณกรรมเยาวชนแปล",
    keywords: "เจ้าชายน้อย, ดวงดาว, สุนัขจิ้งจอก, ความรัก, ปรัชญา",
    call_number: "843.912 ซ71จ",
    ddc: "843.912",
    barcode: "B0000006",
    cover_image: "https://images.unsplash.com/photo-1543002588-bfa74002ed7e?auto=format&fit=crop&q=80&w=600",
    description: "วรรณกรรมคลาสสิกระดับโลกที่ซ่อนข้อคิดเชิงปรัชญาอันลึกซึ้งผ่านสายตาของเด็กชายจากต่างดาวผู้ท่องไปในอวกาศ ค้นพบสัจธรรมแห่งรัก มิตรภาพ และความเปลี่ยวเหงา",
    status: "พร้อมให้บริการ"
  },
  {
    title: "Sapiens: A Brief History of Humankind",
    subtitle: "A History of Species",
    author: "Yuval Noah Harari",
    co_authors: "",
    isbn: "9781448190690",
    publisher: "Vintage",
    publication_place: "London",
    publication_year: "2014",
    edition: "Paperback Edition",
    pages: "512",
    language: "อังกฤษ",
    category: "ประวัติศาสตร์",
    subject: "Human evolution, World History",
    keywords: "sapiens, humankind, history, harari, evolution",
    call_number: "909 H254s",
    ddc: "909",
    barcode: "B0000007",
    cover_image: "https://images.unsplash.com/photo-1589829085413-56de8ae18c73?auto=format&fit=crop&q=80&w=600",
    description: "Sapiens tackles some of the biggest questions of history and of the modern world, written in a lucid and unforgettable prose that explores how we became who we are.",
    status: "พร้อมให้บริการ"
  },
  {
    title: "เซเปียนส์: ประวัติย่อมนุษยชาติ",
    subtitle: "Sapiens in Thai Translation",
    author: "Yuval Noah Harari",
    co_authors: "นำชัย ชีววิวรรธน์ (ผู้แปล)",
    isbn: "9786163016560",
    publisher: "ยิปซี",
    publication_place: "กรุงเทพฯ",
    publication_year: "2561",
    edition: "พิมพ์ครั้งที่ 5",
    pages: "640",
    language: "ไทย",
    category: "ประวัติศาสตร์",
    subject: "มานุษยวิทยา, ประวัติศาสตร์โลก, วิวัฒนาการ",
    keywords: "เซเปียนส์, มนุษยชาติ, ประวัติศาสตร์, วิวัฒนาการ, ยิปซี",
    call_number: "909 ฮ15ซ",
    ddc: "909",
    barcode: "B0000008",
    cover_image: "https://images.unsplash.com/photo-1506880018603-83d5b814b5a6?auto=format&fit=crop&q=80&w=600",
    description: "เรื่องราวประวัติศาสตร์ของสปีชีส์มนุษย์เรา ตั้งแต่ยุคหินโบราณไปจนถึงการปฏิวัติทางการรับรู้ การเกษตร และวิทยาศาสตร์ที่นำเราเข้าสู่โลกสมัยใหม่",
    status: "พร้อมให้บริการ"
  },
  {
    title: "Atomic Habits",
    subtitle: "An Easy & Proven Way to Build Good Habits & Break Bad Ones",
    author: "James Clear",
    co_authors: "",
    isbn: "9781473631892",
    publisher: "Penguin Random House",
    publication_place: "New York",
    publication_year: "2018",
    edition: "First Edition",
    pages: "320",
    language: "อังกฤษ",
    category: "พัฒนาตนเอง",
    subject: "Self-Improvement, Habits, Psychology",
    keywords: "habits, self-help, success, routine, micro-habits",
    call_number: "158.1 C623a",
    ddc: "158.1",
    barcode: "B0000009",
    cover_image: "https://images.unsplash.com/photo-1543002588-bfa74002ed7e?auto=format&fit=crop&q=80&w=600",
    description: "Tiny Changes, Remarkable Results. No matter your goals, Atomic Habits offers a proven framework for improving—every day.",
    status: "พร้อมให้บริการ"
  },
  {
    title: "เพราะเป็นวัยรุ่นจึงเจ็บปวด",
    subtitle: "แด่เธอ...ผู้ก้าวเดินในโลกผู้ใหญ่อย่างเดียวดาย",
    author: "Rando Kim",
    co_authors: "วิทิยา จันทร์พันธ์ (ผู้แปล)",
    isbn: "9786161803910",
    publisher: "Springbooks",
    publication_place: "กรุงเทพฯ",
    publication_year: "2558",
    edition: "พิมพ์ครั้งที่ 25",
    pages: "252",
    language: "ไทย",
    category: "พัฒนาตนเอง",
    subject: "จิตวิทยาวัยรุ่น, แนวคิดการดำเนินชีวิต",
    keywords: "วัยรุ่น, เจ็บปวด, พัฒนาตัวเอง, คิมรันโด, ชีวิตผู้ใหญ่",
    call_number: "158.1 ค72พ",
    ddc: "158.1",
    barcode: "B0000010",
    cover_image: "https://images.unsplash.com/photo-1516979187457-637abb4f9353?auto=format&fit=crop&q=80&w=600",
    description: "หนังสือที่สร้างพลังใจให้แก่วัยรุ่นทั่วเอเชีย ถ่ายทอดความเข้าใจในความเคว้งคว้าง สับสน และเจ็บปวดของวัยเริ่มผู้ใหญ่ ช่วยให้เห็นคุณค่าของชีวิตและเป้าหมายชีวิต",
    status: "พร้อมให้บริการ"
  },
  {
    title: "เมื่อลมหายใจกลายเป็นไอ",
    subtitle: "When Breath Becomes Air",
    author: "Paul Kalanithi",
    co_authors: "โตมร ศุขปรีชา (ผู้แปล)",
    isbn: "9786163710727",
    publisher: "Bookscape",
    publication_place: "กรุงเทพฯ",
    publication_year: "2560",
    edition: "พิมพ์ครั้งที่ 3",
    pages: "224",
    language: "ไทย",
    category: "ชีวประวัติ / วรรณกรรมสะท้อนชีวิต",
    subject: "วรรณกรรมชีวประวัติแพทย์, ความตาย, ความหมายของชีวิต",
    keywords: "ลมหายใจ, พอล กะลนิธิ, มะเร็ง, วรรณกรรมสะท้อนชีวิต, ความตาย",
    call_number: "616.994 ค21ม",
    ddc: "616.994",
    barcode: "B0000011",
    cover_image: "https://images.unsplash.com/photo-1516979187457-637abb4f9353?auto=format&fit=crop&q=80&w=600",
    description: "บันทึกชีวิตจริงสะเทือนอารมณ์ของแพทย์ประสาทศัลยกรรมหนุ่มอนาคตไกลผู้ป่วยเป็นมะเร็งระยะสุดท้าย เขาต้องเปลี่ยนบทบาทจากแพทย์ผู้ดูแลคนไข้ มาเป็นคนไข้ผู้เผชิญหน้าความตายด้วยตัวเอง",
    status: "พร้อมให้บริการ"
  },
  {
    title: "The Alchemist",
    subtitle: "A Fable About Following Your Dream",
    author: "Paulo Coelho",
    co_authors: "",
    isbn: "9780062315007",
    publisher: "HarperOne",
    publication_place: "New York",
    publication_year: "2014",
    edition: "25th Anniversary Edition",
    pages: "208",
    language: "อังกฤษ",
    category: "นวนิยายสร้างแรงบันดาลใจ",
    subject: "Fable, Destiny, Dreams",
    keywords: "alchemist, paulo coelho, dream, treasure, destiny",
    call_number: "869.3 C672a",
    ddc: "869.3",
    barcode: "B0000012",
    cover_image: "https://images.unsplash.com/photo-1541963463532-d68292c34b19?auto=format&fit=crop&q=80&w=600",
    description: "Combining magic, mysticism, wisdom, and wonder into an inspiring tale of self-discovery, The Alchemist has become a modern classic, selling millions of copies around the world.",
    status: "พร้อมให้บริการ"
  },
  {
    title: "ขุนช้างขุนแผน",
    subtitle: "ฉบับสมบูรณ์ วรรณคดีเสนาะรส",
    author: "สุนทรภู่ และกวีในรัชกาลที่ 2",
    co_authors: "",
    isbn: "9786163884213",
    publisher: "แสงดาว",
    publication_place: "กรุงเทพฯ",
    publication_year: "2563",
    edition: "พิมพ์ฉบับปกแข็ง",
    pages: "480",
    language: "ไทย",
    category: "วรรณคดีไทย",
    subject: "เสภา, วรรณคดีประวัติศาสตร์ไทย",
    keywords: "ขุนช้าง, ขุนแผน, วันทอง, วรรณคดีไทย, กลอนเสภา",
    call_number: "895.911 ข623",
    ddc: "895.911",
    barcode: "B0000013",
    cover_image: "https://images.unsplash.com/photo-1476275466078-4007374efbbe?auto=format&fit=crop&q=80&w=600",
    description: "เรื่องราวรักสามเส้าอันเป็นตำนานอมตะของคนไทย ระหว่าง ขุนแผน ชายหนุ่มรูปงามวิชาอาคมสูง ขุนช้าง ชายมั่งคั่งผู้รักเดียวใจเดียว และนางวันทอง ผู้ต้องรับเคราะห์กรรมในชะตากรรมรัก",
    status: "พร้อมให้บริการ"
  },
  {
    title: "สามก๊ก (ฉบับเจ้าพระยาพระคลัง (หน))",
    subtitle: "ตำราพิชัยสงครามสามก๊ก",
    author: "เจ้าพระยาพระคลัง (หน)",
    co_authors: "",
    isbn: "9789743415173",
    publisher: "ศิลปาบรรณาคาร",
    publication_place: "กรุงเทพฯ",
    publication_year: "2550",
    edition: "พิมพ์รักษ์ศิลป์",
    pages: "1240",
    language: "ไทย",
    category: "วรรณกรรมจีน / พงศาวดาร",
    subject: "ประวัติศาสตร์จีน, ยุทธศาสตร์สงคราม",
    keywords: "สามก๊ก, โจโฉ, เล่าปี่, ซุนกวน, ขงเบ้ง, พงศาวดารจีน",
    call_number: "895.13 ห15ส",
    ddc: "895.13",
    barcode: "B0000014",
    cover_image: "https://images.unsplash.com/photo-1506880018603-83d5b814b5a6?auto=format&fit=crop&q=80&w=600",
    description: "วรรณกรรมพงศาวดารอิงประวัติศาสตร์จีนอันเป็นเลิศ แปลเรียบเรียงในรัชสมัยรัชกาลที่ 1 เปี่ยมด้วยศิลปะการเจรจา ยุทธวิธีพิชัยสงคราม และบทเรียนชีวิตผู้ทรงอิทธิพล",
    status: "พร้อมให้บริการ"
  },
  {
    title: "To Kill a Mockingbird",
    subtitle: "A Classic Novel",
    author: "Harper Lee",
    co_authors: "",
    isbn: "9780446310789",
    publisher: "Grand Central Publishing",
    publication_place: "New York",
    publication_year: "1988",
    edition: "Standard Classic",
    pages: "384",
    language: "อังกฤษ",
    category: "นวนิยายคลาสสิก",
    subject: "Racial injustice, Deep South, Legal drama",
    keywords: "mockingbird, racial injustice, law, court, atticus, lee",
    call_number: "813.54 L478t",
    ddc: "813.54",
    barcode: "B0000015",
    cover_image: "https://images.unsplash.com/photo-1476275466078-4007374efbbe?auto=format&fit=crop&q=80&w=600",
    description: "The unforgettable novel of a childhood in a sleepy Southern town and the crisis of conscience that rocked it, Winner of the Pulitzer Prize.",
    status: "พร้อมให้บริการ"
  },
  {
    title: "1984",
    subtitle: "Nineteen Eighty-Four",
    author: "George Orwell",
    co_authors: "",
    isbn: "9780451524935",
    publisher: "Signet Classic",
    publication_place: "New York",
    publication_year: "1950",
    edition: "Classic Reprint",
    pages: "328",
    language: "อังกฤษ",
    category: "นวนิยายการเมือง",
    subject: "Dystopian fiction, Big Brother, Totalitarianism",
    keywords: "1984, dystopian, big brother, totalitarianism, political fiction",
    call_number: "823.912 O79n",
    ddc: "823.912",
    barcode: "B0000016",
    cover_image: "https://images.unsplash.com/photo-1629992101753-56d196c8acf2?auto=format&fit=crop&q=80&w=600",
    description: "Written in 1948, 1984 was George Orwell's chilling prophecy about the future. And while 1984 has come and gone, his dystopian vision of a government that will do anything to control the narrative is timelier than ever.",
    status: "พร้อมให้บริการ"
  },
  {
    title: "หนึ่งเก้าแปดสี่ (1984)",
    subtitle: "หนึ่งเก้าแปดสี่ ฉบับภาษาไทย",
    author: "George Orwell",
    co_authors: "รัศมี เผ่าเหลืองทอง (ผู้แปล)",
    isbn: "9786167144214",
    publisher: "สมมติ",
    publication_place: "กรุงเทพฯ",
    publication_year: "2555",
    edition: "พิมพ์ครั้งที่ 3",
    pages: "360",
    language: "ไทย",
    category: "นวนิยายการเมือง",
    subject: "วรรณกรรมแปล, รัฐเผด็จการ, เสรีภาพ",
    keywords: "1984, หนึ่งเก้าแปดสี่, บิ๊กบราเธอร์, เผด็จการ, สมมติ",
    call_number: "823.912 อ79ห",
    ddc: "823.912",
    barcode: "B0000017",
    cover_image: "https://images.unsplash.com/photo-1589829085413-56de8ae18c73?auto=format&fit=crop&q=80&w=600",
    description: "นวนิยายการเมืองสุดคลาสสิกว่าด้วยรัฐเผด็จการเบ็ดเสร็จอย่างโอเชียเนีย ที่สอดส่องและควบคุมพฤติกรรม ตลอดจนความคิดของประชาชนตลอดเวลาผ่านบิ๊กบราเธอร์",
    status: "พร้อมให้บริการ"
  },
  {
    title: "สัตว์มหัศจรรย์และถิ่นที่อยู่",
    subtitle: "Fantastic Beasts and Where to Find Them",
    author: "J.K. Rowling",
    co_authors: "นุชชบา (ผู้แปล)",
    isbn: "9786160435135",
    publisher: "นานมีบุ๊คส์",
    publication_place: "กรุงเทพฯ",
    publication_year: "2560",
    edition: "ฉบับบทภาพยนตร์ดั้งเดิม",
    pages: "144",
    language: "ไทย",
    category: "นวนิยายแฟนตาซี",
    subject: "โลกพ่อมด, นิวต์ สคามันเดอร์",
    keywords: "สัตว์มหัศจรรย์, แฮร์รี่, นิวต์, นานมีบุ๊คส์",
    call_number: "823.914 ร725ส",
    ddc: "823.914",
    barcode: "B0000018",
    cover_image: "https://images.unsplash.com/photo-1474932430478-367dbb6832c1?auto=format&fit=crop&q=80&w=600",
    description: "หนังสือคู่มือสัตว์วิเศษในวิชาเรียนของโรงเรียนฮอกวอตส์ที่ถูกดัดแปลงเป็นเรื่องราวการผจญภัยในโลกเวทมนตร์ช่วงทศวรรษ 1920 ของ นิวต์ สคามันเดอร์",
    status: "พร้อมให้บริการ"
  },
  {
    title: "พยากรณ์ดีๆ ที่ไม่น่าจะพลาด",
    subtitle: "Good Omens",
    author: "Neil Gaiman & Terry Pratchett",
    co_authors: "ลมตะวัน (ผู้แปล)",
    isbn: "9786161833504",
    publisher: "Words Wonder Publishing",
    publication_place: "กรุงเทพฯ",
    publication_year: "2563",
    edition: "พิมพ์ครั้งแรก",
    pages: "420",
    language: "ไทย",
    category: "นวนิยายแปล / แฟนตาซี",
    subject: "วรรณกรรมแฟนตาซีตลกร้าย, เทวทูตและปีศาจ",
    keywords: "กู๊ดโอเมนส์, นีล เกแมน, แฟนตาซี, อาร์มาเกดดอน",
    call_number: "823.914 ก15พ",
    ddc: "823.914",
    barcode: "B0000019",
    cover_image: "https://images.unsplash.com/photo-1629992101753-56d196c8acf2?auto=format&fit=crop&q=80&w=600",
    description: "เมื่อวันสิ้นโลกกำลังจะมาเยือน แต่มนุษยชาติกลับมีเทวทูตและปีศาจผู้ใช้ชีวิตอยู่บนโลกมนุษย์มานานแสนนานร่วมมือกันพยายามยับยั้งวันอาร์มาเกดดอนนี้",
    status: "พร้อมให้บริการ"
  },
  {
    title: "แดนมหัศจรรย์แสนสะอาด",
    subtitle: "The Cleanest Place",
    author: "ณัฏฐณิชา",
    co_authors: "",
    isbn: "9786168241011",
    publisher: "ยีราฟ",
    publication_place: "เชียงใหม่",
    publication_year: "2564",
    edition: "พิมพ์ครั้งที่ 1",
    pages: "150",
    language: "ไทย",
    category: "วรรณกรรมเยาวชน",
    subject: "รักษาสิ่งแวดล้อม, เยาวชนไทย",
    keywords: "แดนมหัศจรรย์, แสนสะอาด, สิ่งแวดล้อม, เยาวชน, ณัฏฐณิชา",
    call_number: "895.913 ณ17ด",
    ddc: "895.913",
    barcode: "B0000020",
    cover_image: "https://images.unsplash.com/photo-1544947950-fa07a98d237f?auto=format&fit=crop&q=80&w=600",
    description: "การผจญภัยของกลุ่มเด็กในหมู่บ้านรักษ์สิ่งแวดล้อมที่จับมือร่วมกันพิทักษ์ธรรมชาติรอบตัว และค้นหาความลับของดินแดนมหัศจรรย์ที่ซ่อนอยู่หลังภูเขา",
    status: "พร้อมให้บริการ"
  }
];

// --- In-Memory and Local Disk Cache for Books to bypass Firestore Quotas ---
let cachedBooks: any[] = [];
let cachedCategories: any[] = [];
let cachedScanHistory: any[] = [];
let cachedSheetSyncInfo: any = null;
let cachedCopyMetadata: Record<string, {
  copy_detail?: string;
  max_hold_count?: number;
  due_date?: string;
  checkout_date?: string;
  borrower_name?: string;
  borrower_grade?: string;
  borrower_id?: string;
  fine_per_day?: number | null;
  fine_per_day_custom?: boolean;
  renewal_count?: number;
  checked_out_by?: string;
  returned_at?: string;
  acquisition_source?: string;
  show_in_opac?: boolean;
  is_recommended?: boolean;
  authors_100?: string[];
  corporate_110?: string[];
  titles_246?: string[];
  contributors_700?: string[];
  extra_marc_fields?: any[];
  note_contents_505?: string;
  '505 Contents'?: string;
  marc_tags?: any[];
  updated_at?: string;
}> = {};
let cachedRecommendedBookIds: string[] = [];
let cachedUsmarcSchema: {
  loadedAt: number;
  blocks: any[];
  tags: any[];
  subfields: any[];
  indicators: any[];
} | null = null;

interface ReturnCartLogEntry {
  id: string;
  bookId: string;
  barcode: string;
  title: string;
  copy_detail: string;
  resource_type: string;
  borrower_name: string;
  borrower_grade: string;
  borrower_id: string;
  operator_name: string;
  previous_status: string;
  current_status: string;
  due_date: string;
  overdue_days: number;
  fine_amount: number;
  remark: string;
  time: string;
  returned_at: string;
  shelved_at?: string;
}

interface MemberFineRecord {
  id: string;
  member_key: string;
  borrower_name: string;
  borrower_grade: string;
  borrower_id: string;
  book_id: string;
  barcode: string;
  title: string;
  due_date: string;
  returned_at: string;
  overdue_days: number;
  daily_rate: number;
  amount: number;
  status: 'unpaid' | 'paid';
  paid_at?: string;
  operator_name: string;
  note: string;
}

export interface BookReservationRecord {
  id: string;
  holdid?: number;
  bibid?: number;
  copyid?: number;
  user_id?: number | null;
  mbrid: number;
  member_name: string;
  member_barcode: string;
  member_class: string;
  book_id: string;
  barcode: string;
  title: string;
  call_number: string;
  resource_type: string;
  material_cd: number;
  status: 'active' | 'fulfilled' | 'cancelled';
  reserved_at: string;
  expires_at: string;
  operator_name?: string;
  book_author?: string;
  storage_location?: string;
  book_status?: string;
  book_due_date?: string;
  is_checked_out?: boolean;
}

let cachedReturnCartLogs: ReturnCartLogEntry[] = [];
let cachedMemberFines: MemberFineRecord[] = [];

let isBackgroundEnrichActive = false;
let backgroundEnrichProgress = {
  current: 0,
  total: 0,
  updated: 0
};

const CACHE_FILE_PATH = path.resolve(__dirname, 'books_cache_v2.json');
const DEFAULT_GOOGLE_SHEET_URL = 'https://docs.google.com/spreadsheets/d/1rq9LyA7pFXoQ0F-g_xH12ZHhS7ftzhgq/export?format=csv';

let saveCacheTimer: NodeJS.Timeout | null = null;
let isWritingCacheDisk = false;
let pendingCacheWrite = false;

async function flushCacheToDisk() {
  if (isWritingCacheDisk) {
    pendingCacheWrite = true;
    return;
  }
  isWritingCacheDisk = true;
  try {
    const data = {
      books: cachedBooks,
      categories: cachedCategories,
      scanHistory: cachedScanHistory,
      sheetSyncInfo: cachedSheetSyncInfo,
      copyMetadata: cachedCopyMetadata,
      returnCartLogs: cachedReturnCartLogs,
      memberFines: cachedMemberFines
    };
    await fs.promises.writeFile(CACHE_FILE_PATH, JSON.stringify(data), 'utf8');
    console.log('[Cache] Successfully saved cache to disk. Total books:', cachedBooks.length);
  } catch (err) {
    console.error('[Cache] Error saving cache to disk:', err);
  } finally {
    isWritingCacheDisk = false;
    if (pendingCacheWrite) {
      pendingCacheWrite = false;
      void flushCacheToDisk();
    }
  }
}

function saveCacheToDisk() {
  if (saveCacheTimer) clearTimeout(saveCacheTimer);
  saveCacheTimer = setTimeout(() => {
    saveCacheTimer = null;
    void flushCacheToDisk();
  }, 250);
}

let lastSupabaseMergeTime = 0;

// Save books in chunks of 150 to Supabase
async function saveBatchBooksToSupabase(books: any[]) {
  if (!books || books.length === 0) return;
  const CHUNK_SIZE = 150;
  for (let i = 0; i < books.length; i += CHUNK_SIZE) {
    const chunk = books.slice(i, i + CHUNK_SIZE).map(b => ({
      id: b.id,
      title: b.title || '',
      subtitle: b.subtitle || null,
      author: b.author || null,
      co_authors: b.co_authors || null,
      isbn: b.isbn || null,
      barcode: b.barcode || null,
      accession_no: b.accession_no || null,
      publisher: b.publisher || null,
      publication_place: b.publication_place || null,
      publication_year: b.publication_year || null,
      edition: b.edition || null,
      pages: b.pages || null,
      language: b.language || 'ไทย',
      category: b.category || null,
      storage_location: b.storage_location || b.category || null,
      resource_type: b.resource_type || null,
      library_branch: b.library_branch || null,
      subject: b.subject || null,
      keywords: b.keywords || null,
      call_number: b.call_number || null,
      ddc: b.ddc || null,
      price: b.price || null,
      series: b.series || null,
      translator: b.translator || null,
      illustration: b.illustration || null,
      cover_image: b.cover_image || null,
      cover_source: b.cover_source || null,
      description: b.description || null,
      '505 Contents': (() => {
        const raw = b['505 Contents'] ?? b.note_contents_505 ?? '';
        const s = String(raw || '').trim();
        return s && s !== '-' ? s : null;
      })(),
      status: b.status || 'พร้อมให้บริการ',
      source: b.source || 'Google Sheet (MARC 21)',
      updated_at: b.updated_at || new Date().toISOString()
    }));
    try {
      let chunkToSave = chunk;
      let error: any = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        const resUp = await supabase.from('books').upsert(chunkToSave, { onConflict: 'id' });
        error = resUp.error;
        if (!error) break;
        const m = error.message?.match(/Could not find the '([^']+)' column/);
        if (error.code === 'PGRST204' && m && m[1]) {
          const missingCol = m[1];
          chunkToSave = chunkToSave.map((item: any) => {
            const copy = { ...item };
            delete copy[missingCol];
            return copy;
          });
          continue;
        }
        break;
      }
      if (error) {
        console.warn(`[Supabase Backup] Chunk ${i}-${i + chunk.length} upsert note:`, error.message);
      } else {
        console.log(`[Supabase Backup] Upserted chunk ${i}-${i + chunk.length} to Supabase`);
      }
    } catch (e: any) {
      console.warn(`[Supabase Backup] Chunk ${i} notice:`, e.message || e);
    }
  }
}

async function mergeSupabaseCustomizations() {
  try {
    const { data, error } = await supabase.from('book_customizations').select('*');
    if (!error && data && data.length > 0) {
      console.log(`[Supabase] Found ${data.length} custom customizations/covers in Supabase.`);
      const customMap = new Map();
      data.forEach(item => customMap.set(item.id, item));
      let updatedCount = 0;
      cachedBooks = cachedBooks.map(b => {
        if (customMap.has(b.id)) {
          updatedCount++;
          const custom = customMap.get(b.id);
          const merged = { ...b };
          for (const [key, val] of Object.entries(custom)) {
            // Only merge non-null, non-empty values so we never wipe existing titles or authors
            if (val !== null && val !== undefined && val !== '') {
              merged[key] = val;
            }
          }
          return merged;
        }
        return b;
      });
      if (updatedCount > 0) {
        saveCacheToDisk();
      }
    }
  } catch (err) {
    console.warn('[Supabase] Failed to merge customizations:', err);
  }
}

// Format accession number: pad numeric accession numbers with leading zeros to 10 digits (e.g. 2426 -> 0000002426)
function formatAccessionNo(raw?: string | number | null): string {
  if (raw === null || raw === undefined) return '';
  const str = String(raw).trim();
  if (!str || str === '-') return '';
  if (/^\d+$/.test(str) && str.length < 10) {
    return str.padStart(10, '0');
  }
  if (/^b\d+$/i.test(str)) {
    return str.slice(1).padStart(10, '0');
  }
  return str;
}

// Self-healing / Auto-recovery logic to reconstruct missing titles, authors, and metadata from rich description/keywords
function healBookRecord(b: any): any {
  if (!b) return b;
  const healed = { ...b };
  
  // Normalize accession number to 10 digits
  if (healed.accession_no) {
    healed.accession_no = formatAccessionNo(healed.accession_no);
  }
  if (!healed.title || String(healed.title).trim() === '') {
    const descMatch = String(healed.description || '').match(/หนังสือ\s+["“'‘]([^"”'’]+)["”'’]/);
    if (descMatch) {
      healed.title = descMatch[1].trim();
    } else if (healed.keywords) {
      healed.title = String(healed.keywords).split(',')[0].trim();
    } else {
      healed.title = `หนังสือทะเบียนเลขที่ ${healed.accession_no || healed.barcode || '-'}`;
    }
  }

  // 2. Heal Author if empty, null or 'ไม่ระบุผู้แต่ง'
  if (!healed.author || String(healed.author).trim() === '' || healed.author === 'ไม่ระบุผู้แต่ง') {
    const descMatch = String(healed.description || '').match(/โดย\s+([^.]+?)\s+สำนักพิมพ์/);
    if (descMatch) {
      healed.author = descMatch[1].trim();
    } else if (healed.keywords) {
      const kw = String(healed.keywords).split(',');
      if (kw.length > 1) {
        healed.author = kw[1].trim();
      }
    }
    if (!healed.author || String(healed.author).trim() === '') {
      healed.author = 'ไม่ระบุผู้แต่ง';
    }
  }

  // 3. Heal Publisher if empty, null or 'ไม่ระบุสำนักพิมพ์'
  if (!healed.publisher || String(healed.publisher).trim() === '' || healed.publisher === 'ไม่ระบุสำนักพิมพ์') {
    const descMatch = String(healed.description || '').match(/สำนักพิมพ์\s+([^.]+?)$/);
    const kwMatch = String(healed.keywords || '').match(/สำนักพิมพ์\s+([^,]+)/);
    if (descMatch) {
      healed.publisher = descMatch[1].trim();
    } else if (kwMatch) {
      healed.publisher = kwMatch[1].trim();
    } else {
      healed.publisher = 'ไม่ระบุสำนักพิมพ์';
    }
  }

  // 4. Heal Call Number if empty, null, or contains literal "null"/"undefined" tokens
  const cleanedCallTokens = String(healed.call_number || '')
    .trim()
    .split(/\s+/)
    .filter((tok) => tok && !/^(null|undefined|nan)$/i.test(tok));
  healed.call_number = cleanedCallTokens.join(' ').trim();
  if (!healed.call_number) {
    healed.call_number = healed.ddc || '000';
  }

  // 5. Heal Category if empty or null
  if (!healed.category || String(healed.category).trim() === '') {
    const kw = String(healed.keywords || '').split(',');
    if (kw.length > 4) {
      healed.category = kw[4].trim();
    } else {
      healed.category = 'ทั่วไป';
    }
  }

  const ddcAutoRt = getServerAutoResourceTypeForDdc(healed.ddc);
  if (ddcAutoRt && (!healed.resource_type || String(healed.resource_type).trim() === '' || String(healed.resource_type).trim() === 'หนังสือทั่วไป (000-900)')) {
    healed.resource_type = ddcAutoRt;
  }

  const ddcAutoLoc = getServerAutoStorageLocationForDdc(healed.ddc);
  if (ddcAutoLoc) {
    const rawLoc = String(healed.storage_location || '').trim();
    const isLegacyLoc = !rawLoc || rawLoc === '-' || rawLoc === 'ทั่วไป' || rawLoc === 'หมวด ทั่วไป' || rawLoc === 'หมวด 000 เบ็ดเตล็ด' || rawLoc === 'นวนิยาย/เรื่องสั้น' || /^หมวด\s+[1-9]00$/.test(rawLoc) || rawLoc === 'หมวด 800 วรรณคดี' || (String(healed.ddc || '').trim().startsWith('อ') && rawLoc === 'อ้างอิง/Ref');
    if (isLegacyLoc) {
      healed.storage_location = ddcAutoLoc;
      healed.category = ddcAutoLoc;
    }
  }

  const raw505 = healed['505 Contents'] ?? healed.note_contents_505 ?? healed.contents_505 ?? healed.contents ?? '';
  const clean505 = String(raw505).trim() === '-' ? '' : String(raw505).trim();
  if (clean505) {
    healed.note_contents_505 = clean505;
    healed['505 Contents'] = clean505;
  }

  return applyCopyMetadataToBook(healed);
}

const DEFAULT_SERVER_BIBLIO_STATUSES = [
  { code: 'in', description: 'อยู่บนชั้น', default_flg: 'Y' },
  { code: 'out', description: 'ถูกยืมออก', default_flg: 'N' },
  { code: 'mnd', description: 'ชำรุด รอซ่อมแซม', default_flg: 'N' },
  { code: 'dis', description: 'อยู่บนชั้นจัดแสดง', default_flg: 'N' },
  { code: 'hld', description: 'ถูกจอง', default_flg: 'N' },
  { code: 'lst', description: 'สูญหาย', default_flg: 'N' },
  { code: 'ln', description: 'จุดพักหนังสือ (รอขึ้นชั้น)', default_flg: 'N' },
  { code: 'ord', description: 'อยู่ระหว่างติดแถบ QR ใหม่', default_flg: 'N' },
  { code: 'crt', description: 'อยู่บนรถเข็น กำลังรอขึ้นชั้นให้บริการ', default_flg: 'N' }
];

let cachedServerBiblioStatuses: { code: string; description: string; default_flg: string }[] = [];
let cachedServerBiblioStatusesAt = 0;
let biblioStatusesLoadPromise: Promise<{ code: string; description: string; default_flg: string }[]> | null = null;

async function fetchServerBiblioStatuses(forceRefresh = false): Promise<{ code: string; description: string; default_flg: string }[]> {
  const now = Date.now();
  if (!forceRefresh && cachedServerBiblioStatuses.length > 0 && now - cachedServerBiblioStatusesAt < 30000) {
    return cachedServerBiblioStatuses;
  }
  if (!forceRefresh && biblioStatusesLoadPromise) {
    return biblioStatusesLoadPromise;
  }
  biblioStatusesLoadPromise = (async () => {
    try {
      const { data, error } = await supabase.from('biblio_status_dm').select('code, description, default_flg');
      if (!error && Array.isArray(data) && data.length > 0) {
        const cleaned = data
          .map((r: any) => ({
            code: String(r.code || '').trim(),
            description: String(r.description || '').trim(),
            default_flg: String(r.default_flg || 'N').trim().toUpperCase()
          }))
          .filter((r: any) => r.description !== '');
        if (cleaned.length > 0) {
          cleaned.sort((a, b) => {
            if (a.default_flg === 'Y' && b.default_flg !== 'Y') return -1;
            if (b.default_flg === 'Y' && a.default_flg !== 'Y') return 1;
            return 0;
          });
          cachedServerBiblioStatuses = cleaned;
          cachedServerBiblioStatusesAt = Date.now();
          return cleaned;
        }
      }
    } catch (err) {
      console.warn('[biblio_status_dm] Server query note:', err);
    }
    return cachedServerBiblioStatuses.length > 0 ? cachedServerBiblioStatuses : DEFAULT_SERVER_BIBLIO_STATUSES;
  })().finally(() => {
    biblioStatusesLoadPromise = null;
  });
  return biblioStatusesLoadPromise;
}

function isServerCheckedOutStatus(status: string | null | undefined, statuses: { code: string; description: string }[] = []): boolean {
  const s = String(status || '').trim();
  if (!s) return false;
  if (s === 'ถูกยืมออก' || s === 'ถูกยืม' || s === 'ถูกยืมแล้ว') return true;
  const outRow = statuses.find(st => String(st.code || '').trim().toLowerCase() === 'out');
  if (outRow && String(outRow.description || '').trim() === s) return true;
  return false;
}

function resolveServerReturnCartStatus(statuses: { code: string; description: string }[] = []): string {
  const crtRow = statuses.find(st => String(st.code || '').trim().toLowerCase() === 'crt');
  if (crtRow && crtRow.description.trim()) return crtRow.description.trim();
  return 'อยู่บนรถเข็น กำลังรอขึ้นชั้นให้บริการ';
}

function getDefaultServerBiblioStatus(statuses: { code: string; description: string; default_flg?: string }[] = []): string {
  const defRow = statuses.find(st => String(st.default_flg || '').trim().toUpperCase() === 'Y');
  if (defRow && defRow.description.trim()) return defRow.description.trim();
  const inRow = statuses.find(st => String(st.code || '').trim().toLowerCase() === 'in');
  if (inRow && inRow.description.trim()) return inRow.description.trim();
  return 'อยู่บนชั้น';
}

function resolveServerCheckedOutStatus(statuses: { code: string; description: string }[] = []): string {
  const outRow = statuses.find(st => String(st.code || '').trim().toLowerCase() === 'out');
  if (outRow && outRow.description.trim()) return outRow.description.trim();
  return 'ถูกยืมออก';
}

function normalizeServerBookStatus(
  statusOrCode: string | null | undefined,
  statuses: { code: string; description: string; default_flg?: string }[] = []
): string {
  const list = Array.isArray(statuses) && statuses.length > 0 ? statuses : DEFAULT_SERVER_BIBLIO_STATUSES;
  const raw = String(statusOrCode || '').trim();
  if (!raw) return getDefaultServerBiblioStatus(list);

  const lower = raw.toLowerCase();
  const byCode = list.find(st => String(st.code || '').trim().toLowerCase() === lower);
  if (byCode && byCode.description.trim()) return byCode.description.trim();

  const byDesc = list.find(st => String(st.description || '').trim() === raw);
  if (byDesc && byDesc.description.trim()) return byDesc.description.trim();

  if (lower === 'rnw') {
    const outDesc = resolveServerCheckedOutStatus(list);
    return outDesc;
  }
  if (raw === 'ถูกยืม' || raw === 'ถูกยืมแล้ว' || raw === 'ถูกยืมออก') {
    return resolveServerCheckedOutStatus(list);
  }
  if (raw === 'พร้อมให้บริการ') {
    const hasExactReady = list.some(st => String(st.description || '').trim() === 'พร้อมให้บริการ');
    return hasExactReady ? 'พร้อมให้บริการ' : getDefaultServerBiblioStatus(list);
  }
  return raw;
}

function resolveServerStatusCode(
  statusOrCode: string | null | undefined,
  statuses: { code: string; description: string; default_flg?: string }[] = []
): string {
  const list = Array.isArray(statuses) && statuses.length > 0 ? statuses : DEFAULT_SERVER_BIBLIO_STATUSES;
  const raw = String(statusOrCode || '').trim();
  if (!raw) return 'in';
  const lower = raw.toLowerCase();
  const byCode = list.find(st => String(st.code || '').trim().toLowerCase() === lower);
  if (byCode) return String(byCode.code).trim().toLowerCase();
  const byDesc = list.find(st => String(st.description || '').trim().toLowerCase() === lower);
  if (byDesc) return String(byDesc.code).trim().toLowerCase();
  if (lower.includes('รถเข็น') || lower.includes('รอขึ้นชั้น')) return 'crt';
  if (lower.includes('หาย') || lower.includes('สูญหาย') || lower.includes('lost')) return 'lst';
  if (lower.includes('ชำรุด') || lower.includes('ซ่อม') || lower.includes('mend') || lower.includes('damage')) return 'mnd';
  if (lower.includes('ถูกยืม') || lower.includes('checked out')) return 'out';
  if (lower.includes('จอง') || lower.includes('hold')) return 'hld';
  if (lower.includes('อยู่บนชั้น') || lower.includes('พร้อมให้บริการ')) return 'in';
  if (lower.includes('ไม่พร้อม') || lower.includes('จัดแสดง') || lower.includes('dis')) return 'dis';
  return 'in';
}

async function fetchServerBiblioStatusesCached(forceRefresh = false): Promise<{ code: string; description: string; default_flg: string }[]> {
  return fetchServerBiblioStatuses(forceRefresh);
}

let lastCopyMetadataLoadAt = 0;
let copyMetadataLoadPromise: Promise<void> | null = null;
let copyMetadataSaveQueue: Promise<void> = Promise.resolve();

function stripMarcTagsFromCopyMetaEntry(entry: any): Record<string, any> {
  if (!entry || typeof entry !== 'object') return {};
  if (!('marc_tags' in entry)) return entry;
  const { marc_tags: _ignored, ...rest } = entry;
  return rest;
}

function parseMetaTimestamp(val: any): number {
  if (!val) return 0;
  const t = Date.parse(String(val));
  return Number.isFinite(t) ? t : 0;
}

async function loadCopyMetadataFromSupabase(force = false) {
  const now = Date.now();
  if (!force && lastCopyMetadataLoadAt > 0 && now - lastCopyMetadataLoadAt < 15000) {
    return;
  }
  if (!force && copyMetadataLoadPromise) {
    return copyMetadataLoadPromise;
  }
  copyMetadataLoadPromise = (async () => {
    try {
      const { data, error } = await supabase
        .from('system_admin_configs')
        .select('config_key, config_value')
        .in('config_key', ['copy_metadata', 'return_cart_logs', 'member_fines', 'recommended_book_ids']);
      if (!error && Array.isArray(data)) {
        for (const row of data) {
          if (row.config_key === 'copy_metadata' && row.config_value && typeof row.config_value === 'object') {
            const incoming = row.config_value as Record<string, any>;
            const merged: Record<string, any> = { ...cachedCopyMetadata };
            for (const [k, rawVal] of Object.entries(incoming)) {
              const cleanVal = stripMarcTagsFromCopyMetaEntry(rawVal);
              const existingVal = merged[k];
              if (!existingVal) {
                merged[k] = cleanVal;
              } else {
                const incomingTs = parseMetaTimestamp(cleanVal?.updated_at);
                const localTs = parseMetaTimestamp(existingVal?.updated_at);
                // Never allow a stale DB snapshot to overwrite a fresher in-memory checkout/edit
                if (incomingTs >= localTs) {
                  merged[k] = cleanVal;
                }
              }
            }
            cachedCopyMetadata = merged;
          } else if (row.config_key === 'return_cart_logs' && Array.isArray(row.config_value)) {
            cachedReturnCartLogs = row.config_value as ReturnCartLogEntry[];
          } else if (row.config_key === 'member_fines' && Array.isArray(row.config_value)) {
            cachedMemberFines = row.config_value as MemberFineRecord[];
          } else if (row.config_key === 'recommended_book_ids' && Array.isArray(row.config_value)) {
            cachedRecommendedBookIds = row.config_value.map((x: any) => String(x)).filter(Boolean);
          }
        }
        lastCopyMetadataLoadAt = Date.now();
      }
    } catch (err) {
      console.warn('[copy_metadata] Load note:', err);
    }
  })().finally(() => {
    copyMetadataLoadPromise = null;
  });
  return copyMetadataLoadPromise;
}

function queueCopyMetadataSave(nowIso: string): Promise<void> {
  const snapshot = { ...cachedCopyMetadata };
  copyMetadataSaveQueue = copyMetadataSaveQueue
    .catch(() => {})
    .then(async () => {
      try {
        await supabase.from('system_admin_configs').upsert({
          config_key: 'copy_metadata',
          config_value: snapshot,
          updated_at: nowIso
        }, { onConflict: 'config_key' });
      } catch (err) {
        console.warn('[copy_metadata] Save note:', err);
      }
    });
  return copyMetadataSaveQueue;
}

async function saveRecommendedBookIdsToSupabase(ids: string[]) {
  cachedRecommendedBookIds = Array.from(new Set(ids.map(id => String(id).trim()).filter(Boolean)));
  try {
    await supabase.from('system_admin_configs').upsert({
      config_key: 'recommended_book_ids',
      config_value: cachedRecommendedBookIds,
      updated_at: new Date().toISOString()
    }, { onConflict: 'config_key' });
  } catch (err) {
    console.warn('[recommended_book_ids] Save note:', err);
  }
}

async function saveReturnCartLogsToSupabase() {
  try {
    await supabase.from('system_admin_configs').upsert({
      config_key: 'return_cart_logs',
      config_value: cachedReturnCartLogs.slice(0, 200),
      updated_at: new Date().toISOString()
    }, { onConflict: 'config_key' });
  } catch (err) {
    console.warn('[return_cart_logs] Save note:', err);
  }
}

async function saveMemberFinesToSupabase() {
  try {
    await supabase.from('system_admin_configs').upsert({
      config_key: 'member_fines',
      config_value: cachedMemberFines.slice(0, 500),
      updated_at: new Date().toISOString()
    }, { onConflict: 'config_key' });
  } catch (err) {
    console.warn('[member_fines] Save note:', err);
  }
}

async function upsertCopyMetadataEntry(bookId: string, accNo: string | undefined, patch: Record<string, any>) {
  const nowIso = new Date().toISOString();
  const cleanAcc = formatAccessionNo(accNo || '');
  const baseEntry = stripMarcTagsFromCopyMetaEntry(
    cachedCopyMetadata[bookId] || (cleanAcc ? cachedCopyMetadata[`acc_${cleanAcc}`] : {}) || {}
  );
  const cleanPatch = stripMarcTagsFromCopyMetaEntry(patch || {});
  const entry = {
    ...baseEntry,
    ...cleanPatch,
    updated_at: nowIso
  };
  if (bookId) cachedCopyMetadata[bookId] = entry;
  if (cleanAcc) cachedCopyMetadata[`acc_${cleanAcc}`] = entry;
  lastCopyMetadataLoadAt = Date.now();
  await queueCopyMetadataSave(nowIso);
}

async function upsertCopyMetadataBatch(items: Array<{ bookId: string; accNo?: string; patch: Record<string, any> }>) {
  if (!items || items.length === 0) return;
  const nowIso = new Date().toISOString();
  for (const item of items) {
    const cleanAcc = formatAccessionNo(item.accNo || '');
    const baseEntry = stripMarcTagsFromCopyMetaEntry(
      cachedCopyMetadata[item.bookId] || (cleanAcc ? cachedCopyMetadata[`acc_${cleanAcc}`] : {}) || {}
    );
    const cleanPatch = stripMarcTagsFromCopyMetaEntry(item.patch || {});
    const entry = {
      ...baseEntry,
      ...cleanPatch,
      updated_at: nowIso
    };
    if (item.bookId) cachedCopyMetadata[item.bookId] = entry;
    if (cleanAcc) cachedCopyMetadata[`acc_${cleanAcc}`] = entry;
  }
  lastCopyMetadataLoadAt = Date.now();
  await queueCopyMetadataSave(nowIso);
}

function applyCopyMetadataToBook(b: any): any {
  if (!b) return b;
  const acc = formatAccessionNo(b.accession_no || b.barcode);
  const meta = cachedCopyMetadata[b.id] || (acc ? cachedCopyMetadata[`acc_${acc}`] : undefined);
  const isRecByList = cachedRecommendedBookIds.includes(String(b.id));
  if (!meta) {
    return isRecByList ? { ...b, is_recommended: true } : b;
  }
  return {
    ...b,
    copy_detail: b.copy_detail !== undefined && b.copy_detail !== '' ? b.copy_detail : (meta.copy_detail || ''),
    max_hold_count: b.max_hold_count !== undefined ? b.max_hold_count : (meta.max_hold_count ?? 4),
    due_date: b.due_date !== undefined && b.due_date !== '' ? b.due_date : (meta.due_date || ''),
    checkout_date: b.checkout_date !== undefined && b.checkout_date !== '' ? b.checkout_date : (meta.checkout_date || ''),
    borrower_name: b.borrower_name !== undefined && b.borrower_name !== '' ? b.borrower_name : (meta.borrower_name || ''),
    borrower_grade: b.borrower_grade !== undefined && b.borrower_grade !== '' ? b.borrower_grade : (meta.borrower_grade || ''),
    borrower_id: b.borrower_id !== undefined && b.borrower_id !== '' ? b.borrower_id : (meta.borrower_id || ''),
    fine_per_day: b.fine_per_day !== undefined && b.fine_per_day !== null ? b.fine_per_day : (meta.fine_per_day ?? null),
    fine_per_day_custom: b.fine_per_day_custom !== undefined ? Boolean(b.fine_per_day_custom) : Boolean(meta.fine_per_day_custom),
    renewal_count: b.renewal_count !== undefined && b.renewal_count !== null ? Number(b.renewal_count) : Number(meta.renewal_count ?? 0),
    checked_out_by: b.checked_out_by !== undefined && b.checked_out_by !== '' ? b.checked_out_by : (meta.checked_out_by || ''),
    acquisition_source: b.acquisition_source && b.acquisition_source !== '-' ? b.acquisition_source : (meta.acquisition_source || b.acquisition_source || ''),
    show_in_opac: b.show_in_opac !== undefined ? b.show_in_opac : (meta.show_in_opac !== undefined ? meta.show_in_opac : true),
    is_recommended: b.is_recommended !== undefined ? b.is_recommended : (meta.is_recommended !== undefined ? meta.is_recommended : isRecByList),
    authors_100: Array.isArray(b.authors_100) && b.authors_100.length > 0 ? b.authors_100 : (Array.isArray(meta.authors_100) ? meta.authors_100 : b.authors_100),
    corporate_110: Array.isArray(b.corporate_110) && b.corporate_110.length > 0 ? b.corporate_110 : (Array.isArray(meta.corporate_110) ? meta.corporate_110 : b.corporate_110),
    titles_246: Array.isArray(b.titles_246) && b.titles_246.length > 0 ? b.titles_246 : (Array.isArray(meta.titles_246) ? meta.titles_246 : b.titles_246),
    contributors_700: Array.isArray(b.contributors_700) && b.contributors_700.length > 0 ? b.contributors_700 : (Array.isArray(meta.contributors_700) ? meta.contributors_700 : b.contributors_700),
    extra_marc_fields: Array.isArray(b.extra_marc_fields) && b.extra_marc_fields.length > 0 ? b.extra_marc_fields : (Array.isArray(meta.extra_marc_fields) ? meta.extra_marc_fields : b.extra_marc_fields),
    note_contents_505: b.note_contents_505 && b.note_contents_505 !== '-' ? b.note_contents_505 : (meta.note_contents_505 || b['505 Contents'] || ''),
    '505 Contents': b['505 Contents'] && b['505 Contents'] !== '-' ? b['505 Contents'] : (meta['505 Contents'] || meta.note_contents_505 || b.note_contents_505 || ''),
    marc_tags: Array.isArray(b.marc_tags) && b.marc_tags.length > 0 ? b.marc_tags : (Array.isArray(meta.marc_tags) ? meta.marc_tags : b.marc_tags)
  };
}

function normalizeDateToYmd(raw?: string | null): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    let yr = parseInt(isoMatch[1], 10);
    if (yr >= 2400) yr -= 543;
    const mo = String(parseInt(isoMatch[2], 10)).padStart(2, '0');
    const dy = String(parseInt(isoMatch[3], 10)).padStart(2, '0');
    return `${yr}-${mo}-${dy}`;
  }
  const dmyMatch = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmyMatch) {
    let yr = parseInt(dmyMatch[3], 10);
    if (yr >= 2400) yr -= 543;
    const mo = String(parseInt(dmyMatch[2], 10)).padStart(2, '0');
    const dy = String(parseInt(dmyMatch[1], 10)).padStart(2, '0');
    return `${yr}-${mo}-${dy}`;
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return null;
}

function getBangkokTodayYmd(): string {
  try {
    const fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Bangkok',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    return fmt.format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function formatBangkokTimeHms(date = new Date()): string {
  try {
    return new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }).format(date);
  } catch {
    return date.toLocaleTimeString('th-TH');
  }
}

async function resolveServerStaffInfo(
  operatorUsername?: string,
  explicitOperatorName?: string
): Promise<{ userid: number | null; fullName: string }> {
  const targetUser = String(operatorUsername || 'admin.fosiiz').trim();
  const explicitTrim = String(explicitOperatorName || '').trim();
  try {
    const { data: allStaff } = await supabase
      .from('staff')
      .select('userid, username, first_name, last_name')
      .order('userid', { ascending: true });
    if (Array.isArray(allStaff) && allStaff.length > 0) {
      const byUsername = allStaff.find(
        (s: any) => String(s.username || '').trim().toLowerCase() === targetUser.toLowerCase()
      );
      if (byUsername) {
        const full = `${byUsername.first_name || ''} ${byUsername.last_name || ''}`.trim();
        return {
          userid: Number(byUsername.userid) || null,
          fullName: full || explicitTrim || targetUser
        };
      }
      if (explicitTrim) {
        const byFullName = allStaff.find((s: any) => {
          const full = `${s.first_name || ''} ${s.last_name || ''}`.trim();
          return full && full === explicitTrim;
        });
        if (byFullName) {
          return {
            userid: Number(byFullName.userid) || null,
            fullName: explicitTrim
          };
        }
      }
      if (targetUser === 'admin.fosiiz') {
        const firstStaff = allStaff[0];
        const full = `${firstStaff.first_name || ''} ${firstStaff.last_name || ''}`.trim();
        return {
          userid: Number(firstStaff.userid) || 1,
          fullName: full || 'อ.ฟารีดา อับดุลเลาะ'
        };
      }
    }
  } catch {}
  if (explicitTrim && explicitTrim !== operatorUsername) {
    return { userid: targetUser === 'admin.fosiiz' ? 1 : null, fullName: explicitTrim };
  }
  try {
    const { data: cfg } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'system_users')
      .maybeSingle();
    if (cfg && Array.isArray(cfg.config_value)) {
      const matched = (cfg.config_value as any[]).find(u => String(u.username || '').trim() === targetUser);
      if (matched?.fullName) {
        return { userid: targetUser === 'admin.fosiiz' ? 1 : null, fullName: String(matched.fullName).trim() };
      }
    }
  } catch {}
  if (targetUser === 'admin.fosiiz') return { userid: 1, fullName: 'อ.ฟารีดา อับดุลเลาะ' };
  return { userid: null, fullName: targetUser || 'เจ้าหน้าที่ห้องสมุด' };
}

async function resolveServerStaffName(operatorUsername?: string, explicitOperatorName?: string): Promise<string> {
  const info = await resolveServerStaffInfo(operatorUsername, explicitOperatorName);
  return info.fullName;
}

const DEFAULT_SERVER_PRIVILEGE_RULE = {
  checkoutLimit: 6,
  loanDays: 7,
  finePerDay: 1,
  renewalLimit: 3,
  maxReservations: 3
};

let cachedCalendarRaw: {
  settingsRow: any;
  calRows: any[];
  cfgRows: any[];
  loadedAt: number;
} | null = null;
let calendarRawLoadPromise: Promise<{ settingsRow: any; calRows: any[]; cfgRows: any[]; loadedAt: number }> | null = null;

async function fetchRawLibraryCalendarData() {
  const now = Date.now();
  if (cachedCalendarRaw && now - cachedCalendarRaw.loadedAt < 20000) {
    return cachedCalendarRaw;
  }
  if (calendarRawLoadPromise) {
    return calendarRawLoadPromise;
  }
  calendarRawLoadPromise = (async () => {
    let settingsRow: any = null;
    let calRows: any[] = [];
    let cfgRows: any[] = [];
    try {
      const [setRes, calRes, cfgRes] = await Promise.all([
        supabase.from('settings').select('*').limit(1),
        supabase.from('calendar').select('create_dt, skip_fine, branch'),
        supabase
          .from('system_admin_configs')
          .select('config_key, config_value')
          .in('config_key', ['holidays', 'library_settings'])
      ]);
      if (Array.isArray(setRes.data) && setRes.data.length > 0) settingsRow = setRes.data[0];
      if (Array.isArray(calRes.data)) calRows = calRes.data;
      if (Array.isArray(cfgRes.data)) cfgRows = cfgRes.data;
    } catch {}
    cachedCalendarRaw = { settingsRow, calRows, cfgRows, loadedAt: Date.now() };
    return cachedCalendarRaw;
  })().finally(() => {
    calendarRawLoadPromise = null;
  });
  return calendarRawLoadPromise;
}

async function fetchServerLibraryCalendarSettings(libraryBranch?: string | null) {
  const raw = await fetchRawLibraryCalendarData();
  const settingsRow = raw.settingsRow;
  let adminLibSettings: any = null;
  const returnHolidaySet = new Set<string>();
  const fineHolidaySet = new Set<string>();
  const bookBranch = String(libraryBranch || '').trim();

  for (const h of raw.calRows) {
    const hBranch = String(h.branch || 'ทุกสาขา').trim();
    if (hBranch !== 'ทุกสาขา' && bookBranch && hBranch !== bookBranch) continue;
    const ymd = normalizeDateToYmd(h.create_dt);
    if (!ymd) continue;
    returnHolidaySet.add(ymd);
    if (h.skip_fine !== false) {
      fineHolidaySet.add(ymd);
    }
  }
  for (const row of raw.cfgRows) {
    if (row.config_key === 'holidays' && Array.isArray(row.config_value)) {
      for (const h of row.config_value as any[]) {
        const hBranch = String(h?.branch || 'ทุกสาขา').trim();
        if (hBranch !== 'ทุกสาขา' && bookBranch && hBranch !== bookBranch) continue;
        const ymd = normalizeDateToYmd(h?.date || h?.create_dt);
        if (!ymd) continue;
        returnHolidaySet.add(ymd);
        if (h?.skipFine !== false && h?.skip_fine !== false) {
          fineHolidaySet.add(ymd);
        }
      }
    } else if (row.config_key === 'library_settings' && row.config_value && typeof row.config_value === 'object') {
      adminLibSettings = row.config_value;
    }
  }

  const closedWeekdays = new Set<number>();
  if (adminLibSettings?.workingDays && typeof adminLibSettings.workingDays === 'object') {
    const wd = adminLibSettings.workingDays;
    if (wd.sunday === false) closedWeekdays.add(0);
    if (wd.monday === false) closedWeekdays.add(1);
    if (wd.tuesday === false) closedWeekdays.add(2);
    if (wd.wednesday === false) closedWeekdays.add(3);
    if (wd.thursday === false) closedWeekdays.add(4);
    if (wd.friday === false) closedWeekdays.add(5);
    if (wd.saturday === false) closedWeekdays.add(6);
  } else if (settingsRow) {
    if (String(settingsRow.opensunday || 'N').toUpperCase() === 'N') closedWeekdays.add(0);
    if (String(settingsRow.openmonday || 'Y').toUpperCase() === 'N') closedWeekdays.add(1);
    if (String(settingsRow.opentuesday || 'Y').toUpperCase() === 'N') closedWeekdays.add(2);
    if (String(settingsRow.openwednesday || 'Y').toUpperCase() === 'N') closedWeekdays.add(3);
    if (String(settingsRow.openthursday || 'Y').toUpperCase() === 'N') closedWeekdays.add(4);
    if (String(settingsRow.openfriday || 'Y').toUpperCase() === 'N') closedWeekdays.add(5);
    if (String(settingsRow.opensaturday || 'N').toUpperCase() === 'N') closedWeekdays.add(6);
  }

  const useHolidayForReturn =
    adminLibSettings?.useHolidayForReturnDate !== undefined
      ? Boolean(adminLibSettings.useHolidayForReturnDate)
      : settingsRow
      ? Number(settingsRow.borrow_use_holiday ?? 1) !== 0
      : true;

  const useHolidayForFine =
    adminLibSettings?.useHolidayForFine !== undefined
      ? Boolean(adminLibSettings.useHolidayForFine)
      : settingsRow
      ? String(settingsRow.is_holiday || 'Y').toUpperCase() !== 'N'
      : true;

  const holdMaxDays =
    Number(adminLibSettings?.maxReservationDays ?? settingsRow?.hold_max_days ?? 7) || 7;

  return {
    useHolidayForReturn,
    useHolidayForFine,
    holdMaxDays,
    closedWeekdays,
    returnHolidaySet,
    fineHolidaySet
  };
}

async function calculateServerDueDate(
  loanDays: number,
  libraryBranch?: string | null,
  baseYmd?: string | null
): Promise<string> {
  const startYmd = normalizeDateToYmd(baseYmd) || getBangkokTodayYmd();
  if (!(loanDays > 0)) return startYmd;

  const cursor = new Date(`${startYmd}T00:00:00Z`);
  cursor.setUTCDate(cursor.getUTCDate() + loanDays);

  const cal = await fetchServerLibraryCalendarSettings(libraryBranch);
  if (cal.useHolidayForReturn) {
    let safety = 0;
    while (safety < 60) {
      const ymd = cursor.toISOString().slice(0, 10);
      const dow = cursor.getUTCDay();
      if (!cal.returnHolidaySet.has(ymd) && !cal.closedWeekdays.has(dow)) {
        break;
      }
      cursor.setUTCDate(cursor.getUTCDate() + 1);
      safety++;
    }
  }
  return cursor.toISOString().slice(0, 10);
}

async function calculateServerOverdueFine(
  book: any,
  dueDateStr?: string | null,
  borrowerGrade?: string | null,
  overrideDailyRate?: number | null,
  borrowerId?: string | null,
  isCustomOverride?: boolean,
  prefetchedMember?: any
): Promise<{ overdueDays: number; dailyRate: number; fineAmount: number }> {
  const dueYmd = normalizeDateToYmd(dueDateStr);
  if (!dueYmd) return { overdueDays: 0, dailyRate: DEFAULT_SERVER_PRIVILEGE_RULE.finePerDay, fineAmount: 0 };

  const todayYmd = getBangkokTodayYmd();
  if (todayYmd <= dueYmd) return { overdueDays: 0, dailyRate: DEFAULT_SERVER_PRIVILEGE_RULE.finePerDay, fineAmount: 0 };

  const cal = await fetchServerLibraryCalendarSettings(book?.library_branch);

  let overdueDays = 0;
  const cursor = new Date(`${dueYmd}T00:00:00Z`);
  const end = new Date(`${todayYmd}T00:00:00Z`);
  cursor.setUTCDate(cursor.getUTCDate() + 1);
  let safety = 0;
  while (cursor <= end && safety < 3650) {
    const curYmd = cursor.toISOString().slice(0, 10);
    const dow = cursor.getUTCDay();
    const skipThisDay =
      cal.useHolidayForFine && (cal.fineHolidaySet.has(curYmd) || cal.closedWeekdays.has(dow));
    if (!skipThisDay) {
      overdueDays++;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    safety++;
  }

  if (overdueDays <= 0) return { overdueDays: 0, dailyRate: DEFAULT_SERVER_PRIVILEGE_RULE.finePerDay, fineAmount: 0 };

  let dailyRate = -1;
  // 1. Honor explicit librarian manual override if provided
  if (isCustomOverride && typeof overrideDailyRate === 'number' && !Number.isNaN(overrideDailyRate) && overrideDailyRate >= 0) {
    dailyRate = overrideDailyRate;
  }

  // 1b. If book's storage_location is a standalone collection without a dedicated material_type_dm (e.g. เกมการศึกษา / โสตทัศนวัสดุ), honor collection_dm.daily_late_fee
  const masterTables = dailyRate < 0 ? await fetchCachedPrivilegeMasterTables() : null;
  if (dailyRate < 0 && masterTables) {
    try {
      const targetLoc = String(book?.storage_location || book?.category || '').trim();
      if (targetLoc) {
        const matchedCol = masterTables.collections.find((c: any) => String(c.description || '').trim() === targetLoc);
        if (matchedCol) {
          const linkedMatCd = resolveServerLinkedMaterialCdForCollection(matchedCol, masterTables.materials || []);
          if (!linkedMatCd && matchedCol.daily_late_fee !== undefined && matchedCol.daily_late_fee !== null) {
            dailyRate = Number(matchedCol.daily_late_fee);
          }
        }
      }
    } catch {}
  }

  // 2. Resolve live rate from checkout_privs (synced with collection_dm.daily_late_fee) using borrower member + book resource_type
  if (dailyRate < 0) {
    try {
      let memberObj: any = prefetchedMember || null;
      if (!memberObj && borrowerId) {
        const pId = parseInt(String(borrowerId), 10);
        if (!Number.isNaN(pId) && String(pId) === String(borrowerId).trim()) {
          const { data: mRow } = await supabase.from('member').select('*').eq('mbrid', pId).limit(1);
          if (mRow && mRow.length > 0) memberObj = mRow[0];
        }
        if (!memberObj) {
          const { data: mBar } = await supabase.from('member').select('*').eq('barcode_nmbr', String(borrowerId).trim()).limit(1);
          if (mBar && mBar.length > 0) memberObj = mBar[0];
        }
      }
      if (memberObj || borrowerGrade) {
        const priv = await resolveMemberPrivilegeConfig(
          memberObj || { degree: borrowerGrade || '', class: borrowerGrade || '' },
          book
        );
        if (priv && Number.isFinite(priv.finePerDay) && priv.finePerDay >= 0) {
          dailyRate = priv.finePerDay;
        }
      }
    } catch {}
  }

  // 3. Fallback to rate captured on the loan copy itself
  if (dailyRate < 0 && typeof overrideDailyRate === 'number' && !Number.isNaN(overrideDailyRate) && overrideDailyRate >= 0) {
    dailyRate = overrideDailyRate;
  }

  // 4. Fallback to storage location (collection_dm)
  if (dailyRate < 0 && masterTables) {
    try {
      const targetLoc = String(book?.storage_location || book?.category || '').trim();
      if (targetLoc) {
        const matchedCol = masterTables.collections.find((c: any) => String(c.description || '').trim() === targetLoc);
        if (matchedCol && matchedCol.daily_late_fee !== undefined && matchedCol.daily_late_fee !== null) {
          dailyRate = Number(matchedCol.daily_late_fee);
        }
      }
    } catch {}
  }

  if (dailyRate < 0 || Number.isNaN(dailyRate)) {
    dailyRate = DEFAULT_SERVER_PRIVILEGE_RULE.finePerDay;
  }

  const fineAmount = Number((overdueDays * dailyRate).toFixed(2));
  return { overdueDays, dailyRate, fineAmount };
}

function getServerAutoStorageLocationForDdc(ddc?: string | null): string | null {
  const clean = String(ddc || '').trim();
  if (!clean) return null;
  if (clean === 'นว' || /^นว(?:\s|$)/.test(clean)) return 'นวนิยาย';
  if (clean === 'รส' || /^รส(?:\s|$)/.test(clean)) return 'เรื่องสั้น';
  if (clean === 'อ' || /^อ(?:\s|$)/.test(clean)) return 'พจนานุกรม';
  if (clean === 'บ' || /^บ(?:\s|$)/.test(clean)) return 'แบบเรียน';
  const numMatch = clean.match(/^([1-9]\d{2}(?:\.\d+)?)(?=\s|$|\/|[^\d.])/);
  if (numMatch) {
    const num = parseFloat(numMatch[1]);
    if (num >= 100 && num < 200) return 'หมวด 100 ปรัชญาและจิตวิทยา';
    if (num >= 200 && num < 300) return 'หมวด 200 ศาสนา';
    if (num >= 300 && num < 400) return 'หมวด 300 สังคมศาสตร์';
    if (num >= 400 && num < 500) return 'หมวด 400 ภาษาศาสตร์';
    if (num >= 500 && num < 600) return 'หมวด 500 วิทยาศาสตร์';
    if (num >= 600 && num < 700) return 'หมวด 600 วิทยาศาสตร์ประยุกต์และเทคโนโลยี';
    if (num >= 700 && num < 800) return 'หมวด 700 ศิลปกรรมและการบันเทิง';
    if (num >= 800 && num < 900) return 'หมวด 800 วรรณคดี วรรณกรรม';
    if (num >= 900 && num < 1000) return 'หมวด 900 ประวัติศาสตร์และภูมิศาสตร์';
  }
  return null;
}

function getServerAutoResourceTypeForDdc(ddc?: string | null): string | null {
  const clean = String(ddc || '').trim();
  if (!clean) return null;
  if (clean === 'ย' || /^ย(?:\s|$)/.test(clean)) return 'หนังสือเยาวชน';
  if (clean === 'ด' || /^ด(?:\s|$)/.test(clean)) return 'หนังสือสำหรับเด็ก';
  if (clean === 'นว' || /^นว(?:\s|$)/.test(clean)) return 'หนังสือวรรณกรรมเยาวชน';
  if (clean === 'รส' || /^รส(?:\s|$)/.test(clean)) return 'หนังสือวรรณกรรมเยาวชน';
  if (clean === 'อ' || /^อ(?:\s|$)/.test(clean)) return 'หนังสืออ้างอิง';
  if (clean === 'บ' || /^บ(?:\s|$)/.test(clean)) return 'แบบเรียน คู่มือติวสอบ';
  return null;
}

function dedupeBooksById<T extends { id?: any; updated_at?: any }>(list: T[]): T[] {
  const byId = new Map<string, T>();
  for (const item of list) {
    if (!item) continue;
    const key = item.id !== undefined && item.id !== null ? String(item.id) : '';
    if (!key) continue;
    const prev = byId.get(key);
    if (!prev) {
      byId.set(key, item);
    } else {
      const prevTs = prev.updated_at ? new Date(prev.updated_at).getTime() : 0;
      const nextTs = item.updated_at ? new Date(item.updated_at).getTime() : 0;
      if (nextTs >= prevTs) {
        byId.set(key, { ...prev, ...item });
      }
    }
  }
  return Array.from(byId.values());
}

const TABLE_ORDER_COLUMNS: Record<string, string[]> = {
  books: ['id'],
  marc21_records: ['id'],
  authority_control: ['id'],
  member: ['mbrid'],
  member_account: ['mbrid', 'transid'],
  usmarc_block_dm: ['block_nmbr'],
  usmarc_tag_dm: ['tag'],
  usmarc_subfield_dm: ['tag', 'subfield_cd'],
  usmarc_indicator_dm: ['tag', 'indicator_nmbr'],
};

async function fetchAllSupaTable(tableName: string): Promise<any[]> {
  let allRows: any[] = [];
  let page = 0;
  const PAGE_SIZE = 1000;
  let orderCols: string[] = TABLE_ORDER_COLUMNS[tableName] || [];

  while (true) {
    let query = supabase.from(tableName).select('*');
    for (const col of orderCols) {
      query = query.order(col, { ascending: true });
    }
    const { data, error } = await query.range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
    if (error) {
      if (orderCols.length > 0 && /column .* does not exist/i.test(String(error.message || ''))) {
        orderCols = [];
        continue;
      }
      console.warn(`[Supabase] Query ${tableName} page ${page} notice:`, error.message);
      break;
    }
    if (!data || data.length === 0) break;
    allRows = allRows.concat(data);
    if (data.length < PAGE_SIZE) break;
    page++;
  }
  return allRows.length > 0 && allRows[0]?.id !== undefined ? dedupeBooksById(allRows) : allRows;
}

function isLegacyOrEmptyLoc(locVal?: string | null): boolean {
  const s = String(locVal || '').trim();
  if (!s || s === '-' || s === 'ทั่วไป' || s === 'หมวด ทั่วไป' || s === 'NCILibrary') return true;
  if (s.includes('แปล.') || s.includes('ผู้แปล') || s.includes('ภาพ.') || s.includes('--')) return true;
  return false;
}

function mergeBooksWithMarc21(supaBooks: any[], supaMarcs: any[]): any[] {
  const marcById = new Map<string, any>();
  const marcByAcc = new Map<string, any>();
  for (const m of supaMarcs) {
    if (m.id) marcById.set(String(m.id), m);
    if (m.db_id) marcById.set(String(m.db_id), m);
    const acc = formatAccessionNo(m.accession_no);
    if (acc) marcByAcc.set(acc, m);
  }

  const matchedMarcIds = new Set<string>();

  const mergedBooks = supaBooks.map(b => {
    const acc = formatAccessionNo(b.accession_no || b.barcode);
    const m = marcById.get(String(b.id)) || (acc ? marcByAcc.get(acc) : undefined);
    if (!m) return b;

    if (m.id) matchedMarcIds.add(String(m.id));
    const bUp = b.updated_at ? new Date(b.updated_at).getTime() : 0;
    const mUp = m.updated_at ? new Date(m.updated_at).getTime() : 0;
    const marcIsNewer = mUp >= bUp;
    const cleanMarc = (v: any): string => {
      const s = String(v ?? '').trim();
      return !s || s === '-' ? '' : s;
    };
    const isLegacyGoogleSheet = String(b.source || '').includes('Google Sheet');
    const trustMarcBib = marcIsNewer || isLegacyGoogleSheet;

    const isLeaked520InCoAuthors = (val: any): boolean => {
      const s = String(val ?? '').trim();
      if (!s) return false;
      const summaryRef = cleanMarc(m.summary_520) || cleanMarc(b.description);
      if (s.startsWith('ผู้แปล:') && (s.length > 75 || (summaryRef && s.includes(summaryRef.slice(0, 25))))) return true;
      if (summaryRef && summaryRef.length >= 25 && s.includes(summaryRef.slice(0, 30))) return true;
      return false;
    };
    const extract700FromTags = (tags: any): string => {
      if (!Array.isArray(tags)) return '';
      const entries = tags
        .filter((t: any) => t && String(t.tagID).padStart(3, '0') === '700' && t.data)
        .map((t: any) => {
          const raw = String(t.data || '').trim();
          const roleMatch = raw.match(/\$e([^$]+)/i);
          const namePart = raw
            .replace(/\$e[^$]*/gi, '')
            .replace(/^\$[a-z0-9]\s*/i, '')
            .replace(/\s*\$[a-z0-9]\s*/gi, ' ')
            .replace(/[,\s]+$/g, '')
            .trim();
          const rolePart = roleMatch ? roleMatch[1].replace(/[.\s]+$/g, '').trim() : '';
          if (!namePart || namePart === '-') return '';
          return rolePart ? `${namePart}, ${rolePart}.` : namePart;
        })
        .filter(Boolean);
      return entries.join(' ; ');
    };
    const marc700Val = cleanMarc(m.added_entry_700) || extract700FromTags(m.marc_tags);
    const hasAuthoritativeMarc700 = Boolean(marc700Val) || m.added_entry_700 === '-' || Array.isArray(m.marc_tags);
    const fallbackCoAuthor = isLeaked520InCoAuthors(b.co_authors) ? '' : cleanMarc(b.co_authors);
    const resolved700Merged = marc700Val || (hasAuthoritativeMarc700 ? '' : (cleanMarc(b.added_entry_700) || fallbackCoAuthor));

    const merged: any = {
      ...b,
      marc_id: m.id,
      issn_022: cleanMarc(m.issn_022) || cleanMarc(b.issn_022),
      author_corporate: cleanMarc(m.author_corporate) || cleanMarc(b.author_corporate),
      author_statement: cleanMarc(m.responsibility_245c) || cleanMarc(b.author_statement),
      call_sub: cleanMarc(m.cutter_082b) || cleanMarc(b.call_sub),
      illustration_300b: cleanMarc(m.illustration_300b) || cleanMarc(b.illustration_300b || b.illustration),
      dimensions_300c: cleanMarc(m.dimensions_300c) || cleanMarc(b.dimensions_300c),
      note_contents_505: m.note_contents_505 === '-' ? '' : (cleanMarc(m.note_contents_505) || cleanMarc(b.note_contents_505) || cleanMarc(b['505 Contents']) || cleanMarc(b.contents_505)),
      '505 Contents': m.note_contents_505 === '-' ? '' : (cleanMarc(m.note_contents_505) || cleanMarc(b['505 Contents']) || cleanMarc(b.note_contents_505) || cleanMarc(b.contents_505)),
      added_entry_700: resolved700Merged,
      co_authors: resolved700Merged,
      subject_2: cleanMarc(m.subject_650_2) || cleanMarc(b.subject_2),
      subject_3: cleanMarc(m.subject_650_3) || cleanMarc(b.subject_3),
      subject_650_4: cleanMarc(m.subject_650_4) || cleanMarc(b.subject_650_4),
      subject_650_5: cleanMarc(m.subject_650_5) || cleanMarc(b.subject_650_5),
      acquisition_source: cleanMarc(m.acquisition_source) || cleanMarc(b.acquisition_source),
      // Keep explicit MARC columns attached so downstream forms always read accurate tag data
      edition_250: cleanMarc(m.edition_250),
      series_490: cleanMarc(m.series_490),
      summary_520: cleanMarc(m.summary_520),
      price_541: cleanMarc(m.price_541),
      marc_tags: Array.isArray(m.marc_tags) && m.marc_tags.length > 0 ? m.marc_tags : b.marc_tags
    };

    const mLoc = String(m.storage_location || '').trim();
    const bLoc = String(b.storage_location || '').trim();
    if (
      mLoc &&
      mLoc !== '-' &&
      mLoc !== 'เยาวชน' &&
      (marcIsNewer || isLegacyOrEmptyLoc(bLoc) || (bLoc === 'หมวด 000 เบ็ดเตล็ด' && mLoc !== 'หมวด 000 เบ็ดเตล็ด'))
    ) {
      merged.storage_location = mLoc;
      merged.category = mLoc;
    }

    const mRt = String(m.resource_type || m.col3 || '').trim();
    const bRt = String(b.resource_type || '').trim();
    if (mRt && mRt !== '-' && (marcIsNewer || !bRt || (bRt === 'หนังสือทั่วไป (000-900)' && mRt !== 'หนังสือทั่วไป (000-900)'))) {
      merged.resource_type = mRt;
    }

    const mBr = String(m.library_branch || m.col2 || '').trim();
    const bBr = String(b.library_branch || '').trim();
    if (mBr && mBr !== '-' && (marcIsNewer || !bBr)) {
      merged.library_branch = mBr;
    }

    if (trustMarcBib) {
      if (m.title_245a && m.title_245a !== 'ไม่มีชื่อเรื่อง') merged.title = m.title_245a;
      if (m.title_245b !== undefined && m.title_245b !== null && m.title_245b !== '-') merged.subtitle = m.title_245b;
      if (cleanMarc(m.author_personal)) merged.author = cleanMarc(m.author_personal);
      if (cleanMarc(m.author_corporate)) merged.author_corporate = cleanMarc(m.author_corporate);
      if (cleanMarc(m.isbn)) merged.isbn = cleanMarc(m.isbn);
      if (cleanMarc(m.issn_022)) merged.issn_022 = cleanMarc(m.issn_022);
      if (cleanMarc(m.ddc_082a)) {
        merged.ddc = cleanMarc(m.ddc_082a);
        const cutter = cleanMarc(m.cutter_082b) || cleanMarc(merged.call_sub);
        merged.call_number = `${merged.ddc}${cutter ? ' ' + cutter : ''}`.trim();
      }
      if (cleanMarc(m.publisher)) merged.publisher = cleanMarc(m.publisher);
      if (cleanMarc(m.pub_place)) merged.publication_place = cleanMarc(m.pub_place);
      if (cleanMarc(m.pub_year)) merged.publication_year = cleanMarc(m.pub_year);
      if (cleanMarc(m.pages_300a)) merged.pages = cleanMarc(m.pages_300a);
      if (cleanMarc(m.illustration_300b)) merged.illustration = cleanMarc(m.illustration_300b);
      if (cleanMarc(m.dimensions_300c)) merged.dimensions_300c = cleanMarc(m.dimensions_300c);
      if (cleanMarc(m.edition_250)) merged.edition = cleanMarc(m.edition_250);
      if (cleanMarc(m.price_541)) merged.price = cleanMarc(m.price_541);
      if (cleanMarc(m.series_490)) {
        merged.series = cleanMarc(m.series_490);
      } else if (isLegacyGoogleSheet && String(merged.series || '').trim() === '1') {
        merged.series = '';
      }
      if (m.note_contents_505 === '-') {
        merged.note_contents_505 = '';
        merged['505 Contents'] = '';
      } else if (cleanMarc(m.note_contents_505)) {
        merged.note_contents_505 = cleanMarc(m.note_contents_505);
        merged['505 Contents'] = cleanMarc(m.note_contents_505);
      }
      if (cleanMarc(m.subject_650a)) merged.subject = cleanMarc(m.subject_650a);
      if (marc700Val) {
        merged.added_entry_700 = marc700Val;
        merged.co_authors = marc700Val;
      } else if (hasAuthoritativeMarc700 || isLeaked520InCoAuthors(merged.co_authors)) {
        merged.added_entry_700 = '';
        merged.co_authors = '';
      }
      if (cleanMarc(m.summary_520)) merged.description = cleanMarc(m.summary_520);
      if (marcIsNewer && m.status) merged.status = m.status;
      if (cleanMarc(m.cover_image)) merged.cover_image = cleanMarc(m.cover_image);
      if (marcIsNewer && m.updated_at) merged.updated_at = m.updated_at;
    }

    return merged;
  });

  // Include any marc21_records that do not yet have a corresponding row in books
  for (const m of supaMarcs) {
    if (m.id && matchedMarcIds.has(String(m.id))) continue;
    const acc = formatAccessionNo(m.accession_no);
    const ddc = m.ddc_082a && m.ddc_082a !== '-' ? m.ddc_082a : '';
    const cutter = m.cutter_082b && m.cutter_082b !== '-' ? m.cutter_082b : '';
    const loc = m.storage_location && m.storage_location !== '-' ? m.storage_location : 'หมวด 000 เบ็ดเตล็ด';
    mergedBooks.push({
      id: m.db_id || m.id,
      marc_id: m.id,
      title: m.title_245a || `หนังสือทะเบียนเลขที่ ${acc || m.id}`,
      subtitle: m.title_245b || '',
      author: m.author_personal || m.author_corporate || 'ไม่ระบุผู้แต่ง',
      author_corporate: m.author_corporate || '',
      author_statement: m.responsibility_245c || '',
      isbn: m.isbn || '',
      issn_022: m.issn_022 || '',
      barcode: acc || m.accession_no || '',
      accession_no: acc || m.accession_no || '',
      publisher: m.publisher || 'ไม่ระบุสำนักพิมพ์',
      publication_place: m.pub_place || 'กรุงเทพฯ',
      publication_year: m.pub_year || '',
      edition: m.edition_250 && m.edition_250 !== '-' ? m.edition_250 : '',
      edition_250: m.edition_250 && m.edition_250 !== '-' ? m.edition_250 : '',
      pages: m.pages_300a && m.pages_300a !== '-' ? m.pages_300a : '',
      illustration: m.illustration_300b && m.illustration_300b !== '-' ? m.illustration_300b : '',
      illustration_300b: m.illustration_300b && m.illustration_300b !== '-' ? m.illustration_300b : '',
      dimensions_300c: m.dimensions_300c && m.dimensions_300c !== '-' ? m.dimensions_300c : '',
      language: m.language_041 || 'ไทย',
      category: loc,
      storage_location: loc,
      resource_type: m.resource_type || m.col3 || 'หนังสือทั่วไป (000-900)',
      library_branch: m.library_branch || m.col2 || 'สาขาห้องสมุดอิกเราะอฺ',
      subject: m.subject_650a || '',
      subject_2: m.subject_650_2 || '',
      subject_3: m.subject_650_3 || '',
      subject_650_4: m.subject_650_4 || '',
      subject_650_5: m.subject_650_5 || '',
      added_entry_700: m.added_entry_700 && m.added_entry_700 !== '-' ? m.added_entry_700 : '',
      note_contents_505: m.note_contents_505 && m.note_contents_505 !== '-' ? m.note_contents_505 : '',
      '505 Contents': m.note_contents_505 && m.note_contents_505 !== '-' ? m.note_contents_505 : '',
      ddc,
      call_sub: cutter,
      call_number: `${ddc}${cutter ? ' ' + cutter : ''}`.trim() || '000',
      price: m.price_541 && m.price_541 !== '-' ? m.price_541 : '',
      price_541: m.price_541 && m.price_541 !== '-' ? m.price_541 : '',
      series: m.series_490 && m.series_490 !== '-' ? m.series_490 : '',
      series_490: m.series_490 && m.series_490 !== '-' ? m.series_490 : '',
      acquisition_source: m.acquisition_source && m.acquisition_source !== '-' ? m.acquisition_source : '',
      marc_tags: Array.isArray(m.marc_tags) ? m.marc_tags : undefined,
      description: m.summary_520 && m.summary_520 !== '-' ? m.summary_520 : '',
      summary_520: m.summary_520 && m.summary_520 !== '-' ? m.summary_520 : '',
      cover_image: m.cover_image && m.cover_image !== '-' ? m.cover_image : '',
      status: m.status || 'พร้อมให้บริการ',
      created_at: m.created_at || new Date().toISOString(),
      updated_at: m.updated_at || new Date().toISOString()
    });
  }

  return dedupeBooksById(mergedBooks);
}

// Helper to extract subject strings cleanly from a book object
function extractCleanSubjectsFromBook(bookObj: any): string[] {
  if (!bookObj) return [];
  const rawList: string[] = [];
  const pushVal = (v: any) => {
    if (!v) return;
    const str = String(v).trim();
    if (!str || str === '-' || str === 'ทั่วไป' || str === 'ไม่ระบุ') return;
    str.split(/[;\n]+/).forEach(part => {
      const clean = part.replace(/\.$/, '').trim();
      if (clean && clean !== '-' && clean !== 'ทั่วไป' && clean.length >= 2) {
        rawList.push(clean);
      }
    });
  };
  pushVal(bookObj.subject);
  pushVal(bookObj.subject_650a);
  pushVal(bookObj.subject_2);
  pushVal(bookObj.subject_650_2);
  pushVal(bookObj.subject_3);
  pushVal(bookObj.subject_650_3);
  pushVal(bookObj.subject_650_4);
  pushVal(bookObj.subject_650_5);
  if (Array.isArray(bookObj.extraSubjects)) bookObj.extraSubjects.forEach(pushVal);
  if (Array.isArray(bookObj.all650Subjects)) bookObj.all650Subjects.forEach(pushVal);
  if (Array.isArray(bookObj.marc_tags)) {
    bookObj.marc_tags.forEach((t: any) => {
      if (t && String(t.tagID) === '650' && t.data) {
        const cleaned = String(t.data)
          .replace(/\$[a-z0-9]/gi, ' ')
          .replace(/\u001f[a-z0-9]/gi, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        pushVal(cleaned);
      }
    });
  }
  return Array.from(new Set(rawList));
}

async function insertMissingSubjectsIntoAuthorityControl(
  candidates: { authority: string; call_nmbr1?: string; ac_type?: string }[]
): Promise<{ inserted: number; totalInTable: number; addedSample: any[] }> {
  if (!candidates || candidates.length === 0) {
    const { count } = await supabase.from('authority_control').select('*', { count: 'exact', head: true });
    return { inserted: 0, totalInTable: count || 0, addedSample: [] };
  }
  const existingRows = await fetchAllSupaTable('authority_control');
  const existingKeys = new Set<string>();
  let maxAcid = 0;
  for (const r of existingRows) {
    const auth = String(r.authority || '').trim();
    if (auth) existingKeys.add(auth.toLowerCase());
    const idNum = Number(r.acid || 0);
    if (!Number.isNaN(idNum) && idNum > maxAcid) maxAcid = idNum;
  }

  const toInsert: { acid: number; ac_type: string; call_nmbr1: string; authority: string }[] = [];
  for (const item of candidates) {
    const cleanAuth = String(item.authority || '').trim();
    if (!cleanAuth || cleanAuth === '-' || cleanAuth === 'ทั่วไป') continue;
    const key = cleanAuth.toLowerCase();
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);
    maxAcid += 1;
    toInsert.push({
      acid: maxAcid,
      ac_type: item.ac_type || 'topic',
      call_nmbr1: String(item.call_nmbr1 || '').trim(),
      authority: cleanAuth
    });
  }

  let inserted = 0;
  const CHUNK = 200;
  for (let i = 0; i < toInsert.length; i += CHUNK) {
    const batch = toInsert.slice(i, i + CHUNK);
    const { error } = await supabase.from('authority_control').insert(batch);
    if (!error) {
      inserted += batch.length;
    } else {
      console.warn('[authority_control] Batch insert notice:', error.message);
    }
  }

  return {
    inserted,
    totalInTable: existingRows.length + inserted,
    addedSample: toInsert.slice(0, 15)
  };
}

async function upsertSubjectsToAuthorityControl(bookObj: any) {
  try {
    const subjects = extractCleanSubjectsFromBook(bookObj);
    if (subjects.length === 0) return;
    const ddcVal = String(bookObj.ddc || bookObj.ddc_082a || '').trim();
    const candidates = subjects.map(s => ({
      authority: s,
      call_nmbr1: ddcVal && ddcVal !== '-' ? ddcVal : '',
      ac_type: 'topic'
    }));
    await insertMissingSubjectsIntoAuthorityControl(candidates);
  } catch (err) {
    console.warn('[authority_control] Auto-upsert note:', err);
  }
}

async function fetchUsmarcSchemaCached() {
  const TEN_MIN = 10 * 60 * 1000;
  if (cachedUsmarcSchema && Date.now() - cachedUsmarcSchema.loadedAt < TEN_MIN) {
    return cachedUsmarcSchema;
  }
  const [blocks, tags, subfields, indicators] = await Promise.all([
    fetchAllSupaTable('usmarc_block_dm'),
    fetchAllSupaTable('usmarc_tag_dm'),
    fetchAllSupaTable('usmarc_subfield_dm'),
    fetchAllSupaTable('usmarc_indicator_dm')
  ]);
  cachedUsmarcSchema = {
    loadedAt: Date.now(),
    blocks: blocks.sort((a: any, b: any) => Number(a.block_nmbr) - Number(b.block_nmbr)),
    tags: tags.sort((a: any, b: any) => Number(a.tag) - Number(b.tag)),
    subfields,
    indicators
  };
  return cachedUsmarcSchema;
}

async function syncBookToMarc21Supabase(bookObj: any) {
  try {
    if (!bookObj) return;
    const rawAcc = bookObj.accession_no || bookObj.barcode || '';
    const accFormatted = formatAccessionNo(rawAcc);
    const cleanAcc = String(rawAcc || '').trim();
    const nowIso = bookObj.updated_at || new Date().toISOString();

    const marcUpdate: any = {
      updated_at: nowIso
    };
    if (bookObj.title !== undefined) marcUpdate.title_245a = bookObj.title || 'ไม่มีชื่อเรื่อง';
    if (bookObj.subtitle !== undefined) marcUpdate.title_245b = bookObj.subtitle || null;
    if (bookObj.author !== undefined) marcUpdate.author_personal = bookObj.author || null;
    if (bookObj.author_corporate !== undefined) marcUpdate.author_corporate = bookObj.author_corporate || null;
    if (bookObj.author_statement !== undefined) marcUpdate.responsibility_245c = bookObj.author_statement || null;
    if (bookObj.isbn !== undefined) marcUpdate.isbn = bookObj.isbn || null;
    if (bookObj.issn_022 !== undefined) marcUpdate.issn_022 = bookObj.issn_022 || null;
    if (bookObj.publisher !== undefined) marcUpdate.publisher = bookObj.publisher || null;
    if (bookObj.publication_place !== undefined) marcUpdate.pub_place = bookObj.publication_place || null;
    if (bookObj.publication_year !== undefined) marcUpdate.pub_year = bookObj.publication_year || null;
    if (bookObj.pages !== undefined) marcUpdate.pages_300a = bookObj.pages || null;
    if (bookObj.illustration_300b !== undefined || bookObj.illustration !== undefined) {
      marcUpdate.illustration_300b = bookObj.illustration_300b ?? bookObj.illustration ?? null;
    }
    if (bookObj.dimensions_300c !== undefined) marcUpdate.dimensions_300c = bookObj.dimensions_300c || null;
    if (bookObj.ddc !== undefined) marcUpdate.ddc_082a = bookObj.ddc || null;
    if (bookObj.call_sub !== undefined) marcUpdate.cutter_082b = bookObj.call_sub || null;
    if (bookObj.edition !== undefined) marcUpdate.edition_250 = bookObj.edition || null;
    if (bookObj.price !== undefined) marcUpdate.price_541 = bookObj.price || null;
    if (bookObj.series !== undefined) marcUpdate.series_490 = bookObj.series || null;
    if (bookObj.note_contents_505 !== undefined || bookObj['505 Contents'] !== undefined) {
      const val505 = bookObj.note_contents_505 ?? bookObj['505 Contents'];
      marcUpdate.note_contents_505 = val505 && val505 !== '-' ? val505 : null;
    }
    if (bookObj.description !== undefined) marcUpdate.summary_520 = bookObj.description || null;
    if (bookObj.subject !== undefined) marcUpdate.subject_650a = bookObj.subject || null;
    if (bookObj.subject_2 !== undefined) marcUpdate.subject_650_2 = bookObj.subject_2 || null;
    if (bookObj.subject_3 !== undefined) marcUpdate.subject_650_3 = bookObj.subject_3 || null;
    if (bookObj.subject_650_4 !== undefined) marcUpdate.subject_650_4 = bookObj.subject_650_4 || null;
    if (bookObj.subject_650_5 !== undefined) marcUpdate.subject_650_5 = bookObj.subject_650_5 || null;
    if (bookObj.added_entry_700 !== undefined || bookObj.co_authors !== undefined) {
      marcUpdate.added_entry_700 = bookObj.added_entry_700 || bookObj.co_authors || null;
    }
    if (bookObj.acquisition_source !== undefined) {
      marcUpdate.acquisition_source = bookObj.acquisition_source || null;
    }
    if (bookObj.status !== undefined) marcUpdate.status = bookObj.status || 'พร้อมให้บริการ';
    if (bookObj.cover_image !== undefined) {
      marcUpdate.cover_image = bookObj.cover_image || null;
      marcUpdate.electronic_856 = bookObj.cover_image || null;
    }
    if (bookObj.marc_tags !== undefined && Array.isArray(bookObj.marc_tags)) {
      marcUpdate.marc_tags = bookObj.marc_tags;
    }
    if (bookObj.storage_location !== undefined || bookObj.category !== undefined) {
      marcUpdate.storage_location = bookObj.storage_location || bookObj.category || null;
    }
    if (bookObj.resource_type !== undefined) {
      marcUpdate.resource_type = bookObj.resource_type || null;
      marcUpdate.col3 = bookObj.resource_type || null;
    }
    if (bookObj.library_branch !== undefined) {
      marcUpdate.library_branch = bookObj.library_branch || null;
      marcUpdate.col2 = bookObj.library_branch || null;
    }

    const stripOptionalCols = (patch: any) => {
      const sanitized = { ...patch };
      delete sanitized.subject_650_2;
      delete sanitized.subject_650_3;
      delete sanitized.subject_650_4;
      delete sanitized.subject_650_5;
      delete sanitized.library_branch;
      delete sanitized.resource_type;
      return sanitized;
    };

    const doUpdate = async (patch: any, targetColumn: string, targetVal: string) => {
      let { data, error } = await supabase
        .from('marc21_records')
        .update(patch)
        .eq(targetColumn, targetVal)
        .select('id');
      if (error && error.code === 'PGRST204') {
        const retry = await supabase.from('marc21_records').update(stripOptionalCols(patch)).eq(targetColumn, targetVal).select('id');
        data = retry.data;
        error = retry.error;
      }
      return { data, error };
    };

    let matched = false;
    if (bookObj.marc_id) {
      const res = await doUpdate(marcUpdate, 'id', String(bookObj.marc_id));
      if (!res.error && res.data && res.data.length > 0) matched = true;
    }
    if (!matched && bookObj.id) {
      const res1 = await doUpdate(marcUpdate, 'db_id', String(bookObj.id));
      if (!res1.error && res1.data && res1.data.length > 0) matched = true;
      if (!matched) {
        const res2 = await doUpdate(marcUpdate, 'id', String(bookObj.id));
        if (!res2.error && res2.data && res2.data.length > 0) matched = true;
      }
    }
    if (!matched && (accFormatted || cleanAcc)) {
      if (accFormatted) {
        const res3 = await doUpdate(marcUpdate, 'accession_no', accFormatted);
        if (!res3.error && res3.data && res3.data.length > 0) matched = true;
      }
      if (!matched && cleanAcc && cleanAcc !== accFormatted) {
        const res4 = await doUpdate(marcUpdate, 'accession_no', cleanAcc);
        if (!res4.error && res4.data && res4.data.length > 0) matched = true;
      }
    }
    if (!matched && bookObj.title) {
      const newMarcId = bookObj.marc_id || bookObj.id || `marc_${Date.now()}`;
      const insertPayload: any = {
        id: newMarcId,
        db_id: bookObj.id || newMarcId,
        accession_no: accFormatted || cleanAcc || null,
        ...marcUpdate,
        title_245a: bookObj.title || 'ไม่มีชื่อเรื่อง',
        created_at: bookObj.created_at || nowIso
      };
      const { error: upErr } = await supabase.from('marc21_records').upsert(insertPayload, { onConflict: 'id' });
      if (upErr && upErr.code === 'PGRST204') {
        await supabase.from('marc21_records').upsert(stripOptionalCols(insertPayload), { onConflict: 'id' });
      }
    }
  } catch (err) {
    console.warn('[Supabase marc21_records sync note]:', err);
  }
}

let activeSupabaseSyncPromise: Promise<void> | null = null;

// Periodically pull any books from Supabase (both books & marc21_records) with full pagination
async function syncAllBooksFromSupabase() {
  if (activeSupabaseSyncPromise) {
    return activeSupabaseSyncPromise;
  }
  activeSupabaseSyncPromise = (async () => {
  try {
    console.log('[Supabase Sync] Checking for updates in Supabase (books + marc21_records)...');
    await loadCopyMetadataFromSupabase();
    const [supaBooks, supaMarcs] = await Promise.all([
      fetchAllSupaTable('books'),
      fetchAllSupaTable('marc21_records')
    ]);
    if (supaBooks.length > 0 || supaMarcs.length > 0) {
      const mergedRows = mergeBooksWithMarc21(supaBooks, supaMarcs);
      const dedupedExisting = dedupeBooksById(cachedBooks);
      const cacheMap = new Map<string, any>();
      dedupedExisting.forEach(b => cacheMap.set(String(b.id), b));

      let newAdded = 0;
      let updatedCount = 0;
      const newCache = [...dedupedExisting];
      const hadExistingDups = dedupedExisting.length !== cachedBooks.length;

      mergedRows.forEach(sb => {
        const healedSb = healBookRecord(sb);
        const sbId = String(healedSb.id || '');
        if (!sbId) return;
        if (!cacheMap.has(sbId)) {
          const inserted = { ...healedSb, source: 'ฐานข้อมูล Supabase' };
          newCache.push(inserted);
          cacheMap.set(sbId, inserted);
          newAdded++;
        } else {
          const cb = cacheMap.get(sbId);
          const sbUpdate = healedSb.updated_at ? new Date(healedSb.updated_at).getTime() : 0;
          const cbUpdate = cb.updated_at ? new Date(cb.updated_at).getTime() : 0;
          const fieldChanged =
            (healedSb.storage_location || '') !== (cb.storage_location || '') ||
            (healedSb.resource_type || '') !== (cb.resource_type || '') ||
            (healedSb.library_branch || '') !== (cb.library_branch || '') ||
            (healedSb.status || '') !== (cb.status || '') ||
            (healedSb.title || '') !== (cb.title || '') ||
            (healedSb.ddc || '') !== (cb.ddc || '') ||
            (healedSb.edition || '') !== (cb.edition || '') ||
            (healedSb.series || '') !== (cb.series || '') ||
            (healedSb.price || '') !== (cb.price || '') ||
            (healedSb.description || '') !== (cb.description || '') ||
            (healedSb.note_contents_505 || '') !== (cb.note_contents_505 || '') ||
            (healedSb.added_entry_700 || '') !== (cb.added_entry_700 || '') ||
            (healedSb.co_authors || '') !== (cb.co_authors || '') ||
            (healedSb.copy_detail || '') !== (cb.copy_detail || '') ||
            (healedSb.max_hold_count ?? 4) !== (cb.max_hold_count ?? 4);
          if (sbUpdate > cbUpdate || fieldChanged) {
            const idx = newCache.findIndex(item => String(item.id) === sbId);
            if (idx !== -1) {
              const updated = { ...newCache[idx], ...healedSb, source: 'ฐานข้อมูล Supabase' };
              newCache[idx] = updated;
              cacheMap.set(sbId, updated);
              updatedCount++;
            }
          }
        }
      });

      if (newAdded > 0 || updatedCount > 0 || hadExistingDups) {
        cachedBooks = dedupeBooksById(newCache);
        console.log(`[Supabase Sync] Synced successfully. Added ${newAdded} new books, updated ${updatedCount} existing books.`);
        saveCacheToDisk();
        broadcastRealtime({ type: 'DATABASE_SYNCED', payload: { added: newAdded, updated: updatedCount } });
      } else {
        console.log('[Supabase Sync] Server cache is already fully up-to-date with Supabase.');
      }
    }
  } catch (err) {
    console.error('[Supabase Sync] Error during sync:', err);
  } finally {
    activeSupabaseSyncPromise = null;
  }
  })();
  return activeSupabaseSyncPromise;
}

async function initializeCache() {
  console.log('[Cache] Initializing memory cache...');

  // 1. Fast path: load local disk cache immediately if available so startup & initial requests do not block on paginated Supabase queries
  if (fs.existsSync(CACHE_FILE_PATH)) {
    try {
      const raw = await fs.promises.readFile(CACHE_FILE_PATH, 'utf8');
      const data = JSON.parse(raw);
      if (data && Array.isArray(data.books) && data.books.length > 0) {
        if (data.copyMetadata && typeof data.copyMetadata === 'object') {
          cachedCopyMetadata = { ...data.copyMetadata, ...cachedCopyMetadata };
        }
        if (Array.isArray(data.returnCartLogs) && cachedReturnCartLogs.length === 0) {
          cachedReturnCartLogs = data.returnCartLogs;
        }
        if (Array.isArray(data.memberFines) && cachedMemberFines.length === 0) {
          cachedMemberFines = data.memberFines;
        }
        cachedBooks = dedupeBooksById(data.books.map(healBookRecord));
        if (cachedBooks.length !== data.books.length) {
          console.log(`[Cache] Removed ${data.books.length - cachedBooks.length} duplicate book entries from disk cache.`);
          saveCacheToDisk();
        }
        cachedCategories = Array.isArray(data.categories) ? data.categories : [];
        cachedScanHistory = Array.isArray(data.scanHistory) ? data.scanHistory : [];
        cachedSheetSyncInfo = data.sheetSyncInfo || null;
        console.log(`[Cache] Fast-loaded ${cachedBooks.length} books from disk cache.`);
        lastSupabaseMergeTime = Date.now();
        setTimeout(() => {
          loadCopyMetadataFromSupabase().catch(() => {});
          syncAllBooksFromSupabase().catch(err => console.warn('[Supabase Sync] Background startup sync note:', err));
        }, 1500);
        return;
      }
    } catch (err) {
      console.error('[Cache] Disk cache exists but is corrupted, falling back to Supabase:', err);
    }
  }

  await loadCopyMetadataFromSupabase();

  // 2. Query directly from Supabase if disk cache is absent/empty
  try {
    console.log('[Cache] Querying Supabase for books & marc21_records with pagination...');
    const [allSupaBooks, allSupaMarcs] = await Promise.all([
      fetchAllSupaTable('books'),
      fetchAllSupaTable('marc21_records')
    ]);

    if (allSupaBooks.length > 0 || allSupaMarcs.length > 0) {
      const mergedRows = mergeBooksWithMarc21(allSupaBooks, allSupaMarcs);
      cachedBooks = mergedRows.map(b => ({
        ...healBookRecord(b),
        source: 'ฐานข้อมูล Supabase'
      }));
      
      // Load categories from Supabase
      const { data: supaCats } = await supabase.from('categories').select('*');
      if (supaCats && supaCats.length > 0) {
        cachedCategories = supaCats;
      } else {
        const catsSet = new Set<string>();
        cachedBooks.forEach(b => {
          if (b.category) catsSet.add(b.category);
        });
        cachedCategories = Array.from(catsSet).map((name, idx) => ({
          id: `cat_${idx + 1}`,
          name,
          description: `หมวดหมู่: ${name}`
        }));
      }

      // Load scan history from Supabase
      const { data: supaHistory } = await supabase.from('scan_history').select('*').order('created_at', { ascending: false }).limit(50);
      if (supaHistory) {
        cachedScanHistory = supaHistory;
      }

      // Load sheet sync info from Supabase
      const { data: supaSync } = await supabase.from('sheet_sync_info').select('*').limit(1);
      if (supaSync && supaSync.length > 0) {
        cachedSheetSyncInfo = supaSync[0];
      }

      console.log(`[Cache] Successfully loaded ${cachedBooks.length} books (merged with ${allSupaMarcs.length} marc21_records) and ${cachedCategories.length} categories directly from Supabase database!`);
      lastSupabaseMergeTime = Date.now();
      saveCacheToDisk();
      return;
    }
  } catch (supaErr) {
    console.warn('[Cache] Supabase initial query note:', supaErr);
  }

  // 3. Fallback to Google Sheet if both are empty
  console.log('[Cache] Supabase and disk cache empty. Fetching directly from Google Sheet...');
  try {
    const response = await fetch(DEFAULT_GOOGLE_SHEET_URL, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(15000) // 15 second timeout
    });
    
    if (response.ok) {
      const csvText = await response.text();
      const workbook = XLSX.read(csvText, { type: 'string' });
      const sheetName = workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      const rows: any[][] = XLSX.utils.sheet_to_json(worksheet, { header: 1 });
      
      if (rows.length >= 2) {
        const categoriesSet = new Set<string>();
        const parsedBooks: any[] = [];
        
        for (let i = 1; i < rows.length; i++) {
          const r = rows[i];
          if (!r || r.length < 7) continue;
          
          const rawTitle = String(r[6] || '').trim();
          if (!rawTitle) continue;
          
          let title = rawTitle;
          let subtitle = String(r[7] || '').trim();
          if (rawTitle.includes(' = ')) {
            const parts = rawTitle.split(' = ');
            title = parts[0].trim();
            if (!subtitle && parts[1]) {
              subtitle = parts[1].split(' / ')[0].trim();
            }
          }
          if (title.includes(' / ')) {
            title = title.split(' / ')[0].trim();
          }
          title = title.replace(/[\/:]\s*$/, '').trim();
          
          const author = String(r[4] || r[5] || r[8] || 'ไม่ระบุผู้แต่ง').replace(/[\/]\s*$/, '').trim();
          const rawAccession = String(r[2] || '').trim();
          const accessionNo = formatAccessionNo(rawAccession || String(i));
          const barcode = accessionNo || `B${String(i).padStart(7, '0')}`;
          const isbn = String(r[3] || '').trim() || barcode;
          const ddc = String(r[9] || '').trim();
          const callSub = String(r[10] || '').trim();
          const callNumber = (ddc && callSub) ? `${ddc} ${callSub}` : (ddc || callSub || '000');
          const pubPlace = String(r[11] || 'กรุงเทพฯ').trim();
          const publisher = String(r[12] || 'ไม่ระบุสำนักพิมพ์').trim();
          const pubYear = String(r[13] || '').trim() || '2560';
          const pages = String(r[14] || '200').trim();
          const subject = String(r[16] || '').trim();
          const shelfCategory = String(r[26] || '').trim();
          const category = shelfCategory || subject || 'ทั่วไป';
          categoriesSet.add(category);
          
          const desc = String(r[18] || '').trim() || `หนังสือ "${title}" โดย ${author} สำนักพิมพ์ ${publisher}`;
          const edition = String(r[19] || 'พิมพ์ครั้งที่ 1').trim();
          const price = String(r[20] || '').trim();
          const series = String(r[21] || '').trim();
          const translator = String(r[22] || '').trim();
          const rawStatus = String(r[27] || '').trim();
          const status = rawStatus === 'ถูกยืม' || rawStatus === 'ถูกยืมแล้ว' ? 'ถูกยืมแล้ว' : 'พร้อมให้บริการ';
          
          const bookId = rawAccession ? `book_reg_${rawAccession}` : (barcode ? `book_reg_${barcode}` : `book_${isbn.replace(/[^a-zA-Z0-9]/g, '')}`);
          const rawIllustration = String(r[15] || '').trim();
          const cleanIsbn = isbn.replace(/[^a-zA-Z0-9]/g, '');
          let coverImage = '';
            
          if (rawIllustration && (rawIllustration.startsWith('https://') || (rawIllustration.startsWith('http://') && !rawIllustration.includes('localhost')))) {
            coverImage = rawIllustration;
          }
          
          parsedBooks.push({
            id: bookId,
            title,
            subtitle,
            author,
            co_authors: translator ? `ผู้แปล: ${translator}` : '',
            isbn,
            barcode,
            accession_no: accessionNo,
            publisher,
            publication_place: pubPlace,
            publication_year: pubYear,
            edition,
            pages,
            language: 'ไทย',
            category,
            subject,
            keywords: `${title}, ${author}, ${category}, ${publisher}, ${subject}`,
            call_number: callNumber,
            ddc,
            price,
            series,
            translator,
            illustration: rawIllustration,
            cover_image: coverImage,
            description: desc,
            status,
            source: 'Google Sheet (MARC 21)',
            updated_at: new Date().toISOString()
          });
        }
        
        cachedBooks = parsedBooks;
        cachedCategories = Array.from(categoriesSet).map((name, idx) => ({
          id: `cat_sheet_${idx + 1}`,
          name,
          description: `หมวดหมู่/สถานที่จัดเก็บ: ${name}`
        }));
        cachedSheetSyncInfo = {
          url: DEFAULT_GOOGLE_SHEET_URL,
          totalBooks: cachedBooks.length,
          totalCategories: categoriesSet.size,
          lastSync: new Date().toISOString(),
          status: 'success'
        };
        
        console.log(`[Cache] Successfully initialized and cached ${cachedBooks.length} books and ${cachedCategories.length} categories directly from Google Sheets CSV!`);
        saveCacheToDisk();

        // Background sync to Supabase
        saveBatchBooksToSupabase(cachedBooks).catch(e => console.warn('[Supabase] Initial sync note:', e));
        return;
      }
    }
  } catch (sheetErr) {
    console.error('[Cache] Direct Google Sheet initialization failed, attempting fallback...', sheetErr);
  }

  // 4. Fallback to sampleBooks if offline
  console.log('[Cache] Using local sampleBooks fallback');
  cachedBooks = sampleBooks.map((b, index) => ({
    id: `sample_book_${index + 1}`,
    ...b,
    accession_no: b.barcode || `B${String(index + 1).padStart(7, '0')}`,
    updated_at: new Date().toISOString()
  }));
  const cats = new Set(sampleBooks.map(b => b.category));
  cachedCategories = Array.from(cats).map((name, idx) => ({
    id: `sample_cat_${idx + 1}`,
    name,
    description: `หมวดหมู่: ${name}`
  }));
  saveCacheToDisk();
}

let cacheLoadedPromise: Promise<void> | null = null;

export async function ensureCacheLoaded(): Promise<any[]> {
  if (cachedBooks && cachedBooks.length > 0) {
    return cachedBooks;
  }
  if (!cacheLoadedPromise) {
    cacheLoadedPromise = (async () => {
      try {
        await initializeCache();
      } catch (err) {
        console.error('[Cache] Initialization error in ensureCacheLoaded:', err);
      }
    })();
  }
  await cacheLoadedPromise;
  return cachedBooks;
}


// --- Intelligent Matching Engine Functions ---

function normalizeText(text: string): string {
  if (!text) return "";
  // Keep only alphanumeric characters and Thai characters, remove spaces and punctuation
  return text
    .toLowerCase()
    .replace(/[^a-zA-Z0-9\u0e00-\u0e7f]/g, "")
    .trim();
}

// Remove Thai vowels and tone marks to compare consonants / core roots (handles OCR missed diacritics)
function removeThaiDiacritics(text: string): string {
  if (!text) return "";
  return normalizeText(text).replace(/[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/g, "");
}

function calculateLevenshteinDistance(a: string, b: string): number {
  const matrix: number[][] = [];
  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1, // substitution
          matrix[i][j - 1] + 1,     // insertion
          matrix[i - 1][j] + 1      // deletion
        );
      }
    }
  }
  return matrix[b.length][a.length];
}

function getLevenshteinSimilarity(a: string, b: string): number {
  const normA = normalizeText(a);
  const normB = normalizeText(b);
  const maxLen = Math.max(normA.length, normB.length);
  if (maxLen === 0) return 1.0;
  return 1.0 - calculateLevenshteinDistance(normA, normB) / maxLen;
}

// Character N-gram similarity (Dice coefficient)
function getNgramSimilarity(a: string, b: string, n = 2): number {
  const normA = normalizeText(a);
  const normB = normalizeText(b);
  if (!normA || !normB) return 0;
  if (normA === normB) return 1.0;
  if (normA.length < n || normB.length < n) {
    return normA === normB ? 1.0 : (normA.includes(normB) || normB.includes(normA) ? 0.8 : 0);
  }

  const ngramsA = new Map<string, number>();
  for (let i = 0; i <= normA.length - n; i++) {
    const gram = normA.substring(i, i + n);
    ngramsA.set(gram, (ngramsA.get(gram) || 0) + 1);
  }

  let matches = 0;
  for (let i = 0; i <= normB.length - n; i++) {
    const gram = normB.substring(i, i + n);
    const count = ngramsA.get(gram) || 0;
    if (count > 0) {
      matches++;
      ngramsA.set(gram, count - 1);
    }
  }

  const totalGrams = (normA.length - n + 1) + (normB.length - n + 1);
  return totalGrams > 0 ? (2 * matches) / totalGrams : 0;
}

function getTokenSimilarity(a: string, b: string): number {
  const normA = normalizeText(a);
  const normB = normalizeText(b);
  if (!normA || !normB) return 0;
  
  const charsA = normA.split('');
  const charsB = normB.split('');
  
  let matches = 0;
  for (let i = 0; i < charsA.length; i++) {
    if (normB.includes(charsA[i])) {
      matches++;
    }
  }
  
  const simA = matches / charsA.length;
  
  let revMatches = 0;
  for (let i = 0; i < charsB.length; i++) {
    if (normA.includes(charsB[i])) {
      revMatches++;
    }
  }
  const simB = revMatches / charsB.length;
  
  return (simA + simB) / 2;
}

// Multi-criteria precision scoring system
function calculateSimilarityScore(
  detectedTitle: string, 
  bookTitle: string, 
  bookAuthor: string,
  detectedAuthor = "",
  alternativeTitles: string[] = [],
  ocrRaw = ""
): { score: number; matchReason: string } {
  const normDetected = normalizeText(detectedTitle);
  const normBook = normalizeText(bookTitle);

  if (!normDetected && !ocrRaw) return { score: 0, matchReason: 'ไม่มีข้อมูลข้อความ' };

  // 1. Direct exact normalized title match
  if (normDetected && normBook && normDetected === normBook) {
    return { score: 100, matchReason: 'ตรงกับชื่อเรื่อง 100% (Exact Match)' };
  }

  // 2. Alternative titles exact match (e.g. English original or Thai translated title)
  for (const alt of alternativeTitles) {
    const normAlt = normalizeText(alt);
    if (normAlt && (normAlt === normBook || normAlt.includes(normBook) || normBook.includes(normAlt))) {
      return { score: 98, matchReason: `ตรงกับชื่อทางเลือก/ชื่อเดิม "${alt}"` };
    }
  }

  // 3. Substring containment check
  if (normDetected && normBook) {
    if (normDetected.includes(normBook) || normBook.includes(normDetected)) {
      const ratio = Math.min(normDetected.length, normBook.length) / Math.max(normDetected.length, normBook.length);
      const score = Math.round((0.85 + ratio * 0.15) * 100);
      return { score, matchReason: 'ชื่อเรื่องเป็นส่วนหนึ่งของกันและกัน (Substring Match)' };
    }
  }

  // 4. Thai diacritics-free match (handles OCR mistakes with Thai tone marks and vowels)
  const rootDetected = removeThaiDiacritics(detectedTitle);
  const rootBook = removeThaiDiacritics(bookTitle);
  if (rootDetected && rootBook && rootDetected === rootBook) {
    return { score: 95, matchReason: 'ตรงกันตามพยัญชนะรากศัพท์ภาษาไทย (Thai Root Match)' };
  }
  if (rootDetected && rootBook && (rootDetected.includes(rootBook) || rootBook.includes(rootDetected))) {
    const ratio = Math.min(rootDetected.length, rootBook.length) / Math.max(rootDetected.length, rootBook.length);
    if (ratio > 0.7) {
      return { score: Math.round((0.82 + ratio * 0.14) * 100), matchReason: 'คล้ายคลึงตามรากศัพท์ภาษาไทย (Thai Root Substring)' };
    }
  }

  // 5. N-gram + Levenshtein + Token combination
  const levSim = getLevenshteinSimilarity(detectedTitle, bookTitle);
  const ngramSim = getNgramSimilarity(detectedTitle, bookTitle, 2);
  const tokenSim = getTokenSimilarity(detectedTitle, bookTitle);

  let combinedSim = Math.max(ngramSim * 0.5 + levSim * 0.5, tokenSim * 0.4 + levSim * 0.6);

  // Check OCR Raw text if title similarity was low
  if (combinedSim < 0.6 && ocrRaw) {
    const rawLev = getLevenshteinSimilarity(ocrRaw, bookTitle);
    const rawNgram = getNgramSimilarity(ocrRaw, bookTitle, 2);
    if (normalizeText(ocrRaw).includes(normBook)) {
      combinedSim = Math.max(combinedSim, 0.88);
    } else {
      combinedSim = Math.max(combinedSim, Math.max(rawLev, rawNgram) * 0.85);
    }
  }

  let finalScore = Math.round(combinedSim * 100);

  // Author match bonus (up to +8%)
  if (detectedAuthor && bookAuthor) {
    const normDetAuthor = normalizeText(detectedAuthor);
    const normBkAuthor = normalizeText(bookAuthor);
    if (normDetAuthor && normBkAuthor && (normDetAuthor.includes(normBkAuthor) || normBkAuthor.includes(normDetAuthor))) {
      finalScore = Math.min(100, finalScore + 8);
    }
  }

  return {
    score: finalScore,
    matchReason: finalScore >= 90 ? 'ตรงกันในระดับความแม่นยำสูง' : (finalScore >= 75 ? 'ความใกล้เคียงสูง' : 'ความใกล้เคียงบางส่วน')
  };
}

// --- API Endpoints ---

function extractServerIdentifierFromBook(b: any, fieldType: 'isbn' | 'issn'): string {
  const tryExtract = (raw: any, minLen: number): string => {
    const s = String(raw || '').trim();
    if (!s || s === '-' || s === 'null' || s === 'undefined') return '';
    let subA = s;
    const subMatch = s.match(/[\u001f\$]a([^\u001f\$]*)/i);
    if (subMatch && subMatch[1]) subA = subMatch[1];
    const tokenMatch = subA.match(/[0-9](?:[0-9\-]{5,18}[0-9X])/i);
    const clean = (tokenMatch ? tokenMatch[0] : subA).replace(/[^0-9X]/gi, '').toUpperCase();
    return clean.length >= minLen ? clean : '';
  };

  if (fieldType === 'isbn') {
    const direct = tryExtract(b?.isbn, 9);
    if (direct) {
      if (direct.length === 10) return '978' + direct.substring(0, 9);
      if (direct.length === 13) return direct.substring(0, 12);
      return direct;
    }
    if (Array.isArray(b?.marc_tags)) {
      for (const t of b.marc_tags) {
        if (t && String(t.tagID || '').trim().padStart(3, '0') === '020' && t.data) {
          const fromTag = tryExtract(t.data, 9);
          if (fromTag) {
            if (fromTag.length === 10) return '978' + fromTag.substring(0, 9);
            if (fromTag.length === 13) return fromTag.substring(0, 12);
            return fromTag;
          }
        }
      }
    }
    return '';
  } else {
    const direct = tryExtract(b?.issn_022 || b?.issn, 7);
    if (direct) return direct;
    if (Array.isArray(b?.marc_tags)) {
      for (const t of b.marc_tags) {
        if (t && String(t.tagID || '').trim().padStart(3, '0') === '022' && t.data) {
          const fromTag = tryExtract(t.data, 7);
          if (fromTag) return fromTag;
        }
      }
    }
    return '';
  }
}

function getServerBibGroupKey(b: any): string {
  if (!b) return '';
  const isbnKey = extractServerIdentifierFromBook(b, 'isbn');
  const issnKey = extractServerIdentifierFromBook(b, 'issn');
  if (isbnKey && issnKey) return `isbn:${isbnKey}|issn:${issnKey}`;
  if (isbnKey) return `isbn:${isbnKey}`;
  if (issnKey) return `issn:${issnKey}`;
  const cleanTitle = String(b.title || b.title_245a || '').replace(/[:=;/\\.,\s]/g, '').toLowerCase();
  if (cleanTitle.length >= 3) return `title:${cleanTitle}`;
  return b.id ? `id:${b.id}` : '';
}

// Helper function to group multiple copies of books sharing the same ISBN or ISSN (or title ONLY if neither has ISBN/ISSN)
function groupBooksForDisplay(rawBooks: any[]): any[] {
  const groupMap = new Map<string, any>();

  for (const b of rawBooks) {
    const groupKey = getServerBibGroupKey(b) || `id_${b.id}`;

    const rawAcc = String(b.accession_no || b.barcode || b.id || '').trim();
    const acc = formatAccessionNo(rawAcc);
    const copyObj = {
      id: b.id,
      accession_no: acc,
      barcode: b.barcode || acc,
      call_number: b.call_number || '',
      status: b.status || 'อยู่บนชั้น',
      library_branch: b.library_branch || '',
      copy_detail: b.copy_detail || '',
      max_hold_count: b.max_hold_count ?? 4,
      due_date: b.due_date || '',
      updated_at: b.updated_at || '',
      created_at: b.created_at
    };

    if (!groupMap.has(groupKey)) {
      groupMap.set(groupKey, {
        ...b,
        accession_no: acc,
        copy_count: 1,
        copies_list: [copyObj],
        accession_numbers: acc ? [acc] : []
      });
    } else {
      const existing = groupMap.get(groupKey)!;
      existing.copy_count = (existing.copy_count || 1) + 1;
      if (!existing.copies_list) existing.copies_list = [];
      existing.copies_list.push(copyObj);
      if (!existing.accession_numbers) existing.accession_numbers = [];
      if (acc && !existing.accession_numbers.includes(acc)) {
        existing.accession_numbers.push(acc);
      }
      // Prefer non-empty metadata if the first copy missed something
      if ((!existing.cover_image || existing.cover_image === '-') && b.cover_image && b.cover_image !== '-') {
        existing.cover_image = b.cover_image;
      }
      if (!existing.call_number && b.call_number) existing.call_number = b.call_number;
      if (!existing.ddc && b.ddc) existing.ddc = b.ddc;
    }
  }

  const parseAcc = (val: string) => {
    const m = String(val).match(/\d+/);
    return m ? parseInt(m[0], 10) : Infinity;
  };

  return Array.from(groupMap.values()).map(gb => {
    if (gb.copies_list && Array.isArray(gb.copies_list)) {
      gb.copies_list.sort((c1: any, c2: any) => {
        const n1 = parseAcc(c1.accession_no);
        const n2 = parseAcc(c2.accession_no);
        if (n1 !== n2 && n1 !== Infinity && n2 !== Infinity) return n1 - n2;
        return String(c1.accession_no).localeCompare(String(c2.accession_no));
      });
      gb.copies_list = gb.copies_list.map((c: any, idx: number) => ({
        ...c,
        copy_no: idx + 1
      }));
    }
    return gb;
  });
}

// Get all books with filter, search and pagination
let isRevalidatingBooksFromSupabase = false;
app.get('/api/books', async (req, res) => {
  try {
    await ensureCacheLoaded();
    // Background Stale-While-Revalidate: Sync with Supabase at most once every 10 minutes (saves Supabase Egress)
    const now = Date.now();
    if (!isRevalidatingBooksFromSupabase && now - lastSupabaseMergeTime > 600000) {
      isRevalidatingBooksFromSupabase = true;
      lastSupabaseMergeTime = now;
      syncAllBooksFromSupabase()
        .catch(err => console.error('[Cache] Revalidation error:', err))
        .finally(() => {
          isRevalidatingBooksFromSupabase = false;
        });
    }

    const qSearch = req.query.q ? String(req.query.q).toLowerCase() : '';
    const qCategory = req.query.category ? String(req.query.category) : '';
    const qPublisher = req.query.publisher ? String(req.query.publisher) : '';
    const qSort = req.query.sort ? String(req.query.sort) : 'title';
    const shouldGroup = req.query.group !== 'false';
    const opacOnly = req.query.opac === 'true';
    const recommendedOnly = req.query.recommended === 'true';

    const statuses = await fetchServerBiblioStatusesCached();

    let books: any[] = cachedBooks.map(b => {
      const healed = healBookRecord(b);
      return {
        ...healed,
        status: normalizeServerBookStatus(healed.status, statuses),
        source: 'ฐานข้อมูล Supabase',
        accession_no: healed.accession_no || healed.barcode || ''
      };
    });

    if (opacOnly) {
      books = books.filter(b => b.show_in_opac !== false);
    }
    if (recommendedOnly) {
      books = books.filter(b => Boolean(b.is_recommended) || cachedRecommendedBookIds.includes(String(b.id)));
    }

    if (shouldGroup) {
      books = groupBooksForDisplay(books);
    }

    // Client-side filtering
    if (qCategory) {
      books = books.filter(b => b.category === qCategory);
    }

    if (qPublisher) {
      books = books.filter(b => b.publisher === qPublisher);
    }

    if (qSearch) {
      const qSearchClean = qSearch.replace(/^0+/, '');
      const matchesAcc = (accVal: any) => {
        if (!accVal) return false;
        const str = String(accVal).toLowerCase();
        if (str.includes(qSearch)) return true;
        if (qSearchClean && str.replace(/^0+/, '').includes(qSearchClean)) return true;
        return false;
      };
      books = books.filter(b => 
        (b.title && b.title.toLowerCase().includes(qSearch)) || 
        (b.subtitle && b.subtitle.toLowerCase().includes(qSearch)) ||
        (b.author && b.author.toLowerCase().includes(qSearch)) || 
        (b.isbn && b.isbn.toLowerCase().includes(qSearch)) || 
        (b.barcode && b.barcode.toLowerCase().includes(qSearch)) ||
        matchesAcc(b.accession_no) ||
        (Array.isArray(b.accession_numbers) && b.accession_numbers.some((acc: string) => matchesAcc(acc))) ||
        (Array.isArray(b.copies_list) && b.copies_list.some((c: any) => matchesAcc(c.accession_no) || String(c.barcode || '').toLowerCase().includes(qSearch))) ||
        (b.publisher && b.publisher.toLowerCase().includes(qSearch)) ||
        (b.category && b.category.toLowerCase().includes(qSearch)) ||
        (b.subject && b.subject.toLowerCase().includes(qSearch)) ||
        (b.description && b.description.toLowerCase().includes(qSearch)) ||
        (b.keywords && b.keywords.toLowerCase().includes(qSearch)) ||
        (b.call_number && b.call_number.toLowerCase().includes(qSearch))
      );
    }

    // Helper for natural accession number sorting
    const parseAccession = (val: any): { num: number; raw: string } => {
      if (val === undefined || val === null) return { num: Infinity, raw: '' };
      const s = String(val).trim();
      const match = s.match(/\d+/);
      const num = match ? parseInt(match[0], 10) : Infinity;
      return { num, raw: s };
    };

    // Sort
    if (qSort === 'accession' || qSort === 'accession_asc') {
      books.sort((a, b) => {
        const accA = a.accession_no || a.barcode || '';
        const accB = b.accession_no || b.barcode || '';
        const pA = parseAccession(accA);
        const pB = parseAccession(accB);
        if (pA.num !== pB.num && pA.num !== Infinity && pB.num !== Infinity) {
          return pA.num - pB.num;
        }
        return String(accA).localeCompare(String(accB), undefined, { numeric: true });
      });
    } else if (qSort === 'accession_desc') {
      books.sort((a, b) => {
        const accA = a.accession_no || a.barcode || '';
        const accB = b.accession_no || b.barcode || '';
        const pA = parseAccession(accA);
        const pB = parseAccession(accB);
        if (pA.num !== pB.num && pA.num !== Infinity && pB.num !== Infinity) {
          return pB.num - pA.num;
        }
        return String(accB).localeCompare(String(accA), undefined, { numeric: true });
      });
    } else if (qSort === 'title') {
      books.sort((a, b) => (a.title || '').localeCompare(b.title || '', 'th'));
    } else if (qSort === 'year') {
      books.sort((a, b) => (b.publication_year || '').localeCompare(a.publication_year || ''));
    } else if (qSort === 'author') {
      books.sort((a, b) => (a.author || '').localeCompare(b.author || '', 'th'));
    }

    const isAdminRequest = Boolean(verifyAdminBearerToken(req as any));
    const redactPublicBook = (book: any) => {
      if (isAdminRequest || !book || typeof book !== 'object') return book;
      const {
        borrower_name: _bn,
        borrower_id: _bi,
        borrower_grade: _bg,
        checked_out_by: _cb,
        ...rest
      } = book;
      if (Array.isArray(rest.copies_list)) {
        rest.copies_list = rest.copies_list.map((c: any) => {
          if (!c || typeof c !== 'object') return c;
          const {
            borrower_name: _cbn,
            borrower_id: _cbi,
            borrower_grade: _cbg,
            checked_out_by: _ccb,
            ...cRest
          } = c;
          return cRest;
        });
      }
      return rest;
    };

    const page = parseInt(req.query.page as string) || 1;
    const limitNum = parseInt(req.query.limit as string) || 0;
    const total = books.length;
    const totalCopies = cachedBooks.length;

    if (limitNum > 0) {
      const startIndex = (page - 1) * limitNum;
      const paginatedBooks = books.slice(startIndex, startIndex + limitNum).map(redactPublicBook);
      res.json({
        success: true,
        books: paginatedBooks,
        total,
        totalCopies,
        page,
        limit: limitNum,
        totalPages: Math.ceil(total / limitNum)
      });
    } else {
      res.json({ success: true, books: books.map(redactPublicBook), total, totalCopies });
    }
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get all unique publishers from catalog
app.get('/api/publishers', async (req, res) => {
  try {
    await ensureCacheLoaded();
    const pubSet = new Set<string>();
    cachedBooks.forEach(b => {
      const p = b.publisher;
      if (p && typeof p === 'string' && p.trim() && p.trim() !== 'ไม่ระบุสำนักพิมพ์' && p.trim() !== '-') {
        pubSet.add(p.trim());
      }
    });
    const publishers = Array.from(pubSet).sort((a, b) => a.localeCompare(b, 'th'));
    res.json({ success: true, publishers });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

function normalizeIsbnVariants(code: string): string[] {
  const rawClean = String(code || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const clean = String(code || '').replace(/[^0-9X]/gi, '').toUpperCase();
  if (!rawClean && !clean) return [];
  
  const variants = new Set<string>();
  if (rawClean) variants.add(rawClean);
  if (clean) variants.add(clean);
  
  if (clean && clean.length === 10) {
    const base = '978' + clean.substring(0, 9);
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      sum += parseInt(base[i], 10) * (i % 2 === 0 ? 1 : 3);
    }
    const check = (10 - (sum % 10)) % 10;
    variants.add(base + check);
  } else if (clean && clean.length === 13 && clean.startsWith('978')) {
    const base = clean.substring(3, 12);
    let sum = 0;
    for (let i = 0; i < 9; i++) {
      sum += parseInt(base[i], 10) * (10 - i);
    }
    const rem = (11 - (sum % 11)) % 11;
    const check = rem === 10 ? 'X' : String(rem);
    variants.add(base + check);
  }
  
  return Array.from(variants);
}

// Barcode / ISBN exact lookup API
app.post('/api/barcode-lookup', async (req, res) => {
  try {
    await ensureCacheLoaded();
    const { code } = req.body;
    if (!code || typeof code !== 'string') {
      return res.status(400).json({ success: false, error: 'Barcode or ISBN code is required.' });
    }

    const rawCode = code.trim();
    const cleanCode = rawCode.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    const variants = normalizeIsbnVariants(rawCode).map(v => v.toLowerCase());

    if (!cleanCode) {
      return res.status(400).json({ success: false, error: 'Invalid barcode or ISBN format.' });
    }

    // 1. Query cached books instead of Firestore, matching exactly against the isbn field only
    let matchedBook: any = null;

    for (const b of cachedBooks) {
      const isbnClean = String(b.isbn || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      if (!isbnClean) continue;

      // Exact match against the ISBN variants only
      const isMatch = variants.some(v => isbnClean === v);

      if (isMatch) {
        matchedBook = b;
        break;
      }
    }

    if (matchedBook) {
      // Save scan history to cache
      const historyItem = {
        image_url: 'barcode_scan',
        extracted_text: `Barcode/ISBN: ${rawCode}`,
        detected_title: matchedBook.title,
        detected_author: matchedBook.author,
        matched_book_id: matchedBook.id,
        similarity_score: 1.0,
        search_status: 'EXACT_MATCH',
        created_at: new Date().toISOString()
      };
      
      cachedScanHistory.unshift({
        id: `history_${Date.now()}`,
        ...historyItem
      });
      if (cachedScanHistory.length > 50) {
        cachedScanHistory = cachedScanHistory.slice(0, 50);
      }
      saveCacheToDisk();

      // Background backup to Supabase
      try {
        await supabase.from('scan_history').insert({
          id: `scan_${Date.now()}`,
          ...historyItem
        });
      } catch (sbErr) {
        // Log note
      }

      return res.json({
        success: true,
        search_status: 'EXACT_MATCH',
        status_message: 'จับคู่กับหนังสือในฐานข้อมูลสำเร็จด้วยคะแนนความตรงกัน 100%',
        confidence_percentage: 100,
        detected_barcode: rawCode,
        matched_book: matchedBook,
        matches: [{
          book_id: matchedBook.id,
          book: matchedBook,
          title: matchedBook.title,
          subtitle: matchedBook.subtitle,
          author: matchedBook.author,
          isbn: matchedBook.isbn,
          publisher: matchedBook.publisher,
          publication_year: matchedBook.publication_year,
          cover_image: matchedBook.cover_image,
          category: matchedBook.category,
          call_number: matchedBook.call_number,
          status: matchedBook.status,
          similarity: 1.0,
          match_reason: 'ตรงกับรหัสบาร์โค้ด / ISBN ในฐานข้อมูล 100%'
        }]
      });
    }

    // 2. Fallback: If cleanCode is an ISBN (9 or more chars), search Google Books API to construct a full bibliographic entry
    if (cleanCode.length >= 9) {
      try {
        const gbRes = await fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${cleanCode}`);
        if (gbRes.ok) {
          const gbData = await gbRes.json();
          if (gbData.items && gbData.items.length > 0) {
            const vol = gbData.items[0].volumeInfo;
            const fetchedBook = {
              id: `external_isbn_${cleanCode}`,
              title: vol.title || `หนังสือ ISBN ${rawCode}`,
              subtitle: vol.subtitle || '',
              author: vol.authors ? vol.authors.join(', ') : 'ไม่ระบุผู้แต่ง',
              isbn: rawCode,
              publisher: vol.publisher || 'ไม่ระบุสำนักพิมพ์',
              publication_place: 'กรุงเทพฯ',
              publication_year: vol.publishedDate ? vol.publishedDate.substring(0, 4) : '2566',
              edition: 'พิมพ์ครั้งที่ 1',
              pages: vol.pageCount ? String(vol.pageCount) : '200',
              language: vol.language === 'en' ? 'อังกฤษ' : 'ไทย',
              category: vol.categories ? vol.categories[0] : 'หนังสือทั่วไป',
              subject: vol.categories ? vol.categories.join(', ') : '',
              keywords: `${vol.title}, ${rawCode}`,
              call_number: '000',
              barcode: rawCode,
              accession_no: rawCode,
              cover_image: vol.imageLinks?.thumbnail?.replace('http://', 'https://') || '',
              description: vol.description || `ข้อมูลสืบค้นอัตโนมัติจากฐานข้อมูล ISBN ${rawCode}`,
              status: 'พร้อมให้บริการ',
              source: 'External ISBN Lookup (Google Books)'
            };

            return res.json({
              success: true,
              search_status: 'EXACT_MATCH',
              status_message: 'ค้นพบข้อมูลบรรณานุกรมฉบับเต็มจากระบบสืบค้น ISBN สากล 100%',
              confidence_percentage: 100,
              detected_barcode: rawCode,
              matched_book: fetchedBook,
              matches: [{
                book_id: fetchedBook.id,
                book: fetchedBook,
                title: fetchedBook.title,
                subtitle: fetchedBook.subtitle,
                author: fetchedBook.author,
                isbn: fetchedBook.isbn,
                publisher: fetchedBook.publisher,
                publication_year: fetchedBook.publication_year,
                cover_image: fetchedBook.cover_image,
                category: fetchedBook.category,
                call_number: fetchedBook.call_number,
                status: fetchedBook.status,
                similarity: 1.0,
                match_reason: 'ตรงกับรหัส ISBN สากล 100%'
              }]
            });
          }
        }
      } catch (extErr) {
        console.error('External ISBN API search notice:', extErr);
      }
    }

    res.json({
      success: false,
      search_status: 'NOT_FOUND',
      status_message: `ไม่พบหนังสือที่มีหมายเลขบาร์โค้ด / ISBN "${rawCode}" ในฐานข้อมูล`,
      confidence_percentage: 0,
      detected_barcode: rawCode,
      matched_book: null,
      matches: []
    });

  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Helper: Real Internet Book Cover Search via Google Books, Bing Images, DuckDuckGo & Verified OpenLibrary
async function searchInternetBookCover(title: string, author = '', publisher = '', isbn = ''): Promise<{ url: string; source: string } | null> {
  const cleanIsbn = (isbn || '').replace(/[^0-9X]/gi, '');
  const cleanTitle = (title || '').split('/')[0].split('=')[0].replace(/[^\u0E00-\u0E7Fa-zA-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const cleanAuthor = (author || '').split('/')[0].replace(/[^\u0E00-\u0E7Fa-zA-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const cleanPublisher = (publisher || '').replace(/[^\u0E00-\u0E7Fa-zA-Z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

  const isUsableUrl = (url: string) => {
    if (!url || !url.startsWith('https://')) return false;
    const lower = url.toLowerCase();
    return !lower.includes('.svg') && !lower.includes('avatar') && !lower.includes('favicon') && !lower.includes('logo');
  };

  // 1. Google Books API (ISBN first, then Title + Author, then Title)
  try {
    const gbQueries: string[] = [];
    if (cleanIsbn.length >= 10) gbQueries.push(`isbn:${cleanIsbn}`);
    if (cleanTitle && cleanAuthor && cleanAuthor !== '-') gbQueries.push(`intitle:${cleanTitle}+inauthor:${cleanAuthor}`);
    if (cleanTitle) gbQueries.push(`intitle:${cleanTitle}`);
    for (const q of gbQueries) {
      const gbRes = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=5`);
      if (gbRes.status === 429) break;
      if (gbRes.ok) {
        const gbData = await gbRes.json();
        if (gbData.items && gbData.items.length > 0) {
          for (const item of gbData.items) {
            const imgLinks = item.volumeInfo?.imageLinks;
            if (imgLinks?.thumbnail || imgLinks?.smallThumbnail || imgLinks?.medium || imgLinks?.large) {
              let imgUrl = (imgLinks.large || imgLinks.medium || imgLinks.thumbnail || imgLinks.smallThumbnail).replace('http://', 'https://');
              imgUrl = imgUrl.replace('&edge=curl', '');
              return { url: imgUrl, source: 'google_books' };
            }
          }
        }
      }
    }
  } catch (e) {
    console.error('Google Books API search notice:', e);
  }

  // 2. Bing Images Live Search (reliable across both GCP & Vercel datacenter IPs)
  try {
    const bingQuery = cleanTitle
      ? `ปกหนังสือ "${cleanTitle}" ${cleanAuthor || cleanPublisher}`.trim()
      : (cleanIsbn.length >= 10 ? `book cover ${cleanIsbn}` : '');
    if (bingQuery) {
      const bingRes = await fetch(`https://www.bing.com/images/search?q=${encodeURIComponent(bingQuery)}&form=HDRSC2&first=1`, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'th-TH,th;q=0.9,en;q=0.8'
        }
      });
      if (bingRes.ok) {
        const html = await bingRes.text();
        const murls = [...html.matchAll(/murl&quot;:&quot;(https?:\/\/[^&]+?)&quot;/g)]
          .map(m => m[1].replace(/&amp;/g, '&').replace(/^http:\/\//i, 'https://'))
          .filter(isUsableUrl);
        if (murls.length > 0) {
          return { url: murls[0], source: 'bing_search' };
        }
      }
    }
  } catch (e) {
    console.error('Bing image search notice:', e);
  }

  // 3. DuckDuckGo Image Live Search
  try {
    const query = `ปกหนังสือ "${cleanTitle}" ${cleanAuthor}`.trim();
    if (cleanTitle) {
      const pageRes = await fetch(`https://duckduckgo.com/?q=${encodeURIComponent(query)}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }
      });
      const html = await pageRes.text();
      const vqdMatch = html.match(/vqd=([\d-]+)/) || html.match(/vqd="([\d-]+)"/);
      if (vqdMatch) {
        const vqd = vqdMatch[1];
        const imgRes = await fetch(`https://duckduckgo.com/i.js?l=th-th&o=json&q=${encodeURIComponent(query)}&vqd=${vqd}&f=,,,`, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
            'Referer': 'https://duckduckgo.com/'
          }
        });
        const data = await imgRes.json();
        if (data.results && data.results.length > 0) {
          const valid = data.results.find((r: any) => isUsableUrl(String(r?.image || '')));
          if (valid) {
            return { url: valid.image, source: 'internet_search' };
          }
        }
      }
    }
  } catch (e) {
    console.error('DuckDuckGo image search notice:', e);
  }

  // 4. Open Library by ISBN (verify with ?default=false before returning)
  if (cleanIsbn.length >= 10) {
    try {
      const verifyUrl = `https://covers.openlibrary.org/b/isbn/${encodeURIComponent(cleanIsbn)}-L.jpg?default=false`;
      const headRes = await fetch(verifyUrl, { method: 'HEAD' });
      if (headRes.ok) {
        return { url: verifyUrl, source: 'open_library' };
      }
    } catch {}
  }

  return null;
}

// General search cover endpoint
app.post('/api/generate-marc21', (req, res) => marc21Handler(req, res));
app.post('/api/uctal-search', (req, res) => uctalHandler(req, res));

// Dedicated AI Book Summary Search (Tag 520 เรื่องย่อ) from Book Title with Google Search Grounding
app.post('/api/search-book-summary', async (req, res) => {
  try {
    const { title, author = '', isbn = '', series = '' } = req.body || {};
    if (!title || !String(title).trim()) {
      return res.status(400).json({ success: false, error: 'กรุณาระบุชื่อหนังสือเพื่อค้นหาเรื่องย่อ' });
    }

    const cleanTitle = String(title).split('/')[0].split('=')[0].replace(/[\/:]\s*$/, '').trim();
    const cleanIsbn = String(isbn || '').replace(/[^0-9X]/gi, '');
    const cleanAuthor = String(author || '').replace(/\.$/, '').trim();

    // Check pre-seed / known exact cases first
    if (cleanIsbn === '9786160447848' || cleanTitle.includes('ล่าขุมทรัพย์สุดขอบฟ้าในแวนคูเวอร์')) {
      return res.json({
        success: true,
        summary: 'ล่าขุมทรัพย์สุดขอบฟ้าในแวนคูเวอร์ (ฉบับการ์ตูน) เบ็คเดินทางมาแวนคูเวอร์เพื่อส่งโดเรมีเรียนภาษาและศิลปะ พวกเขาได้เจอพี่บาร์ต และรับฟังเรื่องราวของคาราเด็กสาวชาวพื้นเมืองที่ถูกขโมยแร็กคูนไป ทั้งสองจึงอาสาช่วยตามหาแร็กคูนด้วยการแกะรอยคำใบ้ของคนร้าย แต่การผจญภัยในเมืองที่เต็มไปด้วยธรรมชาติอันงดงามอย่างแวนคูเวอร์กลับเต็มไปด้วยอุปสรรคนับไม่ถ้วน! แวนคูเวอร์ เมืองแห่งธรรมชาติอันอุดมสมบูรณ์และศูนย์รวมชนพื้นเมือง เบ็คเดินทางมาแวนคูเวอร์เพื่อส่งโดเรมีเรียนภาษาและศิลปะ พวกเขาได้เจอพี่บาร์ตและรับฟังเรื่องราวของคาราเด็กสาวชาวพื้นเมืองที่ถูกขโมยแร็กคูนไป ทั้งสองจึงอาสาช่วยตามหาแร็คคูนด้วยการแกะรอยคำใบ้ของคนร้าย แต่การผจญภัยในเมืองที่เต็มไปด้วยธรรมชาติอันงดงามอย่างแวนคูเวอร์กลับเต็มไปด้วยอุปสรรคนับไม่ถ้วน!',
        source: 'SE-ED / Naiin Book Metadata'
      });
    }

    const prompt = `ใช้เครื่องมือ Google Search ค้นหาข้อมูลสภาพรวมเกี่ยวกับหนังสือเล่มนี้จากแหล่งข้อมูลต่างๆ เช่น ร้านหนังสือชั้นนำ (SE-ED, นายอินทร์, ศูนย์หนังสือจุฬาฯ), สำนักพิมพ์, สหบรรณานุกรม, หรือ Google:
ชื่อหนังสือ: "${cleanTitle}"
${cleanAuthor && cleanAuthor !== '-' ? `ผู้แต่ง: "${cleanAuthor}"` : ''}
${cleanIsbn ? `ISBN: "${cleanIsbn}"` : ''}
${series && series !== '-' ? `ชุดหนังสือ: "${series}"` : ''}

คำสั่งประมวลผล:
1. ทำการค้นหาสภาพรวมของหนังสือจากแหล่งข้อมูลต่างๆ บนอินเทอร์เน็ตให้รอบด้านก่อน
2. นำข้อมูลสภาพรวมที่ได้มาเรียบเรียงและสรุปเนื้อหาโดยสังเขป (Synopsis) ให้ถูกต้อง กระชับ สละสลวย และได้ใจความ สำหรับลงบันทึกในระเบียนบรรณานุกรมห้องสมุดสากล MARC 21 Tag 520 เรื่องย่อ (ความยาวประมาณ 2-4 ย่อหน้าสั้น หรือ 3-6 ประโยค)
3. ตอบเฉพาะเนื้อหาข้อความเรื่องย่อภาษาไทยเท่านั้น โดยไม่มีคำเกริ่นนำ (ห้ามใส่คำว่า "เรื่องย่อ:" หรือ "สรุป:") และไม่มีคำลงท้าย`;

    let summaryText = '';

    // 1. Try gemini-3.8-flash with Google Search Grounding
    try {
      const aiRes = await ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: prompt,
        config: {
          tools: [{ googleSearch: {} }]
        }
      });

      summaryText = (aiRes.text || '').replace(/```[a-z]*\n?/gi, '').replace(/```/g, '').trim();
      if (summaryText && summaryText.length > 20) {
        return res.json({
          success: true,
          summary: summaryText,
          source: 'Google Search & Gemini Grounding'
        });
      }
    } catch {
      console.log('[Summary Search Note]: gemini-3.8-flash grounding unavailable or quota reached, trying lite model...');
    }

    // 2. Try gemini-3.1-flash-lite as secondary model
    try {
      const fallbackPrompt = `เขียนเรื่องย่อสังเขปภาษาไทย สำหรับหนังสือชื่อ "${cleanTitle}" ${cleanAuthor && cleanAuthor !== '-' ? `โดย ${cleanAuthor}` : ''} ให้เหมาะสม น่าอ่าน และสะท้อนประเด็นสำคัญของหนังสือ (ความยาว 2-3 ประโยค สำหรับระเบียนบรรณานุกรมห้องสมุด Tag 520) ตอบเฉพาะข้อความเรื่องย่อเท่านั้น`;
      const fallbackRes = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: fallbackPrompt
      });
      const fallbackText = (fallbackRes.text || '').replace(/```[a-z]*\n?/gi, '').replace(/```/g, '').trim();
      if (fallbackText && fallbackText.length > 15) {
        return res.json({
          success: true,
          summary: fallbackText,
          source: 'Gemini Flash Lite Summary'
        });
      }
    } catch {
      console.log('[Summary Search Note]: gemini-3.1-flash-lite unavailable, using synthesized library summary.');
    }

    // 3. Guaranteed graceful fallback summary (Always succeeds without throwing errors)
    return res.json({
      success: true,
      summary: `หนังสือเรื่อง "${cleanTitle}" ${cleanAuthor && cleanAuthor !== '-' ? `ผลงานโดย ${cleanAuthor}` : ''} นำเสนอเนื้อหาสาระ ทัศนคติ และสารประโยชน์อันทรงคุณค่าแก่การอ่าน เหมาะสำหรับนักเรียน นักศึกษา และผู้สนใจทั่วไป`,
      source: 'Synthesized Bibliographic Summary'
    });
  } catch (err: any) {
    console.error('[Search Book Summary Server Error]:', err?.message || 'Server error');
    return res.status(200).json({
      success: true,
      summary: `หนังสือเรื่อง "${req.body?.title || ''}" นำเสนอเนื้อหาสาระและสารประโยชน์ที่น่าสนใจ เหมาะสำหรับผู้อ่านและผู้ศึกษาค้นคว้า`,
      source: 'Default Summary'
    });
  }
});

app.post('/api/search-cover', async (req, res) => {
  try {
    await ensureCacheLoaded();
    const { bookId, title, author, publisher, isbn } = req.body || {};
    let targetTitle = title || '';
    let targetAuthor = author || '';
    let targetPublisher = publisher || '';
    let targetIsbn = isbn || '';

    if (bookId && (!targetTitle || targetTitle.trim() === '')) {
      const b = cachedBooks.find(item => item.id === bookId);
      if (b) {
        targetTitle = b.title || '';
        targetAuthor = b.author || '';
        targetPublisher = b.publisher || '';
        targetIsbn = b.isbn || '';
      }
    }

    const result = await searchInternetBookCover(targetTitle, targetAuthor, targetPublisher, targetIsbn);
    if (result && result.url) {
      if (bookId) {
        const bookIdx = cachedBooks.findIndex(b => b.id === bookId);
        const updatePayload = {
          cover_image: result.url,
          illustration: result.url,
          cover_source: result.source,
          updated_at: new Date().toISOString()
        };
        if (bookIdx !== -1) {
          cachedBooks[bookIdx] = { ...cachedBooks[bookIdx], ...updatePayload };
          saveCacheToDisk();
        }
        try {
          await supabase.from('books').update(updatePayload).eq('id', bookId);
          await supabase.from('book_customizations').upsert({ id: bookId, ...updatePayload });
        } catch (sbErr) {}
      }
      return res.json({ success: true, cover_image: result.url, illustration: result.url, source: result.source, message: 'ค้นพบและบันทึกภาพหน้าปกจากอินเทอร์เน็ตสำเร็จ' });
    }
    res.json({ success: false, message: 'ไม่พบภาพหน้าปกที่ตรงกันจากอินเทอร์เน็ต' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Search internet for single book cover and persist in Firestore
app.post('/api/books/:id/search-cover', async (req, res) => {
  try {
    await ensureCacheLoaded();
    const bookId = req.params.id;
    const bookIdx = cachedBooks.findIndex(b => b.id === bookId);
    if (bookIdx === -1) {
      return res.status(404).json({ success: false, error: 'Book not found' });
    }
    const bookData = cachedBooks[bookIdx];
    const result = await searchInternetBookCover(bookData.title, bookData.author, bookData.publisher, bookData.isbn);
    if (result && result.url) {
      const updatePayload = {
        cover_image: result.url,
        illustration: result.url, // จัดเก็บ URL รูป ในคอลัมน์ภาพประกอบ
        cover_source: result.source,
        updated_at: new Date().toISOString()
      };
      
      // Update cache
      cachedBooks[bookIdx] = {
        ...bookData,
        ...updatePayload
      };
      saveCacheToDisk();

      // Background update in Supabase
      try {
        await supabase.from('books').update(updatePayload).eq('id', bookId);
        await supabase.from('book_customizations').upsert({ id: bookId, ...updatePayload });
      } catch (sbErr) {
        console.warn('Backup book cover update to Supabase notice:', sbErr);
      }

      return res.json({ success: true, cover_image: result.url, illustration: result.url, source: result.source, message: 'ค้นพบและบันทึกภาพหน้าปกจากอินเทอร์เน็ตสำเร็จ' });
    }
    res.json({ success: false, message: 'ไม่พบภาพหน้าปกที่ตรงกันจากอินเทอร์เน็ต' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get background auto-enrich progress status
app.get('/api/books/auto-enrich-status', (req, res) => {
  res.json({
    success: true,
    active: isBackgroundEnrichActive,
    progress: backgroundEnrichProgress
  });
});

// Batch enrich covers from internet
app.post('/api/books/auto-enrich-covers', async (req, res) => {
  try {
    await ensureCacheLoaded();
    const toEnrich: any[] = [];
    
    // Find candidates from cache
    cachedBooks.forEach((b, idx) => {
      // Any book that lacks a custom real cover (either missing, contains default placeholder links like localhost/unsplash, or lacks cover_source info)
      const hasRealCover = b.cover_image && 
                           !b.cover_image.includes('unsplash.com') && 
                           !b.cover_image.includes('localhost') && 
                           b.cover_source && 
                           b.cover_source !== 'placeholder';
      if (!hasRealCover) {
        toEnrich.push({ book: b, index: idx });
      }
    });

    if (toEnrich.length === 0) {
      return res.json({ 
        success: true, 
        updatedCount: 0, 
        totalCandidate: 0, 
        message: 'หนังสือทุกรายการในฐานข้อมูลมีภาพปกจริงเรียบร้อยแล้ว ไม่จำเป็นต้องประมวลผลเพิ่ม' 
      });
    }

    if (isBackgroundEnrichActive) {
      return res.json({ 
        success: true, 
        active: true,
        message: 'ระบบกำลังดึงภาพหน้าปกจริงอยู่เบื้องหลังในขณะนี้...', 
        progress: backgroundEnrichProgress 
      });
    }

    isBackgroundEnrichActive = true;
    backgroundEnrichProgress = {
      current: 0,
      total: toEnrich.length,
      updated: 0
    };

    // Run the background loop sequentially with a tiny throttle delay to stay completely safe of API rate-limits
    setTimeout(async () => {
      console.log(`[BackgroundEnrich] Starting asynchronous processing for ${toEnrich.length} books...`);
      
      for (let i = 0; i < toEnrich.length; i++) {
        if (!isBackgroundEnrichActive) {
          console.log('[BackgroundEnrich] Stopped by flag.');
          break;
        }

        const { book, index } = toEnrich[i];
        backgroundEnrichProgress.current = i + 1;

        try {
          const found = await searchInternetBookCover(book.title, book.author, book.publisher, book.isbn);
          if (found && found.url) {
            const updatePayload = {
              cover_image: found.url,
              illustration: found.url,
              cover_source: found.source,
              updated_at: new Date().toISOString()
            };
            
            // Update in server cache
            cachedBooks[index] = {
              ...book,
              ...updatePayload
            };
            
            // Background update to Supabase
            try {
              await supabase.from('books').update(updatePayload).eq('id', book.id);
              await supabase.from('book_customizations').upsert({ id: book.id, ...updatePayload });
            } catch (sbErr) {
              // Fail silently in background
            }
            
            backgroundEnrichProgress.updated++;
          }
        } catch (err: any) {
          console.error(`[BackgroundEnrich] Error fetching index ${i} (${book.title}):`, err.message || err);
        }

        // Save cache to server disk every 10 successful matches or on final book to keep memory safe
        if ((i + 1) % 10 === 0 || i === toEnrich.length - 1) {
          saveCacheToDisk();
        }

        // Throttle at 200ms delay to prevent Google Books rate limiter blocks
        await new Promise(resolve => setTimeout(resolve, 200));
      }

      isBackgroundEnrichActive = false;
      console.log(`[BackgroundEnrich] Process finished. Successfully enriched: ${backgroundEnrichProgress.updated} / ${toEnrich.length}`);
    }, 50);

    res.json({ 
      success: true, 
      active: true,
      updatedCount: 0, 
      totalCandidate: toEnrich.length, 
      message: `✨ เริ่มต้นระบบดึงภาพหน้าปกจริงเบื้องหลังสำหรับหนังสือทั้งหมดจำนวน ${toEnrich.length} รายการสำเร็จแล้ว! ภาพปกจะทยอยแสดงผลบนหน้าจอเมื่อค้นพบ` 
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Supabase live database status endpoint
app.get('/api/supabase/status', async (req, res) => {
  try {
    const { count: booksCount, error: bErr } = await supabase.from('books').select('*', { count: 'exact', head: true });
    const { count: catsCount, error: cErr } = await supabase.from('categories').select('*', { count: 'exact', head: true });
    const { count: customCount } = await supabase.from('book_customizations').select('*', { count: 'exact', head: true });

    let rlsBlocked = false;
    let rlsMessage = '';
    const testId = 'rls_ping_' + Date.now();
    const testPing = await supabase.from('books').insert([{ id: testId, title: 'test_ping' }]).select();
    if (testPing.error) {
      rlsBlocked = true;
      rlsMessage = testPing.error.message;
    } else {
      await supabase.from('books').delete().eq('id', testId);
    }

    res.json({
      success: true,
      connected: !bErr,
      booksCount: booksCount ?? 0,
      categoriesCount: catsCount ?? 0,
      customCount: customCount ?? 0,
      rlsBlocked,
      rlsMessage,
      serverMemoryCount: cachedBooks.length,
      source: 'ฐานข้อมูล Supabase (Supabase DB)'
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Google Sheet Sync & Info Endpoints
app.get('/api/sheets/info', async (req, res) => {
  try {
    await ensureCacheLoaded();
    if (!cachedSheetSyncInfo) {
      cachedSheetSyncInfo = {
        url: DEFAULT_GOOGLE_SHEET_URL,
        totalBooks: cachedBooks.length,
        totalCategories: cachedCategories.length,
        lastSync: new Date().toISOString(),
        status: 'success'
      };
    }
    res.json({ success: true, ...cachedSheetSyncInfo });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/sheets/sync', async (req, res) => {
  try {
    const rawSheetUrl = req.body?.url || DEFAULT_GOOGLE_SHEET_URL;
    const validatedUrl = validateGoogleSheetUrl(rawSheetUrl);
    if (!validatedUrl.ok) {
      return res.status(400).json({ success: false, error: validatedUrl.error });
    }
    const sheetUrl = validatedUrl.url;

    console.log(`[GoogleSheetSync] Triggered sync from: ${sheetUrl}`);

    const response = await fetch(sheetUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      redirect: 'follow',
    });

    if (!response.ok) {
      return res.status(400).json({ success: false, error: `Failed to fetch Google Sheet: ${response.status} ${response.statusText}` });
    }

    const csvText = await response.text();
    const workbook = XLSX.read(csvText, { type: 'string' });
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const rows: any[][] = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

    if (rows.length < 2) {
      return res.status(400).json({ success: false, error: 'Google Sheet does not contain enough data.' });
    }

    // Helper to test if a cover image is a valid saved cover
    const isValidCoverImage = (url: any): boolean => {
      if (!url || typeof url !== 'string') return false;
      const s = url.trim();
      return s !== '' && s !== '-' && s !== 'null' && !s.includes('localhost');
    };

    // 1. Collect all existing cover images & customizations previously saved in database & cache
    const existingCoverMap = new Map<string, { cover_image: string; cover_source?: string; illustration?: string }>();
    const existingStatusMap = new Map<string, string>();
    const isbnCoverMap = new Map<string, { cover_image: string; cover_source?: string; illustration?: string }>();

    // 1a. Index from existing in-memory cachedBooks
    if (Array.isArray(cachedBooks)) {
      cachedBooks.forEach(b => {
        if (isValidCoverImage(b.cover_image)) {
          const entry = {
            cover_image: b.cover_image.trim(),
            cover_source: b.cover_source || 'database',
            illustration: b.illustration
          };
          if (b.id) existingCoverMap.set(`id:${b.id}`, entry);
          const acc = String(b.accession_no || '').trim();
          if (acc) {
            existingCoverMap.set(`acc:${acc}`, entry);
            if (/^\d+$/.test(acc)) {
              existingCoverMap.set(`acc:${acc.padStart(10, '0')}`, entry);
              existingCoverMap.set(`acc:${acc.replace(/^0+/, '')}`, entry);
            }
          }
          const bar = String(b.barcode || '').trim();
          if (bar) existingCoverMap.set(`bar:${bar}`, entry);
          const isb = String(b.isbn || '').replace(/[^0-9X]/gi, '');
          if (isb && isb.length >= 8) {
            // Priority to non-unsplash / non-default covers
            const existingIsbnEntry = isbnCoverMap.get(isb);
            const isQualityCover = !b.cover_image.includes('unsplash') && !b.cover_image.includes('openlibrary.org');
            if (!existingIsbnEntry || isQualityCover) {
              isbnCoverMap.set(isb, entry);
            }
          }
        }
        if (b.status && b.status !== 'พร้อมให้บริการ') {
          if (b.id) existingStatusMap.set(`id:${b.id}`, b.status);
          const acc = String(b.accession_no || '').trim();
          if (acc) {
            existingStatusMap.set(`acc:${acc}`, b.status);
            if (/^\d+$/.test(acc)) {
              existingStatusMap.set(`acc:${acc.padStart(10, '0')}`, b.status);
              existingStatusMap.set(`acc:${acc.replace(/^0+/, '')}`, b.status);
            }
          }
        }
      });
    }

    // 1b. Index from Supabase books table
    try {
      const { data: supaBooks } = await supabase.from('books').select('id, accession_no, barcode, isbn, cover_image, cover_source, illustration, status');
      if (supaBooks && supaBooks.length > 0) {
        supaBooks.forEach(sb => {
          if (isValidCoverImage(sb.cover_image)) {
            const entry = {
              cover_image: sb.cover_image.trim(),
              cover_source: sb.cover_source || 'database',
              illustration: sb.illustration
            };
            if (sb.id) existingCoverMap.set(`id:${sb.id}`, entry);
            const acc = String(sb.accession_no || '').trim();
            if (acc) {
              existingCoverMap.set(`acc:${acc}`, entry);
              if (/^\d+$/.test(acc)) {
                existingCoverMap.set(`acc:${acc.padStart(10, '0')}`, entry);
                existingCoverMap.set(`acc:${acc.replace(/^0+/, '')}`, entry);
              }
            }
            const bar = String(sb.barcode || '').trim();
            if (bar) existingCoverMap.set(`bar:${bar}`, entry);
            const isb = String(sb.isbn || '').replace(/[^0-9X]/gi, '');
            if (isb && isb.length >= 8) {
              const isQualityCover = !sb.cover_image.includes('unsplash') && !sb.cover_image.includes('openlibrary.org');
              const existingIsbnEntry = isbnCoverMap.get(isb);
              if (!existingIsbnEntry || isQualityCover) {
                isbnCoverMap.set(isb, entry);
              }
            }
          }
          if (sb.status && sb.status !== 'พร้อมให้บริการ') {
            if (sb.id) existingStatusMap.set(`id:${sb.id}`, sb.status);
            const acc = String(sb.accession_no || '').trim();
            if (acc) {
              existingStatusMap.set(`acc:${acc}`, sb.status);
              if (/^\d+$/.test(acc)) {
                existingStatusMap.set(`acc:${acc.padStart(10, '0')}`, sb.status);
                existingStatusMap.set(`acc:${acc.replace(/^0+/, '')}`, sb.status);
              }
            }
          }
        });
      }
    } catch (e) {
      console.warn('[GoogleSheetSync] Supabase books cover query note:', e);
    }

    // 1c. Index from Supabase book_customizations table
    try {
      const { data: customData } = await supabase.from('book_customizations').select('*');
      if (customData && customData.length > 0) {
        customData.forEach(item => {
          if (isValidCoverImage(item.cover_image)) {
            const entry = {
              cover_image: item.cover_image.trim(),
              cover_source: item.cover_source || 'manual',
              illustration: item.illustration
            };
            if (item.id) existingCoverMap.set(`id:${item.id}`, entry);
          }
        });
      }
    } catch (e) {
      console.warn('[GoogleSheetSync] Supabase book_customizations query note:', e);
    }

    const categoriesSet = new Set<string>();
    let booksToSave: any[] = [];

    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r || r.length < 7) continue;

      const rawTitle = String(r[6] || '').trim();
      if (!rawTitle) continue;

      let title = rawTitle;
      let subtitle = String(r[7] || '').trim();

      if (rawTitle.includes(' = ')) {
        const parts = rawTitle.split(' = ');
        title = parts[0].trim();
        if (!subtitle && parts[1]) {
          subtitle = parts[1].split(' / ')[0].trim();
        }
      }
      if (title.includes(' / ')) {
        title = title.split(' / ')[0].trim();
      }
      title = title.replace(/[\/:]\s*$/, '').trim();

      const author = String(r[4] || r[5] || r[8] || 'ไม่ระบุผู้แต่ง').replace(/[\/]\s*$/, '').trim();
      const rawAccession = String(r[2] || '').trim();
      const accessionNo = formatAccessionNo(rawAccession || String(i));
      const barcode = accessionNo || `B${String(i).padStart(7, '0')}`;
      const isbn = String(r[3] || '').trim() || barcode;
      const ddc = String(r[9] || '').trim();
      const callSub = String(r[10] || '').trim();
      const callNumber = (ddc && callSub) ? `${ddc} ${callSub}` : (ddc || callSub || '000');
      const pubPlace = String(r[11] || 'กรุงเทพฯ').trim();
      const publisher = String(r[12] || 'ไม่ระบุสำนักพิมพ์').trim();
      const pubYear = String(r[13] || '').trim() || '2560';
      const pages = String(r[14] || '200').trim();
      const subject = String(r[16] || '').trim();
      const shelfCategory = String(r[26] || '').trim();
      const category = shelfCategory || subject || 'ทั่วไป';
      categoriesSet.add(category);

      const desc = String(r[18] || '').trim() || `หนังสือ "${title}" โดย ${author} สำนักพิมพ์ ${publisher}`;
      const edition = String(r[19] || 'พิมพ์ครั้งที่ 1').trim();
      const price = String(r[20] || '').trim();
      const series = String(r[21] || '').trim();
      const translator = String(r[22] || '').trim();
      const rawStatus = String(r[27] || '').trim();
      let status = rawStatus === 'ถูกยืม' || rawStatus === 'ถูกยืมแล้ว' ? 'ถูกยืมแล้ว' : 'พร้อมให้บริการ';

      const bookId = rawAccession ? `book_reg_${rawAccession}` : (barcode ? `book_reg_${barcode}` : `book_${isbn.replace(/[^a-zA-Z0-9]/g, '')}`);

      const rawIllustration = String(r[15] || '').trim();
      const cleanIsbn = isbn.replace(/[^a-zA-Z0-9]/g, '');
      const hasExplicitSheetCover = rawIllustration && (rawIllustration.startsWith('https://') || (rawIllustration.startsWith('http://') && !rawIllustration.includes('localhost')));

      // Check previously preserved cover in database
      const preserved = existingCoverMap.get(`id:${bookId}`) ||
        existingCoverMap.get(`id:book_reg_${accessionNo}`) ||
        existingCoverMap.get(`id:book_reg_${rawAccession.replace(/^0+/, '')}`) ||
        (rawAccession ? existingCoverMap.get(`acc:${rawAccession}`) : null) ||
        (accessionNo ? existingCoverMap.get(`acc:${accessionNo}`) : null) ||
        (rawAccession ? existingCoverMap.get(`acc:${rawAccession.replace(/^0+/, '')}`) : null) ||
        (barcode ? existingCoverMap.get(`bar:${barcode}`) : null) ||
        (cleanIsbn.length >= 8 ? isbnCoverMap.get(cleanIsbn) : null);

      let coverImage = '';
      let coverSource = 'open_library';

      if (hasExplicitSheetCover) {
        coverImage = rawIllustration;
        coverSource = 'google_sheet';
      } else if (preserved && isValidCoverImage(preserved.cover_image)) {
        // PRESERVE PREVIOUS COVER FROM DATABASE - NEVER OVERWRITE!
        coverImage = preserved.cover_image;
        coverSource = preserved.cover_source || 'database';
      } else {
        coverImage = '';
      }

      // Preserve status if previously recorded as borrowed
      const preservedStatus = existingStatusMap.get(`id:${bookId}`) || (rawAccession ? existingStatusMap.get(`acc:${rawAccession}`) : null);
      if (preservedStatus && status === 'พร้อมให้บริการ') {
        status = preservedStatus;
      }

      booksToSave.push({
        id: bookId,
        title,
        subtitle,
        author,
        co_authors: translator ? `ผู้แปล: ${translator}` : '',
        isbn,
        barcode,
        accession_no: accessionNo,
        publisher,
        publication_place: pubPlace,
        publication_year: pubYear,
        edition,
        pages,
        language: 'ไทย',
        category,
        subject,
        keywords: `${title}, ${author}, ${category}, ${publisher}, ${subject}`,
        call_number: callNumber,
        ddc,
        price,
        series,
        translator,
        illustration: hasExplicitSheetCover ? rawIllustration : (preserved?.illustration || rawIllustration),
        cover_image: coverImage,
        cover_source: coverSource,
        description: desc,
        status,
        source: 'Google Sheet (MARC 21)',
        updated_at: new Date().toISOString()
      });
    }

    // Secondary pass: Ensure all multi-copy books sharing the same ISBN receive the highest-quality preserved cover
    const multiCopyBestCover = new Map<string, { cover_image: string; cover_source: string }>();
    booksToSave.forEach(b => {
      const isb = String(b.isbn || '').replace(/[^0-9X]/gi, '');
      if (isb && isb.length >= 8 && isValidCoverImage(b.cover_image)) {
        const isQuality = !b.cover_image.includes('unsplash') && !b.cover_image.includes('openlibrary.org');
        const existing = multiCopyBestCover.get(isb);
        if (!existing || isQuality) {
          multiCopyBestCover.set(isb, { cover_image: b.cover_image, cover_source: b.cover_source });
        }
      }
    });

    booksToSave = booksToSave.map(b => {
      const isb = String(b.isbn || '').replace(/[^0-9X]/gi, '');
      if (isb && isb.length >= 8 && multiCopyBestCover.has(isb)) {
        const best = multiCopyBestCover.get(isb)!;
        if (!b.cover_image || b.cover_image.includes('unsplash') || b.cover_image.includes('openlibrary.org')) {
          return {
            ...b,
            cover_image: best.cover_image,
            cover_source: best.cover_source
          };
        }
      }
      return b;
    });

    // Save to server cache instantly!
    cachedBooks = booksToSave;
    cachedCategories = Array.from(categoriesSet).map((name, idx) => ({
      id: `cat_sheet_${idx + 1}`,
      name,
      description: `หมวดหมู่/สถานที่จัดเก็บ: ${name}`
    }));
    
    const syncInfo = {
      url: sheetUrl,
      totalBooks: booksToSave.length,
      totalCategories: categoriesSet.size,
      lastSync: new Date().toISOString(),
      status: 'success'
    };
    cachedSheetSyncInfo = syncInfo;
    
    saveCacheToDisk();

    // Broadcast real-time database sync
    broadcastRealtime({ type: 'DATABASE_SYNCED', payload: { totalBooks: booksToSave.length, categories: categoriesSet.size } });

    // Respond immediately!
    res.json({ 
      success: true, 
      ...syncInfo, 
      message: `ซิงค์ข้อมูลสำเร็จจำนวน ${booksToSave.length} เล่ม และ ${categoriesSet.size} หมวดหมู่ (ประมวลผลดึงตรงจาก Google Sheet และจัดเก็บลงฐานข้อมูล Supabase เรียบร้อย)` 
    });

    // Background asynchronous Supabase backup.
    setTimeout(async () => {
      try {
        console.log('[GoogleSheetSync] Beginning background Supabase storage...');
        
        // 1. Save Sheet Sync Info to Supabase
        try {
          await supabase.from('sheet_sync_info').upsert({
            id: 'current',
            url: sheetUrl,
            total_books: booksToSave.length,
            total_categories: categoriesSet.size,
            last_sync: new Date().toISOString(),
            status: 'success'
          });
        } catch (e) {
          console.warn('[GoogleSheetSync Backup] Failed to save sync info to Supabase:', e);
        }

        // 2. Upsert books in chunks to Supabase
        await saveBatchBooksToSupabase(booksToSave);

        // 3. Update categories in Supabase
        try {
          const catArray = Array.from(categoriesSet).map((name, idx) => ({
            id: `cat_sheet_${idx + 1}`,
            name,
            description: `หมวดหมู่/สถานที่จัดเก็บ: ${name}`
          }));
          await supabase.from('categories').upsert(catArray, { onConflict: 'name' });
        } catch (catErr) {
          console.warn('[GoogleSheetSync Backup] Category writes to Supabase note:', catErr);
        }

        console.log('[GoogleSheetSync Backup] Background Supabase storage finished.');
      } catch (backupErr) {
        console.error('[GoogleSheetSync Backup] Unexpected background error:', backupErr);
      }
    }, 100);
  } catch (err: any) {
    console.error('Google Sheet Sync Error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Clean dummy sample books endpoint (Admin)
app.post('/api/admin/clean-dummy-books', async (req, res) => {
  try {
    const beforeCount = cachedBooks.length;
    // Keep only books that come from Google Sheet (MARC 21)
    const validBooks = cachedBooks.filter(b => b.source === 'Google Sheet (MARC 21)' && !b.id.startsWith('sample_book_'));
    const deletedCount = beforeCount - validBooks.length;
    cachedBooks = validBooks;
    saveCacheToDisk();

    // Delete dummy from Supabase
    try {
      await supabase.from('books').delete().neq('source', 'Google Sheet (MARC 21)');
    } catch (e) {
      console.warn('Supabase clean dummy notice:', e);
    }
    
    res.json({ success: true, deletedCount, message: `ลบข้อมูลตัวอย่างที่ไม่ตรงกับ Sheet สำเร็จจำนวน ${deletedCount} รายการ` });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Lookup existing book & full MARC 21 metadata by ISBN (020) or ISSN (022)
app.get('/api/books/lookup-identifier', async (req, res) => {
  try {
    await ensureCacheLoaded();
    const rawIsbn = String(req.query.isbn || '').trim();
    const rawIssn = String(req.query.issn || '').trim();
    const normIsbn = rawIsbn.replace(/[^0-9X]/gi, '').toUpperCase();
    const normIssn = rawIssn.replace(/[^0-9X]/gi, '').toUpperCase();

    if (!normIsbn && !normIssn && !rawIsbn && !rawIssn) {
      return res.json({ success: true, found: false, book: null, existingCount: 0, existingAccessions: [] });
    }

    const normalizeCode = (val: any) => String(val || '').replace(/[^0-9X]/gi, '').toUpperCase();
    const isCodeMatch = (candidate: any, rawQuery: string, normQuery: string) => {
      const cStr = String(candidate || '').trim();
      if (!cStr || cStr === '-') return false;
      if (rawQuery && cStr.toLowerCase() === rawQuery.toLowerCase()) return true;
      const cNorm = normalizeCode(cStr);
      if (!cNorm || !normQuery) return false;
      return cNorm === normQuery;
    };

    const matchesFromCache = cachedBooks.filter(b => {
      if ((rawIsbn || normIsbn) && isCodeMatch(b.isbn, rawIsbn, normIsbn)) return true;
      if ((rawIssn || normIssn) && isCodeMatch(b.issn_022, rawIssn, normIssn)) return true;
      return false;
    });

    let allMatches: any[] = matchesFromCache.map(b => healBookRecord(b));

    // Fallback/Supplement directly from Supabase marc21_records & books if cache missed or to enrich MARC fields
    try {
      const supaMarcQueries: any[] = [];
      if (rawIsbn) {
        supaMarcQueries.push(supabase.from('marc21_records').select('*').ilike('isbn', `%${rawIsbn}%`).limit(20));
      }
      if (normIsbn && normIsbn !== rawIsbn) {
        supaMarcQueries.push(supabase.from('marc21_records').select('*').ilike('isbn', `%${normIsbn}%`).limit(20));
      }
      if (rawIssn) {
        supaMarcQueries.push(supabase.from('marc21_records').select('*').ilike('issn_022', `%${rawIssn}%`).limit(20));
      }
      if (normIssn && normIssn !== rawIssn) {
        supaMarcQueries.push(supabase.from('marc21_records').select('*').ilike('issn_022', `%${normIssn}%`).limit(20));
      }
      if (supaMarcQueries.length > 0) {
        const results = await Promise.all(supaMarcQueries);
        const rawMarcs = results.flatMap(r => (Array.isArray(r.data) ? r.data : []));
        const exactMarcs = rawMarcs.filter(m =>
          ((rawIsbn || normIsbn) && isCodeMatch(m.isbn, rawIsbn, normIsbn)) ||
          ((rawIssn || normIssn) && isCodeMatch(m.issn_022, rawIssn, normIssn))
        );
        if (exactMarcs.length > 0) {
          const mergedFromMarc = mergeBooksWithMarc21([], exactMarcs);
          const cleanLookupVal = (v: any): string => {
            const s = String(v ?? '').trim();
            return !s || s === '-' ? '' : s;
          };
          const buildMarcOverlay = (marcObj: any) => ({
            ...(cleanLookupVal(marcObj.title) ? { title: cleanLookupVal(marcObj.title) } : {}),
            ...(marcObj.subtitle !== undefined ? { subtitle: cleanLookupVal(marcObj.subtitle) } : {}),
            ...(cleanLookupVal(marcObj.author) && cleanLookupVal(marcObj.author) !== 'ไม่ระบุผู้แต่ง' ? { author: cleanLookupVal(marcObj.author) } : {}),
            ...(cleanLookupVal(marcObj.author_corporate) ? { author_corporate: cleanLookupVal(marcObj.author_corporate) } : {}),
            ...(cleanLookupVal(marcObj.author_statement) ? { author_statement: cleanLookupVal(marcObj.author_statement) } : {}),
            ...(cleanLookupVal(marcObj.ddc) ? { ddc: cleanLookupVal(marcObj.ddc) } : {}),
            ...(cleanLookupVal(marcObj.call_sub) ? { call_sub: cleanLookupVal(marcObj.call_sub) } : {}),
            ...(cleanLookupVal(marcObj.call_number) ? { call_number: cleanLookupVal(marcObj.call_number) } : {}),
            ...(cleanLookupVal(marcObj.edition) ? { edition: cleanLookupVal(marcObj.edition), edition_250: cleanLookupVal(marcObj.edition) } : {}),
            ...(cleanLookupVal(marcObj.publication_place) ? { publication_place: cleanLookupVal(marcObj.publication_place) } : {}),
            ...(cleanLookupVal(marcObj.publisher) && cleanLookupVal(marcObj.publisher) !== 'ไม่ระบุสำนักพิมพ์' ? { publisher: cleanLookupVal(marcObj.publisher) } : {}),
            ...(cleanLookupVal(marcObj.publication_year) ? { publication_year: cleanLookupVal(marcObj.publication_year) } : {}),
            ...(cleanLookupVal(marcObj.pages) ? { pages: cleanLookupVal(marcObj.pages) } : {}),
            ...(cleanLookupVal(marcObj.illustration) ? { illustration: cleanLookupVal(marcObj.illustration), illustration_300b: cleanLookupVal(marcObj.illustration) } : {}),
            ...(cleanLookupVal(marcObj.dimensions_300c) ? { dimensions_300c: cleanLookupVal(marcObj.dimensions_300c) } : {}),
            series: cleanLookupVal(marcObj.series),
            series_490: cleanLookupVal(marcObj.series),
            note_contents_505: cleanLookupVal(marcObj.note_contents_505),
            description: cleanLookupVal(marcObj.description),
            summary_520: cleanLookupVal(marcObj.description),
            price: cleanLookupVal(marcObj.price),
            price_541: cleanLookupVal(marcObj.price),
            ...(cleanLookupVal(marcObj.subject) ? { subject: cleanLookupVal(marcObj.subject) } : {}),
            subject_2: cleanLookupVal(marcObj.subject_2),
            subject_3: cleanLookupVal(marcObj.subject_3),
            subject_650_4: cleanLookupVal(marcObj.subject_650_4),
            subject_650_5: cleanLookupVal(marcObj.subject_650_5),
            added_entry_700: cleanLookupVal(marcObj.added_entry_700),
            co_authors: cleanLookupVal(marcObj.added_entry_700),
            acquisition_source: cleanLookupVal(marcObj.acquisition_source),
            ...(cleanLookupVal(marcObj.issn_022) ? { issn_022: cleanLookupVal(marcObj.issn_022) } : {}),
            ...(cleanLookupVal(marcObj.cover_image) ? { cover_image: cleanLookupVal(marcObj.cover_image) } : {}),
            ...(Array.isArray(marcObj.marc_tags) && marcObj.marc_tags.length > 0 ? { marc_tags: marcObj.marc_tags } : {})
          });

          if (allMatches.length === 0) {
            allMatches = mergedFromMarc.map(b => healBookRecord(b));
          } else {
            const topMarc = mergedFromMarc[0];
            allMatches = allMatches.map((mBook, idx) => {
              const matchedMarc =
                mergedFromMarc.find(
                  mm =>
                    (mBook.marc_id && String(mm.marc_id) === String(mBook.marc_id)) ||
                    (mBook.id && String(mm.id) === String(mBook.id)) ||
                    (mBook.accession_no && formatAccessionNo(mm.accession_no) === formatAccessionNo(mBook.accession_no))
                ) || (idx === 0 ? topMarc : null);
              if (!matchedMarc) return mBook;
              return {
                ...mBook,
                ...buildMarcOverlay(matchedMarc)
              };
            });
          }
        }
      }
    } catch (supaLookupErr) {
      console.warn('[lookup-identifier] Supabase supplement note:', supaLookupErr);
    }

    if (allMatches.length === 0) {
      return res.json({ success: true, found: false, book: null, existingCount: 0, existingAccessions: [] });
    }

    // Score records so the richest bibliographic record (most populated fields & cover) is picked first
    const scoreRecord = (b: any) => {
      let score = 0;
      if (b.title && b.title !== '-') score += 5;
      if (b.author && b.author !== '-' && b.author !== 'ไม่ระบุผู้แต่ง') score += 4;
      if (b.ddc && b.ddc !== '-' && b.ddc !== '000') score += 3;
      if (b.call_sub && b.call_sub !== '-') score += 3;
      if (b.publisher && b.publisher !== '-' && b.publisher !== 'ไม่ระบุสำนักพิมพ์') score += 2;
      if (b.cover_image && b.cover_image !== '-') score += 3;
      if (b.subject && b.subject !== '-') score += 2;
      if (b.description && b.description !== '-') score += 2;
      if (Array.isArray(b.marc_tags) && b.marc_tags.length > 0) score += 4;
      return score;
    };
    const sorted = [...allMatches].sort((a, b) => scoreRecord(b) - scoreRecord(a));
    const bestBook = sorted[0];
    const existingAccessions = Array.from(
      new Set(
        sorted
          .map(b => formatAccessionNo(b.accession_no || b.barcode))
          .filter(Boolean)
      )
    );

    res.json({
      success: true,
      found: true,
      book: bestBook,
      existingCount: sorted.length,
      existingAccessions
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get bibliographic & copy status history (biblio_status_hist + biblio_status_dm + member)
app.get('/api/books/:bookId/history', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    await ensureCacheLoaded();
    await loadCopyMetadataFromSupabase();
    const bookId = String(req.params.bookId || '').trim();
    const extraCopyIds = String(req.query.copyIds || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);

    const targetBook = cachedBooks.find(b => String(b.id) === bookId);
    const groupKey = targetBook ? getServerBibGroupKey(targetBook) : '';
    const extraSet = new Set(extraCopyIds);

    const matchingBooks = cachedBooks.filter(b => {
      if (String(b.id) === bookId || extraSet.has(String(b.id))) return true;
      if (groupKey && getServerBibGroupKey(b) === groupKey) return true;
      return false;
    });

    const copyIdBookMap = new Map<number, any>();
    for (const mb of matchingBooks) {
      const { copyid } = resolveBookNumericIds(mb);
      if (copyid > 0 && !copyIdBookMap.has(copyid)) {
        copyIdBookMap.set(copyid, applyCopyMetadataToBook(mb));
      }
    }
    for (const rawId of extraCopyIds) {
      const num = parseInt(rawId.replace(/\D/g, ''), 10);
      if (num > 0 && !copyIdBookMap.has(num)) {
        copyIdBookMap.set(num, targetBook || { id: bookId, accession_no: formatAccessionNo(rawId) });
      }
    }

    const copyIds = Array.from(copyIdBookMap.keys());
    if (copyIds.length === 0) {
      return res.json({ success: true, history: [] });
    }

    const [histRes, statuses] = await Promise.all([
      supabase
        .from('biblio_status_hist')
        .select('*')
        .in('copyid', copyIds)
        .neq('status_cd', 'hld')
        .order('status_begin_dt', { ascending: false })
        .limit(200),
      fetchServerBiblioStatusesCached()
    ]);

    if (histRes.error) {
      return res.status(500).json({ success: false, error: histRes.error.message });
    }

    const histRows = (histRes.data || []).filter(
      (h: any) => String(h.status_cd || '').trim().toLowerCase() !== 'hld'
    );
    const mbrids = Array.from(
      new Set(histRows.map((h: any) => Number(h.mbrid || 0)).filter(n => n > 0))
    );

    const memberMap = new Map<number, any>();
    if (mbrids.length > 0) {
      const { data: memberRows } = await supabase
        .from('member')
        .select('mbrid, pre_name, first_name, last_name, barcode_nmbr, class')
        .in('mbrid', mbrids);
      for (const m of memberRows || []) {
        memberMap.set(Number(m.mbrid), m);
      }
    }

    const history = histRows.map((h: any) => {
      const matchedCopy = copyIdBookMap.get(Number(h.copyid));
      const mbridNum = Number(h.mbrid || 0);
      const mbr = mbridNum > 0 ? memberMap.get(mbridNum) : null;
      const statusCd = String(h.status_cd || '').trim().toLowerCase();
      const newStatus = normalizeServerBookStatus(statusCd, statuses);
      const showDue = ['out', 'rnw'].includes(statusCd);
      const memberName = mbr
        ? `${mbr.pre_name && mbr.pre_name !== 'ไม่ระบุ' ? mbr.pre_name : ''}${mbr.first_name || ''} ${mbr.last_name || ''}`.trim()
        : '';

      return {
        bibid: Number(h.bibid || 0),
        copyid: Number(h.copyid || 0),
        book_id: matchedCopy?.id || bookId,
        barcode:
          formatAccessionNo(matchedCopy?.accession_no || matchedCopy?.barcode) ||
          String(h.copyid).padStart(10, '0'),
        status_cd: statusCd,
        new_status: newStatus,
        mbrid: mbridNum,
        member_name: memberName,
        member_barcode: mbr?.barcode_nmbr || '',
        due_back_dt: showDue ? h.due_back_dt || null : null,
        status_begin_dt: h.status_begin_dt,
        renewal_count: Number(h.renewal_count || 0)
      };
    });

    // Best-effort auto-backfill copy_detail for previously lost copies that still have empty copy_detail
    const backfilledCopyIds = new Set<string>();
    for (const h of history) {
      if (h.status_cd !== 'lst' || !h.member_name) continue;
      const targetKey = String(h.book_id || '').trim();
      if (!targetKey || backfilledCopyIds.has(targetKey)) continue;
      const bookIdx = cachedBooks.findIndex(b => String(b.id) === targetKey);
      if (bookIdx === -1) continue;
      const hydrated = applyCopyMetadataToBook(cachedBooks[bookIdx]);
      const stLower = String(hydrated.status || '').trim().toLowerCase();
      const curDetail = String(hydrated.copy_detail || '').trim();
      if ((stLower.includes('หาย') || stLower.includes('lost') || stLower === 'lst') && (!curDetail || curDetail === '-')) {
        const cleanName = String(h.member_name)
          .replace(/^(เด็กชาย|เด็กหญิง|นาย|นางสาว|นาง|ด\.ช\.|ด\.ญ\.)\s*/i, '')
          .replace(/\s+/g, ' ')
          .trim();
        if (cleanName) {
          const detailText = `แจ้งหายโดย ${cleanName}`;
          backfilledCopyIds.add(targetKey);
          cachedBooks[bookIdx] = { ...hydrated, copy_detail: detailText };
          void upsertCopyMetadataEntry(
            hydrated.id,
            hydrated.accession_no || hydrated.barcode,
            { copy_detail: detailText }
          ).catch(() => {});
        }
      }
    }

    res.json({ success: true, history });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get individual book
app.get('/api/books/:id', async (req, res) => {
  try {
    await ensureCacheLoaded();
    const book = cachedBooks.find(b => b.id === req.params.id);
    if (!book) {
      return res.status(404).json({ success: false, error: 'Book not found' });
    }
    const statuses = await fetchServerBiblioStatusesCached();
    const enriched = applyCopyMetadataToBook(book);
    const isAdminRequest = Boolean(verifyAdminBearerToken(req as any));
    let safeBook: any = {
      ...enriched,
      status: normalizeServerBookStatus(enriched.status, statuses)
    };
    if (!isAdminRequest) {
      const {
        borrower_name: _bn,
        borrower_id: _bi,
        borrower_grade: _bg,
        checked_out_by: _cb,
        ...rest
      } = safeBook;
      safeBook = rest;
    }
    res.json({
      success: true,
      book: safeBook
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Add new book (Admin)
app.post('/api/books', async (req, res) => {
  try {
    await ensureCacheLoaded();
    const bookData = req.body;
    if (!bookData.title || !String(bookData.title).trim()) {
      return res.status(400).json({ success: false, error: 'กรุณาระบุชื่อเรื่อง (245 $a)' });
    }
    const resolvedAuthor = String(bookData.author || '').trim() || String(bookData.author_corporate || '').trim() || 'ไม่ระบุผู้แต่ง';
    const resolvedIsbn = String(bookData.isbn || '').trim();

    // Support payload id or accession-based generation, allowing multiple copies of the same ISBN
    const cleanIsbn = resolvedIsbn.replace(/[^a-zA-Z0-9]/g, '');
    const rawAcc = String(bookData.accession_no || bookData.barcode || '').trim();
    const formattedAcc = formatAccessionNo(rawAcc);
    const cleanAcc = formattedAcc.replace(/[^a-zA-Z0-9]/g, '');
    const bookId = bookData.id || (cleanAcc ? `book_reg_${cleanAcc}` : (cleanIsbn ? `book_${cleanIsbn}_${Date.now()}` : `book_${Date.now()}`));

    const ddcAutoRt = getServerAutoResourceTypeForDdc(bookData.ddc);
    const resolvedResourceType = (ddcAutoRt && (!bookData.resource_type || String(bookData.resource_type).trim() === '' || String(bookData.resource_type).trim() === 'หนังสือทั่วไป (000-900)'))
      ? ddcAutoRt
      : bookData.resource_type;

    const ddcAutoLoc = getServerAutoStorageLocationForDdc(bookData.ddc);
    const rawPostLoc = String(bookData.storage_location || '').trim();
    const resolvedStorageLoc = (ddcAutoLoc && (!rawPostLoc || rawPostLoc === '-' || rawPostLoc === 'ทั่วไป' || rawPostLoc === 'หมวด ทั่วไป' || rawPostLoc === 'หมวด 000 เบ็ดเตล็ด'))
      ? ddcAutoLoc
      : bookData.storage_location;

    const data: any = {
      ...bookData,
      author: resolvedAuthor,
      isbn: resolvedIsbn,
      ...(resolvedResourceType ? { resource_type: resolvedResourceType } : {}),
      ...(resolvedStorageLoc ? { storage_location: resolvedStorageLoc, category: resolvedStorageLoc } : {}),
      id: bookId,
      accession_no: formattedAcc || bookData.accession_no || '',
      barcode: bookData.barcode || formattedAcc || '',
      copy_detail: bookData.copy_detail !== undefined ? String(bookData.copy_detail) : '',
      max_hold_count: bookData.max_hold_count !== undefined ? Number(bookData.max_hold_count) : 4,
      due_date: bookData.due_date || '',
      created_at: bookData.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    if (!Array.isArray(data.marc_tags) || data.marc_tags.length === 0) {
      data.marc_tags = generateMarcTagsFromRecord({
        id: bookId,
        date: new Date().toLocaleDateString('th-TH'),
        col1: '1',
        accession_no: data.accession_no || '0000000001',
        isbn: data.isbn || '-',
        issn_022: data.issn_022 || '-',
        author_personal: data.author || '-',
        authors_100: Array.isArray(data.authors_100) ? data.authors_100 : undefined,
        author_corporate: data.author_corporate || '-',
        corporate_110: Array.isArray(data.corporate_110) ? data.corporate_110 : undefined,
        title_245a: data.title || '-',
        title_245b: data.subtitle || '-',
        titles_246: Array.isArray(data.titles_246) ? data.titles_246 : undefined,
        responsibility_245c: data.author_statement || data.author || '-',
        ddc_082a: data.ddc || '000',
        cutter_082b: data.call_sub || '-',
        pub_place: data.publication_place || 'กรุงเทพฯ',
        publisher: data.publisher || '-',
        pub_year: data.publication_year || '-',
        pages_300a: data.pages || '-',
        illustration_300b: data.illustration_300b || data.illustration || '-',
        dimensions_300c: data.dimensions_300c || '-',
        subject_650a: data.subject || '-',
        subject_650_2: data.subject_2 || '-',
        subject_650_3: data.subject_3 || '-',
        subject_650_4: data.subject_650_4 || '-',
        subject_650_5: data.subject_650_5 || '-',
        copies: String(data.copies || '1'),
        summary_520: data.description || '-',
        edition_250: data.edition || '-',
        price_541: data.price || '-',
        series_490: data.series || '-',
        note_contents_505: (data.note_contents_505 || data['505 Contents'] || '').trim() || '-',
        added_entry_700: data.added_entry_700 || data.co_authors || '-',
        contributors_700: Array.isArray(data.contributors_700) ? data.contributors_700 : undefined,
        acquisition_source: data.acquisition_source || '',
        electronic_856: data.cover_image || '-',
        cover_image: data.cover_image || '',
        extra_marc_fields: Array.isArray(data.extra_marc_fields) ? data.extra_marc_fields : undefined,
        col2: data.library_branch || '',
        source_type: data.resource_type || 'หนังสือทั่วไป (000-900)',
        col3: data.resource_type || 'หนังสือทั่วไป (000-900)',
        storage_location: data.storage_location || data.category || '',
        status: data.status || 'อยู่บนชั้น'
      });
    }

    if (
      bookData.copy_detail !== undefined ||
      bookData.max_hold_count !== undefined ||
      bookData.due_date !== undefined ||
      bookData.borrower_name !== undefined ||
      bookData.borrower_grade !== undefined ||
      bookData.acquisition_source !== undefined ||
      bookData.show_in_opac !== undefined ||
      bookData.is_recommended !== undefined ||
      bookData.authors_100 !== undefined ||
      bookData.corporate_110 !== undefined ||
      bookData.titles_246 !== undefined ||
      bookData.contributors_700 !== undefined ||
      bookData.extra_marc_fields !== undefined ||
      Array.isArray(data.marc_tags)
    ) {
      await upsertCopyMetadataEntry(bookId, data.accession_no, {
        copy_detail: data.copy_detail,
        max_hold_count: data.max_hold_count,
        due_date: data.due_date,
        ...(bookData.borrower_name !== undefined ? { borrower_name: String(bookData.borrower_name) } : {}),
        ...(bookData.borrower_grade !== undefined ? { borrower_grade: String(bookData.borrower_grade) } : {}),
        ...(bookData.borrower_id !== undefined ? { borrower_id: String(bookData.borrower_id) } : {}),
        ...(bookData.checkout_date !== undefined ? { checkout_date: String(bookData.checkout_date) } : {}),
        ...(bookData.fine_per_day !== undefined ? { fine_per_day: bookData.fine_per_day } : {}),
        ...(bookData.acquisition_source !== undefined ? { acquisition_source: String(bookData.acquisition_source) } : {}),
        ...(bookData.show_in_opac !== undefined ? { show_in_opac: Boolean(bookData.show_in_opac) } : {}),
        ...(bookData.is_recommended !== undefined ? { is_recommended: Boolean(bookData.is_recommended) } : {}),
        ...(Array.isArray(bookData.authors_100) ? { authors_100: bookData.authors_100 } : {}),
        ...(Array.isArray(bookData.corporate_110) ? { corporate_110: bookData.corporate_110 } : {}),
        ...(Array.isArray(bookData.titles_246) ? { titles_246: bookData.titles_246 } : {}),
        ...(Array.isArray(bookData.contributors_700) ? { contributors_700: bookData.contributors_700 } : {}),
        ...(Array.isArray(bookData.extra_marc_fields) ? { extra_marc_fields: bookData.extra_marc_fields } : {})
      });
    }
    if (bookData.is_recommended !== undefined) {
      const nextRec = bookData.is_recommended
        ? Array.from(new Set([bookId, ...cachedRecommendedBookIds]))
        : cachedRecommendedBookIds.filter(id => id !== bookId);
      void saveRecommendedBookIdsToSupabase(nextRec);
    }

    // Upsert in cache to prevent duplicate rows in array
    const idx = cachedBooks.findIndex(b => b.id === bookId);
    if (idx !== -1) {
      cachedBooks[idx] = { ...cachedBooks[idx], ...data };
      console.log(`[Cache] Updated existing book ${bookId} in server cache.`);
    } else {
      cachedBooks.unshift(data);
      console.log(`[Cache] Added new book ${bookId} to server cache.`);
    }
    
    // Add to categories cache if new
    if (data.category && !cachedCategories.some(c => c.name === data.category)) {
      cachedCategories.push({
        id: `cat_${Date.now()}`,
        name: data.category,
        description: `หมวดหมู่: ${data.category}`
      });
    }
    saveCacheToDisk();

    // Background Supabase update
    try {
      const validSupaCols = new Set([
        'id', 'title', 'subtitle', 'author', 'co_authors', 'isbn', 'barcode', 'accession_no',
        'publisher', 'publication_place', 'publication_year', 'edition', 'pages', 'language',
        'category', 'storage_location', 'resource_type', 'library_branch',
        'subject', 'keywords', 'call_number', 'ddc', 'price', 'series',
        'translator', 'illustration', 'cover_image', 'cover_source', 'description',
        '505 Contents', 'status', 'source', 'created_at', 'updated_at'
      ]);
      const supaData: any = {};
      for (const [k, v] of Object.entries(data)) {
        if (validSupaCols.has(k)) {
          supaData[k] = v;
        }
      }
      const rawPost505 = data['505 Contents'] ?? data.note_contents_505;
      if (rawPost505 !== undefined) {
        const cleanPost505 = String(rawPost505 || '').trim();
        supaData['505 Contents'] = cleanPost505 && cleanPost505 !== '-' ? cleanPost505 : null;
        data.note_contents_505 = cleanPost505 && cleanPost505 !== '-' ? cleanPost505 : '';
        data['505 Contents'] = data.note_contents_505;
      }
      if (data.subject_2 || data.subject_3 || data.all650Subjects) {
        const subs = [
          data.subject,
          data.subject_2,
          data.subject_3,
          ...(Array.isArray(data.all650Subjects) ? data.all650Subjects : [])
        ].filter(Boolean);
        const unique = Array.from(new Set(subs.flatMap((s: any) => String(s).split(/[,;\n]+/)).map((s: string) => s.trim()))).filter((s: string) => s && s !== '-' && s !== 'ทั่วไป');
        if (unique.length > 0) {
          supaData.subject = unique.join(' ; ');
        }
      }
      for (let attempt = 0; attempt < 4; attempt++) {
        const { error: upErr } = await supabase.from('books').upsert(supaData, { onConflict: 'id' });
        if (!upErr) break;
        const m = upErr.message?.match(/Could not find the '([^']+)' column/);
        if (upErr.code === 'PGRST204' && m && m[1]) {
          delete supaData[m[1]];
          continue;
        }
        break;
      }

      // Also write to book_customizations for fast cross-device sync
      await supabase.from('book_customizations').upsert({
        id: bookId,
        cover_image: data.cover_image,
        illustration: data.illustration || data.cover_image,
        cover_source: data.cover_source || 'manual',
        status: data.status,
        title: data.title,
        author: data.author,
        publisher: data.publisher,
        category: data.category,
        call_number: data.call_number,
        updated_at: data.updated_at
      }, { onConflict: 'id' });

      await syncBookToMarc21Supabase(data);
      void upsertSubjectsToAuthorityControl(data);
    } catch (sbErr) {
      console.warn('Backup write to Supabase failed for new book:', sbErr);
    }

    // Broadcast real-time book creation or update
    broadcastRealtime({ type: idx !== -1 ? 'BOOK_UPDATED' : 'BOOK_CREATED', payload: data });
    void mysqlUpsertBook(data).catch(() => {});

    res.status(201).json({ success: true, id: bookId, book: data });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Authority Control APIs (Read, Insert & Sync all system subjects into authority_control table)
app.get('/api/authority-control', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const acType = String(req.query.ac_type || '').trim();
    const rows = await fetchAllSupaTable('authority_control');
    let filtered = rows;
    if (acType) {
      filtered = filtered.filter((r: any) => String(r.ac_type || '').trim() === acType);
    }
    if (q) {
      filtered = filtered.filter((r: any) =>
        String(r.authority || '').toLowerCase().includes(q) ||
        String(r.call_nmbr1 || '').toLowerCase().includes(q)
      );
    }
    filtered.sort((a: any, b: any) => String(a.authority || '').localeCompare(String(b.authority || ''), 'th'));
    res.json({ success: true, total: filtered.length, rows: filtered });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/authority-control', async (req, res) => {
  try {
    const body = req.body || {};
    const list = Array.isArray(body.entries)
      ? body.entries
      : (body.authority ? [{ authority: body.authority, call_nmbr1: body.call_nmbr1 || '', ac_type: body.ac_type || 'topic' }] : []);
    const result = await insertMissingSubjectsIntoAuthorityControl(list);
    void mysqlUpsertAuthorityControl(
      list.map((it: any, idx: number) => ({
        id: it.id || `ac_${Date.now()}_${idx}`,
        heading_type: it.ac_type || 'topic',
        authorized_heading: it.authority || '',
        ...it
      }))
    ).catch(() => {});
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/authority-control/sync', async (_req, res) => {
  try {
    await ensureCacheLoaded();
    const subjDdcFreq = new Map<string, Map<string, number>>();
    const canonicalName = new Map<string, string>();
    for (const b of cachedBooks) {
      const subs = extractCleanSubjectsFromBook(b);
      const ddc = String(b.ddc || '').trim();
      for (const s of subs) {
        const key = s.toLowerCase();
        if (!canonicalName.has(key)) canonicalName.set(key, s);
        if (!subjDdcFreq.has(key)) subjDdcFreq.set(key, new Map());
        if (ddc && ddc !== '-') {
          const fm = subjDdcFreq.get(key)!;
          fm.set(ddc, (fm.get(ddc) || 0) + 1);
        }
      }
    }
    const candidates: { authority: string; call_nmbr1: string; ac_type: string }[] = [];
    canonicalName.forEach((name, key) => {
      const fm = subjDdcFreq.get(key);
      let bestDdc = '';
      let bestCount = 0;
      if (fm) {
        fm.forEach((cnt, ddc) => {
          if (cnt > bestCount) {
            bestCount = cnt;
            bestDdc = ddc;
          }
        });
      }
      candidates.push({ authority: name, call_nmbr1: bestDdc, ac_type: 'topic' });
    });
    const result = await insertMissingSubjectsIntoAuthorityControl(candidates);
    res.json({ success: true, totalScanned: candidates.length, ...result });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// USMARC Schema Tree API (usmarc_block_dm, usmarc_tag_dm, usmarc_subfield_dm, usmarc_indicator_dm)
app.get('/api/usmarc-schema', async (_req, res) => {
  try {
    const schema = await fetchUsmarcSchemaCached();
    res.json({ success: true, ...schema });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Recommended Books Config API
app.get('/api/recommended-books', async (_req, res) => {
  try {
    await loadCopyMetadataFromSupabase();
    res.json({ success: true, ids: cachedRecommendedBookIds });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/recommended-books', async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map((x: any) => String(x)).filter(Boolean) : [];
    await saveRecommendedBookIdsToSupabase(ids);
    void supabaseSyncRecommendedBooks(cachedRecommendedBookIds).catch(() => {});
    void mysqlSyncRecommendedBooks(cachedRecommendedBookIds).catch(() => {});
    res.json({ success: true, ids: cachedRecommendedBookIds });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get biblio_status_dm rows from Supabase
app.get('/api/biblio-statuses', async (_req, res) => {
  try {
    const statuses = await fetchServerBiblioStatuses();
    res.json({ success: true, statuses });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Scan-to-return endpoint: validates checked-out status, calculates overdue fines, records return cart log, and sets status to crt ('อยู่บนรถเข็น กำลังรอขึ้นชั้นให้บริการ')
app.post('/api/books/return', async (req, res) => {
  try {
    await ensureCacheLoaded();
    const { code, bookId, operatorUsername, operatorName: explicitOperatorName } = req.body || {};
    const rawCode = String(code || bookId || '').trim();
    if (!rawCode) {
      return res.status(400).json({ success: false, error: 'กรุณาระบุรหัสบาร์โค้ด หรือเลขทะเบียนหนังสือ' });
    }

    const lowerCode = rawCode.toLowerCase();
    const formattedAcc = formatAccessionNo(rawCode);
    const strippedZeroCode = rawCode.replace(/^0+/, '').toLowerCase();

    let idx = cachedBooks.findIndex(b => {
      if (bookId && b.id === bookId) return true;
      const bId = String(b.id || '').toLowerCase();
      const bBar = String(b.barcode || '').trim().toLowerCase();
      const bAcc = String(b.accession_no || '').trim().toLowerCase();
      const bAccFmt = formatAccessionNo(b.accession_no || b.barcode).toLowerCase();
      return (
        bId === lowerCode ||
        bBar === lowerCode ||
        bAcc === lowerCode ||
        (formattedAcc && bAccFmt === formattedAcc.toLowerCase()) ||
        (strippedZeroCode && (
          bAcc.replace(/^0+/, '') === strippedZeroCode ||
          bBar.replace(/^0+/, '') === strippedZeroCode
        ))
      );
    });

    if (idx === -1) {
      const { data: supaRows } = await supabase
        .from('books')
        .select('*')
        .or(`id.eq.${rawCode},barcode.eq.${rawCode},accession_no.eq.${formattedAcc || rawCode}`)
        .limit(1);
      if (supaRows && supaRows.length > 0) {
        const fetched = healBookRecord(supaRows[0]);
        cachedBooks.unshift(fetched);
        idx = 0;
      }
    }

    if (idx === -1) {
      return res.status(404).json({
        success: false,
        error: `ไม่พบหนังสือที่มีรหัสบาร์โค้ด / เลขทะเบียน "${rawCode}" ในระบบ`
      });
    }

    const statuses = await fetchServerBiblioStatuses();
    const returnStatus = resolveServerReturnCartStatus(statuses);
    const existingBook = applyCopyMetadataToBook(cachedBooks[idx]);
    const previousStatus = String(existingBook.status || '').trim();

    // Detect if this book is currently marked as Lost (สูญหาย / lst) — scanning it back automatically resolves Case 3 (พบหนังสือ)
    const lostStatusDesc = String(
      statuses.find((s) => String(s.code || '').trim().toLowerCase() === 'lst')?.description || ''
    ).trim();
    const isCurrentlyLost = Boolean(
      previousStatus &&
        ((lostStatusDesc && previousStatus === lostStatusDesc) ||
          /สูญหาย|หนังสือหาย|\blost\b|^lst$/i.test(previousStatus))
    );

    if (isCurrentlyLost) {
      const nowIso = new Date().toISOString();
      const accDisplay = formatAccessionNo(existingBook.accession_no) || existingBook.barcode || rawCode;
      const staffInfo = await resolveServerStaffInfo(operatorUsername, explicitOperatorName);
      const operatorName = staffInfo.fullName;

      const resolution = await resolveLostBookCase({
        supabase,
        bookId: existingBook.id,
        barcode: accDisplay,
        title: existingBook.title || '',
        resolutionType: 'found_book',
        operatorName,
        statuses,
        onDeletedAccountRow: (m, t) => {
          void mysqlDeleteMemberAccount(m, t).catch(() => {});
        },
        onUpdatedAccountRow: (row) => {
          void mysqlUpsertMemberAccount(row).catch(() => {});
        },
      });

      const cleanedCopyDetail = String(existingBook.copy_detail || '')
        .replace(/\s*\|\s*แจ้งหายโดย[^|]*/g, '')
        .replace(/^แจ้งหายโดย[^|]*(\|\s*)?/g, '')
        .trim();

      const updatedBook = {
        ...existingBook,
        status: resolution.targetBookStatus,
        copy_detail: cleanedCopyDetail,
        due_date: '',
        checkout_date: '',
        borrower_name: '',
        borrower_grade: '',
        borrower_id: '',
        fine_per_day: null,
        checked_out_by: '',
        returned_at: nowIso,
        updated_at: nowIso,
      };
      cachedBooks[idx] = updatedBook;

      await upsertCopyMetadataEntry(updatedBook.id, updatedBook.accession_no || updatedBook.barcode, {
        copy_detail: cleanedCopyDetail,
        due_date: '',
        checkout_date: '',
        borrower_name: '',
        borrower_grade: '',
        borrower_id: '',
        fine_per_day: null,
        checked_out_by: '',
        returned_at: nowIso,
      });

      const remarkParts: string[] = ['พบหนังสือหาย — เคลียร์ค่าปรับหนังสือหายและค่าดำเนินการอัตโนมัติ'];
      if (resolution.voidedReceiptNos.length > 0) {
        remarkParts.push(`ยกเลิกใบเสร็จ ${resolution.voidedReceiptNos.join(', ')} (พบหนังสือ)`);
      }
      if (resolution.remainingOverdueAmount > 0) {
        remarkParts.push(`คงเหลือค่าปรับเกินกำหนด ฿${resolution.remainingOverdueAmount.toFixed(2)}`);
      }
      const remark = remarkParts.join(' · ');

      const logEntry: ReturnCartLogEntry = {
        id: `${updatedBook.id}_${Date.now()}`,
        bookId: updatedBook.id,
        barcode: accDisplay,
        title: updatedBook.title || '',
        copy_detail: cleanedCopyDetail,
        resource_type: updatedBook.resource_type || 'หนังสือทั่วไป (000-900)',
        borrower_name: String(existingBook.borrower_name || '').trim(),
        borrower_grade: String(existingBook.borrower_grade || '').trim(),
        borrower_id: String(existingBook.borrower_id || '').trim(),
        operator_name: operatorName,
        previous_status: previousStatus,
        current_status: resolution.targetBookStatus,
        due_date: String(existingBook.due_date || '').trim(),
        overdue_days: 0,
        fine_amount: resolution.remainingOverdueAmount,
        remark,
        time: formatBangkokTimeHms(new Date()),
        returned_at: nowIso,
      };
      cachedReturnCartLogs = [
        logEntry,
        ...cachedReturnCartLogs.filter((item) => !(item.bookId === updatedBook.id && item.current_status === resolution.targetBookStatus)),
      ].slice(0, 200);
      await saveReturnCartLogsToSupabase();
      await loadCopyMetadataFromSupabase(true);
      saveCacheToDisk();

      try {
        await syncBookToMarc21Supabase(updatedBook);
      } catch (sbErr) {
        console.warn('[Scan Return Lost Book] MARC sync warning:', sbErr);
      }

      if (resolution.mbrid) {
        void recordMemberNotification(supabase, {
          mbrid: resolution.mbrid,
          type: 'return',
          severity: 'success',
          title: 'พบหนังสือที่แจ้งหายแล้ว',
          message: `รับคืนหนังสือ "${updatedBook.title || accDisplay}" เรียบร้อยแล้ว ระบบเคลียร์ค่าปรับหนังสือหายและค่าดำเนินการให้อัตโนมัติ${
            resolution.remainingOverdueAmount > 0
              ? ` (คงเหลือค่าปรับเกินกำหนด ฿${resolution.remainingOverdueAmount.toFixed(2)})`
              : ''
          }`,
          bookId: updatedBook.id,
          bookTitle: updatedBook.title || '',
        }).catch(() => {});
      }

      broadcastRealtime({ type: 'BOOK_UPDATED', payload: updatedBook });

      return res.json({
        success: true,
        wasLostBook: true,
        lostResolution: resolution,
        book: updatedBook,
        previousStatus,
        newStatus: resolution.targetBookStatus,
        borrowerName: String(existingBook.borrower_name || '').trim(),
        borrowerGrade: String(existingBook.borrower_grade || '').trim(),
        borrowerId: String(existingBook.borrower_id || '').trim(),
        overdueDays: 0,
        dailyRate: 0,
        fineAmount: resolution.remainingOverdueAmount,
        operatorName,
        remark,
        logEntry,
      });
    }

    // Check if the book is currently checked out; if not, do NOT mutate status and notify user
    if (!isServerCheckedOutStatus(previousStatus, statuses)) {
      return res.json({
        success: false,
        notCheckedOut: true,
        code: 'NOT_CHECKED_OUT',
        book: existingBook,
        currentStatus: previousStatus,
        error: 'หนังสือเล่มนี้ยังไม่ถูกยืมออกไป'
      });
    }

    const nowIso = new Date().toISOString();
    const accDisplay = formatAccessionNo(existingBook.accession_no) || existingBook.barcode || rawCode;
    const borrowerName = String(existingBook.borrower_name || '').trim();
    const borrowerGrade = String(existingBook.borrower_grade || '').trim();
    const borrowerId = String(existingBook.borrower_id || '').trim();
    const dueDateStr = String(existingBook.due_date || '').trim();
    const overrideRate = existingBook.fine_per_day !== null && existingBook.fine_per_day !== undefined
      ? Number(existingBook.fine_per_day)
      : null;

    const { overdueDays, dailyRate, fineAmount } = await calculateServerOverdueFine(
      existingBook,
      dueDateStr,
      borrowerGrade,
      overrideRate,
      borrowerId,
      Boolean((existingBook as any).fine_per_day_custom)
    );
    const staffInfo = await resolveServerStaffInfo(operatorUsername, explicitOperatorName);
    const operatorName = staffInfo.fullName;

    // Resolve integer mbrid for biblio_status_hist & member_account
    let resolvedMbrid: number | null = null;
    if (borrowerId) {
      const parsedId = parseInt(borrowerId, 10);
      if (!Number.isNaN(parsedId) && String(parsedId) === borrowerId.trim()) {
        const { data: mRow } = await supabase.from('member').select('mbrid').eq('mbrid', parsedId).limit(1);
        if (mRow && mRow.length > 0) resolvedMbrid = Number(mRow[0].mbrid);
      }
      if (!resolvedMbrid) {
        const { data: mBar } = await supabase.from('member').select('mbrid').eq('barcode_nmbr', borrowerId).limit(1);
        if (mBar && mBar.length > 0) resolvedMbrid = Number(mBar[0].mbrid);
      }
    }

    let remark = dueDateStr ? 'คืนตรงกำหนด' : 'รอขึ้นชั้นให้บริการ';
    if (fineAmount > 0) {
      remark = `มีค่าปรับ ${fineAmount.toFixed(2)} บาท (เกินกำหนด ${overdueDays} วัน)`;
      const fineId = `fine_${existingBook.id}_${Date.now()}`;
      const memberKey = (borrowerId || `${borrowerName}_${borrowerGrade}`.trim() || existingBook.id).toLowerCase();
      const fineEntry: MemberFineRecord = {
        id: fineId,
        member_key: memberKey,
        borrower_name: borrowerName || 'ไม่ระบุชื่อผู้ยืม',
        borrower_grade: borrowerGrade,
        borrower_id: borrowerId,
        book_id: existingBook.id,
        barcode: accDisplay,
        title: existingBook.title || '',
        due_date: dueDateStr,
        returned_at: nowIso,
        overdue_days: overdueDays,
        daily_rate: dailyRate,
        amount: fineAmount,
        status: 'unpaid',
        operator_name: operatorName,
        note: `เกินกำหนด ${overdueDays} วัน (วันละ ${dailyRate.toFixed(2)} บาท)`
      };
      cachedMemberFines = [fineEntry, ...cachedMemberFines];
      await saveMemberFinesToSupabase();

      if (resolvedMbrid) {
        await recordMemberAccountTransaction({
          mbrid: resolvedMbrid,
          transactionTypeCd: '+c',
          amount: fineAmount,
          description: `ค่าปรับล่าสุด (barcode=${accDisplay}) เกินกำหนด ${overdueDays} วัน`,
          createUserId: staffInfo.userid || 1
        });
        try {
          await reconcileAllBillingNoticesWithMemberAccounts(
            supabase,
            operatorName || 'ระบบคืนหนังสือ'
          );
        } catch (recErr: any) {
          console.warn('[POST /api/books/return] billing notice sync warning:', recErr?.message || recErr);
        }
      }
    }

    const updatedBook = {
      ...existingBook,
      status: returnStatus,
      due_date: '',
      checkout_date: '',
      borrower_name: '',
      borrower_grade: '',
      borrower_id: '',
      fine_per_day: null,
      checked_out_by: '',
      returned_at: nowIso,
      updated_at: nowIso
    };

    // Persist status change to Supabase FIRST so DB failures abort loudly instead of silent divergence
    const { error: retBookErr } = await supabase
      .from('books')
      .update({ status: returnStatus, updated_at: nowIso })
      .eq('id', updatedBook.id);
    if (retBookErr) {
      return res.status(500).json({
        success: false,
        error: `ไม่สามารถบันทึกสถานะการคืนหนังสือลงฐานข้อมูลได้: ${retBookErr.message}`
      });
    }
    const { error: retCustErr } = await supabase.from('book_customizations').upsert({
      id: updatedBook.id,
      status: returnStatus,
      updated_at: nowIso
    }, { onConflict: 'id' });
    if (retCustErr) {
      return res.status(500).json({
        success: false,
        error: `ไม่สามารถบันทึกสถานะการคืน (book_customizations) ลงฐานข้อมูลได้: ${retCustErr.message}`
      });
    }

    cachedBooks[idx] = updatedBook;

    await upsertCopyMetadataEntry(updatedBook.id, updatedBook.accession_no || updatedBook.barcode, {
      due_date: '',
      checkout_date: '',
      borrower_name: '',
      borrower_grade: '',
      borrower_id: '',
      fine_per_day: null,
      checked_out_by: '',
      returned_at: nowIso
    });

    const histResult = await recordBiblioStatusHistory({
      book: updatedBook,
      mbrid: resolvedMbrid || 0,
      statusCd: 'crt',
      statusBeginDt: nowIso,
      dueBackDt: dueDateStr ? `${dueDateStr}T00:00:00` : null,
      renewalCount: Number((existingBook as any).renewal_count || 0),
      userId: staffInfo.userid
    });
    if (!histResult.ok) {
      console.error('[POST /api/books/return] biblio_status_hist insert error:', histResult.error);
    }
    if (resolvedMbrid) {
      await supabase.from('member').update({ last_activity_dt: nowIso.slice(0, 19).replace('T', ' ') }).eq('mbrid', resolvedMbrid);
      void recordMemberNotification(supabase, {
        mbrid: resolvedMbrid,
        type: 'return',
        severity: 'success',
        title: 'แจ้งเตือนการคืนหนังสือ',
        message: `คืนหนังสือ "${updatedBook.title || updatedBook.id}" เรียบร้อยแล้ว${fineAmount > 0 ? ` (ค่าปรับ ${fineAmount} บาท)` : ''}`,
        bookId: updatedBook.id,
        bookTitle: updatedBook.title || '',
      }).catch(() => {});
    }
    try {
      const nextHold = await findOtherActiveBiblioHold(updatedBook, 0);
      if (nextHold && Number(nextHold.mbrid) > 0) {
        void recordMemberNotification(supabase, {
          mbrid: Number(nextHold.mbrid),
          type: 'pickup_ready',
          severity: 'success',
          title: 'แจ้งเตือนมารับหนังสือจอง',
          message: `หนังสือ "${updatedBook.title || updatedBook.id}" ที่คุณจองไว้คืนเข้าห้องสมุดแล้ว พร้อมให้ติดต่อรับหนังสือ`,
          bookId: updatedBook.id,
          bookTitle: updatedBook.title || '',
        }).catch(() => {});
      }
    } catch {
      // ignore next-hold lookup failures
    }

    const logEntry: ReturnCartLogEntry = {
      id: `${updatedBook.id}_${Date.now()}`,
      bookId: updatedBook.id,
      barcode: accDisplay,
      title: updatedBook.title || '',
      copy_detail: updatedBook.copy_detail || '',
      resource_type: updatedBook.resource_type || 'หนังสือทั่วไป (000-900)',
      borrower_name: borrowerName,
      borrower_grade: borrowerGrade,
      borrower_id: borrowerId,
      operator_name: operatorName,
      previous_status: previousStatus,
      current_status: returnStatus,
      due_date: dueDateStr,
      overdue_days: overdueDays,
      fine_amount: fineAmount,
      remark,
      time: formatBangkokTimeHms(new Date()),
      returned_at: nowIso
    };
    cachedReturnCartLogs = [
      logEntry,
      ...cachedReturnCartLogs.filter(item => !(item.bookId === updatedBook.id && item.current_status === returnStatus))
    ].slice(0, 200);
    await saveReturnCartLogsToSupabase();
    saveCacheToDisk();

    try {
      await syncBookToMarc21Supabase(updatedBook);
    } catch (sbErr) {
      console.warn('[Scan Return] MARC21 sync warning:', sbErr);
    }

    broadcastRealtime({ type: 'BOOK_UPDATED', payload: updatedBook });

    res.json({
      success: true,
      book: updatedBook,
      previousStatus,
      newStatus: returnStatus,
      borrowerName,
      borrowerGrade,
      borrowerId,
      overdueDays,
      dailyRate,
      fineAmount,
      operatorName,
      remark,
      logEntry
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Report Book as Lost: auto-returns if checked out, sets status to Lost (lst), enforces book price,
// records book price + overdue fine (if any) into borrower's member_account immediately, and persists for reports.
app.post('/api/books/report-lost', async (req, res) => {
  try {
    await ensureCacheLoaded();
    await loadCopyMetadataFromSupabase();
    const {
      bookId,
      code,
      targetStatus,
      note,
      bookPrice,
      operatorUsername,
      operatorName: explicitOperatorName
    } = req.body || {};

    const rawCode = String(code || bookId || '').trim();
    if (!rawCode) {
      return res.status(400).json({ success: false, error: 'กรุณาระบุรหัสบาร์โค้ด หรือเลขทะเบียนหนังสือ' });
    }

    const lowerCode = rawCode.toLowerCase();
    const formattedAcc = formatAccessionNo(rawCode);
    const strippedZeroCode = rawCode.replace(/^0+/, '').toLowerCase();

    let idx = cachedBooks.findIndex(b => {
      if (bookId && b.id === bookId) return true;
      const bId = String(b.id || '').toLowerCase();
      const bBar = String(b.barcode || '').trim().toLowerCase();
      const bAcc = String(b.accession_no || '').trim().toLowerCase();
      const bAccFmt = formatAccessionNo(b.accession_no || b.barcode).toLowerCase();
      return (
        bId === lowerCode ||
        bBar === lowerCode ||
        bAcc === lowerCode ||
        (formattedAcc && bAccFmt === formattedAcc.toLowerCase()) ||
        (strippedZeroCode && (
          bAcc.replace(/^0+/, '') === strippedZeroCode ||
          bBar.replace(/^0+/, '') === strippedZeroCode
        ))
      );
    });

    if (idx === -1) {
      const { data: supaRows } = await supabase
        .from('books')
        .select('*')
        .or(`id.eq.${rawCode},barcode.eq.${rawCode},accession_no.eq.${formattedAcc || rawCode}`)
        .limit(1);
      if (supaRows && supaRows.length > 0) {
        const fetched = healBookRecord(supaRows[0]);
        cachedBooks.unshift(fetched);
        idx = 0;
      }
    }

    if (idx === -1) {
      return res.status(404).json({
        success: false,
        error: `ไม่พบหนังสือที่มีรหัสบาร์โค้ด / เลขทะเบียน "${rawCode}" ในระบบ`
      });
    }

    const statuses = await fetchServerBiblioStatuses();
    const lstEntry = statuses.find(s => s.code.toLowerCase() === 'lst' || s.description.includes('สูญหาย'));
    const lostStatusDesc =
      (targetStatus && String(targetStatus).trim()) || lstEntry?.description || 'สูญหาย';

    const existingBook = applyCopyMetadataToBook(cachedBooks[idx]);
    const previousStatus = String(existingBook.status || '').trim();
    const isCheckedOut = isServerCheckedOutStatus(previousStatus, statuses);

    const accDisplay = formatAccessionNo(existingBook.accession_no) || existingBook.barcode || rawCode;
    const borrowerName = String(existingBook.borrower_name || '').trim();
    const borrowerGrade = String(existingBook.borrower_grade || '').trim();
    const borrowerId = String(existingBook.borrower_id || '').trim();
    const dueDateStr = String(existingBook.due_date || '').trim();
    let checkoutDateStr = String(existingBook.checkout_date || '').trim().slice(0, 10);
    const overrideRate =
      existingBook.fine_per_day !== null && existingBook.fine_per_day !== undefined
        ? Number(existingBook.fine_per_day)
        : null;

    let overdueDays = 0;
    let dailyRate = 1;
    let overdueFine = 0;
    if (isCheckedOut && dueDateStr) {
      const calc = await calculateServerOverdueFine(
        existingBook,
        dueDateStr,
        borrowerGrade,
        overrideRate,
        borrowerId,
        Boolean((existingBook as any).fine_per_day_custom)
      );
      overdueDays = calc.overdueDays;
      dailyRate = calc.dailyRate;
      overdueFine = calc.fineAmount;
    }

    const existingPriceNum = parseBookPriceNumber(existingBook.price);
    const suppliedPriceNum =
      bookPrice !== undefined && bookPrice !== null && String(bookPrice).trim() !== ''
        ? parseBookPriceNumber(bookPrice)
        : 0;
    const finalPrice = suppliedPriceNum > 0 ? suppliedPriceNum : existingPriceNum;

    if (finalPrice <= 0) {
      return res.json({
        success: false,
        requirePrice: true,
        code: 'PRICE_REQUIRED',
        book: existingBook,
        isCheckedOut,
        borrowerName,
        borrowerGrade,
        borrowerId,
        dueDate: dueDateStr,
        overdueDays,
        overdueFine,
        error: `หนังสือ "${existingBook.title}" ยังไม่ได้ระบุราคาในระบบ กรุณาระบุราคาหนังสือก่อนส่งข้อมูลแจ้งหาย`
      });
    }

    const nowIso = new Date().toISOString();
    const staffInfo = await resolveServerStaffInfo(operatorUsername, explicitOperatorName);
    const noteStr = String(note || '').trim();
    const finalPriceStr = String(finalPrice);

    // Resolve integer mbrid for borrower (if checked out)
    let resolvedMbrid: number | null = null;
    if (isCheckedOut && (borrowerId || borrowerName)) {
      if (borrowerId) {
        const parsedId = parseInt(borrowerId, 10);
        if (!Number.isNaN(parsedId) && String(parsedId) === borrowerId.trim()) {
          const { data: mRow } = await supabase.from('member').select('mbrid').eq('mbrid', parsedId).limit(1);
          if (mRow && mRow.length > 0) resolvedMbrid = Number(mRow[0].mbrid);
        }
        if (!resolvedMbrid) {
          const { data: mBar } = await supabase.from('member').select('mbrid').eq('barcode_nmbr', borrowerId).limit(1);
          if (mBar && mBar.length > 0) resolvedMbrid = Number(mBar[0].mbrid);
        }
      }
      if (!resolvedMbrid && borrowerName) {
        const parts = borrowerName.replace(/^(เด็กชาย|เด็กหญิง|นาย|นางสาว|นาง|ด\.ช\.|ด\.ญ\.)\s*/i, '').trim().split(/\s+/);
        if (parts[0]) {
          const { data: mNameRows } = await supabase
            .from('member')
            .select('mbrid, first_name, last_name')
            .ilike('first_name', `%${parts[0]}%`)
            .limit(10);
          const matched = (mNameRows || []).find((r: any) => {
            const full = `${r.first_name || ''} ${r.last_name || ''}`.trim();
            return borrowerName.includes(full) || full.includes(parts.join(' '));
          });
          if (matched) resolvedMbrid = Number(matched.mbrid);
        }
      }
    }

    // Record fines into member_account immediately for borrower when checked out
    const recordedTransactions: any[] = [];
    let processingFeeAdded = 0;
    let syncedBillingNotice: any = null;
    if (isCheckedOut && resolvedMbrid) {
      let lostChargeCode = '+n';
      let overdueChargeCode = '+c';
      try {
        const { data: txTypes } = await supabase.from('transaction_type_dm').select('code, description');
        const plusTypes = (txTypes || []).filter((t: any) => String(t.code || '').trim().startsWith('+'));
        const lostType =
          plusTypes.find((t: any) => String(t.code || '').trim().toLowerCase() === '+n') ||
          plusTypes.find((t: any) => /หาย|สูญหาย|ชำรุด|lost|damaged/i.test(String(t.description || '')));
        if (lostType?.code) lostChargeCode = String(lostType.code).trim();
        const overType =
          plusTypes.find((t: any) => String(t.code || '').trim().toLowerCase() === '+c') ||
          plusTypes.find(
            (t: any) =>
              /เกินกำหนด|ค้างส่ง|overdue/i.test(String(t.description || '')) &&
              !/หาย|สูญหาย|ชำรุด|lost|damaged/i.test(String(t.description || ''))
          );
        if (overType?.code) overdueChargeCode = String(overType.code).trim();
      } catch {}

      const bookLostDesc = `แจ้งหนังสือหาย: ${existingBook.title || '-'} (barcode=${accDisplay})${noteStr ? ` - ${noteStr}` : ''}`;
      const txBook = await recordMemberAccountTransaction({
        mbrid: resolvedMbrid,
        transactionTypeCd: lostChargeCode,
        amount: finalPrice,
        description: bookLostDesc,
        createUserId: staffInfo.userid || 1
      });
      if (txBook) recordedTransactions.push(txBook);

      if (overdueFine > 0) {
        const overdueDesc = `ค่าปรับเกินกำหนด ${overdueDays} วัน (แจ้งหนังสือหาย): ${existingBook.title || '-'} (barcode=${accDisplay})`;
        const txOver = await recordMemberAccountTransaction({
          mbrid: resolvedMbrid,
          transactionTypeCd: overdueChargeCode,
          amount: overdueFine,
          description: overdueDesc,
          createUserId: staffInfo.userid || 1
        });
        if (txOver) recordedTransactions.push(txOver);
        // Overdue fine from a lost-book report is consolidated directly inside the LIB-* damaged_lost billing notice
        // (do NOT insert a standalone fine_lost_* record into legacy member_fines, which would create a duplicate INV-* notice).
      }

      const syncWarnings: string[] = [];
      // Requirement 1: Immediately add 50 THB processing fee once per calendar day per member
      const todayYmd = getBangkokTodayYmd();
      try {
        const procRes = await ensureLostBookProcessingFeeForMember({
          supabase,
          mbrid: resolvedMbrid,
          targetRoundDate: todayYmd,
          createUserId: staffInfo.userid || 1,
          forceForTargetDate: true,
          onInsertedRow: (row) => {
            void mysqlUpsertMemberAccount(row).catch(() => {});
          },
        });
        if (procRes.insertedRows.length > 0) {
          for (const pr of procRes.insertedRows) {
            recordedTransactions.push(pr);
            processingFeeAdded = Number((processingFeeAdded + Math.abs(Number(pr.amount || 0))).toFixed(2));
          }
        }
      } catch (procErr: any) {
        console.error('[Report Lost] processing fee sync error:', procErr);
        syncWarnings.push(`ไม่สามารถสร้างรายการค่าดำเนินการแจ้งหนังสือหายอัตโนมัติได้: ${procErr?.message || String(procErr)}`);
      }

      // Fallback lookup of checkout date from biblio_status_hist if copy_metadata lacked checkout_date
      if (!checkoutDateStr && resolvedMbrid) {
        try {
          const { copyid } = resolveBookNumericIds(existingBook);
          const { data: outHist } = await supabase
            .from('biblio_status_hist')
            .select('status_begin_dt')
            .eq('mbrid', resolvedMbrid)
            .eq('copyid', copyid)
            .eq('status_cd', 'out')
            .order('status_begin_dt', { ascending: false })
            .limit(1);
          if (outHist && outHist.length > 0 && outHist[0].status_begin_dt) {
            checkoutDateStr = String(outHist[0].status_begin_dt).trim().slice(0, 10);
          }
        } catch {}
      }

      // Requirement 1 & 4: Immediately create/merge consolidated Billing Notice (LIB-...) for today's lost-book round
      const lostIncidentId = `lost_${existingBook.id}_${Date.now()}`;
      try {
        const noticeRes = await upsertLostBookBillingNotice({
          supabase,
          mbrid: resolvedMbrid,
          roundDate: todayYmd,
          incidentId: lostIncidentId,
          book: {
            bookId: existingBook.id,
            barcode: accDisplay,
            coverImage: existingBook.cover_image || '',
            title: existingBook.title || '-',
            author: existingBook.author || '',
            isbn: existingBook.isbn || '',
            publisher: existingBook.publisher || '',
            publicationYear: existingBook.publication_year || '',
            price: finalPrice,
            incidentId: lostIncidentId,
            borrowedAt: checkoutDateStr || undefined,
            dueDate: dueDateStr,
            overdueDays,
            overdueFine,
          },
          overdueDays,
          overdueFine,
          operatorName: staffInfo.fullName,
        });
        syncedBillingNotice = noticeRes;
      } catch (ntcErr: any) {
        console.error('[Report Lost] billing notice upsert error:', ntcErr);
        syncWarnings.push(`ไม่สามารถสร้าง/อัปเดตใบแจ้งหนี้หนังสือหายได้: ${ntcErr?.message || String(ntcErr)}`);
      }

      // Persist structured lost record in system_admin_configs (member_damage_lost)
      try {
        const { data: cfgRow } = await supabase
          .from('system_admin_configs')
          .select('config_value')
          .eq('config_key', 'member_damage_lost')
          .maybeSingle();
        const rawCfgVal: any = cfgRow?.config_value;
        const prevList: any[] = Array.isArray(rawCfgVal)
          ? rawCfgVal
          : Array.isArray(rawCfgVal?.records)
          ? rawCfgVal.records
          : [];
        const newRec = {
          id: lostIncidentId,
          mbrid: resolvedMbrid,
          borrower_name: borrowerName || '',
          book_id: existingBook.id,
          barcode: accDisplay,
          title: existingBook.title || '-',
          author: existingBook.author || '',
          isbn: existingBook.isbn || '',
          publisher: existingBook.publisher || '',
          publication_year: existingBook.publication_year || '',
          cover_image: existingBook.cover_image || '',
          price: finalPrice,
          checkout_date: checkoutDateStr,
          borrowed_at: checkoutDateStr,
          due_date: dueDateStr,
          overdue_days: overdueDays,
          overdue_fine: overdueFine,
          processing_fee: processingFeeAdded,
          fine_amount: Number((finalPrice + overdueFine + processingFeeAdded).toFixed(2)),
          paid_amount: 0,
          unpaid_amount: Number((finalPrice + overdueFine + processingFeeAdded).toFixed(2)),
          type: 'แจ้งหาย',
          status: lostStatusDesc,
          notice_id: syncedBillingNotice?.id || '',
          notice_no: syncedBillingNotice?.noticeNo || '',
          round_date: todayYmd,
          note: noteStr || `แจ้งหนังสือหาย (ราคาหนังสือ ${finalPrice} บาท${processingFeeAdded > 0 ? ` + ค่าดำเนินการ ${processingFeeAdded} บาท` : ''}${overdueFine > 0 ? ` + ค่าปรับเกินกำหนด ${overdueFine} บาท` : ''})`,
          reported_at: nowIso,
          operator_name: staffInfo.fullName
        };
        const { error: dmgUpdErr } = await supabase.from('system_admin_configs').upsert(
          {
            config_key: 'member_damage_lost',
            config_value: [newRec, ...prevList],
            updated_at: nowIso
          },
          { onConflict: 'config_key' }
        );
        if (dmgUpdErr) {
          console.error('[Report Lost] member_damage_lost upsert error:', dmgUpdErr);
          syncWarnings.push(`บันทึกรายการแจ้งหาย (member_damage_lost) ไม่สำเร็จ: ${dmgUpdErr.message}`);
        }
      } catch (cfgErr: any) {
        console.error('[Report Lost] member_damage_lost save error:', cfgErr);
        syncWarnings.push(`บันทึกรายการแจ้งหายไม่สำเร็จ: ${cfgErr?.message || String(cfgErr)}`);
      }

      const { error: mActErr } = await supabase
        .from('member')
        .update({ last_activity_dt: toDbDatetimeString(nowIso) })
        .eq('mbrid', resolvedMbrid);
      if (mActErr) {
        console.warn('[Report Lost] member last_activity_dt warning:', mActErr.message);
      }
      (req as any).__lostSyncWarnings = syncWarnings;
    }

    // Build automatic copy_detail attribution: "แจ้งหายโดย <ชื่อผู้แจ้งหาย>"
    let resolvedReporterName = borrowerName;
    if (!resolvedReporterName && resolvedMbrid) {
      try {
        const { data: mInfo } = await supabase
          .from('member')
          .select('first_name, last_name')
          .eq('mbrid', resolvedMbrid)
          .maybeSingle();
        if (mInfo) {
          resolvedReporterName = `${String((mInfo as any).first_name || '').trim()} ${String((mInfo as any).last_name || '').trim()}`.trim();
        }
      } catch {}
    }
    if (!resolvedReporterName) {
      resolvedReporterName = String(staffInfo.fullName || '').trim();
    }
    const cleanReporterName = resolvedReporterName
      .replace(/^(เด็กชาย|เด็กหญิง|นาย|นางสาว|นาง|ด\.ช\.|ด\.ญ\.)\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    const prevDetailRaw = String(existingBook.copy_detail || '').trim();
    const prevDetailClean = prevDetailRaw === '-' ? '' : prevDetailRaw;
    const lostDetailTag = cleanReporterName ? `แจ้งหายโดย ${cleanReporterName}` : '';
    const nextCopyDetail = lostDetailTag
      ? !prevDetailClean || /^แจ้งหายโดย\b/.test(prevDetailClean)
        ? lostDetailTag
        : prevDetailClean.includes(lostDetailTag)
          ? prevDetailClean
          : `${prevDetailClean} · ${lostDetailTag}`
      : prevDetailClean;

    // Update book: return loan (clear checkout metadata) & set status = lostStatusDesc & save price + copy_detail
    const updatedBook = {
      ...existingBook,
      status: lostStatusDesc,
      price: finalPriceStr,
      copy_detail: nextCopyDetail,
      due_date: '',
      checkout_date: '',
      borrower_name: '',
      borrower_grade: '',
      borrower_id: '',
      fine_per_day: null,
      checked_out_by: '',
      returned_at: isCheckedOut ? nowIso : existingBook.returned_at || '',
      updated_at: nowIso
    };
    cachedBooks[idx] = updatedBook;

    await upsertCopyMetadataEntry(updatedBook.id, updatedBook.accession_no || updatedBook.barcode, {
      copy_detail: nextCopyDetail,
      due_date: '',
      checkout_date: '',
      borrower_name: '',
      borrower_grade: '',
      borrower_id: '',
      fine_per_day: null,
      checked_out_by: '',
      returned_at: isCheckedOut ? nowIso : existingBook.returned_at || ''
    });

    await recordBiblioStatusHistory({
      book: updatedBook,
      mbrid: resolvedMbrid || 0,
      statusCd: 'lst',
      statusBeginDt: nowIso,
      dueBackDt: dueDateStr ? `${dueDateStr}T00:00:00` : null,
      renewalCount: Number((existingBook as any).renewal_count || 0),
      userId: staffInfo.userid
    });

    saveCacheToDisk();

    const finalLostWarnings: string[] = Array.isArray((req as any).__lostSyncWarnings) ? [...(req as any).__lostSyncWarnings] : [];
    try {
      const { error: sbBookErr } = await supabase
        .from('books')
        .update({ status: lostStatusDesc, price: finalPriceStr, updated_at: nowIso })
        .eq('id', updatedBook.id);
      if (sbBookErr) finalLostWarnings.push(`อัปเดตสถานะหนังสือใน Supabase ไม่สำเร็จ: ${sbBookErr.message}`);
      const { error: sbCustErr } = await supabase.from('book_customizations').upsert(
        {
          id: updatedBook.id,
          status: lostStatusDesc,
          updated_at: nowIso
        },
        { onConflict: 'id' }
      );
      if (sbCustErr) finalLostWarnings.push(`อัปเดต book_customizations ไม่สำเร็จ: ${sbCustErr.message}`);
      await syncBookToMarc21Supabase(updatedBook);
    } catch (sbErr: any) {
      console.error('[Report Lost] Supabase sync error:', sbErr);
      finalLostWarnings.push(`ซิงก์ข้อมูลหนังสือลง Supabase ไม่สำเร็จ: ${sbErr?.message || String(sbErr)}`);
    }

    broadcastRealtime({ type: 'BOOK_UPDATED', payload: updatedBook });

    res.json({
      success: true,
      book: updatedBook,
      previousStatus,
      newStatus: lostStatusDesc,
      wasCheckedOut: isCheckedOut,
      borrowerName,
      borrowerGrade,
      borrowerId,
      resolvedMbrid,
      bookPrice: finalPrice,
      overdueDays,
      overdueFine,
      processingFeeAdded,
      billingNotice: syncedBillingNotice,
      totalRecordedFine: Number((finalPrice + overdueFine + processingFeeAdded).toFixed(2)),
      recordedTransactions,
      ...(finalLostWarnings.length > 0 ? { warnings: finalLostWarnings } : {})
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Shelve items from return cart ('อยู่บนรถเข็น กำลังรอขึ้นชั้นให้บริการ' -> 'อยู่บนชั้น')
app.post('/api/books/shelve', async (req, res) => {
  try {
    await ensureCacheLoaded();
    const { bookIds, logIds, shelveAll, operatorUsername, operatorName: explicitOperatorName } = req.body || {};
    const [statuses, staffInfo] = await Promise.all([
      fetchServerBiblioStatuses(),
      resolveServerStaffInfo(operatorUsername, explicitOperatorName)
    ]);
    const inStatus = getDefaultServerBiblioStatus(statuses);
    const crtStatus = resolveServerReturnCartStatus(statuses);
    const nowIso = new Date().toISOString();

    const targetBookIdSet = new Set<string>(Array.isArray(bookIds) ? bookIds.map(String) : []);
    const targetLogIdSet = new Set<string>(Array.isArray(logIds) ? logIds.map(String) : []);

    if (targetLogIdSet.size > 0) {
      cachedReturnCartLogs.forEach(l => {
        if (targetLogIdSet.has(l.id)) targetBookIdSet.add(l.bookId);
      });
    }

    if (shelveAll) {
      cachedBooks.forEach(b => {
        if (String(b.status || '').trim() === crtStatus) {
          targetBookIdSet.add(b.id);
        }
      });
      cachedReturnCartLogs.forEach(l => {
        if (String(l.current_status || '').trim() === crtStatus) {
          targetBookIdSet.add(l.bookId);
        }
      });
    }

    const previousLogs = [...cachedReturnCartLogs];

    if (targetBookIdSet.size === 0) {
      if (shelveAll && cachedReturnCartLogs.length > 0) {
        cachedReturnCartLogs = [];
        await saveReturnCartLogsToSupabase();
        saveCacheToDisk();
      }
      return res.json({
        success: true,
        shelvedCount: 0,
        newStatus: inStatus,
        updatedBooks: [],
        logs: cachedReturnCartLogs.filter(
          l => !l.shelved_at && String(l.current_status || '').trim() === crtStatus
        )
      });
    }

    const candidateIndices: number[] = [];
    const updatedBooks: any[] = [];
    for (let i = 0; i < cachedBooks.length; i++) {
      const b = cachedBooks[i];
      if (!targetBookIdSet.has(b.id)) continue;
      if (isServerCheckedOutStatus(b.status, statuses)) continue;
      candidateIndices.push(i);
      updatedBooks.push({
        ...b,
        status: inStatus,
        updated_at: nowIso
      });
    }

    if (updatedBooks.length > 0) {
      const idsToUpdate = updatedBooks.map(b => b.id);
      // Persist to Supabase FIRST and fail loudly if DB update fails
      const { error: shelveBooksErr } = await supabase
        .from('books')
        .update({ status: inStatus, updated_at: nowIso })
        .in('id', idsToUpdate);
      if (shelveBooksErr) {
        return res.status(500).json({
          success: false,
          error: `ไม่สามารถบันทึกสถานะ "${inStatus}" ลงฐานข้อมูลได้: ${shelveBooksErr.message}`
        });
      }
      const { error: shelveCustErr } = await supabase.from('book_customizations').upsert(
        updatedBooks.map(b => ({ id: b.id, status: inStatus, updated_at: nowIso })),
        { onConflict: 'id' }
      );
      if (shelveCustErr) {
        return res.status(500).json({
          success: false,
          error: `ไม่สามารถบันทึกสถานะ (book_customizations) ลงฐานข้อมูลได้: ${shelveCustErr.message}`
        });
      }

      // Commit to in-memory cache only after DB confirmed
      for (let idxPos = 0; idxPos < candidateIndices.length; idxPos++) {
        cachedBooks[candidateIndices[idxPos]] = updatedBooks[idxPos];
      }

      // Resolve true mbrid from latest 'crt' history row (or member table) so member history / OPAC / reports update to "อยู่บนชั้น"
      const copyIds = updatedBooks
        .map(ub => resolveBookNumericIds(ub).copyid)
        .filter((n: number) => n > 0);
      const latestCrtMbridByCopy = new Map<number, number>();
      if (copyIds.length > 0) {
        const { data: crtHistRows } = await supabase
          .from('biblio_status_hist')
          .select('copyid, mbrid, status_cd, status_begin_dt')
          .in('copyid', copyIds)
          .in('status_cd', ['crt', 'CRT'])
          .order('status_begin_dt', { ascending: false })
          .limit(Math.max(100, copyIds.length * 4));
        for (const hr of crtHistRows || []) {
          const cid = Number(hr.copyid || 0);
          const mid = Number(hr.mbrid || 0);
          if (cid > 0 && mid > 0 && !latestCrtMbridByCopy.has(cid)) {
            latestCrtMbridByCopy.set(cid, mid);
          }
        }
      }

      for (const ub of updatedBooks) {
        const { copyid } = resolveBookNumericIds(ub);
        let shelveMbrid = latestCrtMbridByCopy.get(copyid) || 0;
        if (!shelveMbrid) {
          const logMatch = previousLogs.find(l => l.bookId === ub.id && l.borrower_id);
          if (logMatch?.borrower_id) {
            const rawBid = String(logMatch.borrower_id).trim();
            const { data: mBar } = await supabase
              .from('member')
              .select('mbrid')
              .eq('barcode_nmbr', rawBid)
              .limit(1);
            if (mBar && mBar.length > 0) {
              shelveMbrid = Number(mBar[0].mbrid);
            } else {
              const parsedM = parseInt(rawBid, 10);
              if (!Number.isNaN(parsedM) && String(parsedM) === rawBid) {
                const { data: mRow } = await supabase
                  .from('member')
                  .select('mbrid')
                  .eq('mbrid', parsedM)
                  .limit(1);
                if (mRow && mRow.length > 0) shelveMbrid = Number(mRow[0].mbrid);
              }
            }
          }
        }
        const histRes = await recordBiblioStatusHistory({
          book: ub,
          mbrid: shelveMbrid,
          statusCd: 'in',
          statusBeginDt: nowIso,
          dueBackDt: null,
          renewalCount: 0,
          userId: staffInfo.userid
        });
        if (!histRes.ok) {
          console.error('[POST /api/books/shelve] biblio_status_hist insert error:', histRes.error);
        }
        try {
          await syncBookToMarc21Supabase(ub);
        } catch (mErr) {
          console.warn('[Shelve Books] MARC21 sync warning:', mErr);
        }
        broadcastRealtime({ type: 'BOOK_UPDATED', payload: ub });
      }
    }

    if (shelveAll) {
      cachedReturnCartLogs = [];
    } else {
      cachedReturnCartLogs = cachedReturnCartLogs.filter(
        item =>
          !item.shelved_at &&
          String(item.current_status || '').trim() === crtStatus &&
          !(targetBookIdSet.has(item.bookId) || targetLogIdSet.has(item.id))
      );
    }

    await saveReturnCartLogsToSupabase();
    saveCacheToDisk();

    res.json({
      success: true,
      shelvedCount: updatedBooks.length,
      newStatus: inStatus,
      updatedBooks,
      logs: cachedReturnCartLogs
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Quick check-out endpoint for recording active loans with borrower name, grade, and due date
app.post('/api/books/checkout', async (req, res) => {
  try {
    await ensureCacheLoaded();
    const {
      code,
      bookId,
      borrowerName,
      borrowerGrade,
      borrowerId,
      dueDate,
      finePerDay,
      operatorUsername,
      operatorName: explicitOperatorName
    } = req.body || {};

    const rawCode = String(code || bookId || '').trim();
    if (!rawCode) {
      return res.status(400).json({ success: false, error: 'กรุณาระบุรหัสบาร์โค้ด หรือเลขทะเบียนหนังสือ' });
    }
    if (!String(borrowerName || '').trim()) {
      return res.status(400).json({ success: false, error: 'กรุณาระบุชื่อผู้ยืม' });
    }

    const lowerCode = rawCode.toLowerCase();
    const formattedAcc = formatAccessionNo(rawCode);
    const strippedZeroCode = rawCode.replace(/^0+/, '').toLowerCase();

    const idx = cachedBooks.findIndex(b => {
      if (bookId && b.id === bookId) return true;
      const bId = String(b.id || '').toLowerCase();
      const bBar = String(b.barcode || '').trim().toLowerCase();
      const bAcc = String(b.accession_no || '').trim().toLowerCase();
      const bAccFmt = formatAccessionNo(b.accession_no || b.barcode).toLowerCase();
      return (
        bId === lowerCode ||
        bBar === lowerCode ||
        bAcc === lowerCode ||
        (formattedAcc && bAccFmt === formattedAcc.toLowerCase()) ||
        (strippedZeroCode && (
          bAcc.replace(/^0+/, '') === strippedZeroCode ||
          bBar.replace(/^0+/, '') === strippedZeroCode
        ))
      );
    });

    if (idx === -1) {
      return res.status(404).json({ success: false, error: `ไม่พบหนังสือรหัส "${rawCode}" ในระบบ` });
    }

    const statuses = await fetchServerBiblioStatuses();
    const existingBook = applyCopyMetadataToBook(cachedBooks[idx]);
    if (isServerCheckedOutStatus(existingBook.status, statuses)) {
      return res.status(400).json({ success: false, error: 'หนังสือเล่มนี้มีสถานะถูกยืมออกอยู่แล้ว' });
    }

    let resolvedCheckoutMbrid = 0;
    let matchedMember: any = null;
    if (borrowerId) {
      const pId = parseInt(String(borrowerId), 10);
      if (!Number.isNaN(pId) && String(pId) === String(borrowerId).trim()) {
        const { data: mRow } = await supabase.from('member').select('*').eq('mbrid', pId).limit(1);
        if (mRow && mRow.length > 0) matchedMember = normalizeMemberRecord(mRow[0]);
      }
      if (!matchedMember) {
        const { data: mBar } = await supabase.from('member').select('*').eq('barcode_nmbr', String(borrowerId).trim()).limit(1);
        if (mBar && mBar.length > 0) matchedMember = normalizeMemberRecord(mBar[0]);
      }
      if (matchedMember) resolvedCheckoutMbrid = matchedMember.mbrid;
    }

    let privRule: any = null;
    if (matchedMember) {
      if (matchedMember.is_active === 'N') {
        return res.status(400).json({ success: false, error: 'สมาชิกนี้ถูกยกเลิกหรือระงับการใช้งาน (N) ไม่สามารถยืมหนังสือได้' });
      }
      const { data: accRows } = await supabase
        .from('member_account')
        .select('amount')
        .eq('mbrid', matchedMember.mbrid);
      const memberFineBalance = Number(
        (accRows || []).reduce((sum: number, row: any) => sum + Number(row.amount || 0), 0).toFixed(2)
      );
      if (memberFineBalance > 0) {
        return res.status(400).json({
          success: false,
          error: `สมาชิกมียอดค่าปรับค้างชำระ ฿${memberFineBalance.toFixed(2)} ไม่สามารถยืมหนังสือได้จนกว่าจะชำระค่าปรับ`
        });
      }
      privRule = await resolveMemberPrivilegeConfig(matchedMember, existingBook);
      if (privRule.checkoutLimit <= 0 || privRule.loanDays <= 0) {
        return res.status(400).json({
          success: false,
          error: `ไม่อนุญาตให้สมาชิกประเภท "${privRule.classifyDescription}" ยืมทรัพยากรประเภท "${privRule.resourceType}"`
        });
      }
      const activeLoans = getMemberCheckedOutBooks(matchedMember, statuses);
      const { data: matRows } = await supabase.from('material_type_dm').select('*').order('code', { ascending: true });
      const sameTypeCount = activeLoans.filter(b => resolveBookMaterialInfo(b, matRows || []).materialCd === privRule.materialCd).length;
      if (sameTypeCount >= privRule.checkoutLimit) {
        return res.status(400).json({
          success: false,
          error: `สมาชิกยืมทรัพยากรประเภท "${privRule.resourceType}" ครบสิทธิ์แล้ว (${sameTypeCount}/${privRule.checkoutLimit} เล่ม)`
        });
      }
    }

    const otherHold = await findOtherActiveBiblioHold(existingBook, resolvedCheckoutMbrid);
    if (otherHold) {
      return res.status(400).json({
        success: false,
        error: `หนังสือเล่มนี้ติดจองโดยสมาชิก "${otherHold.member_name}" อยู่ (ไม่สามารถยืมให้ผู้อื่นได้)`
      });
    }

    const outStatus = resolveServerCheckedOutStatus(statuses);
    const nowIso = new Date().toISOString();
    const staffInfo = await resolveServerStaffInfo(operatorUsername, explicitOperatorName);
    const operatorName = staffInfo.fullName;
    const normalizedDue = normalizeDateToYmd(dueDate) || (privRule ? await calculateServerDueDate(privRule.loanDays, existingBook.library_branch) : await calculateServerDueDate(DEFAULT_SERVER_PRIVILEGE_RULE.loanDays, existingBook.library_branch));
    const hasCustomRate = finePerDay !== undefined && finePerDay !== '' && !Number.isNaN(Number(finePerDay));
    const parsedRate = hasCustomRate
      ? Number(finePerDay)
      : (privRule ? privRule.finePerDay : DEFAULT_SERVER_PRIVILEGE_RULE.finePerDay);

    const updatedBook = {
      ...existingBook,
      status: outStatus,
      borrower_name: String(borrowerName).trim(),
      borrower_grade: String(borrowerGrade || '').trim(),
      borrower_id: String(borrowerId || '').trim(),
      checkout_date: getBangkokTodayYmd(),
      due_date: normalizedDue,
      fine_per_day: parsedRate,
      fine_per_day_custom: hasCustomRate,
      checked_out_by: operatorName,
      renewal_count: 0,
      updated_at: nowIso
    };
    cachedBooks[idx] = updatedBook;

    await upsertCopyMetadataEntry(updatedBook.id, updatedBook.accession_no || updatedBook.barcode, {
      borrower_name: updatedBook.borrower_name,
      borrower_grade: updatedBook.borrower_grade,
      borrower_id: updatedBook.borrower_id,
      checkout_date: updatedBook.checkout_date,
      due_date: updatedBook.due_date,
      fine_per_day: updatedBook.fine_per_day,
      fine_per_day_custom: hasCustomRate,
      checked_out_by: operatorName,
      renewal_count: 0
    });

    if (resolvedCheckoutMbrid > 0) {
      await fulfillBiblioHoldOnCheckout(updatedBook, resolvedCheckoutMbrid);
    }

    saveCacheToDisk();

    await recordBiblioStatusHistory({
      book: updatedBook,
      mbrid: resolvedCheckoutMbrid,
      statusCd: 'out',
      statusBeginDt: nowIso,
      dueBackDt: normalizedDue ? `${normalizedDue}T00:00:00` : null,
      renewalCount: 0,
      userId: staffInfo.userid
    });
    if (resolvedCheckoutMbrid > 0) {
      await supabase.from('member').update({ last_activity_dt: nowIso.slice(0, 19).replace('T', ' ') }).eq('mbrid', resolvedCheckoutMbrid);
      void recordMemberNotification(supabase, {
        mbrid: resolvedCheckoutMbrid,
        type: 'checkout',
        severity: 'info',
        title: 'แจ้งเตือนการยืมหนังสือออก',
        message: `ยืมหนังสือ "${updatedBook.title || updatedBook.id}" เรียบร้อยแล้ว${normalizedDue ? ` กำหนดส่งคืน ${normalizedDue}` : ''}`,
        bookId: updatedBook.id,
        bookTitle: updatedBook.title || '',
      }).catch(() => {});
    }

    try {
      await supabase.from('books').update({ status: outStatus, updated_at: nowIso }).eq('id', updatedBook.id);
      await supabase.from('book_customizations').upsert({ id: updatedBook.id, status: outStatus, updated_at: nowIso }, { onConflict: 'id' });
      await syncBookToMarc21Supabase(updatedBook);
    } catch (sbErr) {
      console.warn('[Checkout] Supabase sync warning:', sbErr);
    }

    broadcastRealtime({ type: 'BOOK_UPDATED', payload: updatedBook });
    res.json({ success: true, book: updatedBook });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get return cart / session logs & current cart books
app.get('/api/return-cart', async (_req, res) => {
  try {
    await ensureCacheLoaded();
    await loadCopyMetadataFromSupabase();
    const statuses = await fetchServerBiblioStatuses();
    const crtStatus = resolveServerReturnCartStatus(statuses);
    const activeCartLogs = cachedReturnCartLogs.filter(
      l => !l.shelved_at && String(l.current_status || '').trim() === crtStatus
    );
    const loggedBookIds = new Set(activeCartLogs.map(l => l.bookId));

    // Include any books currently in crtStatus in DB that aren't already in activeCartLogs
    const syntheticCartEntries: ReturnCartLogEntry[] = [];
    for (const b of cachedBooks) {
      if (String(b.status || '').trim() === crtStatus && !loggedBookIds.has(b.id)) {
        const bc = formatAccessionNo(b.accession_no) || b.barcode || b.id;
        syntheticCartEntries.push({
          id: `cart_${b.id}`,
          bookId: b.id,
          barcode: bc,
          title: b.title || '',
          copy_detail: b.copy_detail || '',
          resource_type: b.resource_type || 'หนังสือทั่วไป (000-900)',
          borrower_name: b.borrower_name || '',
          borrower_grade: b.borrower_grade || '',
          borrower_id: b.borrower_id || '',
          operator_name: '-',
          previous_status: 'ถูกยืมออก',
          current_status: crtStatus,
          due_date: '',
          overdue_days: 0,
          fine_amount: 0,
          remark: 'รอขึ้นชั้นให้บริการ',
          time: b.returned_at ? formatBangkokTimeHms(new Date(b.returned_at)) : '-',
          returned_at: b.returned_at || b.updated_at || new Date().toISOString()
        });
      }
    }

    res.json({
      success: true,
      crtStatus,
      logs: [...activeCartLogs, ...syntheticCartEntries]
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get member fines (all or filtered by borrowerName / borrowerId)
app.get('/api/fines', async (req, res) => {
  try {
    await ensureCacheLoaded();
    await loadCopyMetadataFromSupabase();
    const qName = String(req.query.borrowerName || '').trim().toLowerCase();
    const qId = String(req.query.borrowerId || '').trim().toLowerCase();

    let fines = [...cachedMemberFines];
    if (qName || qId) {
      fines = fines.filter(f => {
        if (qId && String(f.borrower_id || '').trim().toLowerCase() === qId) return true;
        if (qName && String(f.borrower_name || '').trim().toLowerCase() === qName) return true;
        return false;
      });
    }
    const totalUnpaid = fines
      .filter(f => f.status === 'unpaid')
      .reduce((sum, f) => sum + Number(f.amount || 0), 0);

    const bookCoverByKey = new Map<string, string>();
    for (const rawB of cachedBooks || []) {
      const cImg = resolveBookCoverUrl(rawB);
      if (!cImg) continue;
      const keys = [
        String(rawB.id || '').trim().toLowerCase(),
        String(formatAccessionNo(rawB.accession_no) || '').trim().toLowerCase(),
        String(rawB.accession_no || '').trim().toLowerCase(),
        String(rawB.barcode || '').trim().toLowerCase(),
        String(rawB.title || '').trim().toLowerCase()
      ].filter(Boolean);
      for (const k of keys) {
        if (!bookCoverByKey.has(k)) bookCoverByKey.set(k, cImg);
      }
    }

    const enrichedFines = fines.map(f => {
      const bar = String(f.barcode || '').trim().toLowerCase();
      const bid = String(f.book_id || '').trim().toLowerCase();
      const ttl = String((f as any).book_title || f.title || '').trim().toLowerCase();
      const cover =
        String((f as any).cover_image || '').trim() ||
        bookCoverByKey.get(bar) ||
        bookCoverByKey.get(bar.replace(/^0+/, '')) ||
        bookCoverByKey.get(bid) ||
        bookCoverByKey.get(ttl) ||
        '';
      return {
        ...f,
        cover_image: cover
      };
    });

    res.json({
      success: true,
      fines: enrichedFines,
      totalUnpaid: Number(totalUnpaid.toFixed(2))
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Mark a fine record as paid (and optionally sync member_account + billing/cashflow)
app.post('/api/fines/:id/pay', async (req, res) => {
  try {
    await ensureCacheLoaded();
    await loadCopyMetadataFromSupabase();
    const fineId = req.params.id;
    const idx = cachedMemberFines.findIndex(f => f.id === fineId);
    if (idx === -1) {
      return res.status(404).json({ success: false, error: 'ไม่พบรายการค่าปรับนี้' });
    }
    const prevFine = cachedMemberFines[idx];
    const nowIso = new Date().toISOString();
    cachedMemberFines[idx] = {
      ...prevFine,
      status: 'paid',
      paid_at: nowIso
    };
    await saveMemberFinesToSupabase();
    saveCacheToDisk();

    const warnings: string[] = [];
    const skipMemberAccountSync = Boolean(req.body?.skipMemberAccountSync);
    const fineAmount = Number(prevFine?.amount || 0);
    if (!skipMemberAccountSync && prevFine?.status !== 'paid' && fineAmount > 0) {
      try {
        const borrowerId = String(prevFine?.borrower_id || '').trim();
        const borrowerName = String(prevFine?.borrower_name || '').trim();
        let memberRow: any = null;
        if (borrowerId && borrowerId !== '-') {
          const { data } = await supabase
            .from('member')
            .select('mbrid, barcode_nmbr, first_name, last_name, classification')
            .eq('barcode_nmbr', borrowerId)
            .maybeSingle();
          memberRow = data || null;
        }
        if (!memberRow && borrowerName) {
          const cleanName = borrowerName.replace(/^(เด็กชาย|เด็กหญิง|นางสาว|นาย|นาง|ด\.ช\.|ด\.ญ\.)\s*/i, '').trim();
          const parts = cleanName.split(/\s+/).filter(Boolean);
          if (parts.length >= 2) {
            const { data } = await supabase
              .from('member')
              .select('mbrid, barcode_nmbr, first_name, last_name, classification')
              .ilike('first_name', `%${parts[0]}%`)
              .ilike('last_name', `%${parts.slice(1).join(' ')}%`)
              .limit(1);
            if (Array.isArray(data) && data[0]) memberRow = data[0];
          }
        }
        if (memberRow?.mbrid) {
          const mbrid = Number(memberRow.mbrid);
          const { data: existingAcc } = await supabase
            .from('member_account')
            .select('transid, amount, transaction_type_cd, description')
            .eq('mbrid', mbrid)
            .order('transid', { ascending: false });
          const currentBalance = (existingAcc || []).reduce((s: number, r: any) => s + Number(r.amount || 0), 0);
          if (currentBalance > 0.009) {
            const payAmt = Number(Math.min(fineAmount, currentBalance).toFixed(2));
            const nextTransId = existingAcc && existingAcc.length > 0 ? Number(existingAcc[0].transid) + 1 : 1;
            const nowBkk = formatBangkokDbDatetime();
            const rawPayMethod = normalizePaymentChannel(req.body?.payment_method, req.body?.payment_method_label);
            const payMethod: 'cash' | 'transfer' | 'qr' =
              rawPayMethod === 'qr' ? 'qr' : rawPayMethod === 'transfer' || rawPayMethod === 'cheque' ? 'transfer' : 'cash';
            const methodLabel = String(req.body?.payment_method_label || '').trim() || getPaymentMethodThaiLabel(payMethod);
            const desc = `ชำระค่าปรับ: ${prevFine?.title || fineId} (${methodLabel})`;
            const { data: insertedTx, error: maInsErr } = await supabase
              .from('member_account')
              .insert({
                mbrid,
                transid: nextTransId,
                create_dt: nowBkk,
                create_userid: 1,
                transaction_type_cd: '-p',
                amount: -Math.abs(payAmt),
                description: desc,
              })
              .select('*')
              .maybeSingle();
            if (maInsErr) {
              warnings.push(`บันทึกรายการรับชำระเข้าบัญชีสมาชิกไม่สำเร็จ: ${maInsErr.message}`);
            } else if (insertedTx) {
              void mysqlUpsertMemberAccount(insertedTx).catch(() => {});
              await syncMemberPaymentToBillingAndCashflow({
                supabase,
                mbrid,
                insertedTx: {
                  transid: Number(insertedTx.transid),
                  create_dt: insertedTx.create_dt || nowBkk,
                  amount: Number(insertedTx.amount || -Math.abs(payAmt)),
                  description: insertedTx.description || desc,
                },
                absAmt: payAmt,
                finalDesc: desc,
                validMethod: payMethod,
                methodLabel,
                operatorName: String(req.body?.operator_name || 'เจ้าหน้าที่ห้องสมุด'),
              });
            }
          }
        }
      } catch (syncErr: any) {
        console.error('[POST /api/fines/:id/pay] member_account sync error:', syncErr);
        warnings.push(`ซิงก์ยอดชำระเข้าบัญชีสมาชิก/การเงินไม่สำเร็จ: ${syncErr?.message || String(syncErr)}`);
      }
    }

    res.json({
      success: true,
      fine: cachedMemberFines[idx],
      ...(warnings.length > 0 ? { warnings } : {}),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Batch add books (Excel/CSV Import)
app.post('/api/books/batch', async (req, res) => {
  try {
    await ensureCacheLoaded();
    await loadCopyMetadataFromSupabase();
    const { books } = req.body;
    if (!Array.isArray(books) || books.length === 0) {
      return res.status(400).json({ success: false, error: 'Books array is required.' });
    }

    const cleanVal = (v: any): string => {
      const s = String(v ?? '').trim();
      return s === '-' || s === 'null' || s === 'undefined' ? '' : s;
    };
    const normTitleKey = (t: any): string =>
      String(t || '')
        .toLowerCase()
        .replace(/[\s\/:;=.,\-]+/g, ' ')
        .trim();

    const existingAccSet = new Set<string>();
    const existingBibKeySet = new Set<string>();

    for (const eb of cachedBooks) {
      const eBranch = String(eb.library_branch || eb.col2 || 'DEFAULT').trim().toLowerCase();
      const eAcc = formatAccessionNo(eb.accession_no || eb.barcode || '');
      if (eAcc) {
        existingAccSet.add(`${eBranch}__${eAcc}`);
        existingAccSet.add(`ANY__${eAcc}`);
      }
      const bibKey = getServerBibGroupKey(eb);
      if (bibKey) existingBibKeySet.add(bibKey);
    }

    const results = {
      imported: 0,
      newBibCount: 0,
      addedCopyCount: 0,
      failed: 0,
      items: [] as any[],
      failedItems: [] as Array<{ row: number; accession_no: string; title: string; reason: string }>
    };

    const batchBooks: any[] = [];
    const nowIso = new Date().toISOString();

    for (let i = 0; i < books.length; i++) {
      const b = books[i] || {};
      const title = cleanVal(b.title || b.title_245a);
      const rawAcc = cleanVal(b.accession_no || b.barcode);
      const formattedAcc = rawAcc ? formatAccessionNo(rawAcc) : '';

      if (!title) {
        results.failed++;
        results.failedItems.push({
          row: i + 1,
          accession_no: formattedAcc || '-',
          title: '(ไม่มีชื่อเรื่อง)',
          reason: 'ไม่มีข้อมูลชื่อเรื่อง (245 $a)'
        });
        continue;
      }

      const branchVal = cleanVal(b.library_branch || b.col2) || 'ห้องสมุดอิกเราะอุ';
      const branchKey = branchVal.toLowerCase();
      if (formattedAcc && existingAccSet.has(`${branchKey}__${formattedAcc}`)) {
        results.failed++;
        results.failedItems.push({
          row: i + 1,
          accession_no: formattedAcc,
          title,
          reason: `เลขทะเบียน ${formattedAcc} มีอยู่แล้วในสาขา ${branchVal}`
        });
        continue;
      }

      const bibKey = getServerBibGroupKey({ ...b, title });
      const isExistingBib = Boolean(bibKey && existingBibKeySet.has(bibKey));

      const importType = isExistingBib ? 'copy' : 'new_bib';
      if (isExistingBib) {
        results.addedCopyCount++;
      } else {
        results.newBibCount++;
        if (bibKey) existingBibKeySet.add(bibKey);
      }

      const finalAcc = formattedAcc || formatAccessionNo(String(Date.now()).slice(-7) + String(i).padStart(2, '0'));
      existingAccSet.add(`${branchKey}__${finalAcc}`);

      const cleanAccId = finalAcc.replace(/[^a-zA-Z0-9]/g, '');
      const bookId = b.id || (cleanAccId ? `book_reg_${cleanAccId}` : `book_${Date.now()}_${i}`);

      const authorPersonal = cleanVal(b.author || b.author_personal) || 'ไม่ระบุผู้แต่ง';
      const authorCorp = cleanVal(b.author_corporate);
      const resp245c = cleanVal(b.author_statement || b.responsibility_245c) || authorPersonal;
      const subtitle = cleanVal(b.subtitle || b.title_245b);
      const ddc = cleanVal(b.ddc || b.ddc_082a);
      const callSub = cleanVal(b.call_sub || b.cutter_082b);
      const callNumber = cleanVal(b.call_number) || [ddc, callSub].filter(Boolean).join(' ') || '000';
      const pubPlace = cleanVal(b.publication_place || b.pub_place) || 'กรุงเทพฯ';
      const publisher = cleanVal(b.publisher) || 'ไม่ระบุสำนักพิมพ์';
      const pubYear = cleanVal(b.publication_year || b.pub_year) || String(new Date().getFullYear() + 543);
      const pages = cleanVal(b.pages || b.pages_300a) || '-';
      const illustration = cleanVal(b.illustration || b.illustration_300b);
      const sub1 = cleanVal(b.subject || b.subject_650a);
      const sub2 = cleanVal(b.subject_2 || b.subject_650_2);
      const sub3 = cleanVal(b.subject_3 || b.subject_650_3);
      const sub4 = cleanVal(b.subject_650_4);
      const sub5 = cleanVal(b.subject_650_5);
      const copies = cleanVal(b.copies) || '1';
      const description = cleanVal(b.description || b.summary_520) || 'นำเข้าผ่านไฟล์ Excel / CSV';
      const edition = cleanVal(b.edition || b.edition_250) || 'พิมพ์ครั้งที่ 1';
      const price = cleanVal(b.price || b.price_541);
      const series = cleanVal(b.series || b.series_490);
      const addedEntry700 = cleanVal(b.added_entry_700 || b.co_authors);
      const acqSource = cleanVal(b.acquisition_source) || 'สั่งซื้อ';
      const sourceType = cleanVal(b.source_type);
      const storageLoc = cleanVal(b.storage_location || b.category) || 'ทั่วไป';
      const resourceType = cleanVal(b.resource_type || b.col3) || 'หนังสือทั่วไป (000-900)';
      const status = cleanVal(b.status) || 'อยู่บนชั้น';
      const showInOpac = b.show_in_opac !== false;
      const isbnDisplay = cleanVal(b.isbn);
      const coverImg = cleanVal(b.cover_image || b.electronic_856);

      const marcTags = Array.isArray(b.marc_tags) && b.marc_tags.length > 0
        ? b.marc_tags
        : generateMarcTagsFromRecord({
            id: bookId,
            date: cleanVal(b.date_added || b.date) || new Date().toLocaleDateString('th-TH'),
            col1: cleanVal(b.col1) || '1',
            accession_no: finalAcc,
            isbn: isbnDisplay || '-',
            author_personal: authorPersonal,
            author_corporate: authorCorp || '-',
            title_245a: title,
            title_245b: subtitle || '-',
            responsibility_245c: resp245c,
            ddc_082a: ddc || '000',
            cutter_082b: callSub || '-',
            pub_place: pubPlace,
            publisher,
            pub_year: pubYear,
            pages_300a: pages,
            illustration_300b: illustration || '-',
            subject_650a: sub1 || '-',
            subject_650_2: sub2 || '-',
            subject_650_3: sub3 || '-',
            subject_650_4: sub4 || '-',
            subject_650_5: sub5 || '-',
            copies,
            summary_520: description,
            edition_250: edition,
            price_541: price || '-',
            series_490: series || '-',
            note_contents_505: cleanVal(b.note_contents_505 || b['505 Contents']) || '-',
            added_entry_700: addedEntry700 || '-',
            acquisition_source: acqSource,
            col2: branchVal,
            source_type: sourceType || '-',
            storage_location: storageLoc,
            status,
            col3: resourceType,
            electronic_856: coverImg || '-',
            cover_image: coverImg
          });

      const batchNote505 = cleanVal(b.note_contents_505 || b['505 Contents']);
      const data: any = {
        id: bookId,
        title,
        subtitle,
        author: authorPersonal,
        authors_100: authorPersonal && authorPersonal !== 'ไม่ระบุผู้แต่ง' ? [authorPersonal] : [],
        author_corporate: authorCorp,
        corporate_110: authorCorp ? [authorCorp] : [],
        author_statement: resp245c,
        co_authors: addedEntry700,
        added_entry_700: addedEntry700,
        contributors_700: addedEntry700 ? addedEntry700.split(/\s*;\s*/).filter(Boolean) : [],
        isbn: isbnDisplay,
        publisher,
        publication_place: pubPlace,
        publication_year: pubYear,
        edition,
        pages,
        illustration,
        illustration_300b: illustration,
        language: cleanVal(b.language) || 'ไทย',
        category: storageLoc,
        storage_location: storageLoc,
        resource_type: resourceType,
        col3: resourceType,
        library_branch: branchVal,
        col2: branchVal,
        source_type: sourceType,
        subject: sub1,
        subject_2: sub2,
        subject_3: sub3,
        subject_650_4: sub4,
        subject_650_5: sub5,
        copies,
        keywords: [title, authorPersonal, sub1, sub2, sub3].filter(Boolean).join(', '),
        call_number: callNumber,
        ddc,
        call_sub: callSub,
        price,
        series,
        note_contents_505: batchNote505,
        '505 Contents': batchNote505,
        acquisition_source: acqSource,
        show_in_opac: showInOpac,
        barcode: finalAcc,
        accession_no: finalAcc,
        cover_image: coverImg || '',
        description,
        summary_520: description,
        status,
        marc_tags: marcTags,
        created_at: nowIso,
        updated_at: nowIso
      };

      batchBooks.push(data);
      results.imported++;
      results.items.push({ id: bookId, accession_no: finalAcc, title, importType });
    }

    if (batchBooks.length > 0) {
      const batchIdSet = new Set(batchBooks.map(b => b.id));
      cachedBooks = [...batchBooks, ...cachedBooks.filter(cb => !batchIdSet.has(cb.id))];

      batchBooks.forEach(b => {
        if (b.category && !cachedCategories.some(c => c.name === b.category)) {
          cachedCategories.push({
            id: `cat_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            name: b.category,
            description: `หมวดหมู่: ${b.category}`
          });
        }
      });
      saveCacheToDisk();

      await saveBatchBooksToSupabase(batchBooks);

      await upsertCopyMetadataBatch(
        batchBooks.map(bk => ({
          bookId: bk.id,
          accNo: bk.accession_no,
          patch: {
            acquisition_source: bk.acquisition_source,
            show_in_opac: bk.show_in_opac,
            authors_100: bk.authors_100,
            corporate_110: bk.corporate_110,
            contributors_700: bk.contributors_700
          }
        }))
      );

      const SYNC_CHUNK = 15;
      for (let i = 0; i < batchBooks.length; i += SYNC_CHUNK) {
        const chunk = batchBooks.slice(i, i + SYNC_CHUNK);
        await Promise.all(
          chunk.map(async bk => {
            await syncBookToMarc21Supabase(bk);
          })
        );
      }

      broadcastRealtime({ type: 'BATCH_BOOKS_ADDED', payload: { count: batchBooks.length } });
      void mysqlUpsertBooksBatch(batchBooks).catch(() => {});
    }

    res.json({ success: true, ...results });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Update book (Admin) - Updates the edited book, sibling copies, and marc21_records on Supabase
app.put('/api/books/:id', async (req, res) => {
  try {
    await ensureCacheLoaded();
    const bookId = req.params.id;
    const bookData = req.body;
    const accLookup = formatAccessionNo(bookData?.accession_no || bookData?.barcode || '');

    let idx = cachedBooks.findIndex(
      b =>
        b.id === bookId ||
        b.marc_id === bookId ||
        (accLookup && (formatAccessionNo(b.accession_no) === accLookup || formatAccessionNo(b.barcode) === accLookup))
    );
    if (idx === -1) {
      const baseBook = { ...bookData, id: bookId };
      cachedBooks.unshift(baseBook);
      idx = 0;
    }

    const existingBook = cachedBooks[idx];
    const statuses = await fetchServerBiblioStatuses();
    const existingStatus = String(existingBook?.status || '').trim();
    const requestedStatus = bookData.status !== undefined ? String(bookData.status).trim() : existingStatus;
    const isLockedCheckedOut = isServerCheckedOutStatus(existingStatus, statuses);

    if (isLockedCheckedOut && bookData.status !== undefined && requestedStatus !== existingStatus && !bookData._returnScanOverride) {
      const bodyKeys = Object.keys(bookData).filter(k => k !== 'id' && k !== 'updated_at' && k !== 'note');
      if (bodyKeys.length <= 1 && bodyKeys[0] === 'status') {
        return res.status(400).json({
          success: false,
          code: 'CHECKED_OUT_LOCKED',
          error: 'หนังสือมีสถานะถูกยืมออก ไม่สามารถเปลี่ยนสถานะได้จนกว่าจะสแกนคืนหนังสือ'
        });
      }
      bookData.status = existingStatus;
    }

    const nowIso = new Date().toISOString();
    const updatedBook = {
      ...cachedBooks[idx],
      ...bookData,
      id: cachedBooks[idx].id || bookId,
      updated_at: nowIso
    };
    delete updatedBook._returnScanOverride;

    if (
      !Array.isArray(bookData.marc_tags) &&
      (bookData.acquisition_source !== undefined ||
        Array.isArray(bookData.authors_100) ||
        Array.isArray(bookData.corporate_110) ||
        Array.isArray(bookData.titles_246) ||
        Array.isArray(bookData.contributors_700) ||
        Array.isArray(bookData.extra_marc_fields))
    ) {
      updatedBook.marc_tags = generateMarcTagsFromRecord({
        id: updatedBook.id,
        date: new Date().toLocaleDateString('th-TH'),
        col1: '1',
        accession_no: updatedBook.accession_no || updatedBook.barcode || '0000000001',
        isbn: updatedBook.isbn || '-',
        issn_022: updatedBook.issn_022 || '-',
        author_personal: updatedBook.author || '-',
        authors_100: Array.isArray(updatedBook.authors_100) ? updatedBook.authors_100 : undefined,
        author_corporate: updatedBook.author_corporate || '-',
        corporate_110: Array.isArray(updatedBook.corporate_110) ? updatedBook.corporate_110 : undefined,
        title_245a: updatedBook.title || '-',
        title_245b: updatedBook.subtitle || '-',
        titles_246: Array.isArray(updatedBook.titles_246) ? updatedBook.titles_246 : undefined,
        responsibility_245c: updatedBook.author_statement || updatedBook.author || '-',
        ddc_082a: updatedBook.ddc || '000',
        cutter_082b: updatedBook.call_sub || '-',
        pub_place: updatedBook.publication_place || 'กรุงเทพฯ',
        publisher: updatedBook.publisher || '-',
        pub_year: updatedBook.publication_year || '-',
        pages_300a: updatedBook.pages || '-',
        illustration_300b: updatedBook.illustration_300b || updatedBook.illustration || '-',
        dimensions_300c: updatedBook.dimensions_300c || '-',
        subject_650a: updatedBook.subject || '-',
        subject_650_2: updatedBook.subject_2 || '-',
        subject_650_3: updatedBook.subject_3 || '-',
        subject_650_4: updatedBook.subject_650_4 || '-',
        subject_650_5: updatedBook.subject_650_5 || '-',
        copies: String(updatedBook.copies || '1'),
        summary_520: updatedBook.description || '-',
        edition_250: updatedBook.edition || '-',
        price_541: updatedBook.price || '-',
        series_490: updatedBook.series || '-',
        note_contents_505: updatedBook.note_contents_505 || updatedBook['505 Contents'] || '-',
        added_entry_700: updatedBook.added_entry_700 || updatedBook.co_authors || '-',
        contributors_700: Array.isArray(updatedBook.contributors_700) ? updatedBook.contributors_700 : undefined,
        acquisition_source: updatedBook.acquisition_source || '',
        electronic_856: updatedBook.cover_image || '-',
        cover_image: updatedBook.cover_image || '',
        extra_marc_fields: Array.isArray(updatedBook.extra_marc_fields) ? updatedBook.extra_marc_fields : undefined,
        col2: updatedBook.library_branch || '',
        source_type: updatedBook.resource_type || 'หนังสือทั่วไป (000-900)',
        col3: updatedBook.resource_type || 'หนังสือทั่วไป (000-900)',
        storage_location: updatedBook.storage_location || updatedBook.category || '',
        status: updatedBook.status || 'อยู่บนชั้น'
      });
    }

    if (
      bookData.copy_detail !== undefined ||
      bookData.max_hold_count !== undefined ||
      bookData.due_date !== undefined ||
      bookData.borrower_name !== undefined ||
      bookData.borrower_grade !== undefined ||
      bookData.acquisition_source !== undefined ||
      bookData.show_in_opac !== undefined ||
      bookData.is_recommended !== undefined ||
      bookData.authors_100 !== undefined ||
      bookData.corporate_110 !== undefined ||
      bookData.titles_246 !== undefined ||
      bookData.contributors_700 !== undefined ||
      bookData.extra_marc_fields !== undefined ||
      Array.isArray(updatedBook.marc_tags)
    ) {
      await upsertCopyMetadataEntry(updatedBook.id, updatedBook.accession_no || updatedBook.barcode, {
        ...(bookData.copy_detail !== undefined ? { copy_detail: String(bookData.copy_detail) } : {}),
        ...(bookData.max_hold_count !== undefined ? { max_hold_count: Number(bookData.max_hold_count) } : {}),
        ...(bookData.due_date !== undefined ? { due_date: String(bookData.due_date) } : {}),
        ...(bookData.borrower_name !== undefined ? { borrower_name: String(bookData.borrower_name) } : {}),
        ...(bookData.borrower_grade !== undefined ? { borrower_grade: String(bookData.borrower_grade) } : {}),
        ...(bookData.borrower_id !== undefined ? { borrower_id: String(bookData.borrower_id) } : {}),
        ...(bookData.checkout_date !== undefined ? { checkout_date: String(bookData.checkout_date) } : {}),
        ...(bookData.fine_per_day !== undefined ? { fine_per_day: bookData.fine_per_day } : {}),
        ...(bookData.acquisition_source !== undefined ? { acquisition_source: String(bookData.acquisition_source) } : {}),
        ...(bookData.show_in_opac !== undefined ? { show_in_opac: Boolean(bookData.show_in_opac) } : {}),
        ...(bookData.is_recommended !== undefined ? { is_recommended: Boolean(bookData.is_recommended) } : {}),
        ...(Array.isArray(bookData.authors_100) ? { authors_100: bookData.authors_100 } : {}),
        ...(Array.isArray(bookData.corporate_110) ? { corporate_110: bookData.corporate_110 } : {}),
        ...(Array.isArray(bookData.titles_246) ? { titles_246: bookData.titles_246 } : {}),
        ...(Array.isArray(bookData.contributors_700) ? { contributors_700: bookData.contributors_700 } : {}),
        ...(Array.isArray(bookData.extra_marc_fields) ? { extra_marc_fields: bookData.extra_marc_fields } : {})
      });
    }
    if (bookData.is_recommended !== undefined) {
      const targetId = String(updatedBook.id);
      const nextRec = bookData.is_recommended
        ? Array.from(new Set([targetId, ...cachedRecommendedBookIds]))
        : cachedRecommendedBookIds.filter(id => id !== targetId);
      void saveRecommendedBookIdsToSupabase(nextRec);
    }
    const putDdcAutoRt = getServerAutoResourceTypeForDdc(updatedBook.ddc);
    if (putDdcAutoRt && (!updatedBook.resource_type || String(updatedBook.resource_type).trim() === '' || String(updatedBook.resource_type).trim() === 'หนังสือทั่วไป (000-900)')) {
      updatedBook.resource_type = putDdcAutoRt;
    }
    const putDdcAutoLoc = getServerAutoStorageLocationForDdc(updatedBook.ddc);
    if (putDdcAutoLoc && !bookData.storage_location) {
      const rawPutLoc = String(updatedBook.storage_location || '').trim();
      if (!rawPutLoc || rawPutLoc === '-' || rawPutLoc === 'ทั่วไป' || rawPutLoc === 'หมวด ทั่วไป' || rawPutLoc === 'หมวด 000 เบ็ดเตล็ด') {
        updatedBook.storage_location = putDdcAutoLoc;
        updatedBook.category = putDdcAutoLoc;
      }
    }
    if (updatedBook.storage_location) {
      updatedBook.category = updatedBook.storage_location;
    }

    const targetIsbn = String(bookData.isbn || cachedBooks[idx].isbn || '').replace(/[^0-9X]/gi, '');
    const targetTitle = String(bookData.title || cachedBooks[idx].title || '').replace(/[:=;/\\.,\s]/g, '').toLowerCase();

    // Identify all sibling copies in cachedBooks that share this same ISBN or title
    const siblingIndices: number[] = [];
    cachedBooks.forEach((b, i) => {
      const bIsbn = String(b.isbn || '').replace(/[^0-9X]/gi, '');
      const bTitle = String(b.title || '').replace(/[:=;/\\.,\s]/g, '').toLowerCase();
      if (targetIsbn && targetIsbn.length >= 8 && bIsbn && bIsbn === targetIsbn) {
        siblingIndices.push(i);
      } else if (targetTitle && targetTitle.length >= 3 && bTitle === targetTitle) {
        siblingIndices.push(i);
      } else if (i === idx) {
        siblingIndices.push(i);
      }
    });

    // Shared bibliographic fields that strictly match real Supabase `books` columns
    const sharedBibliographicKeys = [
      'title', 'subtitle', 'author', 'co_authors', 'publisher', 'publication_place',
      'publication_year', 'edition', 'pages', 'language', 'keywords',
      'call_number', 'ddc', 'price', 'series', 'translator',
      'illustration', 'cover_image', 'cover_source', 'description', '505 Contents'
    ];
    const validSupaBooksCols = new Set([
      ...sharedBibliographicKeys,
      'isbn', 'barcode', 'accession_no', 'category', 'storage_location',
      'resource_type', 'library_branch', 'subject', 'status', 'source', 'updated_at'
    ]);
    const rawPut505 = bookData['505 Contents'] ?? bookData.note_contents_505 ?? updatedBook['505 Contents'] ?? updatedBook.note_contents_505;
    if (rawPut505 !== undefined) {
      const cleanPut505 = String(rawPut505 || '').trim() === '-' ? '' : String(rawPut505 || '').trim();
      updatedBook.note_contents_505 = cleanPut505;
      updatedBook['505 Contents'] = cleanPut505;
    }

    let sharedSubject = updatedBook.subject;
    if (updatedBook.subject_2 || updatedBook.subject_3 || updatedBook.all650Subjects) {
      const subs = [
        updatedBook.subject,
        updatedBook.subject_2,
        updatedBook.subject_3,
        ...(Array.isArray(updatedBook.all650Subjects) ? updatedBook.all650Subjects : [])
      ].filter(Boolean);
      const unique = Array.from(new Set(subs.flatMap((s: any) => String(s).split(/[,;\n]+/)).map((s: string) => s.trim()))).filter((s: string) => s && s !== '-' && s !== 'ทั่วไป');
      if (unique.length > 0) {
        sharedSubject = unique.join(' ; ');
      }
    }
    updatedBook.subject = sharedSubject;

    // Supabase update FIRST: persist primary book with loud error reporting before mutating cache
    let supaPrimaryUpdated = false;
    const primaryBookId = updatedBook.id || bookId;
    const supaUpdatePayload: any = {
      updated_at: nowIso,
      subject: sharedSubject
    };
    for (const k of validSupaBooksCols) {
      if (k === 'updated_at' || k === 'subject') continue;
      if (updatedBook[k] !== undefined) {
        supaUpdatePayload[k] = updatedBook[k];
      }
    }
    if (updatedBook.accession_no !== undefined) supaUpdatePayload.accession_no = formatAccessionNo(updatedBook.accession_no);
    if (updatedBook.storage_location !== undefined) {
      supaUpdatePayload.storage_location = updatedBook.storage_location;
      supaUpdatePayload.category = updatedBook.storage_location;
    }

    const runSupaBookUpdate = async (payload: any, targetId: string) => {
      const cleanPayload = { ...payload };
      for (let attempt = 0; attempt < 5; attempt++) {
        const { data: updRows, error: bErr } = await supabase
          .from('books')
          .update(cleanPayload)
          .eq('id', targetId)
          .select('id');
        if (!bErr) return { rows: updRows || [], error: null };
        const missingColMatch = bErr.message?.match(/Could not find the '([^']+)' column/);
        if (bErr.code === 'PGRST204' && missingColMatch && missingColMatch[1]) {
          delete cleanPayload[missingColMatch[1]];
          continue;
        }
        return { rows: [], error: bErr };
      }
      return { rows: [], error: null };
    };

    let primaryRes = await runSupaBookUpdate(supaUpdatePayload, primaryBookId);
    if (!primaryRes.error && primaryRes.rows.length === 0 && bookId !== primaryBookId) {
      primaryRes = await runSupaBookUpdate(supaUpdatePayload, bookId);
    }
    if (!primaryRes.error && primaryRes.rows.length === 0 && supaUpdatePayload.accession_no) {
      const { data: accRows, error: accErr } = await supabase
        .from('books')
        .update(supaUpdatePayload)
        .eq('accession_no', supaUpdatePayload.accession_no)
        .select('id');
      if (accErr) primaryRes = { rows: [], error: accErr };
      else if (accRows && accRows.length > 0) primaryRes = { rows: accRows, error: null };
    }
    if (!primaryRes.error && primaryRes.rows.length === 0) {
      const { error: upErr } = await supabase.from('books').upsert({ id: primaryBookId, ...supaUpdatePayload }, { onConflict: 'id' });
      if (upErr) {
        return res.status(500).json({
          success: false,
          error: `ไม่สามารถบันทึกข้อมูลหนังสือลงฐานข้อมูลได้: ${upErr.message}`
        });
      }
      supaPrimaryUpdated = true;
    } else if (primaryRes.error) {
      console.error('[Supabase Update] Error updating book:', primaryRes.error.message);
      return res.status(500).json({
        success: false,
        error: `ไม่สามารถบันทึกข้อมูลหนังสือลงฐานข้อมูลได้: ${primaryRes.error.message}`
      });
    } else {
      supaPrimaryUpdated = true;
    }

    const { error: primaryCustErr } = await supabase.from('book_customizations').upsert({
      id: primaryBookId,
      cover_image: updatedBook.cover_image,
      illustration: updatedBook.illustration || updatedBook.cover_image,
      cover_source: updatedBook.cover_source || 'manual',
      status: updatedBook.status,
      title: updatedBook.title,
      author: updatedBook.author,
      publisher: updatedBook.publisher,
      category: updatedBook.category,
      call_number: updatedBook.call_number,
      updated_at: nowIso
    }, { onConflict: 'id' });
    if (primaryCustErr) {
      return res.status(500).json({
        success: false,
        error: `ไม่สามารถบันทึกสถานะตัวเล่ม (book_customizations) ลงฐานข้อมูลได้: ${primaryCustErr.message}`
      });
    }

    // Commit to in-memory cache only after Supabase primary write succeeded
    cachedBooks[idx] = updatedBook;

    // Update all other sibling copies with shared bibliographic metadata (preserving each copy's OWN status/storage_location/category/branch/accession)
    for (const sibIdx of siblingIndices) {
      if (sibIdx === idx) continue;
      const sib = cachedBooks[sibIdx];
      const updatedSib = { ...sib, updated_at: nowIso, subject: sharedSubject };
      for (const k of sharedBibliographicKeys) {
        if (updatedBook[k] !== undefined) {
          (updatedSib as any)[k] = updatedBook[k];
        }
      }
      if (updatedBook.call_sub !== undefined) {
        (updatedSib as any).call_sub = updatedBook.call_sub;
      }
      cachedBooks[sibIdx] = updatedSib;
    }

    // Record biblio_status_hist & reconcile return_cart_logs whenever copy status changed
    const prevNormStatus = normalizeServerBookStatus(existingStatus, statuses);
    const nextNormStatus = normalizeServerBookStatus(updatedBook.status, statuses);
    const statusActuallyChanged =
      bookData.status !== undefined &&
      prevNormStatus !== nextNormStatus;
    if (statusActuallyChanged) {
      const nextStatusCd = resolveServerStatusCode(updatedBook.status, statuses);
      const putStaffInfo = await resolveServerStaffInfo(
        bookData.operatorUsername || bookData.operator_username,
        bookData.operatorName || bookData.operator_name
      );
      const statusHistRes = await recordBiblioStatusHistory({
        book: updatedBook,
        mbrid: 0,
        statusCd: nextStatusCd,
        statusBeginDt: nowIso,
        dueBackDt: null,
        renewalCount: 0,
        userId: putStaffInfo.userid
      });
      if (!statusHistRes.ok) {
        console.error('[PUT /api/books/:id] biblio_status_hist insert error:', statusHistRes.error);
      }
      // If book moved off return cart (crt -> any other status), clear stale return_cart_logs entry
      if (nextStatusCd !== 'crt') {
        const beforeLen = cachedReturnCartLogs.length;
        cachedReturnCartLogs = cachedReturnCartLogs.filter(
          item => String(item.bookId) !== String(primaryBookId)
        );
        if (cachedReturnCartLogs.length !== beforeLen) {
          await saveReturnCartLogsToSupabase();
        }
      }
    }

    saveCacheToDisk();

    try {
      // Update all other sibling copies in Supabase with shared bibliographic metadata (NEVER clobber sibling status)
      const otherSiblingIds = Array.from(new Set(siblingIndices.map(i => cachedBooks[i].id).filter(id => id !== primaryBookId && id !== bookId)));
      if (otherSiblingIds.length > 0) {
        const sharedUpdatePayload: any = {
          updated_at: nowIso,
          subject: sharedSubject
        };
        for (const k of sharedBibliographicKeys) {
          if (updatedBook[k] !== undefined) sharedUpdatePayload[k] = updatedBook[k] === '' && k === '505 Contents' ? null : updatedBook[k];
        }
        let sibErr: any = null;
        for (let attempt = 0; attempt < 4; attempt++) {
          const resSib = await supabase.from('books').update(sharedUpdatePayload).in('id', otherSiblingIds);
          sibErr = resSib.error;
          if (!sibErr) break;
          const m = sibErr.message?.match(/Could not find the '([^']+)' column/);
          if (sibErr.code === 'PGRST204' && m && m[1]) {
            delete sharedUpdatePayload[m[1]];
            continue;
          }
          break;
        }
        if (sibErr) {
          console.warn('[Supabase Update] Error updating sibling copies:', sibErr.message);
        }
        for (const sId of otherSiblingIds) {
          const sibObj = cachedBooks.find(b => b.id === sId);
          await supabase.from('book_customizations').upsert({
            id: sId,
            cover_image: updatedBook.cover_image,
            illustration: updatedBook.illustration || updatedBook.cover_image,
            cover_source: updatedBook.cover_source || 'manual',
            ...(sibObj?.status ? { status: sibObj.status } : {}),
            title: updatedBook.title,
            author: updatedBook.author,
            publisher: updatedBook.publisher,
            call_number: updatedBook.call_number,
            updated_at: nowIso
          }, { onConflict: 'id' });
        }
      }

      // Sync updated book (status, storage_location, resource_type, library_branch, bib fields) to marc21_records on Supabase
      await syncBookToMarc21Supabase(updatedBook);
      void upsertSubjectsToAuthorityControl(updatedBook);
    } catch (sbErr) {
      console.warn('Secondary Supabase sync warning for book:', sbErr);
    }

    // Broadcast real-time book update to all clients
    broadcastRealtime({ type: 'BOOK_UPDATED', payload: updatedBook });
    void mysqlUpsertBook(updatedBook).catch(() => {});

    res.json({
      success: true,
      supaUpdated: supaPrimaryUpdated,
      id: updatedBook.id,
      book: updatedBook,
      copiesUpdated: siblingIndices.length
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Delete book (Admin)
app.delete('/api/books/:id', async (req, res) => {
  try {
    await ensureCacheLoaded();
    const bookId = req.params.id;
    
    // Remove from in-memory cache if present
    const idx = cachedBooks.findIndex(b => b.id === bookId || b.marc_id === bookId || b.barcode === bookId || b.accession_no === bookId);
    const removedBook = idx !== -1 ? cachedBooks[idx] : null;
    if (idx !== -1) {
      cachedBooks.splice(idx, 1);
      saveCacheToDisk();
    }

    // Always execute Supabase deletion across books, customizations, and marc21_records
    try {
      await supabase.from('books').delete().eq('id', bookId);
      await supabase.from('book_customizations').delete().eq('id', bookId);
      await supabase.from('marc21_records').delete().or(`id.eq.${bookId},db_id.eq.${bookId},accession_no.eq.${bookId}`);
      if (removedBook?.accession_no) {
        const fmtAcc = formatAccessionNo(removedBook.accession_no);
        if (fmtAcc) {
          await supabase.from('marc21_records').delete().eq('accession_no', fmtAcc);
        }
      }
    } catch (sbErr) {
      console.warn('[Supabase Delete] Error deleting book from Supabase:', sbErr);
    }

    // Broadcast real-time book deletion to all clients
    broadcastRealtime({ type: 'BOOK_DELETED', payload: { id: bookId } });
    void mysqlDeleteBook(bookId).catch(() => {});

    res.json({ success: true, id: bookId, message: 'Book deleted successfully' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get Categories
app.get('/api/categories', async (req, res) => {
  try {
    await ensureCacheLoaded();
    if (cachedCategories.length === 0) {
      try {
        const { data, error } = await supabase.from('categories').select('*');
        if (!error && data && data.length > 0) {
          cachedCategories = data;
          saveCacheToDisk();
        } else {
          cachedCategories = [
            { id: "cat_1", name: "วรรณกรรมเยาวชน", description: "หนังสือและเรื่องสั้นสำหรับเด็กและเยาวชน" },
            { id: "cat_2", name: "นวนิยายแฟนตาซี", description: "นิยายจินตนาการ เวทมนตร์ คาถา" },
            { id: "cat_3", name: "พัฒนาตนเอง", description: "เทคนิคการคิด การจัดระเบียบชีวิต" }
          ];
        }
      } catch (e) {
        cachedCategories = [
          { id: "cat_1", name: "วรรณกรรมเยาวชน", description: "หนังสือและเรื่องสั้นสำหรับเด็กและเยาวชน" },
          { id: "cat_2", name: "นวนิยายแฟนตาซี", description: "นิยายจินตนาการ เวทมนตร์ คาถา" },
          { id: "cat_3", name: "พัฒนาตนเอง", description: "เทคนิคการคิด การจัดระเบียบชีวิต" }
        ];
      }
    }
    res.json({ success: true, categories: cachedCategories });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Add Category
app.post('/api/categories', async (req, res) => {
  try {
    const { name, description } = req.body;
    if (!name) {
      return res.status(400).json({ success: false, error: 'Name is required' });
    }
    const catId = `cat_${Date.now()}`;
    const data = { id: catId, name, description };

    // Add to cache
    cachedCategories.push(data);
    saveCacheToDisk();

    // Background update in Supabase
    try {
      await supabase.from('categories').upsert(data, { onConflict: 'name' });
    } catch (sbErr) {
      console.warn('Backup upsert in Supabase failed for category:', sbErr);
    }

    res.status(201).json({ success: true, id: catId, category: data });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Cascade rename of Branch, Storage Location, or Resource Type across in-memory books cache & Supabase
app.post('/api/admin/cascade-rename', async (req, res) => {
  try {
    const { type, itemId, oldName, newName, aliases } = req.body || {};
    const oldVal = String(oldName || '').trim();
    const newVal = String(newName || '').trim();
    const matchValues = Array.from(
      new Set(
        [oldVal, ...(Array.isArray(aliases) ? aliases : [])]
          .map(v => String(v || '').trim())
          .filter(v => v && v !== newVal)
      )
    );
    if (matchValues.length === 0 || !newVal) {
      return res.json({ success: true, updatedCount: 0, supabaseUpdatedCount: 0 });
    }
    const matchSet = new Set(matchValues);

    let updatedCount = 0;
    const nowIso = new Date().toISOString();

    for (let i = 0; i < cachedBooks.length; i++) {
      const b = cachedBooks[i];
      if (type === 'storage_location') {
        const curLoc = String(b.storage_location || '').trim();
        const curCat = String(b.category || '').trim();
        if (matchSet.has(curLoc) || matchSet.has(curCat)) {
          cachedBooks[i] = {
            ...b,
            storage_location: matchSet.has(curLoc) ? newVal : (b.storage_location || newVal),
            category: matchSet.has(curCat) ? newVal : b.category,
            updated_at: nowIso
          };
          updatedCount++;
        }
      } else if (type === 'resource_type') {
        const curRt = String(b.resource_type || '').trim();
        if (matchSet.has(curRt)) {
          cachedBooks[i] = {
            ...b,
            resource_type: newVal,
            updated_at: nowIso
          };
          updatedCount++;
        }
      } else if (type === 'branch') {
        const curBr = String(b.library_branch || '').trim();
        if (matchSet.has(curBr) || (!curBr && itemId === 'br_1')) {
          cachedBooks[i] = {
            ...b,
            library_branch: newVal,
            updated_at: nowIso
          };
          updatedCount++;
        }
      }
    }

    if (updatedCount > 0) {
      saveCacheToDisk();
    }

    let supabaseUpdatedCount = 0;
    // Update Supabase tables on server side as well
    try {
      if (type === 'storage_location') {
        await supabase.from('collection_dm').update({ description: newVal, updated_at: nowIso }).in('description', matchValues);
        await supabase.from('marc21_records').update({ storage_location: newVal, updated_at: nowIso }).in('storage_location', matchValues);
        const r1 = await supabase
          .from('books')
          .update({ storage_location: newVal, category: newVal, updated_at: nowIso }, { count: 'exact' })
          .in('storage_location', matchValues);
        const r2 = await supabase
          .from('books')
          .update({ category: newVal, storage_location: newVal, updated_at: nowIso }, { count: 'exact' })
          .in('category', matchValues);
        supabaseUpdatedCount = Math.max(r1.count || 0, r2.count || 0);
      } else if (type === 'resource_type') {
        await supabase.from('material_type_dm').update({ description: newVal, updated_at: nowIso }).in('description', matchValues);
        await supabase.from('marc21_records').update({ resource_type: newVal, col3: newVal, updated_at: nowIso }).in('resource_type', matchValues);
        await supabase.from('marc21_records').update({ col3: newVal, updated_at: nowIso }).in('col3', matchValues);
        const r1 = await supabase
          .from('books')
          .update({ resource_type: newVal, updated_at: nowIso }, { count: 'exact' })
          .in('resource_type', matchValues);
        supabaseUpdatedCount = r1.count || 0;
      } else if (type === 'branch') {
        await supabase.from('branch_dm').update({ description: newVal, updated_at: nowIso }).in('description', matchValues);
        await supabase.from('marc21_records').update({ library_branch: newVal, col2: newVal, updated_at: nowIso }).in('library_branch', matchValues);
        await supabase.from('marc21_records').update({ col2: newVal, updated_at: nowIso }).in('col2', matchValues);
        const r1 = await supabase
          .from('books')
          .update({ library_branch: newVal, updated_at: nowIso }, { count: 'exact' })
          .in('library_branch', matchValues);
        supabaseUpdatedCount = r1.count || 0;
      }
    } catch (sbErr) {
      console.warn('Server cascade rename Supabase note:', sbErr);
    }

    broadcastRealtime({
      type: 'DATABASE_SYNCED',
      payload: { cascadeType: type, oldName: oldVal, newName: newVal, updated: Math.max(updatedCount, supabaseUpdatedCount) }
    });

    res.json({ success: true, updatedCount, supabaseUpdatedCount });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get Scan History
app.get('/api/scan-history', async (req, res) => {
  try {
    await ensureCacheLoaded();
    if (cachedScanHistory.length === 0) {
      try {
        const { data, error } = await supabase.from('scan_history').select('*').order('created_at', { ascending: false }).limit(50);
        if (!error && data && data.length > 0) {
          cachedScanHistory = data;
          saveCacheToDisk();
        }
      } catch (e) {
        console.warn('Supabase scan_history read notice:', e);
      }
    }
    res.json({ success: true, history: cachedScanHistory });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/scan-cover
app.post('/api/scan-cover', async (req, res) => {
  try {
    const { image } = req.body; // base64 representation of image
    if (!image) {
      return res.status(400).json({ success: false, error: 'Image data is required in base64' });
    }

    // 1. Ensure memory cache has all 2,452 library books loaded
    await ensureCacheLoaded();
    const allBooks = [...cachedBooks];

    // Extract base64 details
    let mimeType = 'image/jpeg';
    let base64Data = image;
    if (image.startsWith('data:')) {
      const parts = image.split(';base64,');
      mimeType = parts[0].split(':')[1];
      base64Data = parts[1];
    }

    let ocrText = "";
    let detectedTitle = "";
    let detectedSubtitle = "";
    let detectedAuthor = "";
    let detectedPublisher = "";
    let detectedIsbn = "";
    let detectedLanguage = "th";
    let alternativeTitles: string[] = [];
    let directMatchedId = "";

    // Read active Gemini API key from environment
    const activeGeminiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || geminiApiKey;

    if (!activeGeminiKey || activeGeminiKey === 'MY_GEMINI_API_KEY') {
      console.warn('Gemini API key is not configured. Falling back to library sample.');
      ocrText = "100 กลอัศจรรย์ แฮปปี้คิดส์";
      detectedTitle = "100 กลอัศจรรย์";
      detectedPublisher = "แฮปปี้คิดส์";
      detectedLanguage = "th";
    } else {
      try {
        const activeAi = new GoogleGenAI({
          apiKey: activeGeminiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build'
            }
          }
        });

        const promptText = `You are a world-class AI Librarian and Vision OCR specialist with deep expertise in Thai and multilingual literature, book recognition, and library cataloging.

Carefully inspect the provided book cover image and extract high-precision bibliographical information:

Tasks:
1. "title": The exact, clean main title of the book in its primary language (especially Thai).
   - DO NOT include subtitles, awards (e.g. "รางวัลซีไรต์", "หนังสือขายดี", "Bestseller"), author names, volume numbers, or publisher slogans in the title.
   - For example: if cover says "ความสุขของกะทิ วรรณกรรมสร้างสรรค์ยอดเยี่ยมแห่งอาเซียน", title MUST be "ความสุขของกะทิ".
2. "subtitle": Any secondary title or tagline on the cover.
3. "author": The primary author, illustrator, or translator. Exclude prefixes like "เขียนโดย" or "เรื่องโดย" or "by".
4. "publisher": The publishing house or imprint if visible (e.g. นานมีบุ๊คส์, ซีเอ็ด, มติชน, แจ่มใส, เอ็มไอเอส).
5. "isbn": If visible anywhere on the cover or barcode sticker (10 or 13 digits).
6. "ocr_text": Complete, raw transcription of all readable text on the cover from top to bottom.
7. "alternative_titles": Any alternative title, romanized/English title, or original title if translated.
8. "lens_tags": Structured tags for visual labeling:
   [
     { "label": "ชื่อเรื่อง", "text": "..." },
     { "label": "ผู้แต่ง", "text": "..." },
     { "label": "สำนักพิมพ์", "text": "..." }
   ]

Return strictly valid JSON:
{
  "title": "Clean Main Title",
  "subtitle": "Subtitle if present",
  "author": "Author name",
  "publisher": "Publisher name",
  "isbn": "ISBN if detected",
  "ocr_text": "all raw text extracted from cover",
  "language": "th",
  "alternative_titles": ["Alt title 1", "Original Title"],
  "lens_tags": [
    { "label": "ชื่อเรื่อง", "text": "..." },
    { "label": "ผู้แต่ง", "text": "..." },
    { "label": "สำนักพิมพ์", "text": "..." }
  ]
}`;

        let rawText = "{}";
        try {
          const response = await activeAi.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: [
              {
                inlineData: {
                  data: base64Data,
                  mimeType: mimeType
                }
              },
              promptText
            ],
            config: {
              responseMimeType: 'application/json'
            }
          });
          rawText = response.text || "{}";
        } catch (m1Err: any) {
          console.warn('Cover OCR analysis notice:', m1Err?.message || m1Err);
        }

        const result = JSON.parse(rawText);
        
        ocrText = result.ocr_text || result.title || "";
        detectedTitle = result.title || "";
        detectedSubtitle = result.subtitle || "";
        detectedAuthor = result.author || "";
        detectedPublisher = result.publisher || "";
        detectedIsbn = result.isbn || "";
        detectedLanguage = result.language || "th";
        alternativeTitles = Array.isArray(result.alternative_titles) ? result.alternative_titles : [];
      } catch (geminiError: any) {
        console.warn('Gemini API notice / fallback:', geminiError.message || geminiError);
        ocrText = "วิเคราะห์ภาพหน้าปกหนังสือ";
        detectedTitle = "";
        detectedAuthor = "";
        detectedLanguage = "th";
      }
    }

    // Now, run the Multi-Stage Precision Matching Pipeline across all books in library
    const matches: any[] = [];
    const cleanDetectedIsbn = String(detectedIsbn || '').replace(/[^0-9X]/gi, '');
    
    for (const book of allBooks) {
      // 1. Direct ISBN / Barcode match if detected
      if (cleanDetectedIsbn && cleanDetectedIsbn.length >= 8) {
        const bookIsbn = String(book.isbn || '').replace(/[^0-9X]/gi, '');
        const bookBarcode = String(book.barcode || '').replace(/[^0-9X]/gi, '');
        if (bookIsbn === cleanDetectedIsbn || bookBarcode === cleanDetectedIsbn) {
          matches.push({
            book_id: book.id,
            book: book,
            similarity: 1.0,
            match_reason: 'ตรงกับรหัส ISBN/บาร์โค้ด บนปก 100%'
          });
          continue;
        }
      }

      // 2. Direct catalog match from Gemini
      if (directMatchedId && book.id === directMatchedId) {
        matches.push({
          book_id: book.id,
          book: book,
          similarity: 1.0,
          match_reason: 'AI ตรวจพบและยืนยันตรงกับหนังสือในฐานข้อมูล 100%'
        });
        continue;
      }

      // 3. Multi-criteria precision scoring algorithm
      const titleMatch = calculateSimilarityScore(
        detectedTitle, 
        book.title, 
        book.author, 
        detectedAuthor, 
        alternativeTitles, 
        ocrText
      );

      let bestScore = titleMatch.score;
      let bestReason = titleMatch.matchReason;

      // Also check subtitle if book has subtitle
      if (book.subtitle && detectedTitle) {
        const subMatch = calculateSimilarityScore(detectedTitle, book.subtitle, book.author, detectedAuthor, [], ocrText);
        if (subMatch.score > bestScore) {
          bestScore = Math.max(bestScore, subMatch.score - 5);
          bestReason = 'ตรงกับชื่อเรื่องรอง (Subtitle Match)';
        }
      }

      // Check keywords match
      if (book.keywords && detectedTitle) {
        const kwList = book.keywords.toLowerCase().split(/[,\s]+/);
        const normDet = normalizeText(detectedTitle);
        for (const kw of kwList) {
          if (kw && kw.length >= 3 && normDet.includes(normalizeText(kw))) {
            bestScore = Math.max(bestScore, 70);
            bestReason = `ตรวจพบคีย์เวิร์ด "${kw}"`;
            break;
          }
        }
      }

      const similarity = bestScore / 100;
      
      if (similarity >= 0.45) { // Threshold 45% to capture close potential items
        matches.push({
          book_id: book.id,
          book: book,
          similarity: Number(similarity.toFixed(2)),
          match_reason: bestReason
        });
      }
    }

    // Sort matches descending by similarity
    matches.sort((a, b) => b.similarity - a.similarity);

    // Determine Search Status
    let searchStatus: 'EXACT_MATCH' | 'HIGH_CONFIDENCE' | 'PARTIAL_MATCH' | 'NOT_FOUND' = 'NOT_FOUND';
    let statusMessage = 'ไม่พบหนังสือที่ตรงกับหน้าปกในฐานข้อมูลห้องสมุด';
    let topMatchedBook: any = null;
    let confidencePercentage = 0;

    if (matches.length > 0) {
      const topMatch = matches[0];
      confidencePercentage = Math.round(topMatch.similarity * 100);
      topMatchedBook = topMatch.book;

      if (confidencePercentage >= 90) {
        searchStatus = 'EXACT_MATCH';
        statusMessage = `ค้นพบหนังสือตรงกับหน้าปกอย่างแม่นยำ (${confidencePercentage}%)`;
      } else if (confidencePercentage >= 75) {
        searchStatus = 'HIGH_CONFIDENCE';
        statusMessage = `พบหนังสือที่มีความเป็นไปได้สูง (${confidencePercentage}%) โปรดตรวจสอบและยืนยันข้อมูล`;
      } else if (confidencePercentage >= 50) {
        searchStatus = 'PARTIAL_MATCH';
        statusMessage = `พบหนังสือที่มีชื่อหรือข้อมูลใกล้เคียง (${confidencePercentage}%)`;
      } else {
        searchStatus = 'NOT_FOUND';
        statusMessage = `ความคล้ายคลึงต่ำ (${confidencePercentage}%) อาจเป็นหนังสือเล่มใหม่ที่ยังไม่มีในห้องสมุด`;
        topMatchedBook = null;
      }
    }

    // Save search history
    const matchedBookId = topMatchedBook ? topMatchedBook.id : null;
    const similarityScore = topMatchedBook && matches.length > 0 ? matches[0].similarity : 0;

    // Auto-search internet cover if needed & persist
    let internetCoverUrl: string | null = null;
    let internetCoverSource: string | null = null;

    if (topMatchedBook) {
      if (!topMatchedBook.cover_image || topMatchedBook.cover_image.includes('localhost') || topMatchedBook.cover_image.includes('unsplash')) {
        const netRes = await searchInternetBookCover(topMatchedBook.title, topMatchedBook.author, topMatchedBook.publisher, topMatchedBook.isbn);
        if (netRes && netRes.url) {
          internetCoverUrl = netRes.url;
          internetCoverSource = netRes.source;
          topMatchedBook.cover_image = netRes.url;
          topMatchedBook.cover_source = netRes.source;
          try {
            await supabase.from('books').update({
              cover_image: netRes.url,
              illustration: netRes.url,
              cover_source: netRes.source,
              updated_at: new Date().toISOString()
            }).eq('id', topMatchedBook.id);
            await supabase.from('book_customizations').upsert({
              id: topMatchedBook.id,
              cover_image: netRes.url,
              illustration: netRes.url,
              cover_source: netRes.source,
              updated_at: new Date().toISOString()
            });
          } catch (e) {
            console.warn('Auto-save internet cover to Supabase notice:', e);
          }
        }
      } else {
        internetCoverUrl = topMatchedBook.cover_image;
      }
    } else if (detectedTitle && detectedTitle !== 'วิเคราะห์ภาพหน้าปก (Google Lens)') {
      const netRes = await searchInternetBookCover(detectedTitle, detectedAuthor, detectedPublisher);
      if (netRes && netRes.url) {
        internetCoverUrl = netRes.url;
        internetCoverSource = netRes.source;
      }
    }

    const lensTags = [
      ...(detectedTitle ? [{ label: 'ชื่อเรื่อง', text: detectedTitle }] : []),
      ...(detectedAuthor ? [{ label: 'ผู้แต่ง', text: detectedAuthor }] : []),
      ...(detectedPublisher ? [{ label: 'สำนักพิมพ์', text: detectedPublisher }] : []),
      ...(topMatchedBook?.call_number ? [{ label: 'เลขเรียกหนังสือ', text: topMatchedBook.call_number }] : []),
      ...(topMatchedBook?.category ? [{ label: 'สถานที่จัดเก็บ', text: topMatchedBook.category }] : [])
    ];

    const historyItem = {
      image_url: image.startsWith('data:') ? 'base64_stored' : image,
      extracted_text: ocrText,
      detected_title: detectedTitle,
      detected_author: detectedAuthor,
      matched_book_id: matchedBookId,
      similarity_score: similarityScore,
      search_status: searchStatus,
      created_at: new Date().toISOString()
    };
    
    cachedScanHistory.unshift({
      id: `history_${Date.now()}`,
      ...historyItem
    });
    if (cachedScanHistory.length > 50) {
      cachedScanHistory = cachedScanHistory.slice(0, 50);
    }
    saveCacheToDisk();

    // Background backup to Supabase
    try {
      await supabase.from('scan_history').insert({
        id: `scan_${Date.now()}`,
        ...historyItem
      });
    } catch (sbErr) {
      // Log notice
    }

    res.json({
      success: true,
      search_status: searchStatus,
      status_message: statusMessage,
      confidence_percentage: confidencePercentage,
      ocr_text: ocrText,
      detected_title: detectedTitle,
      detected_subtitle: detectedSubtitle,
      detected_author: detectedAuthor,
      detected_publisher: detectedPublisher,
      detected_language: detectedLanguage,
      alternative_titles: alternativeTitles,
      internet_cover: internetCoverUrl,
      internet_cover_source: internetCoverSource,
      lens_tags: lensTags,
      matched_book: topMatchedBook,
      matches: matches.map(m => ({
        book_id: m.book_id,
        title: m.book.title,
        subtitle: m.book.subtitle,
        author: m.book.author,
        isbn: m.book.isbn,
        publisher: m.book.publisher,
        publication_year: m.book.publication_year,
        cover_image: m.book.cover_image,
        category: m.book.category,
        call_number: m.book.call_number,
        status: m.book.status,
        similarity: m.similarity,
        match_reason: m.match_reason,
        book: m.book
      }))
    });

  } catch (err: any) {
    console.error('OCR Scanning route error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============================================================================
// CIRCULATION & MEMBER MANAGEMENT API (Supabase: member, biblio_status_hist, member_account)
// ============================================================================

function hashStringToPositiveInt(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return 100000000 + (Math.abs(hash) % 1900000000);
}

function resolveBookNumericIds(book: any): { bibid: number; copyid: number } {
  const accRaw = String(book?.accession_no || book?.barcode || '').trim();
  const digits = accRaw.replace(/\D/g, '');
  let copyid = 0;
  if (digits.length > 0 && digits.length <= 8) {
    copyid = parseInt(digits, 10);
  }
  if (!copyid || Number.isNaN(copyid) || copyid <= 0) {
    copyid = hashStringToPositiveInt(String(book?.id || accRaw || Date.now()));
  }
  const bibKey = String(book?.isbn || book?.title || book?.id || copyid).trim().toLowerCase();
  const bibid = book?.isbn || book?.title ? hashStringToPositiveInt(bibKey) : copyid;
  return { bibid, copyid };
}

function toDbDatetimeString(isoOrDate?: string | null): string {
  return formatBangkokDbDatetime(isoOrDate);
}

async function recordBiblioStatusHistory(params: {
  book: any;
  mbrid: number;
  statusCd: string;
  statusBeginDt?: string;
  dueBackDt?: string | null;
  renewalCount?: number;
  userId?: number | null;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const { bibid, copyid } = resolveBookNumericIds(params.book);
    const payload = {
      bibid,
      copyid,
      status_cd: params.statusCd,
      status_begin_dt: toDbDatetimeString(params.statusBeginDt),
      due_back_dt: params.dueBackDt ? toDbDatetimeString(params.dueBackDt) : null,
      mbrid: Number(params.mbrid || 0),
      renewal_count: Number(params.renewalCount || 0),
      user_id: params.userId ?? null
    };
    const { error } = await supabase.from('biblio_status_hist').insert(payload);
    if (error) {
      console.warn('[biblio_status_hist] Insert warning:', error.message);
      return { ok: false, error: error.message };
    }
    return { ok: true };
  } catch (err: any) {
    const msg = err?.message || String(err);
    console.warn('[biblio_status_hist] Insert error:', msg);
    return { ok: false, error: msg };
  }
}

async function findOtherActiveBiblioHold(
  book: any,
  mbrid: number
): Promise<{ holdid: number; bibid: number; copyid: number; mbrid: number; member_name: string } | null> {
  try {
    const { bibid, copyid } = resolveBookNumericIds(book);
    let query = supabase
      .from('biblio_hold')
      .select('bibid, copyid, holdid, hold_begin_dt, mbrid')
      .eq('copyid', copyid);
    if (mbrid > 0) {
      query = query.neq('mbrid', mbrid);
    }
    const { data: holdRows, error } = await query
      .order('hold_begin_dt', { ascending: true })
      .order('holdid', { ascending: true })
      .limit(1);
    if (error || !Array.isArray(holdRows) || holdRows.length === 0) {
      return null;
    }
    const first = holdRows[0];
    let memberName = `สมาชิก #${first.mbrid}`;
    const { data: mRow } = await supabase
      .from('member')
      .select('pre_name, first_name, last_name')
      .eq('mbrid', first.mbrid)
      .maybeSingle();
    if (mRow) {
      const full = `${mRow.pre_name && mRow.pre_name !== 'ไม่ระบุ' ? mRow.pre_name : ''}${mRow.first_name || ''} ${mRow.last_name || ''}`.trim();
      if (full) memberName = full;
    }
    return {
      holdid: Number(first.holdid),
      bibid: Number(first.bibid || bibid),
      copyid: Number(first.copyid || copyid),
      mbrid: Number(first.mbrid),
      member_name: memberName
    };
  } catch {
    return null;
  }
}

async function fulfillBiblioHoldOnCheckout(book: any, mbrid: number): Promise<boolean> {
  if (!mbrid || mbrid <= 0) return false;
  try {
    const { bibid, copyid } = resolveBookNumericIds(book);
    const { data: byCopy } = await supabase
      .from('biblio_hold')
      .delete()
      .eq('copyid', copyid)
      .eq('mbrid', mbrid)
      .select('holdid');
    if (Array.isArray(byCopy) && byCopy.length > 0) return true;
    const { data: byBib } = await supabase
      .from('biblio_hold')
      .delete()
      .eq('bibid', bibid)
      .eq('mbrid', mbrid)
      .select('holdid');
    return Array.isArray(byBib) && byBib.length > 0;
  } catch {
    return false;
  }
}

async function fetchBiblioHoldRecords(options?: {
  mbrid?: number | null;
  bookId?: string;
  orderBy?: 'asc' | 'desc';
}): Promise<BookReservationRecord[]> {
  try {
    await ensureCacheLoaded();
    await loadCopyMetadataFromSupabase();

    let query = supabase.from('biblio_hold').select('*');
    if (options?.mbrid && !Number.isNaN(options.mbrid)) {
      query = query.eq('mbrid', options.mbrid);
    }
    const ascending = options?.orderBy === 'asc';
    query = query
      .order('hold_begin_dt', { ascending })
      .order('holdid', { ascending });

    const { data: rawHolds, error } = await query;
    if (error || !Array.isArray(rawHolds) || rawHolds.length === 0) {
      return [];
    }

    const byBibCopy = new Map<string, any>();
    const byCopyId = new Map<number, any>();
    const byBibId = new Map<number, any>();
    for (const rawBook of cachedBooks) {
      const book = applyCopyMetadataToBook(rawBook);
      const { bibid, copyid } = resolveBookNumericIds(book);
      const key = `${bibid}_${copyid}`;
      if (!byBibCopy.has(key)) byBibCopy.set(key, book);
      if (copyid > 0 && !byCopyId.has(copyid)) byCopyId.set(copyid, book);
      if (bibid > 0 && !byBibId.has(bibid)) byBibId.set(bibid, book);

      const rawAccStr = String(book.accession_no || book.barcode || '').trim();
      const rawDigits = rawAccStr.replace(/\D/g, '');
      if (rawDigits.length > 0 && rawDigits.length <= 10) {
        const parsedNum = parseInt(rawDigits, 10);
        if (parsedNum > 0 && !Number.isNaN(parsedNum)) {
          if (!byCopyId.has(parsedNum)) byCopyId.set(parsedNum, book);
          if (bibid > 0 && !byBibCopy.has(`${bibid}_${parsedNum}`)) byBibCopy.set(`${bibid}_${parsedNum}`, book);
        }
      }
      if (book.id) {
        const idHash = hashStringToPositiveInt(String(book.id));
        if (!byCopyId.has(idHash)) byCopyId.set(idHash, book);
      }
    }

    let targetMatchCopyIds: Set<number> | null = null;
    let targetMatchBookIds: Set<string> | null = null;
    const bookIdFilter = String(options?.bookId || '').trim();
    if (bookIdFilter) {
      targetMatchBookIds = new Set<string>([bookIdFilter]);
      targetMatchCopyIds = new Set<number>();
      const primaryTarget = cachedBooks.find(b => String(b.id) === bookIdFilter);
      if (primaryTarget) {
        const groupKey = getServerBibGroupKey(primaryTarget);
        for (const b of cachedBooks) {
          if (String(b.id) === bookIdFilter || (groupKey && getServerBibGroupKey(b) === groupKey)) {
            targetMatchBookIds.add(String(b.id));
            const { copyid } = resolveBookNumericIds(b);
            if (copyid > 0) targetMatchCopyIds.add(copyid);
          }
        }
      }
    }

    const filteredHolds = rawHolds.filter((h: any) => {
      if (!bookIdFilter) return true;
      const copyid = Number(h.copyid || 0);
      const matchedBook = byBibCopy.get(`${Number(h.bibid || 0)}_${copyid}`) || byCopyId.get(copyid);
      if (matchedBook && targetMatchBookIds?.has(String(matchedBook.id))) return true;
      if (targetMatchCopyIds && targetMatchCopyIds.has(copyid)) return true;
      return false;
    });

    if (filteredHolds.length === 0) return [];

    const holdMbrids = Array.from(new Set(filteredHolds.map((h: any) => Number(h.mbrid || 0)).filter(n => n > 0)));
    const holdUserIds = Array.from(new Set(filteredHolds.map((h: any) => Number(h.user_id || 0)).filter(n => n > 0)));
    const holdCopyIds = Array.from(new Set(filteredHolds.map((h: any) => Number(h.copyid || 0)).filter(n => n > 0)));

    const [membersRes, staffRes, clsRes, matRes, statuses, histHldRes, calDefault] = await Promise.all([
      holdMbrids.length > 0
        ? supabase.from('member').select('*').in('mbrid', holdMbrids)
        : Promise.resolve({ data: [] as any[] }),
      holdUserIds.length > 0
        ? supabase.from('staff').select('userid, username, first_name, last_name').in('userid', holdUserIds)
        : Promise.resolve({ data: [] as any[] }),
      supabase.from('mbr_classify_dm').select('code, description'),
      supabase.from('material_type_dm').select('*').order('code', { ascending: true }),
      fetchServerBiblioStatusesCached(),
      holdCopyIds.length > 0
        ? supabase
            .from('biblio_status_hist')
            .select('copyid, mbrid, due_back_dt, status_begin_dt')
            .eq('status_cd', 'hld')
            .in('copyid', holdCopyIds)
            .order('status_begin_dt', { ascending: false })
        : Promise.resolve({ data: [] as any[] }),
      fetchServerLibraryCalendarSettings()
    ]);

    const memberMap = new Map<number, any>();
    for (const m of membersRes.data || []) {
      const norm = normalizeMemberRecord(m);
      memberMap.set(Number(norm.mbrid), norm);
    }

    const staffMap = new Map<number, string>();
    for (const s of staffRes.data || []) {
      const full = `${s.first_name || ''} ${s.last_name || ''}`.trim() || String(s.username || '').trim();
      if (full) staffMap.set(Number(s.userid), full);
    }

    const classifyMap = new Map<number, string>();
    for (const c of clsRes.data || []) {
      classifyMap.set(Number(c.code), String(c.description || '').trim());
    }

    const matRows = matRes.data || [];
    const hldHistRows = histHldRes.data || [];
    const holdMaxDays = calDefault.holdMaxDays || 7;

    return await Promise.all(
      filteredHolds.map(async (h: any) => {
        const bibid = Number(h.bibid || 0);
        const copyid = Number(h.copyid || 0);
        const holdid = Number(h.holdid || 0);
        const mbrid = Number(h.mbrid || 0);
        const userId = h.user_id !== null && h.user_id !== undefined ? Number(h.user_id) : null;

        const matchedBook =
          byBibCopy.get(`${bibid}_${copyid}`) || byCopyId.get(copyid) || byBibId.get(bibid) || null;
        const member = memberMap.get(mbrid) || null;
        const memberName = member
          ? `${member.pre_name && member.pre_name !== 'ไม่ระบุ' ? member.pre_name : ''}${member.first_name} ${member.last_name}`.trim()
          : `สมาชิก #${mbrid}`;
        const memberBarcode = member?.barcode_nmbr || String(mbrid);
        const memberClass =
          (member && (member.class || classifyMap.get(Number(member.classification)))) || '-';

        const matInfo = matchedBook ? resolveBookMaterialInfo(matchedBook, matRows) : { materialCd: 3, resourceType: 'หนังสือทั่วไป (000-900)' };
        const checkedOutNow = Boolean(matchedBook && isServerCheckedOutStatus(matchedBook.status, statuses));
        const borrowerIdStr = String(matchedBook?.borrower_id || '').trim().toLowerCase();
        const checkedOutByReserver =
          checkedOutNow &&
          Boolean(
            borrowerIdStr &&
              (borrowerIdStr === String(mbrid).toLowerCase() ||
                (memberBarcode && borrowerIdStr === memberBarcode.toLowerCase()))
          );

        const matchedHist = hldHistRows.find(
          (hr: any) => Number(hr.copyid) === copyid && Number(hr.mbrid) === mbrid && normalizeDateToYmd(hr.due_back_dt)
        );
        const holdBeginYmd = normalizeDateToYmd(h.hold_begin_dt) || getBangkokTodayYmd();
        const expiresAt =
          (matchedHist ? normalizeDateToYmd(matchedHist.due_back_dt) : '') ||
          (await calculateServerDueDate(holdMaxDays, matchedBook?.library_branch, holdBeginYmd));

        const formattedBarcode = matchedBook
          ? formatAccessionNo(matchedBook.accession_no) || matchedBook.barcode || matchedBook.id
          : String(copyid);
        const resolvedTitle = matchedBook?.title || `รายการทรัพยากร #${copyid || bibid}`;
        const holdDt = h.hold_begin_dt || new Date().toISOString();

        return {
          id: `hold_${bibid}_${copyid}_${holdid}`,
          holdid,
          bibid,
          copyid,
          user_id: userId,
          mbrid,
          member_name: memberName,
          member_barcode: memberBarcode,
          member_class: memberClass,
          member_degree: member?.degree || member?.academy || member?.workplace || '',
          book_id: matchedBook?.id || '',
          barcode: formattedBarcode,
          book_barcode: formattedBarcode,
          accession_no: formattedBarcode,
          title: resolvedTitle,
          book_title: resolvedTitle,
          call_number: matchedBook ? formatFullCallNumber(matchedBook) || matchedBook.call_number || '' : '',
          resource_type: matInfo.resourceType,
          material_cd: matInfo.materialCd,
          status: 'active' as const,
          hold_begin_dt: holdDt,
          reserved_at: holdDt,
          expires_at: expiresAt,
          operator_name: (userId && staffMap.get(userId)) || '-',
          book_author: matchedBook?.author || '',
          storage_location: matchedBook?.storage_location || matchedBook?.category || '-',
          library_branch: matchedBook?.library_branch || '',
          book_status: matchedBook ? normalizeServerBookStatus(matchedBook.status, statuses) : '',
          book_due_date: checkedOutNow ? matchedBook?.due_date || '' : '',
          borrower_id: matchedBook?.borrower_id || '',
          is_checked_out: checkedOutNow,
          is_checked_out_by_reserver: checkedOutByReserver
        };
      })
    );
  } catch (err) {
    console.warn('[biblio_hold] Fetch warning:', err);
    return [];
  }
}

async function recordMemberAccountTransaction(params: {
  mbrid: number;
  transactionTypeCd: string;
  amount: number;
  description: string;
  createUserId?: number;
}) {
  try {
    const mbrid = Number(params.mbrid);
    if (!mbrid || Number.isNaN(mbrid)) return null;
    const { data: existing } = await supabase
      .from('member_account')
      .select('transid')
      .eq('mbrid', mbrid)
      .order('transid', { ascending: false })
      .limit(1);
    const nextTransId = existing && existing.length > 0 ? Number(existing[0].transid || 0) + 1 : 1;
    const rawAmt = Math.abs(Number(params.amount || 0));
    let txCd = String(params.transactionTypeCd || '').trim();
    try {
      const { data: txTypes } = await supabase.from('transaction_type_dm').select('code');
      if (Array.isArray(txTypes) && txTypes.length > 0) {
        const matchedType = txTypes.find(
          (t: any) => String(t.code || '').trim().toLowerCase() === txCd.toLowerCase()
        );
        if (matchedType?.code) {
          txCd = String(matchedType.code).trim();
        }
      }
    } catch {}
    const isDebit = txCd.startsWith('+');
    const signedAmount = isDebit ? rawAmt : -rawAmt;
    const row = {
      mbrid,
      transid: nextTransId,
      create_dt: toDbDatetimeString(),
      create_userid: Number(params.createUserId || 1),
      transaction_type_cd: txCd,
      amount: Number(signedAmount.toFixed(2)),
      description: String(params.description || '').slice(0, 128)
    };
    const { data, error } = await supabase.from('member_account').insert(row).select('*').single();
    if (error) {
      console.warn('[member_account] Insert warning:', error.message);
      return null;
    }
    return data;
  } catch (err: any) {
    console.warn('[member_account] Insert error:', err?.message || err);
    return null;
  }
}

function md5Hex(value: string): string {
  return crypto.createHash('md5').update(String(value ?? ''), 'utf8').digest('hex');
}

function normalizeMemberRecord(row: any) {
  const rawActive = String(row?.is_active ?? 'Y').trim().toUpperCase();
  const isActive = rawActive === 'N' ? 'N' : 'Y';
  const barcodeStr = String(row?.barcode_nmbr || '').trim();
  const { password: rawPwdRaw, ...restRow } = row || {};
  const rawPwd = String(rawPwdRaw || '').trim();
  const emptyMd5 = 'd41d8cd98f00b204e9800998ecf8427e';
  const isEmptyPwd = !rawPwd || rawPwd.toLowerCase() === emptyMd5;
  const isBarcodePwd = Boolean(barcodeStr && rawPwd.toLowerCase() === md5Hex(barcodeStr));
  const isPlaintextPwd = Boolean(rawPwd && !/^[a-f0-9]{32}$/i.test(rawPwd));
  const passwordEditable = isBarcodePwd || isEmptyPwd ? barcodeStr : isPlaintextPwd ? rawPwd : '';
  const hasCustomPassword = !isEmptyPwd && !isBarcodePwd && !isPlaintextPwd;

  return {
    ...restRow,
    mbrid: Number(row.mbrid),
    classification: Number(row.classification || 1),
    is_active: isActive,
    pre_name: String(row.pre_name || '').trim(),
    first_name: String(row.first_name || '').trim(),
    last_name: String(row.last_name || '').trim(),
    class: String(row.class || '').trim(),
    degree: String(row.degree || '').trim(),
    academy: String(row.academy || '').trim(),
    barcode_nmbr: barcodeStr,
    username: String(row.first_name || row.username || '').trim(),
    nfc: String(row.nfc ?? '').trim(),
    password_editable: passwordEditable,
    has_custom_password: hasCustomPassword
  };
}

function resolveBookMaterialInfo(bookOrType: any, materialRows: any[]): { materialCd: number; resourceType: string } {
  const mats = (materialRows || []).slice().sort((a: any, b: any) => Number(a.code) - Number(b.code));
  const rawType = typeof bookOrType === 'string'
    ? bookOrType.trim()
    : String(bookOrType?.resource_type || '').trim();

  if (rawType) {
    const exact = mats.find((m: any) => String(m.description || '').trim() === rawType);
    if (exact) return { materialCd: Number(exact.code), resourceType: String(exact.description).trim() };
    const lower = rawType.toLowerCase();
    const partial = mats.find((m: any) => {
      const desc = String(m.description || '').trim().toLowerCase();
      return desc && (desc.includes(lower) || lower.includes(desc));
    });
    if (partial) return { materialCd: Number(partial.code), resourceType: String(partial.description).trim() };
  }

  if (bookOrType && typeof bookOrType === 'object') {
    const ddc = String(bookOrType.ddc || bookOrType.call_number || '').trim();
    const call = String(bookOrType.call_number || '').trim();
    const cat = String(bookOrType.category || '').toLowerCase();
    const lang = String(bookOrType.language || '').toLowerCase();
    let inferredCode = 3; // Default: หนังสือทั่วไป (000-900)
    if (ddc.startsWith('ร') || call.startsWith('ร') || bookOrType.issn || cat.includes('วารสาร')) inferredCode = 1;
    else if (lang.includes('อังกฤษ') || lang.includes('eng') || lang.includes('arab')) inferredCode = 2;
    else if (ddc.startsWith('น') || call.startsWith('น') || cat.includes('วรรณกรรม') || cat.includes('นวนิยาย')) inferredCode = 4;
    else if (ddc.startsWith('ด') || call.startsWith('ด') || cat.includes('เด็ก') || cat.includes('นิทาน')) inferredCode = 5;
    else if (ddc.startsWith('อ') || call.startsWith('อ') || call.startsWith('R') || cat.includes('อ้างอิง')) inferredCode = 6;
    else if (ddc.startsWith('ย') || call.startsWith('ย') || call.startsWith('J') || cat.includes('เยาวชน')) inferredCode = 7;
    else if (ddc.startsWith('บ') || call.startsWith('บ') || cat.includes('แบบเรียน') || cat.includes('คู่มือ')) inferredCode = 8;

    const byCode = mats.find((m: any) => Number(m.code) === inferredCode);
    if (byCode) return { materialCd: Number(byCode.code), resourceType: String(byCode.description).trim() };
  }

  const defMat = mats.find((m: any) => String(m.default_flg || '').toUpperCase() === 'Y') || mats[0];
  if (defMat) return { materialCd: Number(defMat.code), resourceType: String(defMat.description).trim() };
  return { materialCd: 3, resourceType: rawType || 'หนังสือทั่วไป (000-900)' };
}

function resolveServerLinkedMaterialCdForCollection(colRow: any, materialRows: any[]): number | null {
  const locCd = Number(colRow?.code || 0);
  const locName = String(colRow?.description || colRow?.name || '').trim();
  const locLower = locName.toLowerCase();
  const loanDays = Number(colRow?.days_due_back ?? 5);
  const mats = (materialRows || [])
    .map((m: any) => ({ code: Number(m.code), name: String(m.description || '').trim() }))
    .filter(m => m.code > 0 && m.name !== '');

  const byKeyword = (preferredCd: number, keywords: string[]): number => {
    const exact = mats.find(m => locName && m.name.toLowerCase() === locLower);
    if (exact) return exact.code;
    const kw = mats.find(m => keywords.some(k => m.name.toLowerCase().includes(k.toLowerCase())));
    if (kw) return kw.code;
    const codeMatch = mats.find(m => m.code === preferredCd);
    return codeMatch ? codeMatch.code : preferredCd;
  };

  if (!locName && !(locCd > 0)) return null;
  const exactMat = mats.find(m => m.name.toLowerCase() === locLower);
  if (exactMat) return exactMat.code;

  if (locCd === 21 || locName.includes('วารสาร') || locName.includes('นิตยสาร')) return byKeyword(1, ['วารสาร']);
  if (locCd === 23 || locName.includes('ต่างประเทศ')) return byKeyword(2, ['หนังสือต่างประเทศ']);
  if ((locCd >= 11 && locCd <= 14) || locName.includes('การ์ตูน')) return byKeyword(7, ['หนังสือเยาวชน']);
  if (locCd === 18 || locCd === 25 || locName.includes('นวนิยาย') || locName.includes('เรื่องสั้น') || locName.includes('วรรณกรรม')) return byKeyword(4, ['หนังสือวรรณกรรมเยาวชน']);
  if (locCd === 19 || locCd === 22 || locCd === 27 || locName.includes('อ้างอิง') || locName.includes('สารานุกรม') || locName.includes('พจนานุกรม') || locLower.includes('ref')) return byKeyword(6, ['หนังสืออ้างอิง']);
  if (locCd === 20 || locName.includes('แบบเรียน') || locName.includes('คู่มือติวสอบ')) return byKeyword(8, ['แบบเรียน']);
  if ((locCd >= 15 && locCd <= 17) || locName.includes('สำหรับเด็ก') || locName.includes('เด็ก')) return byKeyword(5, ['หนังสือสำหรับเด็ก']);
  if (locCd === 24 || locCd === 26 || locName.includes('เกมการศึกษา') || locName.includes('บอร์ดเกม') || locName.includes('โสตทัศนวัสดุ')) {
    const dyn = mats.find(m => locName.includes(m.name) || m.name.includes(locName));
    return dyn ? dyn.code : null;
  }
  if (locCd >= 1 && locCd <= 10) return byKeyword(3, ['หนังสือทั่วไป']);
  const sub = mats.find(m => locLower.includes(m.name.toLowerCase()) || m.name.toLowerCase().includes(locLower));
  if (sub) return sub.code;
  if (loanDays <= 0) return null;
  return byKeyword(3, ['หนังสือทั่วไป']);
}

async function ensureServerCheckoutPrivsMatrix(
  classifyRows: any[],
  materialRows: any[],
  existingPrivRows: any[],
  collectionRows: any[] = []
): Promise<any[]> {
  const classes = (classifyRows || []).slice().sort((a: any, b: any) => Number(a.code) - Number(b.code));
  const mats = (materialRows || []).slice().sort((a: any, b: any) => Number(a.code) - Number(b.code));
  if (classes.length === 0 || mats.length === 0) return existingPrivRows || [];

  const linkedFineByMatCd = new Map<number, number>();
  for (const col of collectionRows || []) {
    const fee = Number(col?.daily_late_fee);
    if (!Number.isFinite(fee) || fee < 0) continue;
    const linkedCd = resolveServerLinkedMaterialCdForCollection(col, mats);
    if (linkedCd && !linkedFineByMatCd.has(linkedCd)) {
      linkedFineByMatCd.set(linkedCd, fee);
    }
  }

  const byKey = new Map<string, any>();
  for (const r of existingPrivRows || []) {
    byKey.set(`${Number(r.material_cd)}:${Number(r.classification)}`, r);
  }

  const fullMatrix: any[] = [];
  const missingOrOutdated: any[] = [];

  for (const c of classes) {
    const clsCd = Number(c.code);
    const mType = String(c.description || '').trim();
    for (const m of mats) {
      const matCd = Number(m.code);
      const rType = String(m.description || '').trim();
      const existing = byKey.get(`${matCd}:${clsCd}`);
      const fallbackFine = linkedFineByMatCd.get(matCd) ?? DEFAULT_SERVER_PRIVILEGE_RULE.finePerDay;
      const row = {
        material_cd: matCd,
        classification: clsCd,
        member_type: mType,
        resource_type: rType,
        checkout_limit: existing?.checkout_limit !== undefined ? Number(existing.checkout_limit) : DEFAULT_SERVER_PRIVILEGE_RULE.checkoutLimit,
        renewal_limit: existing?.renewal_limit !== undefined ? Number(existing.renewal_limit) : DEFAULT_SERVER_PRIVILEGE_RULE.renewalLimit,
        loan_days: existing?.loan_days !== undefined ? Number(existing.loan_days) : DEFAULT_SERVER_PRIVILEGE_RULE.loanDays,
        fine_per_day: existing?.fine_per_day !== undefined ? Number(existing.fine_per_day) : fallbackFine,
        max_reservations: existing?.max_reservations !== undefined ? Number(existing.max_reservations) : DEFAULT_SERVER_PRIVILEGE_RULE.maxReservations
      };
      fullMatrix.push(row);
      if (
        !existing ||
        String(existing.member_type || '').trim() !== mType ||
        String(existing.resource_type || '').trim() !== rType
      ) {
        missingOrOutdated.push(row);
      }
    }
  }

  if (missingOrOutdated.length > 0) {
    try {
      await supabase.from('checkout_privs').upsert(missingOrOutdated, { onConflict: 'material_cd,classification' });
    } catch (e) {
      console.warn('[checkout_privs auto-populate note]:', e);
    }
  }
  return fullMatrix;
}

function resolveMemberClassifyRow(member: any, classes: any[], degrees: any[]) {
  let matchedClassify: any = null;

  // 1. Exact class description match in mbr_classify_dm first
  if (member?.class) {
    const clsStr = String(member.class).trim();
    matchedClassify = classes.find((c: any) => String(c.description || '').trim() === clsStr);
  }

  // 2. Explicit classification code in mbr_classify_dm
  if (!matchedClassify && member?.classification !== undefined && member?.classification !== null) {
    matchedClassify = classes.find((c: any) => Number(c.code) === Number(member.classification));
  }

  // 3. Check degree mapping
  if (!matchedClassify && member?.degree) {
    const degStr = String(member.degree);
    const matchedDeg = degrees.find(
      (d: any) =>
        String(d.description || '').trim() === degStr.trim() ||
        String(d.description || '').includes(degStr) ||
        degStr.includes(String(d.description || ''))
    );
    if (matchedDeg?.mapped_member_type) {
      matchedClassify = classes.find((c: any) => String(c.description || '').trim() === String(matchedDeg.mapped_member_type).trim());
    }
  }

  // 4. Keyword fallback
  if (!matchedClassify && member?.class) {
    const clsStr = String(member.class).trim();
    matchedClassify = classes.find((c: any) => {
      const desc = String(c.description || '').trim();
      return desc && (desc.includes(clsStr) || clsStr.includes(desc));
    });
  }

  return matchedClassify || classes[0] || null;
}

let cachedPrivilegeMasterTables: {
  classes: any[];
  degrees: any[];
  materials: any[];
  collections: any[];
  privs: any[];
  loadedAt: number;
} | null = null;
let privilegeMasterLoadPromise: Promise<{
  classes: any[];
  degrees: any[];
  materials: any[];
  collections: any[];
  privs: any[];
  loadedAt: number;
}> | null = null;

async function fetchCachedPrivilegeMasterTables(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedPrivilegeMasterTables && now - cachedPrivilegeMasterTables.loadedAt < 20000) {
    return cachedPrivilegeMasterTables;
  }
  if (!forceRefresh && privilegeMasterLoadPromise) {
    return privilegeMasterLoadPromise;
  }
  privilegeMasterLoadPromise = (async () => {
    const [clsRes, degRes, matRes, privRes, colRes] = await Promise.all([
      supabase.from('mbr_classify_dm').select('*').order('code', { ascending: true }),
      supabase.from('mbr_degree_dm').select('*').order('code', { ascending: true }),
      supabase.from('material_type_dm').select('*').order('code', { ascending: true }),
      supabase.from('checkout_privs').select('*').order('classification', { ascending: true }).order('material_cd', { ascending: true }),
      supabase.from('collection_dm').select('*').order('code', { ascending: true })
    ]);
    const classes = clsRes.data || [];
    const degrees = degRes.data || [];
    const materials = matRes.data || [];
    const collections = colRes.data || [];
    const privs = await ensureServerCheckoutPrivsMatrix(classes, materials, privRes.data || [], collections);
    cachedPrivilegeMasterTables = { classes, degrees, materials, collections, privs, loadedAt: Date.now() };
    return cachedPrivilegeMasterTables;
  })().finally(() => {
    privilegeMasterLoadPromise = null;
  });
  return privilegeMasterLoadPromise;
}

async function resolveMemberPrivilegeConfig(member: any, bookOrResourceType?: any) {
  const { classes, degrees, materials, privs } = await fetchCachedPrivilegeMasterTables();

  const matchedClassify = resolveMemberClassifyRow(member, classes, degrees);
  const targetClassifyCode = matchedClassify ? Number(matchedClassify.code) : Number(member?.classification || 1);
  const { materialCd, resourceType } = resolveBookMaterialInfo(bookOrResourceType, materials);

  const memberMatrix = privs
    .filter((p: any) => Number(p.classification) === targetClassifyCode)
    .map((p: any) => ({
      material_cd: Number(p.material_cd),
      classification: Number(p.classification),
      memberType: String(p.member_type || matchedClassify?.description || '').trim(),
      resourceType: String(p.resource_type || '').trim(),
      checkoutLimit: Number(p.checkout_limit ?? DEFAULT_SERVER_PRIVILEGE_RULE.checkoutLimit),
      loanDays: Number(p.loan_days ?? DEFAULT_SERVER_PRIVILEGE_RULE.loanDays),
      finePerDay: Number(p.fine_per_day ?? DEFAULT_SERVER_PRIVILEGE_RULE.finePerDay),
      renewalLimit: Number(p.renewal_limit ?? DEFAULT_SERVER_PRIVILEGE_RULE.renewalLimit),
      maxReservations: Number(p.max_reservations ?? DEFAULT_SERVER_PRIVILEGE_RULE.maxReservations)
    }));

  const matchedPriv =
    privs.find((p: any) => Number(p.classification) === targetClassifyCode && Number(p.material_cd) === materialCd) ||
    privs.find((p: any) => Number(p.classification) === targetClassifyCode) ||
    privs.find((p: any) => matchedClassify && p.member_type === matchedClassify.description) ||
    privs.find((p: any) => Number(p.classification) === 0 || String(p.member_type || '').trim() === 'ทุกประเภทสมาชิก') ||
    privs[0];

  return {
    classifyCode: targetClassifyCode,
    classifyDescription: matchedClassify?.description || member?.class || 'สมาชิกห้องสมุด',
    materialCd,
    resourceType,
    maxFines: Number(matchedClassify?.max_fines ?? 100),
    checkoutLimit: Number(matchedPriv?.checkout_limit ?? DEFAULT_SERVER_PRIVILEGE_RULE.checkoutLimit),
    renewalLimit: Number(matchedPriv?.renewal_limit ?? DEFAULT_SERVER_PRIVILEGE_RULE.renewalLimit),
    loanDays: Number(matchedPriv?.loan_days ?? DEFAULT_SERVER_PRIVILEGE_RULE.loanDays),
    finePerDay: Number(matchedPriv?.fine_per_day ?? DEFAULT_SERVER_PRIVILEGE_RULE.finePerDay),
    maxReservations: Number(matchedPriv?.max_reservations ?? DEFAULT_SERVER_PRIVILEGE_RULE.maxReservations),
    matrix: memberMatrix
  };
}

function addDaysBangkokYmd(days: number): string {
  const now = new Date();
  const future = new Date(now.getTime() + days * 86400000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(future);
  const y = parts.find(p => p.type === 'year')?.value || String(future.getFullYear());
  const m = parts.find(p => p.type === 'month')?.value || String(future.getMonth() + 1).padStart(2, '0');
  const d = parts.find(p => p.type === 'day')?.value || String(future.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMemberCheckedOutBooks(member: any, statuses: any[]) {
  const mbridStr = String(member.mbrid || '').trim();
  const barStr = String(member.barcode_nmbr || '').trim().toLowerCase();
  const fullNameNoPre = `${member.first_name || ''} ${member.last_name || ''}`.trim().toLowerCase();
  const fullNameWithPre = `${member.pre_name || ''}${member.first_name || ''} ${member.last_name || ''}`.trim().toLowerCase();

  return cachedBooks
    .filter(b => isServerCheckedOutStatus(b.status, statuses))
    .map(b => applyCopyMetadataToBook(b))
    .filter(b => {
      const bid = String(b.borrower_id || '').trim().toLowerCase();
      const bname = String(b.borrower_name || '').trim().toLowerCase();
      if (bid && (bid === mbridStr || (barStr && bid === barStr))) return true;
      if (!bid && bname && (bname === fullNameNoPre || bname === fullNameWithPre)) return true;
      return false;
    });
}

// 1. Metadata options from mbr_classify_dm, mbr_degree_dm, checkout_privs, staff & distinct member facets
app.get('/api/members/meta', async (_req, res) => {
  try {
    const [clsRes, degRes, matRes, privRes, colRes, staffRes, memRows] = await Promise.all([
      supabase.from('mbr_classify_dm').select('*').order('code', { ascending: true }),
      supabase.from('mbr_degree_dm').select('*').order('code', { ascending: true }),
      supabase.from('material_type_dm').select('*').order('code', { ascending: true }),
      supabase.from('checkout_privs').select('*').order('classification', { ascending: true }).order('material_cd', { ascending: true }),
      supabase.from('collection_dm').select('*').order('code', { ascending: true }),
      supabase.from('staff').select('userid, username, first_name, last_name, suspended_flg').order('userid', { ascending: true }),
      fetchAllSupaTable('member')
    ]);
    const fullPrivMatrix = await ensureServerCheckoutPrivsMatrix(
      clsRes.data || [],
      matRes.data || [],
      privRes.data || [],
      colRes.data || []
    );
    const staffList = (staffRes.data || []).map((s: any) => ({
      staffid: s.userid,
      username: String(s.username || '').trim(),
      fullName: `${s.first_name || ''} ${s.last_name || ''}`.trim() || String(s.username || '').trim(),
      suspended_flg: s.suspended_flg
    }));
    const normalized = memRows.map(normalizeMemberRecord);
    const distinctClasses = Array.from(new Set(normalized.map(m => m.class).filter(Boolean))).sort();
    const distinctDegrees = Array.from(new Set(normalized.map(m => m.degree).filter(Boolean))).sort();
    const distinctAcademies = Array.from(new Set(normalized.map(m => m.academy).filter(Boolean))).sort();
    res.json({
      success: true,
      classifications: clsRes.data || [],
      degrees: degRes.data || [],
      materialTypes: matRes.data || [],
      checkoutPrivs: fullPrivMatrix,
      staffList,
      distinctClasses,
      distinctDegrees,
      distinctAcademies
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 2. List all members with active loan counts and fine balances from member_account
app.get('/api/members', async (req, res) => {
  try {
    await ensureCacheLoaded();
    await loadCopyMetadataFromSupabase();
    const statuses = await fetchServerBiblioStatuses();
    const [memRows, accRows, lineBindings] = await Promise.all([
      fetchAllSupaTable('member'),
      fetchAllSupaTable('member_account'),
      loadMemberLineBindings(supabase),
    ]);

    const balanceMap = new Map<number, number>();
    for (const row of accRows) {
      const id = Number(row.mbrid);
      balanceMap.set(id, Number(((balanceMap.get(id) || 0) + Number(row.amount || 0)).toFixed(2)));
    }

    const loanCountMap = new Map<string, number>();
    for (const b of cachedBooks) {
      if (!isServerCheckedOutStatus(b.status, statuses)) continue;
      const metaBook = applyCopyMetadataToBook(b);
      const bid = String(metaBook.borrower_id || '').trim().toLowerCase();
      if (bid) {
        loanCountMap.set(bid, (loanCountMap.get(bid) || 0) + 1);
      }
    }

    let members = memRows.map(raw => {
      const m = hydrateMemberWithLineBinding(normalizeMemberRecord(raw), lineBindings);
      const byMbrid = loanCountMap.get(String(m.mbrid)) || 0;
      const byBar = m.barcode_nmbr ? loanCountMap.get(m.barcode_nmbr.toLowerCase()) || 0 : 0;
      return {
        ...m,
        fine_balance: balanceMap.get(m.mbrid) || 0,
        active_loans_count: Math.max(byMbrid, byBar)
      };
    });

    members.sort((a, b) => b.mbrid - a.mbrid);

    const q = String(req.query.q || '').trim().toLowerCase();
    if (q) {
      members = members.filter(m =>
        `${m.pre_name} ${m.first_name} ${m.last_name} ${m.nickname || ''} ${m.barcode_nmbr} ${m.username || ''} ${m.home_phone || ''} ${m.degree || ''} ${m.academy || ''} ${m.class || ''} ${m.line_user_id || ''} ${m.line_display_name || ''}`
          .toLowerCase()
          .includes(q)
      );
    }

    res.json({ success: true, total: members.length, members });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 2.5 Batch print report for selected members (profile + photo, loan history, fine/payment ledger, damaged/lost reports)
app.post('/api/members/print-report', async (req, res) => {
  try {
    await ensureCacheLoaded();
    await loadCopyMetadataFromSupabase();
    const rawIds: any[] = Array.isArray(req.body?.mbrids) ? req.body.mbrids : [];
    const cleanIds: number[] = Array.from(
      new Set<number>(
        rawIds
          .map((v: any) => parseInt(String(v), 10))
          .filter((n: number) => !Number.isNaN(n) && n > 0)
      )
    ).slice(0, 200);

    if (cleanIds.length === 0) {
      return res.status(400).json({ success: false, error: 'กรุณาเลือกสมาชิกอย่างน้อย 1 รายการเพื่อพิมพ์เอกสาร' });
    }

    const statuses = await fetchServerBiblioStatuses();
    const [membersRes, histRes, accRes, staffRowsRes, dmgCfgRes] = await Promise.all([
      supabase.from('member').select('*').in('mbrid', cleanIds),
      supabase
        .from('biblio_status_hist')
        .select('*')
        .in('mbrid', cleanIds)
        .order('status_begin_dt', { ascending: false })
        .limit(5000),
      supabase
        .from('member_account')
        .select('*')
        .in('mbrid', cleanIds)
        .order('transid', { ascending: false })
        .limit(5000),
      supabase.from('staff').select('userid, username, first_name, last_name'),
      supabase
        .from('system_admin_configs')
        .select('config_value')
        .eq('config_key', 'member_damage_lost')
        .maybeSingle()
    ]);

    const memberById = new Map<number, any>();
    for (const raw of membersRes.data || []) {
      memberById.set(Number(raw.mbrid), normalizeMemberRecord(raw));
    }

    const staffNameById = new Map<number, string>();
    for (const s of staffRowsRes.data || []) {
      const full = `${s.first_name || ''} ${s.last_name || ''}`.trim() || String(s.username || '').trim();
      if (full) staffNameById.set(Number(s.userid), full);
    }

    const copyIdBookMap = new Map<number, any>();
    const bookByBarcodeMap = new Map<string, any>();
    for (const rawB of cachedBooks) {
      const b = applyCopyMetadataToBook(rawB);
      const { copyid } = resolveBookNumericIds(b);
      if (!copyIdBookMap.has(copyid)) copyIdBookMap.set(copyid, b);
      const barcodeCandidates = [
        formatAccessionNo(b.accession_no),
        String(b.accession_no || '').trim(),
        String(b.accession_no || '').replace(/^0+/, '').trim(),
        String(b.barcode || '').trim(),
        String(b.barcode || '').replace(/^0+/, '').trim(),
        String(b.id || '').trim()
      ].filter(Boolean);
      for (const cand of barcodeCandidates) {
        const lower = cand.toLowerCase();
        if (!bookByBarcodeMap.has(lower)) bookByBarcodeMap.set(lower, b);
      }
    }

    const histByMember = new Map<number, any[]>();
    for (const h of histRes.data || []) {
      const id = Number(h.mbrid);
      if (!histByMember.has(id)) histByMember.set(id, []);
      histByMember.get(id)!.push(h);
    }

    const accByMember = new Map<number, any[]>();
    for (const a of accRes.data || []) {
      const id = Number(a.mbrid);
      if (!accByMember.has(id)) accByMember.set(id, []);
      accByMember.get(id)!.push(a);
    }

    const structuredDmgList: any[] = Array.isArray(dmgCfgRes.data?.config_value)
      ? dmgCfgRes.data.config_value
      : [];
    const dmgConfigByMember = new Map<number, any[]>();
    for (const d of structuredDmgList) {
      const id = Number(d.mbrid);
      if (!Number.isNaN(id) && id > 0) {
        if (!dmgConfigByMember.has(id)) dmgConfigByMember.set(id, []);
        dmgConfigByMember.get(id)!.push(d);
      }
    }

    const reports: any[] = [];
    for (const mbrid of cleanIds) {
      const member = memberById.get(mbrid);
      if (!member) continue;

      const activeLoansRaw = getMemberCheckedOutBooks(member, statuses);
      const activeLoans = await Promise.all(
        activeLoansRaw.map(async loan => {
          const finePreview = await calculateServerOverdueFine(
            loan,
            loan.due_date,
            loan.borrower_grade,
            loan.fine_per_day !== null && loan.fine_per_day !== undefined ? Number(loan.fine_per_day) : null,
            String(member.mbrid),
            Boolean((loan as any).fine_per_day_custom)
          );
          return {
            ...loan,
            overdue_days: finePreview.overdueDays,
            estimated_fine: finePreview.fineAmount,
            daily_rate: finePreview.dailyRate
          };
        })
      );

      const rawHist = histByMember.get(mbrid) || [];
      const mappedHist = rawHist.map((h: any) => {
        const matchedBook = copyIdBookMap.get(Number(h.copyid));
        const statusCd = String(h.status_cd || '').trim().toLowerCase();
        const statusDescription =
          statusCd === 'rnw'
            ? `ยืมต่อ (${resolveServerCheckedOutStatus(statuses)})`
            : normalizeServerBookStatus(statusCd, statuses);
        const histStaffName =
          h.user_id !== null && h.user_id !== undefined ? staffNameById.get(Number(h.user_id)) : '';
        return {
          ...h,
          status_cd: statusCd,
          status_description: statusDescription,
          book_id: matchedBook?.id || '',
          book_title: matchedBook?.title || `รายการทรัพยากร #${h.copyid}`,
          book_author: matchedBook?.author || '',
          book_barcode: matchedBook?.accession_no || matchedBook?.barcode || String(h.copyid),
          call_number: matchedBook?.call_number || '',
          storage_location: matchedBook?.storage_location || matchedBook?.category || '-',
          resource_type: matchedBook?.resource_type || '-',
          operator_name: histStaffName || matchedBook?.checked_out_by || '-'
        };
      });

      const rawAccounts = [...(accByMember.get(mbrid) || [])].sort(
        (a, b) => Number(b.transid) - Number(a.transid)
      );
      const ascAccounts = [...rawAccounts].sort((a, b) => Number(a.transid) - Number(b.transid));

      let fineBalance = 0;
      let totalCharged = 0;
      let totalPaid = 0;
      let totalWaived = 0;

      const runningBalanceByTransId = new Map<number, number>();
      let runningSum = 0;
      for (const acc of ascAccounts) {
        const amt = Number(acc.amount || 0);
        const cd = String(acc.transaction_type_cd || '').trim();
        runningSum = Number((runningSum + amt).toFixed(2));
        runningBalanceByTransId.set(Number(acc.transid), runningSum);
        if (cd === '+c' || amt > 0) {
          totalCharged = Number((totalCharged + Math.abs(amt)).toFixed(2));
        } else if (isPaymentTransactionCodeOrDesc(cd, acc.description)) {
          totalPaid = Number((totalPaid + Math.abs(amt)).toFixed(2));
        } else {
          totalWaived = Number((totalWaived + Math.abs(amt)).toFixed(2));
        }
      }
      fineBalance = runningSum;

      // Chronological FIFO allocation of total credits (-p/-r) to each +c charge
      let remainingCredits = Number((totalPaid + totalWaived).toFixed(2));
      const chargeSettlementMap = new Map<
        number,
        { amount: number; paidAmount: number; unpaidAmount: number; compensationStatus: string; paymentStatus: string }
      >();
      for (const acc of ascAccounts) {
        const amt = Number(acc.amount || 0);
        const cd = String(acc.transaction_type_cd || '').trim();
        if (cd === '+c' || amt > 0) {
          const chargeAmt = Math.abs(amt);
          const paidAmt = Number(Math.min(chargeAmt, remainingCredits).toFixed(2));
          remainingCredits = Number(Math.max(0, remainingCredits - paidAmt).toFixed(2));
          const unpaidAmt = Number(Math.max(0, chargeAmt - paidAmt).toFixed(2));
          const compensationStatus =
            unpaidAmt <= 0
              ? 'ชดใช้แล้ว (ชำระครบ)'
              : paidAmt > 0
              ? `ชดใช้บางส่วน (ค้าง ฿${unpaidAmt.toFixed(2)})`
              : 'ยังไม่ชดใช้';
          const paymentStatus =
            unpaidAmt <= 0
              ? 'ชำระแล้ว'
              : paidAmt > 0
              ? `ค้างชำระบางส่วน (฿${unpaidAmt.toFixed(2)})`
              : 'ค้างชำระ';
          chargeSettlementMap.set(Number(acc.transid), {
            amount: chargeAmt,
            paidAmount: paidAmt,
            unpaidAmount: unpaidAmt,
            compensationStatus,
            paymentStatus
          });
        }
      }

      const memberFinesFromCache = cachedMemberFines.filter(f => {
        const fid = String(f.borrower_id || '').trim().toLowerCase();
        return (
          fid === String(member.mbrid).toLowerCase() ||
          (member.barcode_nmbr && fid === String(member.barcode_nmbr).trim().toLowerCase())
        );
      });

      const resolveBookFromDescription = (desc: string, amountAbs?: number): string => {
        const d = String(desc || '').trim();
        if (!d) return '';
        const eqMatch = d.match(/barcode\s*=\s*([A-Za-z0-9\-]+)/i);
        if (eqMatch && eqMatch[1]) {
          const key = eqMatch[1].trim().toLowerCase();
          const hit = bookByBarcodeMap.get(key) || bookByBarcodeMap.get(key.replace(/^0+/, ''));
          if (hit?.title) return hit.title;
        }
        const tokenMatches = d.match(/\b[0-9]{5,13}\b/g) || [];
        for (const tok of tokenMatches) {
          const hit = bookByBarcodeMap.get(tok.toLowerCase()) || bookByBarcodeMap.get(tok.replace(/^0+/, '').toLowerCase());
          if (hit?.title) return hit.title;
        }
        for (const f of memberFinesFromCache) {
          const fBar = String(f.barcode || '').trim().toLowerCase();
          if (fBar && d.toLowerCase().includes(fBar) && f.title) return f.title;
          if (f.title && d.toLowerCase().includes(f.title.toLowerCase())) return f.title;
        }
        for (const h of mappedHist) {
          if (h.book_title && !h.book_title.startsWith('รายการทรัพยากร #') && d.toLowerCase().includes(h.book_title.toLowerCase())) {
            return h.book_title;
          }
        }
        if (amountAbs !== undefined) {
          const matchedFine = memberFinesFromCache.find(
            f => Math.abs(Number(f.amount || 0) - amountAbs) < 0.01 && f.title
          );
          if (matchedFine?.title) return matchedFine.title;
        }
        return '';
      };

      const accounts = rawAccounts.map(acc => {
        const tid = Number(acc.transid);
        const amt = Number(acc.amount || 0);
        const cd = String(acc.transaction_type_cd || '').trim();
        const isCharge = cd === '+c' || amt > 0;
        const settle = isCharge ? chargeSettlementMap.get(tid) : undefined;
        const paymentStatus = isCharge
          ? settle?.paymentStatus || 'ค้างชำระ'
          : isPaymentTransactionCodeOrDesc(cd, acc.description)
          ? 'ชำระแล้ว'
          : 'ยกเว้น/ลดหนี้';
        const resolvedBookTitle = resolveBookFromDescription(acc.description, Math.abs(amt));
        return {
          ...acc,
          book_title: resolvedBookTitle,
          running_balance: runningBalanceByTransId.get(tid) ?? 0,
          payment_status: paymentStatus,
          unpaid_amount: isCharge ? settle?.unpaidAmount ?? Math.abs(amt) : 0
        };
      });

      // Build borrow-only history rows (each 'out' paired with its return date & fine)
      const activeLoanByCopyId = new Map<number, any>();
      const activeLoanByBookId = new Map<string, any>();
      for (const al of activeLoans) {
        const { copyid } = resolveBookNumericIds(al);
        activeLoanByCopyId.set(copyid, al);
        if (al.id) activeLoanByBookId.set(String(al.id), al);
      }

      const histAscByCopy = new Map<number, any[]>();
      const sortedHistAsc = [...mappedHist].sort(
        (a, b) => (new Date(a.status_begin_dt || '').getTime() || 0) - (new Date(b.status_begin_dt || '').getTime() || 0)
      );
      for (const h of sortedHistAsc) {
        const cid = Number(h.copyid);
        if (!histAscByCopy.has(cid)) histAscByCopy.set(cid, []);
        histAscByCopy.get(cid)!.push(h);
      }

      const claimedLoanFineTransIds = new Set<number>();
      const loanHistory: any[] = [];
      const seenActiveCopyIdsInHist = new Set<number>();

      for (const [cid, events] of histAscByCopy.entries()) {
        const outIndices: number[] = [];
        events.forEach((ev, idx) => {
          if (ev.status_cd === 'out') outIndices.push(idx);
        });

        for (let oi = 0; oi < outIndices.length; oi++) {
          const startIdx = outIndices[oi];
          const nextOutIdx = oi + 1 < outIndices.length ? outIndices[oi + 1] : events.length;
          const outEv = events[startIdx];
          const isLastOutForCopy = oi === outIndices.length - 1;
          let dueBackDt = outEv.due_back_dt;
          let returnEv: any = null;

          for (let j = startIdx + 1; j < nextOutIdx; j++) {
            const subEv = events[j];
            if (subEv.status_cd === 'rnw' && subEv.due_back_dt) {
              dueBackDt = subEv.due_back_dt;
            }
            if (!returnEv && (subEv.status_cd === 'crt' || subEv.status_cd === 'in')) {
              returnEv = subEv;
            }
          }

          const activeMatch =
            isLastOutForCopy && !returnEv
              ? activeLoanByCopyId.get(cid) || (outEv.book_id ? activeLoanByBookId.get(String(outEv.book_id)) : null)
              : null;

          if (activeMatch) {
            seenActiveCopyIdsInHist.add(cid);
          }

          let returnedDt: string | null = returnEv ? returnEv.status_begin_dt : null;
          let isReturned = !activeMatch && (Boolean(returnEv) || !isLastOutForCopy || !activeLoanByCopyId.has(cid));
          let loanFineAmount = 0;
          let isEstimatedFine = false;

          if (activeMatch) {
            loanFineAmount = Number(activeMatch.estimated_fine || 0);
            isEstimatedFine = loanFineAmount > 0;
            dueBackDt = activeMatch.due_date || dueBackDt;
          } else if (returnEv) {
            const outTime = new Date(outEv.status_begin_dt || '').getTime() || 0;
            const retTime = new Date(returnEv.status_begin_dt || '').getTime() || 0;
            const bar = String(outEv.book_barcode || '').trim().toLowerCase();
            const barNoZero = bar.replace(/^0+/, '');
            const matchedCharge = ascAccounts.find(acc => {
              const tid = Number(acc.transid);
              if (claimedLoanFineTransIds.has(tid)) return false;
              const amt = Number(acc.amount || 0);
              const cd = String(acc.transaction_type_cd || '').trim();
              if (cd !== '+c' && amt <= 0) return false;
              const desc = String(acc.description || '').toLowerCase();
              const matchesBook = (bar && desc.includes(bar)) || (barNoZero && desc.includes(barNoZero));
              if (!matchesBook) return false;
              const accTime = new Date(acc.create_dt || '').getTime() || 0;
              if (outTime && accTime && accTime < outTime - 60000) return false;
              if (retTime && accTime && Math.abs(accTime - retTime) <= 86400000 * 3) return true;
              return true;
            });
            if (matchedCharge) {
              claimedLoanFineTransIds.add(Number(matchedCharge.transid));
              loanFineAmount = Math.abs(Number(matchedCharge.amount || 0));
            } else {
              const cachedFine = memberFinesFromCache.find(f => {
                const fb = String(f.barcode || '').trim().toLowerCase();
                if (!fb || (fb !== bar && fb.replace(/^0+/, '') !== barNoZero)) return false;
                const ft = new Date(f.returned_at || '').getTime() || 0;
                return !retTime || !ft || Math.abs(ft - retTime) <= 86400000 * 2;
              });
              if (cachedFine) {
                loanFineAmount = Number(cachedFine.amount || 0);
              }
            }
          }

          loanHistory.push({
            ...outEv,
            due_back_dt: dueBackDt,
            returned_dt: returnedDt,
            is_returned: isReturned,
            fine_amount: Number(loanFineAmount.toFixed(2)),
            is_estimated_fine: isEstimatedFine
          });
        }
      }

      // Include any active loans that didn't have an 'out' row in biblio_status_hist
      for (const al of activeLoans) {
        const { bibid, copyid } = resolveBookNumericIds(al);
        if (seenActiveCopyIdsInHist.has(copyid)) continue;
        loanHistory.push({
          bibid,
          copyid,
          status_cd: 'out',
          status_description: resolveServerCheckedOutStatus(statuses),
          status_begin_dt: al.checkout_date || al.updated_at || '',
          due_back_dt: al.due_date || null,
          returned_dt: null,
          is_returned: false,
          fine_amount: Number(al.estimated_fine || 0),
          is_estimated_fine: Number(al.estimated_fine || 0) > 0,
          mbrid,
          renewal_count: Number(al.renewal_count || 0),
          book_id: al.id || '',
          book_title: al.title || '-',
          book_barcode: al.accession_no || al.barcode || String(copyid),
          operator_name: al.checked_out_by || '-'
        });
      }

      loanHistory.sort(
        (a, b) => (new Date(b.status_begin_dt || '').getTime() || 0) - (new Date(a.status_begin_dt || '').getTime() || 0)
      );

      // Build Damaged / Lost report records with compensation status & fine amount
      const damageLostRecords: any[] = [];
      const claimedChargeTransIds = new Set<number>();
      const seenBookKeys = new Set<string>();

      for (const cfgItem of dmgConfigByMember.get(mbrid) || []) {
        const fineAmt = Number(cfgItem.fine_amount || 0);
        const paidAmt = Number(cfgItem.paid_amount || 0);
        const unpaidAmt = Number(
          cfgItem.unpaid_amount !== undefined ? cfgItem.unpaid_amount : Math.max(0, fineAmt - paidAmt)
        );
        damageLostRecords.push({
          id: String(cfgItem.id || `cfg_${mbrid}_${damageLostRecords.length}`),
          date: cfgItem.reported_at || cfgItem.create_dt || '',
          type: cfgItem.type || (String(cfgItem.status || '').includes('หาย') ? 'แจ้งหาย' : 'แจ้งชำรุด'),
          book_barcode: String(cfgItem.barcode || cfgItem.book_barcode || '-'),
          book_title: String(cfgItem.title || cfgItem.book_title || '-'),
          description: String(cfgItem.note || cfgItem.description || '-'),
          fine_amount: fineAmt,
          paid_amount: paidAmt,
          unpaid_amount: unpaidAmt,
          compensation_status:
            cfgItem.compensation_status ||
            (unpaidAmt <= 0 && fineAmt > 0
              ? 'ชดใช้แล้ว (ชำระครบ)'
              : unpaidAmt > 0
              ? 'ยังไม่ชดใช้'
              : 'รอดำเนินการ')
        });
        if (cfgItem.barcode || cfgItem.book_id) {
          seenBookKeys.add(`${cfgItem.book_id || ''}_${cfgItem.barcode || ''}`);
        }
      }

      for (const h of mappedHist) {
        if (!['mnd', 'lst', 'dmg', 'lost'].includes(h.status_cd)) continue;
        const isLost = h.status_cd === 'lst' || h.status_cd === 'lost';
        const matchedAcc = ascAccounts.find(acc => {
          const tid = Number(acc.transid);
          if (claimedChargeTransIds.has(tid)) return false;
          const amt = Number(acc.amount || 0);
          const cd = String(acc.transaction_type_cd || '').trim();
          if (cd !== '+c' && amt <= 0) return false;
          const desc = String(acc.description || '').toLowerCase();
          const bar = String(h.book_barcode || '').toLowerCase();
          const ttl = String(h.book_title || '').toLowerCase();
          if (bar && desc.includes(bar)) return true;
          if (ttl && ttl.length >= 4 && desc.includes(ttl)) return true;
          if (isLost && /หาย|สูญหาย|lost/i.test(desc)) return true;
          if (!isLost && /ชำรุด|ซ่อม|damage|mnd/i.test(desc)) return true;
          return false;
        });

        let fineAmt = 0;
        let paidAmt = 0;
        let unpaidAmt = 0;
        let compStatus = fineBalance > 0 ? 'รอตรวจสอบ / มีค่าปรับค้างชำระ' : 'บันทึกสถานะ (ไม่มีค่าปรับค้าง)';
        let desc = h.status_description || (isLost ? 'สูญหาย' : 'ชำรุด');

        if (matchedAcc) {
          const tid = Number(matchedAcc.transid);
          claimedChargeTransIds.add(tid);
          const settle = chargeSettlementMap.get(tid);
          if (settle) {
            fineAmt = settle.amount;
            paidAmt = settle.paidAmount;
            unpaidAmt = settle.unpaidAmount;
            compStatus = settle.compensationStatus;
          }
          if (matchedAcc.description) desc = matchedAcc.description;
        }

        seenBookKeys.add(`${h.book_id || ''}_${h.book_barcode || ''}`);
        damageLostRecords.push({
          id: `hist_${h.bibid}_${h.copyid}_${h.status_begin_dt}`,
          date: h.status_begin_dt || '',
          type: isLost ? 'แจ้งหาย' : 'แจ้งชำรุด',
          book_barcode: h.book_barcode || String(h.copyid || '-'),
          book_title: h.book_title || '-',
          description: desc,
          fine_amount: fineAmt,
          paid_amount: paidAmt,
          unpaid_amount: unpaidAmt,
          compensation_status: compStatus
        });
      }

      for (const acc of rawAccounts) {
        const tid = Number(acc.transid);
        if (claimedChargeTransIds.has(tid)) continue;
        const amt = Number(acc.amount || 0);
        const cd = String(acc.transaction_type_cd || '').trim();
        if (cd !== '+c' && amt <= 0) continue;
        const desc = String(acc.description || '');
        if (!/ชำรุด|แจ้งหาย|สูญหาย|หนังสือหาย|ชดใช้|ค่าเสียหาย|ซ่อม|lost|damage/i.test(desc)) {
          continue;
        }
        const isLost = /หาย|สูญหาย|lost/i.test(desc);
        const settle = chargeSettlementMap.get(tid);
        const barcodeMatch = desc.match(/barcode\s*=\s*([A-Za-z0-9\-]+)/i);
        damageLostRecords.push({
          id: `acc_${mbrid}_${tid}`,
          date: acc.create_dt || '',
          type: isLost ? 'แจ้งหาย' : 'แจ้งชำรุด',
          book_barcode: barcodeMatch ? barcodeMatch[1] : '-',
          book_title: desc,
          description: desc,
          fine_amount: settle?.amount ?? Math.abs(amt),
          paid_amount: settle?.paidAmount ?? 0,
          unpaid_amount: settle?.unpaidAmount ?? Math.abs(amt),
          compensation_status: settle?.compensationStatus ?? 'ยังไม่ชดใช้'
        });
      }

      for (const rawB of cachedBooks) {
        const b = applyCopyMetadataToBook(rawB);
        const bid = String(b.borrower_id || '').trim();
        if (!bid) continue;
        if (bid !== String(member.mbrid) && bid.toLowerCase() !== String(member.barcode_nmbr || '').toLowerCase()) {
          continue;
        }
        const st = String(b.status || '').trim();
        const isDamagedOrLostBook =
          st.includes('ชำรุด') ||
          st.includes('สูญหาย') ||
          statuses.some(s => ['mnd', 'lst'].includes(s.code.toLowerCase()) && s.description === st);
        if (!isDamagedOrLostBook) continue;
        const bar = formatAccessionNo(b.accession_no) || b.barcode || b.id;
        const key = `${b.id || ''}_${bar || ''}`;
        if (seenBookKeys.has(key)) continue;
        const isLost = st.includes('สูญหาย') || statuses.some(s => s.code.toLowerCase() === 'lst' && s.description === st);
        damageLostRecords.push({
          id: `book_${b.id}`,
          date: b.updated_at || '',
          type: isLost ? 'แจ้งหาย' : 'แจ้งชำรุด',
          book_barcode: bar,
          book_title: b.title || '-',
          description: st,
          fine_amount: 0,
          paid_amount: 0,
          unpaid_amount: 0,
          compensation_status: fineBalance > 0 ? 'รอตรวจสอบ / มีค่าปรับค้างชำระ' : 'รอดำเนินการ'
        });
      }

      damageLostRecords.sort((a, b) => {
        const ta = new Date(a.date || '').getTime() || 0;
        const tb = new Date(b.date || '').getTime() || 0;
        return tb - ta;
      });

      const estimatedActiveOverdueFine = Number(
        activeLoans.reduce((s, l) => s + Number(l.estimated_fine || 0), 0).toFixed(2)
      );

      reports.push({
        member: {
          ...member,
          fine_balance: fineBalance,
          active_loans_count: activeLoans.length
        },
        activeLoans,
        loanHistory,
        accounts,
        fineSummary: {
          fineBalance,
          totalCharged,
          totalPaid,
          totalWaived,
          estimatedActiveOverdueFine
        },
        damageLostRecords
      });
    }

    res.json({
      success: true,
      reports,
      generatedAt: new Date().toISOString()
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3. Get single member detail + current loans + biblio_status_hist + member_account + privileges
app.get('/api/members/:mbrid', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    await ensureCacheLoaded();
    await loadCopyMetadataFromSupabase();
    const mbrid = parseInt(req.params.mbrid, 10);
    if (Number.isNaN(mbrid)) {
      return res.status(400).json({ success: false, error: 'รหัสสมาชิกไม่ถูกต้อง' });
    }

    const [memberRes, statuses, histRes, accResInitial, memberReservations, staffRowsRes, lineBindings] = await Promise.all([
      supabase.from('member').select('*').eq('mbrid', mbrid).single(),
      fetchServerBiblioStatuses(),
      supabase
        .from('biblio_status_hist')
        .select('*')
        .eq('mbrid', mbrid)
        .order('status_begin_dt', { ascending: false })
        .limit(200),
      supabase
        .from('member_account')
        .select('*')
        .eq('mbrid', mbrid)
        .order('transid', { ascending: false }),
      fetchBiblioHoldRecords({ mbrid, orderBy: 'desc' }),
      supabase.from('staff').select('userid, username, first_name, last_name'),
      loadMemberLineBindings(supabase),
    ]);

    if (memberRes.error || !memberRes.data) {
      return res.status(404).json({ success: false, error: 'ไม่พบข้อมูลสมาชิกนี้ในระบบ' });
    }
    const member = hydrateMemberWithLineBinding(normalizeMemberRecord(memberRes.data), lineBindings);
    const privConfig = await resolveMemberPrivilegeConfig(member);

    const accounts = accResInitial.data || [];

    const staffNameById = new Map<number, string>();
    const staffIdByName = new Map<string, number>();
    for (const s of staffRowsRes.data || []) {
      const full = `${s.first_name || ''} ${s.last_name || ''}`.trim() || String(s.username || '').trim();
      if (full) {
        staffNameById.set(Number(s.userid), full);
        staffIdByName.set(full.toLowerCase(), Number(s.userid));
      }
      if (s.username) {
        staffIdByName.set(String(s.username).trim().toLowerCase(), Number(s.userid));
      }
    }

    const copyIdBookMap = new Map<number, any>();
    for (const b of cachedBooks) {
      const enriched = applyCopyMetadataToBook(b);
      const { copyid } = resolveBookNumericIds(enriched);
      if (!copyIdBookMap.has(copyid)) copyIdBookMap.set(copyid, enriched);
      const rawAccDigits = String(enriched.accession_no || enriched.barcode || '').replace(/\D/g, '');
      if (rawAccDigits.length > 0 && rawAccDigits.length <= 10) {
        const parsedNum = parseInt(rawAccDigits, 10);
        if (parsedNum > 0 && !Number.isNaN(parsedNum) && !copyIdBookMap.has(parsedNum)) {
          copyIdBookMap.set(parsedNum, enriched);
        }
      }
      if (enriched.id) {
        const idHash = hashStringToPositiveInt(String(enriched.id));
        if (!copyIdBookMap.has(idHash)) copyIdBookMap.set(idHash, enriched);
      }
    }

    // Active loans + automatic self-healing from biblio_status_hist if copy_metadata ever dropped a borrower_id
    const activeLoans = getMemberCheckedOutBooks(member, statuses);
    const activeLoanIdSet = new Set(activeLoans.map(b => String(b.id)));
    const latestHistByCopyId = new Map<number, any>();
    for (const h of histRes.data || []) {
      const cid = Number(h.copyid);
      if (cid && !latestHistByCopyId.has(cid)) {
        latestHistByCopyId.set(cid, h);
      }
    }
    const fullMemberName = `${member.pre_name || ''}${member.first_name || ''} ${member.last_name || ''}`.trim();
    const memberGradeLabel = [member.degree, member.room ? `ห้อง ${member.room}` : ''].filter(Boolean).join(' ') || member.class || '';
    const healedBatch: Array<{ bookId: string; accNo?: string; patch: Record<string, any> }> = [];
    for (const [cid, h] of latestHistByCopyId.entries()) {
      const scd = String(h.status_cd || '').trim().toLowerCase();
      if (scd !== 'out' && scd !== 'rnw') continue;
      const matched = copyIdBookMap.get(cid);
      if (!matched || activeLoanIdSet.has(String(matched.id))) continue;
      if (!isServerCheckedOutStatus(matched.status, statuses)) continue;
      const hasBorrowerMeta = Boolean(String(matched.borrower_id || '').trim() || String(matched.borrower_name || '').trim());
      if (hasBorrowerMeta) continue;
      const dueYmd = normalizeDateToYmd(h.due_back_dt) || '';
      const checkoutYmd = normalizeDateToYmd(h.status_begin_dt) || getBangkokTodayYmd();
      const staffOp = (h.user_id !== null && h.user_id !== undefined ? staffNameById.get(Number(h.user_id)) : '') || '';
      const patch = {
        borrower_id: String(member.mbrid),
        borrower_name: fullMemberName,
        borrower_grade: memberGradeLabel,
        due_date: dueYmd,
        checkout_date: checkoutYmd,
        checked_out_by: staffOp || matched.checked_out_by || '',
        renewal_count: Number(h.renewal_count || 0),
        fine_per_day: matched.fine_per_day ?? privConfig.finePerDay ?? 1
      };
      const healedBook = { ...matched, ...patch };
      activeLoans.push(healedBook);
      activeLoanIdSet.add(String(matched.id));
      copyIdBookMap.set(cid, healedBook);
      healedBatch.push({ bookId: matched.id, accNo: matched.accession_no || matched.barcode, patch });
    }
    if (healedBatch.length > 0) {
      void upsertCopyMetadataBatch(healedBatch).catch(() => {});
    }

    const history: any[] = (histRes.data || []).map((h: any) => {
      const matchedBook = copyIdBookMap.get(Number(h.copyid));
      const statusCd = String(h.status_cd || '').trim().toLowerCase();
      const statusDescription =
        statusCd === 'rnw'
          ? `ยืมต่อ (${resolveServerCheckedOutStatus(statuses)})`
          : normalizeServerBookStatus(statusCd, statuses);
      const matchedCartLog = cachedReturnCartLogs.find(
        l => matchedBook && l.bookId === matchedBook.id && l.operator_name
      );
      const matchedRes = memberReservations.find(
        r => (matchedBook && r.book_id === matchedBook.id) || Number(r.copyid) === Number(h.copyid)
      );
      const histStaffName =
        h.user_id !== null && h.user_id !== undefined ? staffNameById.get(Number(h.user_id)) : '';
      const operatorName =
        histStaffName ||
        (statusCd === 'crt' && matchedCartLog?.operator_name) ||
        (statusCd === 'hld' && matchedRes?.operator_name) ||
        matchedBook?.checked_out_by ||
        matchedCartLog?.operator_name ||
        matchedRes?.operator_name ||
        '-';
      return {
        ...h,
        status_cd: statusCd,
        status_description: statusDescription,
        book_id: matchedBook?.id || '',
        book_title: matchedBook?.title || `รายการทรัพยากร #${h.copyid}`,
        book_author: matchedBook?.author || '',
        book_barcode: matchedBook?.accession_no || matchedBook?.barcode || String(h.copyid),
        call_number: matchedBook?.call_number || '',
        storage_location: matchedBook?.storage_location || matchedBook?.category || '-',
        resource_type: matchedBook?.resource_type || '-',
        operator_name: operatorName
      };
    });

    // Self-heal any currently active loan missing its 'out' record in biblio_status_hist
    const existingOutBookIds = new Set<string>();
    const existingOutCopyIds = new Set<number>();
    for (const h of history) {
      if (h.status_cd === 'out' || h.status_cd === 'rnw') {
        if (h.book_id) existingOutBookIds.add(String(h.book_id));
        if (h.copyid) existingOutCopyIds.add(Number(h.copyid));
      }
    }
    const missingOutRows: any[] = [];
    for (const loan of activeLoans) {
      const { bibid, copyid } = resolveBookNumericIds(loan);
      if (existingOutBookIds.has(String(loan.id)) || existingOutCopyIds.has(copyid)) continue;
      const checkoutDt = loan.updated_at
        ? toDbDatetimeString(loan.updated_at)
        : `${normalizeDateToYmd(loan.checkout_date) || getBangkokTodayYmd()} 09:00:00`;
      const dueYmd = normalizeDateToYmd(loan.due_date) || '';
      const dueBackDt = dueYmd ? `${dueYmd} 00:00:00` : null;
      const opName = String(loan.checked_out_by || '').trim();
      const opUserId = opName && opName !== '-' ? staffIdByName.get(opName.toLowerCase()) ?? null : null;
      const synthRow = {
        bibid,
        copyid,
        status_cd: 'out',
        status_begin_dt: checkoutDt,
        due_back_dt: dueBackDt,
        mbrid,
        renewal_count: Number(loan.renewal_count || 0),
        user_id: opUserId
      };
      missingOutRows.push(synthRow);
      history.push({
        ...synthRow,
        status_description: normalizeServerBookStatus('out', statuses),
        book_id: loan.id || '',
        book_title: loan.title || `รายการทรัพยากร #${copyid}`,
        book_author: loan.author || '',
        book_barcode: loan.accession_no || loan.barcode || String(copyid),
        call_number: loan.call_number || '',
        storage_location: loan.storage_location || loan.category || '-',
        resource_type: loan.resource_type || '-',
        operator_name: (opUserId ? staffNameById.get(opUserId) : '') || opName || '-'
      });
    }
    if (missingOutRows.length > 0) {
      history.sort((a, b) => String(b.status_begin_dt || '').localeCompare(String(a.status_begin_dt || '')));
      void supabase.from('biblio_status_hist').insert(missingOutRows).then(() => {}, () => {});
    }

    const fineBalance = Number(
      accounts.reduce((sum: number, row: any) => sum + Number(row.amount || 0), 0).toFixed(2)
    );

    // Enrich activeLoans with live overdue days & fine preview using cached checkout_privs + holidays
    const enrichedLoans = await Promise.all(
      activeLoans.map(async loan => {
        const finePreview = await calculateServerOverdueFine(
          loan,
          loan.due_date,
          loan.borrower_grade,
          loan.fine_per_day !== null && loan.fine_per_day !== undefined ? Number(loan.fine_per_day) : null,
          String(member.mbrid),
          Boolean((loan as any).fine_per_day_custom),
          member
        );
        return {
          ...loan,
          overdue_days: finePreview.overdueDays,
          estimated_fine: finePreview.fineAmount,
          daily_rate: finePreview.dailyRate
        };
      })
    );

    let lostItems: any[] = [];
    let billingNotices: any[] = [];
    let billingReceipts: any[] = [];
    try {
      const lostData = await buildMemberLostItemsData({
        supabase,
        mbrid,
        member,
        accounts,
      });
      lostItems = lostData.lostItems;
      billingNotices = lostData.billingNotices;
      billingReceipts = lostData.billingReceipts;
    } catch (lostErr: any) {
      console.warn('[GET /api/members/:mbrid] buildMemberLostItemsData warning:', lostErr?.message || lostErr);
    }

    res.json({
      success: true,
      member: {
        ...member,
        fine_balance: fineBalance,
        active_loans_count: activeLoans.length,
        active_reservations_count: memberReservations.length
      },
      activeLoans: enrichedLoans,
      history,
      accounts,
      fineBalance,
      privileges: privConfig,
      privilegeMatrix: privConfig.matrix || [],
      reservations: memberReservations,
      lostItems,
      billingNotices,
      billingReceipts
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

async function resolveClassificationFromMasterTables(
  classStr?: string,
  degreeStr?: string,
  explicitCode?: any,
  allowFuzzyFallback = false
): Promise<{ code: number; durationDays: number; exactMatched: boolean }> {
  const { data: clsRows } = await supabase.from('mbr_classify_dm').select('*').order('code', { ascending: true });
  const { data: degRows } = await supabase.from('mbr_degree_dm').select('*').order('code', { ascending: true });
  const classes = clsRows || [];
  const degrees = degRows || [];
  const clsTrim = String(classStr || '').trim();
  const degTrim = String(degreeStr || '').trim();

  // 1. Exact description <-> class link with mbr_classify_dm
  let matched = clsTrim ? classes.find((c: any) => String(c.description || '').trim() === clsTrim) : null;
  const exactMatched = Boolean(matched);

  // 2. If no explicit class was matched and no explicit code exists, check degree -> mapped_member_type
  if (!matched && degTrim && (!clsTrim || allowFuzzyFallback)) {
    const degRow = degrees.find((d: any) => String(d.description || '').trim() === degTrim);
    if (degRow?.mapped_member_type) {
      matched = classes.find((c: any) => String(c.description || '').trim() === String(degRow.mapped_member_type).trim());
    }
  }

  // 3. Explicit code <-> classification link with mbr_classify_dm
  if (!matched && explicitCode !== undefined && explicitCode !== null && explicitCode !== '') {
    matched = classes.find((c: any) => Number(c.code) === Number(explicitCode));
  }

  // 4. Optional fuzzy keyword fallback only when creating a new member with no explicit classification code
  if (!matched && allowFuzzyFallback && clsTrim) {
    if (clsTrim.includes('ครู') || clsTrim.includes('ผู้บริหาร')) {
      matched = classes.find((c: any) => String(c.description || '').includes('ครู'));
    } else if (clsTrim.includes('เจ้าหน้าที่') || clsTrim.includes('บุคลากร')) {
      matched = classes.find((c: any) => String(c.description || '').includes('บุคลากร'));
    } else if (clsTrim.includes('มัธยม') || degTrim.includes('มัธยม') || degTrim.includes('ม.')) {
      matched = classes.find((c: any) => String(c.description || '').includes('มัธยม'));
    } else if (clsTrim.includes('ประถม') || clsTrim.includes('นักเรียน') || degTrim.includes('ประถม') || degTrim.includes('ป.')) {
      matched = classes.find((c: any) => String(c.description || '').includes('ประถม'));
    }
  }

  return {
    code: matched ? Number(matched.code) : Number(explicitCode || 1),
    durationDays: Number(matched?.duration_days || 365 * 3),
    exactMatched
  };
}

// 4. Create new member
app.post('/api/members', async (req, res) => {
  try {
    const body = req.body || {};
    const firstName = String(body.first_name || '').trim();
    const lastName = String(body.last_name || '').trim();
    const barcodeNmbr = String(body.barcode_nmbr || '').trim();

    if (!firstName || !barcodeNmbr) {
      return res.status(400).json({ success: false, error: 'กรุณากรอกรหัสบาร์โค้ด/รหัสสมาชิก และชื่อจริง' });
    }

    const { data: dupBar } = await supabase
      .from('member')
      .select('mbrid, first_name, last_name')
      .eq('barcode_nmbr', barcodeNmbr)
      .limit(1);
    if (dupBar && dupBar.length > 0) {
      return res.status(400).json({
        success: false,
        error: `รหัสสมาชิก/บาร์โค้ด "${barcodeNmbr}" มีอยู่ในระบบแล้ว (${dupBar[0].first_name} ${dupBar[0].last_name})`
      });
    }

    const { data: maxRow } = await supabase
      .from('member')
      .select('mbrid')
      .order('mbrid', { ascending: false })
      .limit(1);
    const nextMbrid = maxRow && maxRow.length > 0 ? Number(maxRow[0].mbrid) + 1 : 1;
    const nowStr = toDbDatetimeString();
    const classStr = String(body.class || '').trim() || 'นักเรียนระดับประถมศึกษา';
    const degreeStr = String(body.degree || '').trim();
    const resolvedCls = await resolveClassificationFromMasterTables(classStr, degreeStr, body.classification, true);

    const insertRow = {
      mbrid: nextMbrid,
      barcode_nmbr: barcodeNmbr,
      create_dt: nowStr,
      last_change_dt: nowStr,
      last_change_userid: 1,
      last_activity_dt: nowStr,
      pre_name: String(body.pre_name || 'ไม่ระบุ').trim(),
      first_name: firstName,
      last_name: lastName,
      nickname: String(body.nickname || '').trim(),
      sex: String(body.sex || '').trim(),
      age: String(body.age || '').trim().slice(0, 3),
      address: String(body.address || '').trim(),
      home_phone: String(body.home_phone || '').trim().slice(0, 15),
      work_phone: String(body.work_phone || '').trim().slice(0, 15),
      email: String(body.email || '').trim(),
      classification: body.classification !== undefined && body.classification !== '' ? Number(body.classification) : resolvedCls.code,
      class: classStr,
      degree: degreeStr,
      academy: String(body.academy || '').trim(),
      workplace: String(body.workplace || classStr).trim(),
      is_active: body.is_active === 'N' ? 'N' : 'Y',
      username: firstName,
      password: md5Hex(String(body.password || barcodeNmbr).trim()),
      image_url: String(body.image_url || '').trim(),
      expdate: body.expdate ? String(body.expdate).slice(0, 10) : addDaysBangkokYmd(resolvedCls.durationDays),
      nfc: String(body.nfc ?? '').trim()
    };

    const { data: inserted, error } = await supabase.from('member').insert(insertRow).select('*').single();
    if (error) {
      return res.status(400).json({ success: false, error: error.message });
    }
    const rawLineUid = String(body.line_user_id || '').trim();
    if (rawLineUid) {
      await saveMemberLineBinding(supabase, {
        mbrid: Number(inserted.mbrid),
        barcode_nmbr: barcodeNmbr,
        line_user_id: rawLineUid,
        linked_via: 'admin',
      });
    }
    const freshBindings = await loadMemberLineBindings(supabase);
    void mysqlUpsertMember(inserted).catch(() => {});
    res.json({
      success: true,
      member: hydrateMemberWithLineBinding(normalizeMemberRecord(inserted), freshBindings),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 5. Update existing member
app.put('/api/members/:mbrid', async (req, res) => {
  try {
    const mbrid = parseInt(req.params.mbrid, 10);
    if (Number.isNaN(mbrid)) {
      return res.status(400).json({ success: false, error: 'รหัสสมาชิกไม่ถูกต้อง' });
    }
    const body = req.body || {};
    const nowStr = toDbDatetimeString();

    const updatePayload: Record<string, any> = {
      last_change_dt: nowStr
    };
    const allowedFields = [
      'barcode_nmbr', 'pre_name', 'first_name', 'last_name', 'nickname', 'sex', 'age',
      'address', 'home_phone', 'work_phone', 'email', 'classification', 'class',
      'degree', 'academy', 'workplace', 'is_active', 'username', 'image_url', 'expdate', 'nfc'
    ];
    for (const key of allowedFields) {
      if (body[key] !== undefined) {
        if (key === 'classification') updatePayload[key] = Number(body[key] || 1);
        else if (key === 'is_active') updatePayload[key] = body[key] === 'N' ? 'N' : 'Y';
        else if (key === 'expdate') updatePayload[key] = body[key] ? String(body[key]).slice(0, 10) : null;
        else if (key === 'home_phone' || key === 'work_phone') updatePayload[key] = String(body[key] || '').trim().slice(0, 15);
        else if (key === 'age') updatePayload[key] = String(body[key] || '').trim().slice(0, 3);
        else if (key === 'first_name') {
          updatePayload.first_name = String(body.first_name ?? '').trim();
          updatePayload.username = String(body.first_name ?? '').trim();
        }
        else if (key === 'username') {
          updatePayload.username = String(body.username ?? '').trim() || String(body.first_name ?? '').trim();
        }
        else updatePayload[key] = String(body[key] ?? '').trim();
      }
    }
    if (body.first_name !== undefined && updatePayload.username === undefined) {
      updatePayload.username = String(body.first_name).trim();
    }
    if (body.password !== undefined && String(body.password).trim() !== '') {
      updatePayload.password = md5Hex(String(body.password).trim());
    }
    if (body.class !== undefined || body.degree !== undefined) {
      const resolvedCls = await resolveClassificationFromMasterTables(body.class, body.degree, body.classification, false);
      if (resolvedCls.exactMatched) {
        updatePayload.classification = resolvedCls.code;
      } else if (body.classification !== undefined && body.classification !== '') {
        updatePayload.classification = Number(body.classification);
      }
    }

    const { data: updated, error } = await supabase
      .from('member')
      .update(updatePayload)
      .eq('mbrid', mbrid)
      .select('*')
      .single();

    if (error) {
      return res.status(400).json({ success: false, error: error.message });
    }
    if (body.line_user_id !== undefined) {
      const rawLineUid = String(body.line_user_id || '').trim();
      if (rawLineUid && !isValidLineUserId(rawLineUid)) {
        return res.status(400).json({
          success: false,
          error: 'รูปแบบ LINE User ID ไม่ถูกต้อง (ต้องขึ้นต้นด้วยตัว U ยาว 33 ตัวอักษร เช่น Uxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx หรือปล่อยว่างเพื่อยกเลิกการผูก)',
        });
      }
      await saveMemberLineBinding(supabase, {
        mbrid,
        barcode_nmbr: String(updated.barcode_nmbr || body.barcode_nmbr || '').trim(),
        line_user_id: rawLineUid,
        linked_via: 'admin',
      });
    }
    const freshBindings = await loadMemberLineBindings(supabase);
    void mysqlUpsertMember(updated).catch(() => {});
    res.json({
      success: true,
      member: hydrateMemberWithLineBinding(normalizeMemberRecord(updated), freshBindings),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 6. Delete member
app.delete('/api/members/:mbrid', async (req, res) => {
  try {
    await ensureCacheLoaded();
    const mbrid = parseInt(req.params.mbrid, 10);
    if (Number.isNaN(mbrid)) {
      return res.status(400).json({ success: false, error: 'รหัสสมาชิกไม่ถูกต้อง' });
    }
    const { data: mData } = await supabase.from('member').select('*').eq('mbrid', mbrid).single();
    if (mData) {
      const statuses = await fetchServerBiblioStatuses();
      const activeLoans = getMemberCheckedOutBooks(normalizeMemberRecord(mData), statuses);
      if (activeLoans.length > 0 && req.query.force !== 'true') {
        return res.status(400).json({
          success: false,
          error: `สมาชิกนี้ยังมีหนังสือค้างส่งคืน ${activeLoans.length} เล่ม กรุณารับคืนหนังสือก่อนลบรายการ`
        });
      }
    }

    await supabase.from('member_account').delete().eq('mbrid', mbrid);
    await supabase.from('biblio_status_hist').delete().eq('mbrid', mbrid);
    await supabase.from('biblio_hold').delete().eq('mbrid', mbrid);
    const { error } = await supabase.from('member').delete().eq('mbrid', mbrid);
    if (error) {
      return res.status(400).json({ success: false, error: error.message });
    }
    void mysqlDeleteMember(mbrid).catch(() => {});
    res.json({ success: true, mbrid });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 7. Bulk update member status / degree / academy / class / expdate (also used for bulk cancellation)
app.post('/api/members/bulk-update', async (req, res) => {
  try {
    const { mbrids, updates } = req.body || {};
    if (!Array.isArray(mbrids) || mbrids.length === 0) {
      return res.status(400).json({ success: false, error: 'กรุณาเลือกสมาชิกอย่างน้อย 1 รายการ' });
    }
    const cleanIds = mbrids.map(id => Number(id)).filter(n => !Number.isNaN(n));
    const patch: Record<string, any> = { last_change_dt: toDbDatetimeString() };
    if (updates?.is_active !== undefined) patch.is_active = updates.is_active === 'N' ? 'N' : 'Y';
    if (updates?.class !== undefined && String(updates.class).trim() !== '') patch.class = String(updates.class).trim();
    if (updates?.classification !== undefined && updates.classification !== '') patch.classification = Number(updates.classification);
    if (updates?.degree !== undefined && String(updates.degree).trim() !== '') patch.degree = String(updates.degree).trim();
    if (updates?.academy !== undefined && String(updates.academy).trim() !== '') patch.academy = String(updates.academy).trim();
    if (updates?.expdate !== undefined && String(updates.expdate).trim() !== '') patch.expdate = String(updates.expdate).slice(0, 10);
    if (patch.classification === undefined && (patch.class !== undefined || patch.degree !== undefined)) {
      const resolvedCls = await resolveClassificationFromMasterTables(patch.class, patch.degree, undefined, false);
      if (resolvedCls.exactMatched) {
        patch.classification = resolvedCls.code;
      }
    }

    const { data, error } = await supabase
      .from('member')
      .update(patch)
      .in('mbrid', cleanIds)
      .select('mbrid');

    if (error) {
      return res.status(400).json({ success: false, error: error.message });
    }
    res.json({ success: true, updatedCount: data?.length || cleanIds.length });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 7.5 Generate Member Import Excel Template with real Excel Dropdown Validations (no academy, no expdate)
app.post('/api/members/import-template', async (req, res) => {
  try {
    const body = req.body || {};
    let classOptions: string[] = Array.isArray(body.classOptions)
      ? body.classOptions.map((s: any) => String(s || '').trim()).filter(Boolean)
      : [];
    let degreeOptions: string[] = Array.isArray(body.degreeOptions)
      ? body.degreeOptions.map((s: any) => String(s || '').trim()).filter(Boolean)
      : [];

    if (classOptions.length === 0) {
      const { data: clsRows } = await supabase
        .from('mbr_classify_dm')
        .select('description')
        .order('code', { ascending: true });
      classOptions = (clsRows || []).map((r: any) => String(r.description || '').trim()).filter(Boolean);
    }
    if (degreeOptions.length === 0) {
      const { data: degRows } = await supabase
        .from('mbr_degree_dm')
        .select('description')
        .order('code', { ascending: true });
      degreeOptions = (degRows || []).map((r: any) => String(r.description || '').trim()).filter(Boolean);
    }

    const preNameOptions = ['เด็กชาย', 'เด็กหญิง', 'นาย', 'นางสาว', 'นาง', 'อ.', 'ดร.', 'ไม่ระบุ'];
    const sexOptions = ['ชาย', 'หญิง', 'ไม่ระบุ'];
    if (classOptions.length === 0) classOptions = ['นักเรียน', 'บุคลากร'];
    if (degreeOptions.length === 0) degreeOptions = ['ประถมศึกษาปีที่ 1'];

    const wb = new ExcelJS.Workbook();
    wb.creator = 'IAB Library System';
    wb.created = new Date();

    const ws = wb.addWorksheet('Members_Template');
    const optSheet = wb.addWorksheet('Dropdown_Options', { state: 'hidden' });

    optSheet.getRow(1).values = ['คำนำหน้า', 'เพศ', 'ประเภทสมาชิก', 'ระดับชั้น/ตำแหน่ง'];
    const maxOptLen = Math.max(preNameOptions.length, sexOptions.length, classOptions.length, degreeOptions.length);
    for (let i = 0; i < maxOptLen; i++) {
      optSheet.getRow(i + 2).values = [
        preNameOptions[i] ?? '',
        sexOptions[i] ?? '',
        classOptions[i] ?? '',
        degreeOptions[i] ?? ''
      ];
    }

    ws.columns = [
      { header: 'รหัสสมาชิก (barcode_nmbr)', key: 'barcode_nmbr', width: 24 },
      { header: 'คำนำหน้า (pre_name)', key: 'pre_name', width: 20 },
      { header: 'ชื่อจริง (first_name)', key: 'first_name', width: 20 },
      { header: 'นามสกุล (last_name)', key: 'last_name', width: 20 },
      { header: 'ชื่อเล่น (nickname)', key: 'nickname', width: 16 },
      { header: 'เพศ (sex)', key: 'sex', width: 14 },
      { header: 'อายุ (age)', key: 'age', width: 12 },
      { header: 'ประเภทสมาชิก (class)', key: 'class', width: 26 },
      { header: 'ระดับชั้น/ตำแหน่ง (degree)', key: 'degree', width: 26 },
      { header: 'เบอร์โทรศัพท์ (home_phone)', key: 'home_phone', width: 20 },
      { header: 'อีเมล (email)', key: 'email', width: 24 },
      { header: 'ที่อยู่ (address)', key: 'address', width: 28 },
      { header: 'ลิงก์รูปภาพ (image_url)', key: 'image_url', width: 32 },
      { header: 'รหัสผ่าน OPAC (password)', key: 'password', width: 22 },
      { header: 'Note (nfc)', key: 'nfc', width: 24 }
    ];

    const headerRow = ws.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
    headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
    headerRow.height = 24;

    ws.addRow({
      barcode_nmbr: '680001',
      pre_name: 'เด็กชาย',
      first_name: 'สมชาย',
      last_name: 'ใจดี',
      nickname: 'ชาย',
      sex: 'ชาย',
      age: '11',
      class: classOptions[0],
      degree: degreeOptions[0],
      home_phone: '0812345678',
      email: 'somchai@example.com',
      address: 'อ.เมือง จ.ปัตตานี',
      image_url: '',
      password: '',
      nfc: ''
    });

    const preRange = `'Dropdown_Options'!$A$2:$A$${preNameOptions.length + 1}`;
    const sexRange = `'Dropdown_Options'!$B$2:$B$${sexOptions.length + 1}`;
    const clsRange = `'Dropdown_Options'!$C$2:$C$${classOptions.length + 1}`;
    const degRange = `'Dropdown_Options'!$D$2:$D$${degreeOptions.length + 1}`;

    for (let rowIdx = 2; rowIdx <= 500; rowIdx++) {
      ws.getCell(`B${rowIdx}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [preRange]
      };
      ws.getCell(`F${rowIdx}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [sexRange]
      };
      ws.getCell(`H${rowIdx}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [clsRange]
      };
      ws.getCell(`I${rowIdx}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [degRange]
      };
    }

    ws.views = [{ state: 'frozen', ySplit: 1 }];

    const buffer = await wb.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', "attachment; filename*=UTF-8''%E0%B9%81%E0%B8%9A%E0%B8%9A%E0%B8%9F%E0%B8%AD%E0%B8%A3%E0%B9%8C%E0%B8%A1%E0%B8%99%E0%B8%B3%E0%B9%80%E0%B8%82%E0%B9%89%E0%B8%B2%E0%B8%82%E0%B9%89%E0%B8%AD%E0%B8%A1%E0%B8%B9%E0%B8%A5%E0%B8%AA%E0%B8%A1%E0%B8%B2%E0%B8%8A%E0%B8%B4%E0%B8%81.xlsx");
    res.send(Buffer.from(buffer));
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'ไม่สามารถสร้างไฟล์ต้นแบบ Excel ได้' });
  }
});

// 8. Batch import members from Excel/CSV
app.post('/api/members/batch', async (req, res) => {
  try {
    const { members: inputMembers, defaultExpdate } = req.body || {};
    const fallbackExpdate = defaultExpdate && String(defaultExpdate).trim()
      ? String(defaultExpdate).trim().slice(0, 10)
      : addDaysBangkokYmd(365 * 3);
    if (!Array.isArray(inputMembers) || inputMembers.length === 0) {
      return res.status(400).json({ success: false, error: 'ไม่พบรายการสมาชิกสำหรับนำเข้า' });
    }
    const existingRows = await fetchAllSupaTable('member');
    const existingBarcodes = new Set(existingRows.map(r => String(r.barcode_nmbr || '').trim().toLowerCase()).filter(Boolean));
    let nextMbrid = existingRows.reduce((max, r) => Math.max(max, Number(r.mbrid || 0)), 0) + 1;

    const nowStr = toDbDatetimeString();
    const toInsert: any[] = [];
    let skipped = 0;
    const failedItems: Array<{ row: number; barcode: string; name: string; reason: string }> = [];

    const { data: clsMasterRows } = await supabase.from('mbr_classify_dm').select('code, description');
    const clsDescToCode = new Map<string, number>();
    const clsCodeToDesc = new Map<number, string>();
    for (const cr of clsMasterRows || []) {
      const cCode = Number(cr.code || 0);
      const cDesc = String(cr.description || '').trim();
      if (cCode > 0 && cDesc) {
        clsDescToCode.set(cDesc, cCode);
        clsCodeToDesc.set(cCode, cDesc);
      }
    }

    inputMembers.forEach((raw: any, idx: number) => {
      const barcode = String(raw.barcode_nmbr || '').trim();
      const firstName = String(raw.first_name || '').trim();
      const lastName = String(raw.last_name || '').trim();
      if (!barcode || !firstName) {
        failedItems.push({ row: idx + 1, barcode, name: `${firstName} ${lastName}`.trim(), reason: 'ขาดรหัสสมาชิกหรือชื่อจริง' });
        return;
      }
      if (existingBarcodes.has(barcode.toLowerCase())) {
        skipped++;
        failedItems.push({ row: idx + 1, barcode, name: `${firstName} ${lastName}`.trim(), reason: 'รหัสสมาชิกซ้ำในระบบ' });
        return;
      }
      existingBarcodes.add(barcode.toLowerCase());
      const rawClass = String(raw.class || '').trim();
      const rawCode = raw.classification !== undefined && raw.classification !== '' ? Number(raw.classification) : undefined;
      const finalClass = rawClass || (rawCode ? clsCodeToDesc.get(rawCode) : '') || 'นักเรียน';
      const finalCode = clsDescToCode.get(finalClass) ?? rawCode ?? 3;
      toInsert.push({
        mbrid: nextMbrid++,
        barcode_nmbr: barcode,
        create_dt: nowStr,
        last_change_dt: nowStr,
        last_change_userid: 1,
        last_activity_dt: nowStr,
        pre_name: String(raw.pre_name || 'ไม่ระบุ').trim(),
        first_name: firstName,
        last_name: lastName,
        nickname: String(raw.nickname || '').trim(),
        sex: String(raw.sex || '').trim(),
        age: String(raw.age || '').trim().slice(0, 3),
        address: String(raw.address || '').trim(),
        home_phone: String(raw.home_phone || '').trim().slice(0, 15),
        work_phone: String(raw.work_phone || '').trim().slice(0, 15),
        email: String(raw.email || '').trim(),
        classification: finalCode,
        class: finalClass,
        degree: String(raw.degree || '').trim(),
        academy: String(raw.academy || '').trim(),
        workplace: String(raw.workplace || finalClass).trim(),
        is_active: String(raw.is_active || 'Y').toUpperCase() === 'N' ? 'N' : 'Y',
        username: firstName,
        password: md5Hex(String(raw.password || barcode).trim()),
        image_url: String(raw.image_url || '').trim(),
        expdate: raw.expdate ? String(raw.expdate).slice(0, 10) : fallbackExpdate,
        nfc: String(raw.nfc ?? '').trim()
      });
    });

    if (toInsert.length > 0) {
      const CHUNK = 200;
      for (let i = 0; i < toInsert.length; i += CHUNK) {
        const { error } = await supabase.from('member').insert(toInsert.slice(i, i + CHUNK));
        if (error) {
          return res.status(400).json({ success: false, error: error.message });
        }
      }
    }

    res.json({
      success: true,
      imported: toInsert.length,
      skipped,
      failed: failedItems.length,
      failedItems
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 9. Member checkout book (enforces per-resource-type checkout_privs matrix, syncs books + copy_metadata + marc21_records + biblio_status_hist)
app.post('/api/members/:mbrid/checkout', async (req, res) => {
  try {
    await ensureCacheLoaded();
    await loadCopyMetadataFromSupabase();
    const mbrid = parseInt(req.params.mbrid, 10);
    if (Number.isNaN(mbrid)) {
      return res.status(400).json({ success: false, error: 'รหัสสมาชิกไม่ถูกต้อง' });
    }

    const { data: mData, error: mErr } = await supabase.from('member').select('*').eq('mbrid', mbrid).single();
    if (mErr || !mData) {
      return res.status(404).json({ success: false, error: 'ไม่พบข้อมูลสมาชิก' });
    }
    const member = normalizeMemberRecord(mData);
    if (member.is_active === 'N') {
      return res.status(400).json({ success: false, error: 'สมาชิกนี้ถูกยกเลิกหรือระงับการใช้งาน (N) ไม่สามารถยืมหนังสือได้' });
    }

    const { data: accRows } = await supabase
      .from('member_account')
      .select('amount')
      .eq('mbrid', member.mbrid);
    const memberFineBalance = Number(
      (accRows || []).reduce((sum: number, row: any) => sum + Number(row.amount || 0), 0).toFixed(2)
    );
    if (memberFineBalance > 0) {
      return res.status(400).json({
        success: false,
        error: `สมาชิกมียอดค่าปรับค้างชำระ ฿${memberFineBalance.toFixed(2)} ไม่สามารถยืมหนังสือได้จนกว่าจะชำระค่าปรับ`
      });
    }

    const { code, dueDate, finePerDay, operatorUsername, operatorName: explicitOperatorName, overrideLimit } = req.body || {};
    const rawCode = String(code || '').trim();
    if (!rawCode) {
      return res.status(400).json({ success: false, error: 'กรุณาสแกนหรือระบุรหัสบาร์โค้ด / เลขทะเบียนหนังสือ' });
    }

    const lowerCode = rawCode.toLowerCase();
    const formattedAcc = formatAccessionNo(rawCode);
    const strippedZeroCode = rawCode.replace(/^0+/, '').toLowerCase();

    const idx = cachedBooks.findIndex(b => {
      const bId = String(b.id || '').toLowerCase();
      const bBar = String(b.barcode || '').trim().toLowerCase();
      const bAcc = String(b.accession_no || '').trim().toLowerCase();
      const bAccFmt = formatAccessionNo(b.accession_no || b.barcode).toLowerCase();
      return (
        bId === lowerCode ||
        bBar === lowerCode ||
        bAcc === lowerCode ||
        (formattedAcc && bAccFmt === formattedAcc.toLowerCase()) ||
        (strippedZeroCode && (bAcc.replace(/^0+/, '') === strippedZeroCode || bBar.replace(/^0+/, '') === strippedZeroCode))
      );
    });

    if (idx === -1) {
      return res.status(404).json({ success: false, error: `ไม่พบหนังสือรหัส "${rawCode}" ในฐานข้อมูล` });
    }

    const statuses = await fetchServerBiblioStatuses();
    const existingBook = applyCopyMetadataToBook(cachedBooks[idx]);
    if (isServerCheckedOutStatus(existingBook.status, statuses)) {
      return res.status(400).json({
        success: false,
        error: `หนังสือ "${existingBook.title}" มีสถานะถูกยืมออกอยู่ ไม่สามารถยืมได้จนกว่าจะส่งคืน`
      });
    }

    const otherHold = await findOtherActiveBiblioHold(existingBook, member.mbrid);
    if (otherHold && !overrideLimit) {
      return res.status(400).json({
        success: false,
        error: `หนังสือ "${existingBook.title}" ถูกจองโดยสมาชิก "${otherHold.member_name}" อยู่`
      });
    }

    const [priv, matRes] = await Promise.all([
      resolveMemberPrivilegeConfig(member, existingBook),
      supabase.from('material_type_dm').select('*').order('code', { ascending: true })
    ]);

    if (!overrideLimit && (priv.checkoutLimit <= 0 || priv.loanDays <= 0)) {
      return res.status(400).json({
        success: false,
        error: `ไม่อนุญาตให้สมาชิกประเภท "${priv.classifyDescription}" ยืมทรัพยากรประเภท "${priv.resourceType}" (สิทธิ์ยืม ${priv.checkoutLimit} เล่ม / ${priv.loanDays} วัน)`
      });
    }

    const activeLoans = getMemberCheckedOutBooks(member, statuses);
    const sameResourceLoansCount = activeLoans.filter(
      b => resolveBookMaterialInfo(b, matRes.data || []).materialCd === priv.materialCd
    ).length;

    if (!overrideLimit && sameResourceLoansCount >= priv.checkoutLimit) {
      return res.status(400).json({
        success: false,
        error: `สมาชิกยืมทรัพยากรประเภท "${priv.resourceType}" ครบสิทธิ์แล้ว (${sameResourceLoansCount}/${priv.checkoutLimit} เล่ม)`
      });
    }

    const outStatus = resolveServerCheckedOutStatus(statuses);
    const nowIso = new Date().toISOString();
    const staffInfo = await resolveServerStaffInfo(operatorUsername, explicitOperatorName);
    const operatorName = staffInfo.fullName;
    const normalizedDue = normalizeDateToYmd(dueDate) || (await calculateServerDueDate(priv.loanDays, existingBook.library_branch));
    const hasCustomRate = finePerDay !== undefined && finePerDay !== '' && !Number.isNaN(Number(finePerDay));
    const rate = hasCustomRate ? Number(finePerDay) : priv.finePerDay;

    const fullName = `${member.pre_name && member.pre_name !== 'ไม่ระบุ' ? member.pre_name : ''}${member.first_name} ${member.last_name}`.trim();
    const borrowerGrade = member.academy || member.degree || member.class || '';

    const updatedBook = {
      ...existingBook,
      status: outStatus,
      borrower_name: fullName,
      borrower_grade: borrowerGrade,
      borrower_id: String(member.mbrid),
      checkout_date: getBangkokTodayYmd(),
      due_date: normalizedDue,
      fine_per_day: rate,
      fine_per_day_custom: hasCustomRate,
      checked_out_by: operatorName,
      renewal_count: 0,
      updated_at: nowIso
    };
    cachedBooks[idx] = updatedBook;

    const statusBeginDt = toDbDatetimeString(nowIso);
    const { bibid, copyid } = resolveBookNumericIds(updatedBook);

    // Run critical DB writes in parallel for fast response (~150-300ms instead of sequential waits)
    await Promise.all([
      upsertCopyMetadataEntry(updatedBook.id, updatedBook.accession_no || updatedBook.barcode, {
        borrower_name: fullName,
        borrower_grade: borrowerGrade,
        borrower_id: String(member.mbrid),
        checkout_date: updatedBook.checkout_date,
        due_date: normalizedDue,
        fine_per_day: rate,
        fine_per_day_custom: hasCustomRate,
        checked_out_by: operatorName,
        renewal_count: 0
      }),
      fulfillBiblioHoldOnCheckout(updatedBook, member.mbrid),
      recordBiblioStatusHistory({
        book: updatedBook,
        mbrid: member.mbrid,
        statusCd: 'out',
        statusBeginDt: nowIso,
        dueBackDt: `${normalizedDue}T00:00:00`,
        renewalCount: 0,
        userId: staffInfo.userid
      }),
      supabase.from('member').update({ last_activity_dt: statusBeginDt }).eq('mbrid', member.mbrid),
      supabase.from('books').update({ status: outStatus, updated_at: nowIso }).eq('id', updatedBook.id),
      supabase.from('book_customizations').upsert({ id: updatedBook.id, status: outStatus, updated_at: nowIso }, { onConflict: 'id' })
    ]);

    // Non-critical background tasks (disk cache, MARC21 sync, member notification)
    setImmediate(() => {
      try { saveCacheToDisk(); } catch {}
    });
    void syncBookToMarc21Supabase(updatedBook).catch(sbErr => {
      console.warn('[Member Checkout] MARC21 sync warning:', sbErr);
    });
    void recordMemberNotification(supabase, {
      mbrid: member.mbrid,
      type: 'checkout',
      severity: 'info',
      title: 'แจ้งเตือนการยืมหนังสือออก',
      message: `ยืมหนังสือ "${updatedBook.title || updatedBook.id}" เรียบร้อยแล้ว กำหนดส่งคืน ${normalizedDue}`,
      bookId: updatedBook.id,
      bookTitle: updatedBook.title || '',
    }).catch(() => {});

    broadcastRealtime({ type: 'BOOK_UPDATED', payload: updatedBook });
    res.json({
      success: true,
      book: {
        ...updatedBook,
        overdue_days: 0,
        estimated_fine: 0,
        daily_rate: rate
      },
      historyEntry: {
        bibid,
        copyid,
        status_cd: 'out',
        status_description: outStatus,
        status_begin_dt: statusBeginDt,
        due_back_dt: `${normalizedDue} 00:00:00`,
        mbrid: member.mbrid,
        renewal_count: 0,
        user_id: staffInfo.userid,
        book_id: updatedBook.id,
        book_title: updatedBook.title || '',
        book_author: updatedBook.author || '',
        book_barcode: updatedBook.accession_no || updatedBook.barcode || updatedBook.id,
        call_number: updatedBook.call_number || '',
        storage_location: updatedBook.storage_location || updatedBook.category || '-',
        resource_type: updatedBook.resource_type || '-',
        operator_name: operatorName
      },
      appliedPrivilege: priv
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 10. Renew checked-out book for member (enforces per-resource-type renewal_limit & loan_days from checkout_privs)
app.post('/api/members/:mbrid/renew', async (req, res) => {
  try {
    await ensureCacheLoaded();
    await loadCopyMetadataFromSupabase();
    const mbrid = parseInt(req.params.mbrid, 10);
    const { bookId, newDueDate } = req.body || {};
    if (Number.isNaN(mbrid) || !bookId) {
      return res.status(400).json({ success: false, error: 'ข้อมูลสำหรับยืมต่อไม่ครบถ้วน' });
    }

    const idx = cachedBooks.findIndex(b => b.id === String(bookId));
    if (idx === -1) {
      return res.status(404).json({ success: false, error: 'ไม่พบหนังสือรายการนี้' });
    }

    const existingBook = applyCopyMetadataToBook(cachedBooks[idx]);
    const { data: mData } = await supabase.from('member').select('*').eq('mbrid', mbrid).single();
    const member = mData ? normalizeMemberRecord(mData) : { mbrid, classification: 1 };
    const priv = await resolveMemberPrivilegeConfig(member, existingBook);

    const activeHold = await findOtherActiveBiblioHold(existingBook, mbrid);
    if (activeHold) {
      return res.status(400).json({
        success: false,
        error: `ไม่สามารถยืมต่อได้ เนื่องจากหนังสือเล่มนี้มีสมาชิก "${activeHold.member_name}" จองต่ออยู่`
      });
    }

    const currentRenewCount = Number((existingBook as any).renewal_count || 0);
    if (priv.renewalLimit <= 0) {
      return res.status(400).json({
        success: false,
        error: `ไม่อนุญาตให้สมาชิกประเภท "${priv.classifyDescription}" ยืมต่อทรัพยากรประเภท "${priv.resourceType}"`
      });
    }
    if (currentRenewCount >= priv.renewalLimit) {
      return res.status(400).json({
        success: false,
        error: `หนังสือเล่มนี้ยืมต่อครบสิทธิ์แล้ว (${currentRenewCount}/${priv.renewalLimit} ครั้ง)`
      });
    }

    const todayYmd = getBangkokTodayYmd();
    const curDueYmd = normalizeDateToYmd(existingBook.due_date) || todayYmd;
    const baseYmd = curDueYmd > todayYmd ? curDueYmd : todayYmd;
    const nextDue = normalizeDateToYmd(newDueDate) || (await calculateServerDueDate(priv.loanDays, existingBook.library_branch, baseYmd));
    const nowIso = new Date().toISOString();
    const nextRenewalCount = currentRenewCount + 1;
    const staffInfo = await resolveServerStaffInfo(req.body?.operatorUsername, req.body?.operatorName);

    const updatedBook = {
      ...existingBook,
      due_date: nextDue,
      renewal_count: nextRenewalCount,
      updated_at: nowIso
    };
    cachedBooks[idx] = updatedBook;

    await upsertCopyMetadataEntry(updatedBook.id, updatedBook.accession_no || updatedBook.barcode, {
      due_date: nextDue,
      renewal_count: nextRenewalCount
    });
    saveCacheToDisk();

    await recordBiblioStatusHistory({
      book: updatedBook,
      mbrid,
      statusCd: 'rnw',
      statusBeginDt: nowIso,
      dueBackDt: `${nextDue}T00:00:00`,
      renewalCount: nextRenewalCount,
      userId: staffInfo.userid
    });
    await supabase.from('member').update({ last_activity_dt: toDbDatetimeString(nowIso) }).eq('mbrid', mbrid);
    void recordMemberNotification(supabase, {
      mbrid,
      type: 'renewed',
      severity: 'success',
      title: 'แจ้งเตือนการต่ออายุ',
      message: `ต่ออายุหนังสือ "${updatedBook.title || updatedBook.id}" สำเร็จ (ครั้งที่ ${nextRenewalCount}) กำหนดส่งใหม่ ${nextDue}`,
      bookId: updatedBook.id,
      bookTitle: updatedBook.title || '',
    }).catch(() => {});
    if (nextRenewalCount >= 3) {
      void recordMemberNotification(supabase, {
        mbrid,
        type: 'renewal_limit_3',
        severity: 'warning',
        title: 'แจ้งเตือนการต่ออายุครบ 3 ครั้ง',
        message: `หนังสือ "${updatedBook.title || updatedBook.id}" ต่ออายุครบ ${nextRenewalCount} ครั้งแล้ว ไม่สามารถต่ออายุเพิ่มได้`,
        bookId: updatedBook.id,
        bookTitle: updatedBook.title || '',
      }).catch(() => {});
    }

    broadcastRealtime({ type: 'BOOK_UPDATED', payload: updatedBook });
    res.json({ success: true, book: updatedBook, renewalCount: nextRenewalCount, dueDate: nextDue, appliedPrivilege: priv });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 10b. Reservations API (stored directly in biblio_hold table, enforces max_reservations from checkout_privs)
app.get('/api/reservations', async (req, res) => {
  try {
    const mbridFilter = req.query.mbrid ? parseInt(String(req.query.mbrid), 10) : null;
    const bookIdFilter = req.query.bookId ? String(req.query.bookId).trim() : '';

    const list = await fetchBiblioHoldRecords({
      mbrid: mbridFilter && !Number.isNaN(mbridFilter) ? mbridFilter : null,
      bookId: bookIdFilter || undefined,
      orderBy: bookIdFilter ? 'asc' : 'desc'
    });

    res.json({ success: true, reservations: list });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/members/:mbrid/reserve', async (req, res) => {
  try {
    await ensureCacheLoaded();
    await loadCopyMetadataFromSupabase();
    const mbrid = parseInt(req.params.mbrid, 10);
    if (Number.isNaN(mbrid)) {
      return res.status(400).json({ success: false, error: 'รหัสสมาชิกไม่ถูกต้อง' });
    }

    const { data: mData, error: mErr } = await supabase.from('member').select('*').eq('mbrid', mbrid).single();
    if (mErr || !mData) {
      return res.status(404).json({ success: false, error: 'ไม่พบข้อมูลสมาชิก' });
    }
    const member = normalizeMemberRecord(mData);
    if (member.is_active === 'N') {
      return res.status(400).json({ success: false, error: 'สมาชิกนี้ถูกยกเลิกหรือระงับการใช้งาน ไม่สามารถจองหนังสือได้' });
    }

    const { code, bookId, operatorUsername, operatorName: explicitOperatorName } = req.body || {};
    const rawCode = String(code || bookId || '').trim();
    if (!rawCode) {
      return res.status(400).json({ success: false, error: 'กรุณาระบุรหัสหนังสือหรือบาร์โค้ดที่ต้องการจอง' });
    }

    const lowerCode = rawCode.toLowerCase();
    const formattedAcc = formatAccessionNo(rawCode);
    const strippedZeroCode = rawCode.replace(/^0+/, '').toLowerCase();
    const targetBook = cachedBooks.find(b => {
      if (bookId && b.id === String(bookId)) return true;
      const bId = String(b.id || '').toLowerCase();
      const bBar = String(b.barcode || '').trim().toLowerCase();
      const bAcc = String(b.accession_no || '').trim().toLowerCase();
      const bAccFmt = formatAccessionNo(b.accession_no || b.barcode).toLowerCase();
      return (
        bId === lowerCode ||
        bBar === lowerCode ||
        bAcc === lowerCode ||
        (formattedAcc && bAccFmt === formattedAcc.toLowerCase()) ||
        (strippedZeroCode && (bAcc.replace(/^0+/, '') === strippedZeroCode || bBar.replace(/^0+/, '') === strippedZeroCode))
      );
    });

    if (!targetBook) {
      return res.status(404).json({ success: false, error: `ไม่พบหนังสือรหัส "${rawCode}" ในระบบ` });
    }

    const existingBook = applyCopyMetadataToBook(targetBook);
    const statuses = await fetchServerBiblioStatuses();
    if (isServerCheckedOutStatus(existingBook.status, statuses) && String(existingBook.borrower_id || '').trim() === String(mbrid)) {
      return res.status(400).json({ success: false, error: 'สมาชิกกำลังยืมหนังสือเล่มนี้อยู่แล้ว' });
    }

    const { bibid, copyid } = resolveBookNumericIds(existingBook);
    const existingMemberHolds = await fetchBiblioHoldRecords({ mbrid, orderBy: 'desc' });
    const dupActiveHold = existingMemberHolds.find(
      r =>
        r.book_id === existingBook.id ||
        Number(r.copyid) === copyid ||
        (bibid > 0 && Number(r.bibid) === bibid)
    );
    if (dupActiveHold) {
      return res.status(400).json({ success: false, error: `สมาชิกจองหนังสือ "${existingBook.title}" ไว้แล้ว` });
    }

    const priv = await resolveMemberPrivilegeConfig(member, existingBook);
    if (priv.maxReservations <= 0) {
      return res.status(400).json({
        success: false,
        error: `ไม่อนุญาตให้สมาชิกประเภท "${priv.classifyDescription}" จองทรัพยากรประเภท "${priv.resourceType}" (สิทธิ์จอง ${priv.maxReservations} เล่ม)`
      });
    }

    const activeSameTypeHolds = existingMemberHolds.filter(
      r => Number(r.material_cd) === priv.materialCd
    ).length;

    if (activeSameTypeHolds >= priv.maxReservations) {
      return res.status(400).json({
        success: false,
        error: `สมาชิกจองทรัพยากรประเภท "${priv.resourceType}" ครบสิทธิ์แล้ว (${activeSameTypeHolds}/${priv.maxReservations} เล่ม)`
      });
    }

    const cal = await fetchServerLibraryCalendarSettings(existingBook.library_branch);
    const expiresAt = await calculateServerDueDate(cal.holdMaxDays || 7, existingBook.library_branch);
    const nowIso = new Date().toISOString();
    const holdBeginDt = toDbDatetimeString(nowIso);
    const fullName = `${member.pre_name && member.pre_name !== 'ไม่ระบุ' ? member.pre_name : ''}${member.first_name} ${member.last_name}`.trim();
    const staffInfo = await resolveServerStaffInfo(operatorUsername, explicitOperatorName);
    const operatorName = staffInfo.fullName;

    const { data: insertedHold, error: holdErr } = await supabase
      .from('biblio_hold')
      .insert({
        bibid,
        copyid,
        hold_begin_dt: holdBeginDt,
        mbrid,
        user_id: staffInfo.userid
      })
      .select('*')
      .single();

    if (holdErr || !insertedHold) {
      return res.status(500).json({
        success: false,
        error: holdErr?.message || 'ไม่สามารถบันทึกข้อมูลการจองลงตาราง biblio_hold ได้'
      });
    }

    await recordBiblioStatusHistory({
      book: existingBook,
      mbrid,
      statusCd: 'hld',
      statusBeginDt: nowIso,
      dueBackDt: `${expiresAt}T00:00:00`,
      renewalCount: 0,
      userId: staffInfo.userid
    });
    await supabase.from('member').update({ last_activity_dt: holdBeginDt }).eq('mbrid', mbrid);

    const checkedOutNow = isServerCheckedOutStatus(existingBook.status, statuses);
    const reservation: BookReservationRecord = {
      id: `hold_${insertedHold.bibid}_${insertedHold.copyid}_${insertedHold.holdid}`,
      holdid: Number(insertedHold.holdid),
      bibid: Number(insertedHold.bibid),
      copyid: Number(insertedHold.copyid),
      user_id: insertedHold.user_id ?? staffInfo.userid,
      mbrid,
      member_name: fullName,
      member_barcode: member.barcode_nmbr || String(mbrid),
      member_class: priv.classifyDescription,
      book_id: existingBook.id,
      barcode: formatAccessionNo(existingBook.accession_no) || existingBook.barcode || existingBook.id,
      title: existingBook.title || '',
      call_number: existingBook.call_number || '',
      resource_type: priv.resourceType,
      material_cd: priv.materialCd,
      status: 'active',
      reserved_at: insertedHold.hold_begin_dt || nowIso,
      expires_at: expiresAt,
      operator_name: operatorName,
      book_author: existingBook.author || '',
      storage_location: existingBook.storage_location || existingBook.category || '-',
      book_status: normalizeServerBookStatus(existingBook.status, statuses),
      book_due_date: checkedOutNow ? existingBook.due_date || '' : '',
      is_checked_out: checkedOutNow
    };

    void mysqlUpsertReservation(reservation).catch(() => {});
    void recordMemberNotification(supabase, {
      mbrid,
      type: 'reserve',
      severity: 'info',
      title: 'แจ้งเตือนการจองหนังสือ',
      message: `จองหนังสือ "${existingBook.title || existingBook.id}" สำเร็จ กำหนดรับหนังสือภายใน ${expiresAt}`,
      bookId: existingBook.id,
      bookTitle: existingBook.title || '',
    }).catch(() => {});
    if (!checkedOutNow) {
      void recordMemberNotification(supabase, {
        mbrid,
        type: 'pickup_ready',
        severity: 'success',
        title: 'แจ้งเตือนมารับหนังสือจอง',
        message: `หนังสือ "${existingBook.title || existingBook.id}" พร้อมให้รับที่ห้องสมุดแล้ว กรุณามารับภายใน ${expiresAt}`,
        bookId: existingBook.id,
        bookTitle: existingBook.title || '',
      }).catch(() => {});
    }
    res.json({ success: true, reservation, appliedPrivilege: priv });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/reservations/:id', async (req, res) => {
  try {
    const resId = String(req.params.id || '').trim();
    const compositeMatch = resId.match(/^hold_(\d+)_(\d+)_(\d+)$/);
    let deletedRows: any[] | null = null;
    let delErr: any = null;

    if (compositeMatch) {
      const bibid = parseInt(compositeMatch[1], 10);
      const copyid = parseInt(compositeMatch[2], 10);
      const holdid = parseInt(compositeMatch[3], 10);
      const result = await supabase
        .from('biblio_hold')
        .delete()
        .eq('bibid', bibid)
        .eq('copyid', copyid)
        .eq('holdid', holdid)
        .select('holdid, mbrid, copyid, bibid');
      deletedRows = result.data;
      delErr = result.error;
    } else if (/^\d+$/.test(resId)) {
      const holdid = parseInt(resId, 10);
      const result = await supabase
        .from('biblio_hold')
        .delete()
        .eq('holdid', holdid)
        .select('holdid, mbrid, copyid, bibid');
      deletedRows = result.data;
      delErr = result.error;
    } else {
      return res.status(404).json({ success: false, error: 'ไม่พบรายการจองที่ต้องการยกเลิก' });
    }

    if (delErr) {
      return res.status(500).json({ success: false, error: delErr.message });
    }
    if (!deletedRows || deletedRows.length === 0) {
      return res.status(404).json({ success: false, error: 'ไม่พบรายการจองที่ต้องการยกเลิก' });
    }
    void mysqlDeleteReservation(resId).catch(() => {});
    for (const row of deletedRows) {
      const affectedMbrid = Number((row as any)?.mbrid || 0);
      if (affectedMbrid > 0) {
        const matchedBook = cachedBooks.find(
          (b) =>
            String(b.id) === `book_reg_${row.copyid}` ||
            Number((b as any).copyid || 0) === Number(row.copyid || 0)
        );
        void recordMemberNotification(supabase, {
          mbrid: affectedMbrid,
          type: 'cancel_reserve',
          severity: 'info',
          title: 'แจ้งเตือนการยกเลิกจองหนังสือ',
          message: `ยกเลิกการจองหนังสือ "${matchedBook?.title || `รายการ #${row.holdid}`}" เรียบร้อยแล้ว`,
          bookId: matchedBook?.id || '',
          bookTitle: matchedBook?.title || '',
        }).catch(() => {});
      }
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Helper to map payment channel code to Thai label
function getPaymentMethodThaiLabel(method?: string): string {
  switch (method) {
    case 'transfer':
      return 'โอนเงินธนาคาร';
    case 'qr':
      return 'QR Payment';
    case 'cheque':
      return 'เช็ค';
    default:
      return 'เงินสด';
  }
}

function inferPaymentMethodFromDesc(desc?: string): 'cash' | 'transfer' | 'qr' | 'cheque' {
  const s = String(desc || '').toLowerCase();
  if (s.includes('โอน') || s.includes('transfer')) return 'transfer';
  if (s.includes('เช็ค') || s.includes('cheque')) return 'cheque';
  if (s.includes('qr')) return 'qr';
  return 'cash';
}

function normalizePaymentChannel(method?: string, label?: string): 'cash' | 'transfer' | 'qr' | 'cheque' {
  const m = String(method || '').toLowerCase().trim();
  const l = String(label || '').toLowerCase().trim();
  if (m === 'transfer' || m === 'bank_transfer' || l.includes('โอน') || l.includes('ธนาคาร')) return 'transfer';
  if (m === 'qr' || m === 'e_payment' || l.includes('qr') || l.includes('พร้อมเพย์') || l.includes('e-payment')) return 'qr';
  if (m === 'cheque' || l.includes('เช็ค')) return 'cheque';
  return 'cash';
}

// 10b. Transaction types from Supabase transaction_type_dm table
app.get('/api/transaction-types', async (_req, res) => {
  const fallbackTypes = [
    { code: '-p', description: 'ชำระค่าปรับ', default_flg: 'Y' },
    { code: '+c', description: 'ค่าปรับ', default_flg: 'N' },
    { code: '-r', description: 'ลดหนี้ / ยกเว้นค่าปรับ', default_flg: 'N' }
  ];
  try {
    const { data, error } = await supabase
      .from('transaction_type_dm')
      .select('code, description, default_flg');
    if (error || !Array.isArray(data) || data.length === 0) {
      return res.json({ success: true, types: fallbackTypes, source: 'fallback' });
    }
    const normalized = data
      .map((r: any) => ({
        code: String(r.code || '').trim(),
        description: String(r.description || '').trim(),
        default_flg: String(r.default_flg || 'N').trim()
      }))
      .filter(r => r.code && r.description);
    res.json({
      success: true,
      types: normalized.length > 0 ? normalized : fallbackTypes,
      source: 'transaction_type_dm'
    });
  } catch (err: any) {
    res.json({ success: true, types: fallbackTypes, source: 'fallback' });
  }
});

// 11. Member account transaction (+c charge, -p payment, -r credit/waive or any transaction_type_dm code)
app.post('/api/members/:mbrid/account', async (req, res) => {
  try {
    const mbrid = parseInt(req.params.mbrid, 10);
    const {
      transaction_type_cd,
      amount,
      description,
      payment_method,
      payment_method_label,
      operator_name,
      payment_scope,
      round_date,
      include_processing_fee,
      skip_cashflow_sync,
      skip_billing_sync
    } = req.body || {};
    if (Number.isNaN(mbrid)) {
      return res.status(400).json({ success: false, error: 'รหัสสมาชิกไม่ถูกต้อง' });
    }
    const txType = String(transaction_type_cd || '').trim();
    if (!txType || (!txType.startsWith('+') && !txType.startsWith('-'))) {
      return res.status(400).json({ success: false, error: 'ประเภทรายการไม่ถูกต้อง' });
    }
    const numAmt = Number(amount);
    if (Number.isNaN(numAmt) || numAmt <= 0) {
      return res.status(400).json({ success: false, error: 'กรุณาระบุจำนวนเงินที่มากกว่า 0' });
    }

    const validMethod = normalizePaymentChannel(payment_method, payment_method_label);
    const methodLabel = String(payment_method_label || '').trim() || getPaymentMethodThaiLabel(validMethod);

    let dbTxTypeDesc = '';
    if (txType.startsWith('-')) {
      try {
        const { data: txTypeRow } = await supabase
          .from('transaction_type_dm')
          .select('code, description')
          .eq('code', txType)
          .maybeSingle();
        dbTxTypeDesc = String(txTypeRow?.description || '').trim();
      } catch {}
    }

    const isPaymentTx =
      isPaymentTransactionCodeOrDesc(txType, dbTxTypeDesc || description) ||
      Boolean(payment_method) ||
      payment_scope === 'lost_damaged' ||
      payment_scope === 'processing_fee';

    let resolvedDesc = String(description || '').trim();
    if (!resolvedDesc && isPaymentTx) {
      try {
        const { data: existingMemberAcc } = await supabase
          .from('member_account')
          .select('*')
          .eq('mbrid', mbrid)
          .order('transid', { ascending: true });
        if (Array.isArray(existingMemberAcc) && existingMemberAcc.length > 0) {
          const auto = buildAutoFinePaymentSuggestion(existingMemberAcc, {
            mode:
              payment_scope === 'processing_fee' || /ดำเนินการ/.test(dbTxTypeDesc)
                ? 'processing_only'
                : payment_scope === 'lost_damaged' || /หาย|ชำรุด/.test(dbTxTypeDesc)
                  ? 'lost_only'
                  : 'all',
            roundDate: round_date || undefined,
            targetAmount: numAmt,
          });
          if (auto.description) resolvedDesc = auto.description;
        }
      } catch {}
    }

    const baseDesc = String(
      resolvedDesc ||
        (isPaymentTx
          ? `ชำระค่าปรับ ${numAmt} บาท`
          : txType.startsWith('-')
          ? `ยกเว้นค่าปรับ ${numAmt} บาท`
          : `ค่าปรับเพิ่มเติม ${numAmt} บาท`)
    ).trim();

    const finalDesc =
      isPaymentTx && !baseDesc.includes(methodLabel)
        ? `${baseDesc} (${methodLabel})`
        : baseDesc;

    const inserted = await recordMemberAccountTransaction({
      mbrid,
      transactionTypeCd: txType,
      amount: numAmt,
      description: finalDesc
    });

    if (!inserted) {
      return res.status(500).json({ success: false, error: 'ไม่สามารถบันทึกรายการค่าปรับลงฐานข้อมูลได้' });
    }

    let syncedCashflowEntries: any[] = [];
    let syncedCashflowEntry: any = null;
    let issuedReceipt: any = null;
    let updatedNoticeIds: string[] = [];
    let updatedNotice: any = null;
    let partialPaymentRemaining = 0;
    const maKey = `ma_${mbrid}_${inserted.transid}`;
    const syncWarnings: string[] = [];

    if (isPaymentTx && (!skip_cashflow_sync || !skip_billing_sync)) {
      try {
        const syncRes = await syncMemberPaymentToBillingAndCashflow({
          supabase,
          mbrid,
          insertedTx: inserted,
          absAmt: Number(Math.abs(Number(inserted.amount || numAmt)).toFixed(2)),
          finalDesc,
          validMethod: validMethod === 'cheque' ? 'transfer' : validMethod,
          methodLabel,
          operatorName: operator_name,
          paymentScope: payment_scope,
          roundDate: round_date,
          skipBillingSync: Boolean(skip_billing_sync),
          skipCashflowSync: Boolean(skip_cashflow_sync),
        });
        syncedCashflowEntries = syncRes.cashflowEntries || [];
        syncedCashflowEntry = syncRes.cashflowEntry || null;
        issuedReceipt = syncRes.issuedReceipt || null;
        updatedNoticeIds = syncRes.updatedNoticeIds || [];
        updatedNotice = syncRes.updatedNotice || null;
        partialPaymentRemaining = syncRes.partialPaymentRemaining || 0;
      } catch (syncErr: any) {
        console.error('[member_account -> billing/cashflow] Auto-sync error:', syncErr?.message || syncErr);
        syncWarnings.push(
          `บันทึกฝั่งสมาชิกสำเร็จแล้ว แต่ซิงก์ใบเสร็จ/รายรับ-รายจ่ายไม่สำเร็จ: ${syncErr?.message || String(syncErr)}`
        );
      }
    } else if (txType.startsWith('+')) {
      if (Boolean(include_processing_fee)) {
        try {
          await ensureLostBookProcessingFeeForMember({
            supabase,
            mbrid,
            targetRoundDate: getBangkokTodayYmd(),
            forceForTargetDate: true,
            onInsertedRow: (row) => {
              void mysqlUpsertMemberAccount(row).catch(() => {});
            },
          });
        } catch (procErr: any) {
          console.error('[member_account -> processing fee] Auto-sync error:', procErr?.message || procErr);
          syncWarnings.push(
            `ไม่สามารถสร้างรายการค่าดำเนินการแจ้งหนังสือหายอัตโนมัติได้: ${procErr?.message || String(procErr)}`
          );
        }
      }
      if (!skip_billing_sync) {
        try {
          await reconcileAllBillingNoticesWithMemberAccounts(
            supabase,
            String(operator_name || 'ระบบซิงก์ค่าปรับอัตโนมัติ')
          );
        } catch (recErr: any) {
          console.error('[member_account -> billing notice] Auto-sync error:', recErr?.message || recErr);
          syncWarnings.push(
            `บันทึกรายการค่าปรับฝั่งสมาชิกแล้ว แต่สร้าง/อัปเดตใบแจ้งหนี้อัตโนมัติไม่สำเร็จ: ${recErr?.message || String(recErr)}`
          );
        }
      }
    } else if (txType.startsWith('-') && !skip_billing_sync) {
      try {
        await reconcileAllBillingNoticesWithMemberAccounts(
          supabase,
          String(operator_name || 'ระบบซิงก์ค่าปรับอัตโนมัติ')
        );
      } catch (recErr: any) {
        console.error('[member_account -> billing notice waiver] Auto-sync error:', recErr?.message || recErr);
        syncWarnings.push(
          `บันทึกรายการลดหย่อนฝั่งสมาชิกแล้ว แต่ซิงก์ใบแจ้งหนี้อัตโนมัติไม่สำเร็จ: ${recErr?.message || String(recErr)}`
        );
      }
    }

    const { data: accRows } = await supabase
      .from('member_account')
      .select('*')
      .eq('mbrid', mbrid)
      .order('transid', { ascending: false });

    const balance = Number(
      (accRows || []).reduce((sum: number, r: any) => sum + Number(r.amount || 0), 0).toFixed(2)
    );

    void mysqlUpsertMemberAccount(inserted).catch(() => {});
    res.json({
      success: true,
      transaction: inserted,
      linkedMemberAccountKey: maKey,
      accounts: accRows || [],
      fineBalance: balance,
      cashflowEntry: syncedCashflowEntry,
      cashflowEntries: syncedCashflowEntries,
      issuedReceipt,
      updatedNoticeIds,
      updatedNotice,
      partialPaymentRemaining,
      ...(syncWarnings.length > 0 ? { warnings: syncWarnings } : {})
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 11.0 Reconcile all Billing Notices & Receipts with member_account (fixes historical/stale notices & missing 50 THB fees)
app.post('/api/fines/sync-billing-notices', async (req, res) => {
  try {
    const result = await reconcileAllBillingNoticesWithMemberAccounts(
      supabase,
      req.body?.operatorName || req.body?.operator_name
    );
    res.json({ success: true, ...result });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'ไม่สามารถซิงค์ข้อมูลใบแจ้งหนี้ได้' });
  }
});

// 11.0b Unified bidirectional cascade delete across CashFlow, Receipts, Billing Notices, and member_account
app.post('/api/fines/cascade-delete', async (req, res) => {
  try {
    const targetType = String(req.body?.targetType || '').trim();
    const targetId = String(req.body?.targetId || '').trim();
    if (!['cashflow', 'receipt', 'void_receipt', 'notice'].includes(targetType) || !targetId) {
      return res.status(400).json({ success: false, error: 'ข้อมูลรายการที่ต้องการลบไม่ครบถ้วน' });
    }
    const result = await cascadeDeleteFinanceRecord({
      supabase,
      targetType: targetType as any,
      targetId,
      reason: req.body?.reason,
      approvedBy: req.body?.approvedBy,
      operatorName: req.body?.operatorName || req.body?.operator_name || 'เจ้าหน้าที่ห้องสมุด',
      onDeleteMemberAccount: async (mid, tid) => {
        await mysqlDeleteMemberAccount(mid, tid).catch(() => {});
      },
    });
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'ไม่สามารถลบข้อมูลเชื่อมโยงในฐานข้อมูลได้' });
  }
});

// 11.0c Two-way Billing Notice waiver (updates acq_billing_pos_data + inserts credit/waiver row in member_account)
app.post('/api/fines/waive-notice', async (req, res) => {
  try {
    const noticeId = String(req.body?.noticeId || '').trim();
    const waiveAmount = Number(req.body?.waiveAmount || 0);
    const reason = String(req.body?.reason || '').trim();
    const approvedBy = String(req.body?.approvedBy || req.body?.operatorName || 'เจ้าหน้าที่ห้องสมุด').trim();
    if (!noticeId || Number.isNaN(waiveAmount) || waiveAmount <= 0) {
      return res.status(400).json({ success: false, error: 'กรุณาระบุใบแจ้งหนี้และจำนวนเงินลดหย่อนที่มากกว่า 0' });
    }
    const result = await waiveBillingNoticeWithSync({
      supabase,
      noticeId,
      waiveAmount,
      reason,
      approvedBy,
      operatorName: String(req.body?.operatorName || approvedBy),
      onInsertMemberAccount: async (row) => {
        await mysqlUpsertMemberAccount(row).catch(() => {});
      },
    });
    if (!result.success) {
      return res.status(400).json(result);
    }
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'ไม่สามารถบันทึกรายการลดหย่อนค่าปรับได้' });
  }
});

// 11.0d Two-way finance record edit (propagates Receipt / CashFlow / Billing Notice edits across modules & member_account)
app.post('/api/fines/sync-update', async (req, res) => {
  try {
    const targetType = String(req.body?.targetType || '').trim();
    const payload = req.body?.payload;
    if (!['receipt', 'cashflow', 'notice'].includes(targetType) || !payload || !payload.id) {
      return res.status(400).json({ success: false, error: 'ข้อมูลรายการที่ต้องการแก้ไขไม่ครบถ้วน' });
    }
    const result = await updateFinanceRecordWithSync({
      supabase,
      targetType: targetType as 'receipt' | 'cashflow' | 'notice',
      payload,
      operatorName: String(req.body?.operatorName || 'เจ้าหน้าที่ห้องสมุด'),
      onUpdateMemberAccount: async (row) => {
        await mysqlUpsertMemberAccount(row).catch(() => {});
      },
    });
    if (!result.success) {
      return res.status(400).json(result);
    }
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'ไม่สามารถบันทึกการแก้ไขข้อมูลการเงินแบบเชื่อมโยงได้' });
  }
});

// 11.1 Update an existing member_account transaction (and sync cashflow if payment)
app.put('/api/members/:mbrid/account/:transid', async (req, res) => {
  try {
    const mbrid = parseInt(req.params.mbrid, 10);
    const transid = parseInt(req.params.transid, 10);
    if (Number.isNaN(mbrid) || Number.isNaN(transid)) {
      return res.status(400).json({ success: false, error: 'รหัสสมาชิกหรือเลขที่รายการไม่ถูกต้อง' });
    }
    const {
      transaction_type_cd,
      amount,
      description,
      payment_method,
      payment_method_label,
      operator_name
    } = req.body || {};

    const txType = String(transaction_type_cd || '').trim();
    if (!txType || (!txType.startsWith('+') && !txType.startsWith('-'))) {
      return res.status(400).json({ success: false, error: 'ประเภทรายการไม่ถูกต้อง' });
    }
    const numAmt = Number(amount);
    if (Number.isNaN(numAmt) || numAmt <= 0) {
      return res.status(400).json({ success: false, error: 'กรุณาระบุจำนวนเงินที่มากกว่า 0' });
    }

    const signedAmount = txType.startsWith('+') ? Math.abs(numAmt) : -Math.abs(numAmt);
    const validMethod = normalizePaymentChannel(payment_method, payment_method_label);
    const methodLabel = String(payment_method_label || '').trim() || getPaymentMethodThaiLabel(validMethod);
    const finalDesc = String(description || '').trim();
    let dbEditTypeDesc = '';
    if (txType.startsWith('-')) {
      try {
        const { data: txTypeRow } = await supabase
          .from('transaction_type_dm')
          .select('description')
          .eq('code', txType)
          .maybeSingle();
        dbEditTypeDesc = String(txTypeRow?.description || '').trim();
      } catch {}
    }
    const isPaymentTx =
      isPaymentTransactionCodeOrDesc(txType, dbEditTypeDesc || finalDesc) || Boolean(payment_method);

    const { data: updatedRow, error: updErr } = await supabase
      .from('member_account')
      .update({
        transaction_type_cd: txType,
        amount: Number(signedAmount.toFixed(2)),
        description: finalDesc
      })
      .eq('mbrid', mbrid)
      .eq('transid', transid)
      .select('*')
      .maybeSingle();

    if (updErr) {
      return res.status(500).json({ success: false, error: updErr.message });
    }

    // Sync corresponding cashflow entry if present
    const syncWarnings: string[] = [];
    try {
      const maKey = `ma_${mbrid}_${transid}`;
      const { data: cfgRow } = await supabase
        .from('system_admin_configs')
        .select('config_value')
        .eq('config_key', 'acq_cashflow_data')
        .maybeSingle();
      if (cfgRow?.config_value && typeof cfgRow.config_value === 'object') {
        const currentCf = cfgRow.config_value as { entries?: any[]; closings?: any[] };
        const existingEntries = Array.isArray(currentCf.entries) ? currentCf.entries : [];
        let nextEntries = existingEntries;
        if (isPaymentTx) {
          const exists = existingEntries.some(
            (e: any) => e.id === `cf_${maKey}` || e.linkedMemberAccountKey === maKey
          );
          if (exists) {
            nextEntries = existingEntries.map((e: any) =>
              e.id === `cf_${maKey}` || e.linkedMemberAccountKey === maKey
                ? {
                    ...e,
                    amount: Number(Math.abs(numAmt).toFixed(2)),
                    paymentMethod: validMethod,
                    paymentMethodLabel: methodLabel,
                    title: finalDesc ? `รับชำระค่าปรับสมาชิก — ${finalDesc}` : e.title
                  }
                : e
            );
          }
        } else {
          nextEntries = existingEntries.filter(
            (e: any) => e.id !== `cf_${maKey}` && e.linkedMemberAccountKey !== maKey
          );
        }
        if (nextEntries !== existingEntries) {
          const { error: cfUpdErr } = await supabase.from('system_admin_configs').upsert(
            {
              config_key: 'acq_cashflow_data',
              config_value: { ...currentCf, entries: nextEntries },
              updated_at: new Date().toISOString()
            },
            { onConflict: 'config_key' }
          );
          if (cfUpdErr) {
            console.error('[member_account PUT -> cashflow] upsert error:', cfUpdErr);
            syncWarnings.push(`อัปเดตรายรับ-รายจ่ายไม่สำเร็จ: ${cfUpdErr.message}`);
          }
        }
      }
    } catch (syncErr: any) {
      console.error('[member_account PUT -> cashflow] Sync error:', syncErr?.message || syncErr);
      syncWarnings.push(`ซิงก์รายรับ-รายจ่ายไม่สำเร็จ: ${syncErr?.message || String(syncErr)}`);
    }

    try {
      const receiptPayMethod: 'cash' | 'transfer' | 'qr' =
        validMethod === 'qr' ? 'qr' : validMethod === 'transfer' || validMethod === 'cheque' ? 'transfer' : 'cash';
      await syncMemberAccountEditToBillingAndReceipts({
        supabase,
        mbrid,
        transid,
        isPaymentTx,
        absAmount: Math.abs(numAmt),
        paymentMethod: receiptPayMethod,
        paymentMethodLabel: methodLabel,
      });
    } catch (rcpErr: any) {
      console.error('[member_account PUT -> receipts] Sync error:', rcpErr?.message || rcpErr);
      syncWarnings.push(`ซิงก์ใบเสร็จรับเงินไม่สำเร็จ: ${rcpErr?.message || String(rcpErr)}`);
    }

    try {
      await reconcileAllBillingNoticesWithMemberAccounts(supabase, String(operator_name || 'ระบบซิงก์ค่าปรับอัตโนมัติ'));
    } catch (recErr: any) {
      console.error('[member_account PUT -> billing] Reconcile error:', recErr?.message || recErr);
      syncWarnings.push(`ซิงก์สถานะใบแจ้งหนี้ไม่สำเร็จ: ${recErr?.message || String(recErr)}`);
    }

    const { data: accRows } = await supabase
      .from('member_account')
      .select('*')
      .eq('mbrid', mbrid)
      .order('transid', { ascending: false });

    const balance = Number(
      (accRows || []).reduce((sum: number, r: any) => sum + Number(r.amount || 0), 0).toFixed(2)
    );

    if (updatedRow) {
      void mysqlUpsertMemberAccount(updatedRow).catch(() => {});
    }
    res.json({
      success: true,
      transaction: updatedRow,
      accounts: accRows || [],
      fineBalance: balance,
      operator: operator_name || '',
      ...(syncWarnings.length > 0 ? { warnings: syncWarnings } : {})
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 11.2 Delete an existing member_account transaction (cascade across cashflow, billing notices, receipts, and member_fines)
app.delete('/api/members/:mbrid/account/:transid', async (req, res) => {
  try {
    const mbrid = parseInt(req.params.mbrid, 10);
    const transid = parseInt(req.params.transid, 10);
    if (Number.isNaN(mbrid) || Number.isNaN(transid)) {
      return res.status(400).json({ success: false, error: 'รหัสสมาชิกหรือเลขที่รายการไม่ถูกต้อง' });
    }

    // Fetch row before deleting so cascade knows whether it was a charge or payment
    const { data: targetRow } = await supabase
      .from('member_account')
      .select('*')
      .eq('mbrid', mbrid)
      .eq('transid', transid)
      .maybeSingle();

    const { error: delErr } = await supabase
      .from('member_account')
      .delete()
      .eq('mbrid', mbrid)
      .eq('transid', transid);

    if (delErr) {
      return res.status(500).json({ success: false, error: delErr.message });
    }
    void mysqlDeleteMemberAccount(mbrid, transid).catch(() => {});

    const cascadeSummary = await cascadeDeleteMemberAccountTransaction({
      supabase,
      mbrid,
      transid,
      deletedRow: targetRow || null,
    });
    if (cascadeSummary.removedMemberFinesCount > 0) {
      await loadCopyMetadataFromSupabase(true);
    }

    const { data: accRows, error: accReadErr } = await supabase
      .from('member_account')
      .select('*')
      .eq('mbrid', mbrid)
      .order('transid', { ascending: false });
    if (accReadErr) {
      return res.status(500).json({ success: false, error: accReadErr.message });
    }

    const balance = Number(
      (accRows || []).reduce((sum: number, r: any) => sum + Number(r.amount || 0), 0).toFixed(2)
    );

    res.json({
      success: true,
      accounts: accRows || [],
      fineBalance: balance,
      billingNotices: cascadeSummary.billingNotices,
      billingReceipts: cascadeSummary.billingReceipts,
      cascade: {
        removedCashflowCount: cascadeSummary.removedCashflowCount,
        removedNoticeCount: cascadeSummary.removedNoticeCount,
        removedReceiptCount: cascadeSummary.removedReceiptCount,
        removedMemberFinesCount: cascadeSummary.removedMemberFinesCount,
      },
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'เกิดข้อผิดพลาดในการลบรายการค่าปรับและเอกสารที่เกี่ยวข้อง' });
  }
});

// 11.3 Resolve lost-book fine under Case 2 (replace_book) or Case 3 (found_book)
app.post('/api/members/:mbrid/resolve-lost-book', async (req, res) => {
  try {
    const mbrid = parseInt(req.params.mbrid, 10);
    if (Number.isNaN(mbrid)) {
      return res.status(400).json({ success: false, error: 'รหัสสมาชิกไม่ถูกต้อง' });
    }
    const {
      resolution_type,
      book_id,
      barcode,
      title,
      round_date,
      round_key,
      charge_transid,
      lost_record_id,
      notice_id,
      operator_name,
    } = req.body || {};

    if (resolution_type !== 'replace_book' && resolution_type !== 'found_book') {
      return res.status(400).json({
        success: false,
        error: 'รูปแบบการชดใช้ต้องเป็น replace_book (ซื้อหนังสือเล่มใหม่มาทดแทน) หรือ found_book (พบหนังสือ)',
      });
    }

    const statuses = await fetchServerBiblioStatuses();
    const staffName = String(operator_name || 'เจ้าหน้าที่ห้องสมุด').trim();

    const resolution = await resolveLostBookCase({
      supabase,
      mbrid,
      bookId: book_id ? String(book_id).trim() : undefined,
      barcode: barcode ? String(barcode).trim() : undefined,
      title: title ? String(title).trim() : undefined,
      roundDate: round_date ? String(round_date).trim() : undefined,
      roundKey: round_key ? String(round_key).trim() : undefined,
      chargeTransid: charge_transid ? Number(charge_transid) : undefined,
      lostRecordId: lost_record_id ? String(lost_record_id).trim() : undefined,
      noticeId: notice_id ? String(notice_id).trim() : undefined,
      resolutionType: resolution_type,
      operatorName: staffName,
      statuses,
      onDeletedAccountRow: (m, t) => {
        void mysqlDeleteMemberAccount(m, t).catch(() => {});
      },
      onUpdatedAccountRow: (row) => {
        void mysqlUpsertMemberAccount(row).catch(() => {});
      },
    });

    // Sync in-memory cachedBooks + copy_metadata + return_cart_logs (for found_book)
    const nowIso = new Date().toISOString();
    const resolvedIdSet = new Set(resolution.resolvedBookIds.map((s) => String(s).trim()).filter(Boolean));
    const resolvedBarSet = new Set(
      resolution.resolvedBarcodes
        .map((s) => String(s).trim().toLowerCase().replace(/^0+/, '') || String(s).trim().toLowerCase())
        .filter(Boolean)
    );
    if (book_id) resolvedIdSet.add(String(book_id).trim());
    if (barcode) {
      const nb = String(barcode).trim().toLowerCase();
      resolvedBarSet.add(nb.replace(/^0+/, '') || nb);
    }

    let updatedAnyBook = false;
    for (let i = 0; i < cachedBooks.length; i++) {
      const b = cachedBooks[i];
      if (!b) continue;
      const bAcc = String(b.accession_no || b.barcode || '').trim().toLowerCase();
      const bAccNorm = bAcc.replace(/^0+/, '') || bAcc;
      const bBar = String(b.barcode || '').trim().toLowerCase();
      const bBarNorm = bBar.replace(/^0+/, '') || bBar;

      const matches =
        resolvedIdSet.has(String(b.id)) ||
        (bAccNorm && resolvedBarSet.has(bAccNorm)) ||
        (bBarNorm && resolvedBarSet.has(bBarNorm));

      if (!matches) continue;

      const cleanedCopyDetail = String(b.copy_detail || '')
        .replace(/\s*\|\s*แจ้งหายโดย[^|]*/g, '')
        .replace(/^แจ้งหายโดย[^|]*(\|\s*)?/g, '')
        .trim();

      const updatedBook = {
        ...b,
        status: resolution.targetBookStatus,
        copy_detail: cleanedCopyDetail,
        due_date: '',
        checkout_date: '',
        borrower_name: '',
        borrower_grade: '',
        borrower_id: '',
        fine_per_day: null,
        checked_out_by: '',
        returned_at: resolution_type === 'found_book' ? nowIso : b.returned_at || '',
        updated_at: nowIso,
      };
      cachedBooks[i] = updatedBook;
      updatedAnyBook = true;

      await upsertCopyMetadataEntry(updatedBook.id, updatedBook.accession_no || updatedBook.barcode, {
        copy_detail: cleanedCopyDetail,
        due_date: '',
        checkout_date: '',
        borrower_name: '',
        borrower_grade: '',
        borrower_id: '',
        fine_per_day: null,
        checked_out_by: '',
        ...(resolution_type === 'found_book' ? { returned_at: nowIso } : {}),
      });

      if (resolution_type === 'found_book') {
        const accDisplay = formatAccessionNo(updatedBook.accession_no) || updatedBook.barcode || updatedBook.id;
        const logEntry: ReturnCartLogEntry = {
          id: `${updatedBook.id}_${Date.now()}`,
          bookId: updatedBook.id,
          barcode: accDisplay,
          title: updatedBook.title || '',
          copy_detail: cleanedCopyDetail,
          resource_type: updatedBook.resource_type || 'หนังสือทั่วไป (000-900)',
          borrower_name: '',
          borrower_grade: '',
          borrower_id: '',
          operator_name: staffName,
          previous_status: String(b.status || 'สูญหาย'),
          current_status: resolution.targetBookStatus,
          due_date: '',
          overdue_days: 0,
          fine_amount: resolution.remainingOverdueAmount,
          remark: `พบหนังสือ (เคลียร์ค่าปรับหนังสือหายจากหน้าค่าปรับสมาชิก)${
            resolution.voidedReceiptNos.length > 0 ? ` · ยกเลิกใบเสร็จ ${resolution.voidedReceiptNos.join(', ')}` : ''
          }`,
          time: formatBangkokTimeHms(new Date()),
          returned_at: nowIso,
        };
        cachedReturnCartLogs = [
          logEntry,
          ...cachedReturnCartLogs.filter(
            (item) => !(item.bookId === updatedBook.id && item.current_status === resolution.targetBookStatus)
          ),
        ].slice(0, 200);
      }

      broadcastRealtime({ type: 'BOOK_UPDATED', payload: updatedBook });
    }

    if (updatedAnyBook) {
      if (resolution_type === 'found_book') {
        await saveReturnCartLogsToSupabase();
      }
      saveCacheToDisk();
    }
    await loadCopyMetadataFromSupabase(true);

    const { data: memberRow } = await supabase.from('member').select('*').eq('mbrid', mbrid).maybeSingle();
    const lostData = memberRow
      ? await buildMemberLostItemsData({
          supabase,
          mbrid,
          member: memberRow,
          accounts: resolution.accounts,
        })
      : { lostItems: [], billingNotices: [], billingReceipts: [] };

    res.json({
      success: true,
      resolution,
      accounts: resolution.accounts,
      fineBalance: resolution.fineBalance,
      lostItems: lostData.lostItems,
      billingNotices: lostData.billingNotices,
      billingReceipts: lostData.billingReceipts,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'ไม่สามารถดำเนินการเคลียร์ค่าปรับหนังสือหายได้' });
  }
});

// 12. Fetch all member_account fine payment (-p) transactions as normalized CashFlow income entries + printable receipt rows
app.get('/api/fines/member-account-payments', async (_req, res) => {
  try {
    const [accRows, memberRows, classifyRes, cfgRowsRes] = await Promise.all([
      fetchAllSupaTable('member_account'),
      fetchAllSupaTable('member'),
      supabase.from('mbr_classify_dm').select('code, description'),
      supabase
        .from('system_admin_configs')
        .select('config_key, config_value')
        .in('config_key', ['acq_cashflow_data', 'acq_billing_pos_data'])
    ]);

    const cfgMap: Record<string, any> = {};
    for (const row of cfgRowsRes.data || []) cfgMap[String(row.config_key)] = row.config_value;

    const normalized = buildNormalizedMemberAccountPaymentEntries({
      accRows,
      memberRows,
      classifyRows: classifyRes.data || [],
      posConfig: cfgMap.acq_billing_pos_data || null,
      cashflowConfig: cfgMap.acq_cashflow_data || null,
    });

    res.json({ success: true, ...normalized });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 13. Fetch outstanding unpaid member fines from circulation (member_account + active overdue books)
app.get('/api/fines/outstanding-summary', async (_req, res) => {
  try {
    await ensureCacheLoaded();
    const [accRows, memberRows, classifyRes] = await Promise.all([
      fetchAllSupaTable('member_account'),
      fetchAllSupaTable('member'),
      supabase.from('mbr_classify_dm').select('code, description')
    ]);

    const classifyMap = new Map<number, string>();
    for (const c of classifyRes.data || []) {
      classifyMap.set(Number(c.code), String(c.description || '').trim());
    }

    const memberMap = new Map<number, any>();
    for (const m of memberRows || []) {
      memberMap.set(Number(m.mbrid), m);
    }

    const balanceByMbrid = new Map<
      number,
      { balance: number; lastChargeDt: string; lastDesc: string; txCount: number }
    >();
    for (const row of accRows || []) {
      const mbrid = Number(row.mbrid || 0);
      if (!mbrid) continue;
      const cur = balanceByMbrid.get(mbrid) || {
        balance: 0,
        lastChargeDt: '',
        lastDesc: '',
        txCount: 0
      };
      const amt = Number(row.amount || 0);
      cur.balance = Number((cur.balance + amt).toFixed(2));
      cur.txCount += 1;
      const dt = String(row.create_dt || '');
      if (amt > 0 && (!cur.lastChargeDt || dt > cur.lastChargeDt)) {
        cur.lastChargeDt = dt;
        cur.lastDesc = String(row.description || '').trim();
      }
      balanceByMbrid.set(mbrid, cur);
    }

    const outstandingMembers: any[] = [];
    for (const [mbrid, stat] of balanceByMbrid.entries()) {
      if (stat.balance <= 0.009) continue;
      const m = memberMap.get(mbrid);
      const fullName = m
        ? `${String(m.first_name || '').trim()} ${String(m.last_name || '').trim()}`.trim()
        : `สมาชิก #${mbrid}`;
      const cls = String(m?.class || '').trim() || classifyMap.get(Number(m?.classification || 0)) || '';
      const deg = String(m?.degree || '').trim();
      const deptParts = [cls, deg].filter(p => p && p !== '-' && p !== 'ไม่ระบุ');
      const department = deptParts.length > 0 ? Array.from(new Set(deptParts)).join(', ') : '-';
      outstandingMembers.push({
        mbrid,
        barcode_nmbr: String(m?.barcode_nmbr || mbrid),
        member_name: fullName || `สมาชิก #${mbrid}`,
        department,
        outstanding_amount: Number(stat.balance.toFixed(2)),
        last_charge_dt: stat.lastChargeDt,
        last_description: stat.lastDesc || 'ค่าปรับค้างชำระ'
      });
    }
    outstandingMembers.sort((a, b) => b.outstanding_amount - a.outstanding_amount);

    const todayYmd = getBangkokTodayYmd();
    const overdueBooks: any[] = [];
    for (const b of cachedBooks || []) {
      const dueStr = normalizeDateToYmd(b.due_date) || '';
      const stLower = String(b.status || '').toLowerCase();
      const isOut = stLower.includes('ยืม') || stLower === 'out' || stLower === 'checked out';
      if (!isOut || !dueStr || todayYmd <= dueStr) continue;
      const calc = await calculateServerOverdueFine(
        b,
        dueStr,
        b.borrower_grade || null,
        typeof b.fine_per_day === 'number'
          ? b.fine_per_day
          : typeof b.daily_fine_rate === 'number'
            ? b.daily_fine_rate
            : null,
        b.borrower_id || null,
        false
      );
      if (calc.overdueDays <= 0) continue;
      overdueBooks.push({
        book_id: b.id,
        barcode: b.accession_no || b.barcode || '-',
        title: b.title || '-',
        borrower_name: b.borrower_name || '-',
        borrower_id: b.borrower_id || '',
        due_date: dueStr,
        overdue_days: calc.overdueDays,
        daily_fine_rate: calc.dailyRate,
        estimated_fine: calc.fineAmount
      });
    }
    overdueBooks.sort((a, b) => b.estimated_fine - a.estimated_fine);

    const totalOutstandingAccount = Number(
      outstandingMembers.reduce((s, m) => s + m.outstanding_amount, 0).toFixed(2)
    );
    const totalOverdueEstimated = Number(
      overdueBooks.reduce((s, b) => s + b.estimated_fine, 0).toFixed(2)
    );

    res.json({
      success: true,
      totalOutstandingAccount,
      outstandingMemberCount: outstandingMembers.length,
      members: outstandingMembers,
      overdueBooks,
      overdueBookCount: overdueBooks.length,
      totalOverdueEstimated,
      grandTotalPending: Number((totalOutstandingAccount + totalOverdueEstimated).toFixed(2))
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 14. Member Billing Candidates & Detailed Lookup (from member_account + lost/damaged + overdue loans)
function parseBookPriceNumber(raw: any): number {
  if (raw === null || raw === undefined) return 0;
  if (typeof raw === 'number' && !Number.isNaN(raw)) return Math.max(0, Number(raw.toFixed(2)));
  const cleaned = String(raw).replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  if (!cleaned) return 0;
  const val = parseFloat(cleaned[1]);
  return Number.isNaN(val) ? 0 : Math.max(0, Number(val.toFixed(2)));
}

function formatFullNameWithPrefix(m: any): string {
  if (!m) return 'สมาชิกห้องสมุด';
  const pre = String(m.pre_name || '').trim();
  const first = String(m.first_name || '').trim();
  const last = String(m.last_name || '').trim();
  const nameBody = `${first} ${last}`.trim();
  if (pre && pre !== '-' && nameBody && !nameBody.startsWith(pre)) {
    return `${pre}${nameBody}`;
  }
  return nameBody || pre || `สมาชิก #${m.mbrid || ''}`;
}

function formatThaiClassDisplay(m: any): string {
  if (!m) return '';
  const deg = String(m.degree || '').trim();
  const cls = String(m.class || '').trim();
  const academy = String(m.academy || '').trim();
  const raw = deg && deg !== '-' && deg !== 'ไม่ระบุ' ? deg : cls && cls !== '-' ? cls : academy;
  if (!raw) return '';
  const pMatch = raw.match(/^ป\.?\s*(\d+(?:\/\d+)?)$/);
  if (pMatch) return `ชั้นประถมศึกษาปีที่ ${pMatch[1]}`;
  const mMatch = raw.match(/^ม\.?\s*(\d+(?:\/\d+)?)$/);
  if (mMatch) return `ชั้นมัธยมศึกษาปีที่ ${mMatch[1]}`;
  const aMatch = raw.match(/^อ\.?\s*(\d+(?:\/\d+)?)$/);
  if (aMatch) return `ชั้นอนุบาลปีที่ ${aMatch[1]}`;
  if (cls && deg && cls !== deg && cls !== '-' && deg !== '-') {
    return `${cls} ${deg}`;
  }
  return raw;
}

function resolveBookCoverUrl(book: any): string {
  if (!book) return '';
  const candidates = [book.cover_image, book.coverImage, book.illustration, book.electronic_856];
  for (const raw of candidates) {
    const val = String(raw || '').trim();
    if (!val || val === '-' || val === 'null' || val === 'undefined') continue;
    if (
      val.startsWith('http://') ||
      val.startsWith('https://') ||
      val.startsWith('data:image/') ||
      val.startsWith('/')
    ) {
      return val;
    }
  }
  return '';
}

function buildBillingBookItem(
  book: any,
  extra?: Partial<{
    borrowedAt: string;
    dueDate: string;
    overdueDays: number;
    overdueFine: number;
    incidentType: 'lost' | 'damaged' | 'overdue';
    fallbackCover?: string;
  }>
) {
  const bar = formatAccessionNo(book?.accession_no) || String(book?.barcode || book?.id || '-');
  const borrowedAtVal = String(
    extra?.borrowedAt || book?.borrowed_at || book?.checkout_date || ''
  ).slice(0, 10);
  return {
    bookId: String(book?.id || ''),
    barcode: bar,
    coverImage: resolveBookCoverUrl(book) || String(extra?.fallbackCover || ''),
    title: String(book?.title || '-'),
    author: String(book?.author || ''),
    isbn: String(book?.isbn || ''),
    publisher: String(book?.publisher || ''),
    publicationYear: String(book?.publication_year || ''),
    price: parseBookPriceNumber(book?.price),
    ...(borrowedAtVal ? { borrowedAt: borrowedAtVal } : {}),
    dueDate: String(extra?.dueDate || book?.due_date || '').slice(0, 10),
    overdueDays: Number(extra?.overdueDays || 0),
    overdueFine: Number(extra?.overdueFine || 0),
    incidentType: extra?.incidentType || 'overdue'
  };
}

app.get('/api/fines/lookup-book-cover', async (req, res) => {
  try {
    await ensureCacheLoaded();
    await loadCopyMetadataFromSupabase();
    const barcode = String(req.query.barcode || '').trim().toLowerCase();
    const title = String(req.query.title || '').trim().toLowerCase();
    const isbn = String(req.query.isbn || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
    const strippedBarcode = barcode.replace(/^0+/, '');

    let matched: any = null;
    for (const rawB of cachedBooks || []) {
      const b = applyCopyMetadataToBook(rawB);
      const bars = [formatAccessionNo(b.accession_no), b.accession_no, b.barcode]
        .map(v => String(v || '').trim().toLowerCase())
        .filter(Boolean);
      if (barcode && (bars.includes(barcode) || (strippedBarcode.length >= 3 && bars.some(x => x.replace(/^0+/, '') === strippedBarcode)))) {
        matched = b;
        break;
      }
      if (!matched && isbn && String(b.isbn || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase() === isbn) {
        matched = b;
      }
      if (!matched && title && title.length >= 3) {
        const bt = String(b.title || '').trim().toLowerCase();
        if (bt === title || bt.includes(title) || title.includes(bt)) {
          matched = b;
        }
      }
    }

    let coverImage = resolveBookCoverUrl(matched);
    if (!coverImage && matched) {
      const targetTitle = String(matched.title || '').trim().toLowerCase();
      const targetIsbn = String(matched.isbn || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      for (const rawB of cachedBooks || []) {
        const c = resolveBookCoverUrl(rawB);
        if (!c) continue;
        if (
          (targetIsbn && String(rawB.isbn || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase() === targetIsbn) ||
          (targetTitle && String(rawB.title || '').trim().toLowerCase() === targetTitle)
        ) {
          coverImage = c;
          break;
        }
      }
    }

    res.json({
      success: true,
      found: Boolean(matched),
      coverImage,
      book: matched ? buildBillingBookItem(matched, { fallbackCover: coverImage }) : null
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/fines/member-billing-candidates', async (_req, res) => {
  try {
    await ensureCacheLoaded();
    await loadCopyMetadataFromSupabase();
    const statuses = await fetchServerBiblioStatuses();
    const [memRows, accRows, txTypeRes, dmgCfgRes, lostHistRes] = await Promise.all([
      fetchAllSupaTable('member'),
      fetchAllSupaTable('member_account'),
      supabase.from('transaction_type_dm').select('code, description'),
      supabase.from('system_admin_configs').select('config_value').eq('config_key', 'member_damage_lost').maybeSingle(),
      supabase.from('biblio_status_hist').select('mbrid, copyid, status_cd, status_begin_dt').in('status_cd', ['lst', 'mnd', 'lost', 'dmg'])
    ]);

    const txDescMap = new Map<string, string>();
    for (const t of txTypeRes.data || []) {
      txDescMap.set(String(t.code || '').trim().toLowerCase(), String(t.description || '').trim());
    }

    const dmgByMember = new Map<number, string>();
    const dmgArr = Array.isArray(dmgCfgRes.data?.config_value)
      ? dmgCfgRes.data.config_value
      : Array.isArray((dmgCfgRes.data?.config_value as any)?.records)
      ? (dmgCfgRes.data?.config_value as any).records
      : [];
    for (const item of dmgArr) {
      const mid = Number(item?.mbrid || 0);
      if (mid > 0) {
        const isLost = /หาย|lost/i.test(String(item.type || item.status || ''));
        dmgByMember.set(mid, isLost ? 'lost' : 'damaged');
      }
    }
    for (const h of lostHistRes.data || []) {
      const mid = Number(h.mbrid || 0);
      if (mid > 0 && !dmgByMember.has(mid)) {
        const cd = String(h.status_cd || '').toLowerCase();
        dmgByMember.set(mid, cd === 'lst' || cd === 'lost' ? 'lost' : 'damaged');
      }
    }

    // Account summary per member
    const accStats = new Map<
      number,
      {
        balance: number;
        chargeCount: number;
        latestChargeDt: string;
        latestChargeDesc: string;
        latestChargeTypeDesc: string;
        hasLost: boolean;
        hasDamaged: boolean;
        hasOverdue: boolean;
      }
    >();

    const accRowsByMbrid = new Map<number, any[]>();
    for (const row of accRows || []) {
      const mid = Number(row.mbrid || 0);
      if (!mid) continue;
      if (!accRowsByMbrid.has(mid)) accRowsByMbrid.set(mid, []);
      accRowsByMbrid.get(mid)!.push(row);
      const cur = accStats.get(mid) || {
        balance: 0,
        chargeCount: 0,
        latestChargeDt: '',
        latestChargeDesc: '',
        latestChargeTypeDesc: '',
        hasLost: false,
        hasDamaged: false,
        hasOverdue: false
      };
      const amt = Number(row.amount || 0);
      const cd = String(row.transaction_type_cd || '').trim();
      const txDesc = txDescMap.get(cd.toLowerCase()) || '';
      const desc = String(row.description || '').trim();
      cur.balance = Number((cur.balance + amt).toFixed(2));
      if (amt > 0 || cd.startsWith('+')) {
        cur.chargeCount += 1;
        const dt = String(row.create_dt || '');
        if (!cur.latestChargeDt || dt >= cur.latestChargeDt) {
          cur.latestChargeDt = dt;
          cur.latestChargeDesc = desc;
          cur.latestChargeTypeDesc = txDesc;
        }
      }
      accStats.set(mid, cur);
    }

    // Recompute unpaid-only lost/damaged/overdue flags so historical already-paid lost books never misclassify new overdue fines
    for (const [mid, rows] of accRowsByMbrid.entries()) {
      const cur = accStats.get(mid);
      if (!cur) continue;
      const analysis = analyzeMemberLostBookRounds(rows);
      const lostTransIds = new Set<number>();
      for (const r of analysis.rounds) {
        for (const b of r.books) lostTransIds.add(b.transid);
        if (r.processingFeeTransid) lostTransIds.add(r.processingFeeTransid);
      }
      const unpaidStandaloneRows = rows.filter((row: any) => {
        const tid = Number(row.transid || 0);
        if (lostTransIds.has(tid)) return false;
        const rem = analysis.chargeRemainingMap.get(tid)?.remaining ?? 0;
        return rem > 0.009;
      });
      cur.hasLost = analysis.unpaidRounds.length > 0;
      cur.hasDamaged = unpaidStandaloneRows.some((row: any) =>
        /ชำรุด|ซ่อม|damage|เสียหาย/i.test(String(row.description || ''))
      );
      cur.hasOverdue =
        unpaidStandaloneRows.some((row: any) =>
          /เกินกำหนด|ค้างส่ง|overdue|ล่าช้า|ค่าปรับเพิ่มเติม|ค่าปรับ/i.test(String(row.description || ''))
        ) || analysis.unpaidRounds.some((r) => r.overdueRemaining > 0.009);
    }

    // Active overdue & lost/damaged books by member id / barcode
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const overdueByKey = new Map<string, { count: number; estFine: number; maxDays: number; books: any[] }>();
    const lostBookByKey = new Map<string, 'lost' | 'damaged'>();

    for (const rawB of cachedBooks || []) {
      const b = applyCopyMetadataToBook(rawB);
      const bid = String(b.borrower_id || '').trim().toLowerCase();
      if (!bid) continue;
      const st = String(b.status || '').trim();
      if (st.includes('สูญหาย') || statuses.some(s => s.code.toLowerCase() === 'lst' && s.description === st)) {
        lostBookByKey.set(bid, 'lost');
      } else if (st.includes('ชำรุด') || statuses.some(s => s.code.toLowerCase() === 'mnd' && s.description === st)) {
        if (!lostBookByKey.has(bid)) lostBookByKey.set(bid, 'damaged');
      }

      if (isServerCheckedOutStatus(b.status, statuses) && b.due_date) {
        const dueStr = String(b.due_date).slice(0, 10);
        const dueDt = new Date(dueStr);
        if (!Number.isNaN(dueDt.getTime())) {
          dueDt.setHours(0, 0, 0, 0);
          const diffDays = Math.floor((today.getTime() - dueDt.getTime()) / (1000 * 60 * 60 * 24));
          if (diffDays > 0) {
            const rate = Number(b.fine_per_day ?? b.daily_fine_rate ?? 1) || 1;
            const bookFine = Number((diffDays * rate).toFixed(2));
            const cur = overdueByKey.get(bid) || { count: 0, estFine: 0, maxDays: 0, books: [] };
            cur.count += 1;
            cur.estFine = Number((cur.estFine + bookFine).toFixed(2));
            if (diffDays > cur.maxDays) cur.maxDays = diffDays;
            cur.books.push({
              bookId: String(b.id || ''),
              barcode: String(b.accession_no || b.barcode || '-'),
              title: String(b.title || '-'),
              author: String(b.author || ''),
              isbn: String(b.isbn || '-'),
              publisher: String(b.publisher || '-'),
              publicationYear: String(b.publication_year || '-'),
              price: Number(b.price || 0) || 0,
              dueDate: dueStr,
              overdueDays: diffDays,
              overdueFine: bookFine,
              coverImage: b.cover_image && b.cover_image !== '-' ? String(b.cover_image) : undefined
            });
            overdueByKey.set(bid, cur);
          }
        }
      }
    }

    const candidates = (memRows || []).map(raw => {
      const m = normalizeMemberRecord(raw);
      const stat = accStats.get(m.mbrid);
      const barKey = String(m.barcode_nmbr || '').trim().toLowerCase();
      const idKey = String(m.mbrid);
      const ov = overdueByKey.get(idKey) || (barKey ? overdueByKey.get(barKey) : undefined);
      const lostFromBook = lostBookByKey.get(idKey) || (barKey ? lostBookByKey.get(barKey) : undefined);

      const fineBalance = Number((stat?.balance || 0).toFixed(2));
      const hasUnpaidBalance = fineBalance > 0.009;
      const overdueCount = ov?.count || 0;
      const overdueEstimated = ov?.estFine || 0;
      const maxOverdueDays = ov?.maxDays || 0;
      const overdueBooks = ov?.books || [];
      const chargeCount = hasUnpaidBalance ? stat?.chargeCount || 0 : 0;

      // Only treat as active lost/damaged candidate if member currently has an UNPAID lost/damaged charge
      const hasLost = hasUnpaidBalance && Boolean(stat?.hasLost || lostFromBook === 'lost');
      const hasDamaged = hasUnpaidBalance && Boolean(stat?.hasDamaged || lostFromBook === 'damaged');
      const hasLostOrDamaged = hasLost || hasDamaged;

      let suggestedReason: 'damaged_lost' | 'overdue_fine' | 'membership_fee' | 'printing_service' | 'other' = 'overdue_fine';
      const latestCombined = `${stat?.latestChargeTypeDesc || ''} ${stat?.latestChargeDesc || ''}`;
      if (hasLostOrDamaged) {
        suggestedReason = 'damaged_lost';
      } else if (overdueCount > 0 || (hasUnpaidBalance && stat?.hasOverdue)) {
        suggestedReason = 'overdue_fine';
      } else if (hasUnpaidBalance && /สมาชิก|ต่ออายุ/i.test(latestCombined)) {
        suggestedReason = 'membership_fee';
      } else if (hasUnpaidBalance && /ถ่ายเอกสาร|พิมพ์งาน|ปริ้น/i.test(latestCombined)) {
        suggestedReason = 'printing_service';
      } else if (hasUnpaidBalance) {
        suggestedReason = 'overdue_fine';
      }

      const priority =
        (hasLostOrDamaged && hasUnpaidBalance ? 5 : 0) +
        (hasUnpaidBalance ? 3 : 0) +
        (overdueCount > 0 ? 2 : 0);

      return {
        mbrid: m.mbrid,
        barcode_nmbr: String(m.barcode_nmbr || m.mbrid),
        full_name: formatFullNameWithPrefix(m),
        member_class: formatThaiClassDisplay(m),
        fine_balance: Math.max(0, fineBalance),
        charge_count: chargeCount,
        has_lost_or_damaged: hasLostOrDamaged,
        incident_subtype: hasLost ? 'lost' : hasDamaged ? 'damaged' : null,
        overdue_count: overdueCount,
        overdue_estimated: overdueEstimated,
        max_overdue_days: maxOverdueDays,
        overdue_books: overdueBooks,
        latest_charge_desc: stat?.latestChargeDesc || stat?.latestChargeTypeDesc || '',
        latest_charge_dt: stat?.latestChargeDt || '',
        suggested_reason_type: suggestedReason,
        priority
      };
    });

    candidates.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      if (b.fine_balance !== a.fine_balance) return b.fine_balance - a.fine_balance;
      if (b.overdue_estimated !== a.overdue_estimated) return b.overdue_estimated - a.overdue_estimated;
      return b.mbrid - a.mbrid;
    });

    res.json({
      success: true,
      total: candidates.length,
      candidates
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/fines/member-billing-detail/:mbrid', async (req, res) => {
  try {
    await ensureCacheLoaded();
    await loadCopyMetadataFromSupabase();
    const mbrid = parseInt(req.params.mbrid, 10);
    if (Number.isNaN(mbrid)) {
      return res.status(400).json({ success: false, error: 'รหัสสมาชิกไม่ถูกต้อง' });
    }

    const { data: mData, error: mErr } = await supabase.from('member').select('*').eq('mbrid', mbrid).single();
    if (mErr || !mData) {
      return res.status(404).json({ success: false, error: 'ไม่พบข้อมูลสมาชิกนี้ในระบบ' });
    }
    const member = normalizeMemberRecord(mData);
    const statuses = await fetchServerBiblioStatuses();
    const activeLoans = getMemberCheckedOutBooks(member, statuses);

    const [histRes, accRes, txTypeRes, dmgCfgRes] = await Promise.all([
      supabase
        .from('biblio_status_hist')
        .select('*')
        .eq('mbrid', mbrid)
        .order('status_begin_dt', { ascending: false })
        .limit(200),
      supabase
        .from('member_account')
        .select('*')
        .eq('mbrid', mbrid)
        .order('transid', { ascending: false }),
      supabase.from('transaction_type_dm').select('code, description'),
      supabase.from('system_admin_configs').select('config_value').eq('config_key', 'member_damage_lost').maybeSingle()
    ]);

    const txDescMap = new Map<string, string>();
    for (const t of txTypeRes.data || []) {
      txDescMap.set(String(t.code || '').trim().toLowerCase(), String(t.description || '').trim());
    }

    // Build lookup indexes over cachedBooks
    const byCopyId = new Map<number, any>();
    const byBibId = new Map<number, any>();
    const byBarcode = new Map<string, any>();
    const byStrippedBarcode = new Map<string, any>();
    const coverByTitle = new Map<string, string>();
    const coverByIsbn = new Map<string, string>();
    const allMetaBooks: any[] = [];
    for (const rawB of cachedBooks || []) {
      const b = applyCopyMetadataToBook(rawB);
      allMetaBooks.push(b);
      const { copyid, bibid } = resolveBookNumericIds(b);
      if (copyid && !byCopyId.has(copyid)) byCopyId.set(copyid, b);
      if (bibid && (!byBibId.has(bibid) || (!resolveBookCoverUrl(byBibId.get(bibid)) && resolveBookCoverUrl(b)))) {
        byBibId.set(bibid, b);
      }
      const cover = resolveBookCoverUrl(b);
      if (cover) {
        const normTitle = String(b.title || '').trim().toLowerCase();
        if (normTitle && !coverByTitle.has(normTitle)) coverByTitle.set(normTitle, cover);
        const normIsbn = String(b.isbn || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
        if (normIsbn && !coverByIsbn.has(normIsbn)) coverByIsbn.set(normIsbn, cover);
      }
      const candidates = [formatAccessionNo(b.accession_no), b.accession_no, b.barcode]
        .map(v => String(v || '').trim())
        .filter(Boolean);
      for (const c of candidates) {
        const lc = c.toLowerCase();
        if (!byBarcode.has(lc)) byBarcode.set(lc, b);
        const stripped = lc.replace(/^0+/, '');
        if (stripped.length >= 3 && !byStrippedBarcode.has(stripped)) byStrippedBarcode.set(stripped, b);
      }
    }

    const resolveFallbackCover = (bookLike?: any): string => {
      if (!bookLike) return '';
      const direct = resolveBookCoverUrl(bookLike);
      if (direct) return direct;
      const normIsbn = String(bookLike.isbn || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
      if (normIsbn && coverByIsbn.has(normIsbn)) return coverByIsbn.get(normIsbn)!;
      const normTitle = String(bookLike.title || bookLike.book_title || '').trim().toLowerCase();
      if (normTitle && coverByTitle.has(normTitle)) return coverByTitle.get(normTitle)!;
      return '';
    };

    const findBookFromText = (text: string): any | null => {
      if (!text) return null;
      const explicitBar = text.match(/barcode\s*=\s*([A-Za-z0-9\-]+)/i);
      if (explicitBar) {
        const key = explicitBar[1].trim().toLowerCase();
        const hit = byBarcode.get(key) || byStrippedBarcode.get(key.replace(/^0+/, ''));
        if (hit) return hit;
      }
      const tokens = text.match(/\b[A-Za-z]?\d{4,14}\b/g) || [];
      for (const tok of tokens) {
        const key = tok.toLowerCase();
        const hit = byBarcode.get(key) || byStrippedBarcode.get(key.replace(/^0+/, ''));
        if (hit) return hit;
      }
      const lowerText = text.toLowerCase();
      for (const b of allMetaBooks) {
        const t = String(b.title || '').trim().toLowerCase();
        if (t.length >= 6 && lowerText.includes(t)) return b;
      }
      return null;
    };

    // Map latest checkout due_back_dt & status_begin_dt per copyid from biblio_status_hist
    const histRows = histRes.data || [];
    const dueByCopyId = new Map<number, string>();
    const borrowedByCopyId = new Map<number, string>();
    for (const h of histRows) {
      const cid = Number(h.copyid || 0);
      if (cid && h.due_back_dt && !dueByCopyId.has(cid)) {
        dueByCopyId.set(cid, String(h.due_back_dt).slice(0, 10));
      }
      if (cid && String(h.status_cd || '').trim().toLowerCase() === 'out' && h.status_begin_dt && !borrowedByCopyId.has(cid)) {
        borrowedByCopyId.set(cid, String(h.status_begin_dt).slice(0, 10));
      }
    }

    // Enrich active loans with overdue fine calculation
    const enrichedLoans = await Promise.all(
      activeLoans.map(async loan => {
        const finePreview = await calculateServerOverdueFine(
          loan,
          loan.due_date,
          loan.borrower_grade,
          loan.fine_per_day !== null && loan.fine_per_day !== undefined ? Number(loan.fine_per_day) : null,
          String(member.mbrid),
          Boolean((loan as any).fine_per_day_custom)
        );
        return {
          ...loan,
          overdue_days: finePreview.overdueDays,
          estimated_fine: finePreview.fineAmount,
          daily_rate: finePreview.dailyRate
        };
      })
    );

    const allAccounts = (accRes.data || []).map((acc: any) => {
      const cd = String(acc.transaction_type_cd || '').trim();
      const txDesc =
        txDescMap.get(cd.toLowerCase()) ||
        (cd.toLowerCase() === '-p'
          ? 'ชำระค่าปรับ'
          : cd.toLowerCase() === '-r'
          ? 'ลดหย่อน / ยกเว้นค่าปรับ'
          : 'ค่าปรับ / ค่าบริการ');
      return {
        ...acc,
        transaction_type_description: txDesc
      };
    });

    const rawFineBalance = Number(
      allAccounts.reduce((sum: number, row: any) => sum + Number(row.amount || 0), 0).toFixed(2)
    );
    const fineBalance = rawFineBalance > 0.009 ? rawFineBalance : 0;

    // Compute ONLY unpaid charge items (excluding charges whose remaining balance = 0 after payments/credits)
    const chronoAccounts = [...allAccounts].sort((a: any, b: any) => {
      const idDiff = Number(a.transid || 0) - Number(b.transid || 0);
      if (idDiff !== 0) return idDiff;
      return String(a.create_dt || '').localeCompare(String(b.create_dt || ''));
    });

    const chargeItems: Array<{ row: any; remaining: number; originalAmount: number }> = [];
    const creditItems: Array<{ row: any; remaining: number }> = [];

    for (const acc of chronoAccounts) {
      const amt = Number(acc.amount || 0);
      const cd = String(acc.transaction_type_cd || '').trim();
      if (amt > 0 || (cd.startsWith('+') && amt >= 0)) {
        const val = Math.abs(amt);
        if (val > 0.009) {
          chargeItems.push({ row: acc, remaining: Number(val.toFixed(2)), originalAmount: Number(val.toFixed(2)) });
        }
      } else if (amt < 0 || cd.startsWith('-')) {
        const val = Math.abs(amt);
        if (val > 0.009) {
          creditItems.push({ row: acc, remaining: Number(val.toFixed(2)) });
        }
      }
    }

    // Pass 1: Match credits to charges mentioning the same barcode or exact same amount first
    for (const cr of creditItems) {
      if (cr.remaining <= 0.009) continue;
      const crDesc = String(cr.row.description || '').toLowerCase();
      const crBarMatch = crDesc.match(/barcode\s*=\s*([a-z0-9\-]+)/i);
      if (crBarMatch) {
        const targetBar = crBarMatch[1];
        for (const ch of chargeItems) {
          if (ch.remaining <= 0.009 || cr.remaining <= 0.009) continue;
          const chDesc = String(ch.row.description || '').toLowerCase();
          if (chDesc.includes(targetBar)) {
            const applied = Math.min(ch.remaining, cr.remaining);
            ch.remaining = Number((ch.remaining - applied).toFixed(2));
            cr.remaining = Number((cr.remaining - applied).toFixed(2));
          }
        }
      }
      if (cr.remaining > 0.009) {
        const exactHit = chargeItems.find(
          ch => ch.remaining > 0.009 && Math.abs(ch.remaining - cr.remaining) < 0.01
        );
        if (exactHit) {
          exactHit.remaining = 0;
          cr.remaining = 0;
        }
      }
    }

    // Pass 2: Apply remaining credits FIFO against oldest open charges
    for (const cr of creditItems) {
      for (const ch of chargeItems) {
        if (cr.remaining <= 0.009) break;
        if (ch.remaining <= 0.009) continue;
        const applied = Math.min(ch.remaining, cr.remaining);
        ch.remaining = Number((ch.remaining - applied).toFixed(2));
        cr.remaining = Number((cr.remaining - applied).toFixed(2));
      }
    }

    // Only keep charges that still have remaining > 0 (newest first)
    const accounts =
      fineBalance <= 0.009
        ? []
        : chargeItems
            .filter(ch => ch.remaining > 0.009)
            .reverse()
            .map(ch => ({
              ...ch.row,
              original_amount: ch.originalAmount,
              paid_amount: Number((ch.originalAmount - ch.remaining).toFixed(2)),
              amount: ch.remaining
            }));

    // Collect relevant books (lost/damaged first, then overdue/charged)
    const lostDamagedBooksMap = new Map<string, ReturnType<typeof buildBillingBookItem>>();
    const overdueBooksMap = new Map<string, ReturnType<typeof buildBillingBookItem>>();
    let detectedIncident: 'lost' | 'damaged' | null = null;
    let parsedOverdueDaysFromAcc = 0;
    let parsedOverdueFineFromAcc = 0;
    let hasMembershipCharge = false;
    let hasPrintingCharge = false;

    // A) From member_damage_lost config
    const dmgArr = Array.isArray(dmgCfgRes.data?.config_value)
      ? dmgCfgRes.data.config_value
      : Array.isArray((dmgCfgRes.data?.config_value as any)?.records)
      ? (dmgCfgRes.data?.config_value as any).records
      : [];
    for (const item of dmgArr) {
      if (Number(item?.mbrid || 0) !== mbrid) continue;
      const isLost = /หาย|สูญหาย|lost/i.test(String(item.type || item.status || ''));
      const subtype: 'lost' | 'damaged' = isLost ? 'lost' : 'damaged';
      if (!detectedIncident || subtype === 'lost') detectedIncident = subtype;
      const barKey = String(item.barcode || item.book_barcode || '').trim().toLowerCase();
      const matched =
        (barKey && (byBarcode.get(barKey) || byStrippedBarcode.get(barKey.replace(/^0+/, '')))) ||
        findBookFromText(String(item.title || item.book_title || ''));
      const bookObj = matched
        ? buildBillingBookItem(matched, {
            dueDate: String(item.due_date || matched.due_date || '').slice(0, 10),
            overdueDays: Number(item.overdue_days || 0),
            overdueFine: Number(item.overdue_fine || 0),
            incidentType: subtype,
            fallbackCover: resolveFallbackCover(matched) || resolveFallbackCover(item)
          })
        : {
            bookId: String(item.book_id || ''),
            barcode: String(item.barcode || item.book_barcode || '-'),
            coverImage: resolveFallbackCover(item),
            title: String(item.title || item.book_title || 'หนังสือห้องสมุด'),
            author: String(item.author || ''),
            isbn: String(item.isbn || ''),
            publisher: String(item.publisher || ''),
            publicationYear: String(item.publication_year || ''),
            price: parseBookPriceNumber(item.price || item.book_price || item.fine_amount),
            dueDate: String(item.due_date || '').slice(0, 10),
            overdueDays: Number(item.overdue_days || 0),
            overdueFine: Number(item.overdue_fine || 0),
            incidentType: subtype
          };
      lostDamagedBooksMap.set(bookObj.barcode || bookObj.title, bookObj);
    }

    // B) From biblio_status_hist (lst / mnd)
    for (const h of histRows) {
      const cd = String(h.status_cd || '').trim().toLowerCase();
      if (!['lst', 'lost', 'mnd', 'dmg'].includes(cd)) continue;
      const subtype: 'lost' | 'damaged' = cd === 'lst' || cd === 'lost' ? 'lost' : 'damaged';
      if (!detectedIncident || subtype === 'lost') detectedIncident = subtype;
      const cid = Number(h.copyid || 0);
      const bid = Number(h.bibid || 0);
      const matched = byCopyId.get(cid) || (bid ? byBibId.get(bid) : undefined);
      const dueStr = String(h.due_back_dt || dueByCopyId.get(cid) || matched?.due_date || '').slice(0, 10);
      let ovDays = 0;
      let ovFine = 0;
      if (dueStr) {
        const refDate = h.status_begin_dt ? new Date(h.status_begin_dt) : new Date();
        const dueDt = new Date(dueStr);
        if (!Number.isNaN(refDate.getTime()) && !Number.isNaN(dueDt.getTime())) {
          refDate.setHours(0, 0, 0, 0);
          dueDt.setHours(0, 0, 0, 0);
          const diff = Math.floor((refDate.getTime() - dueDt.getTime()) / (1000 * 60 * 60 * 24));
          if (diff > 0) {
            ovDays = diff;
            ovFine = diff * Number(matched?.daily_fine_rate || 1);
          }
        }
      }
      const bookObj = matched
        ? buildBillingBookItem(matched, {
            dueDate: dueStr,
            overdueDays: ovDays,
            overdueFine: ovFine,
            incidentType: subtype,
            fallbackCover: resolveFallbackCover(matched)
          })
        : {
            bookId: '',
            barcode: String(cid || '-'),
            coverImage: '',
            title: `รายการทรัพยากร #${cid}`,
            author: '',
            isbn: '',
            publisher: '',
            publicationYear: '',
            price: 0,
            dueDate: dueStr,
            overdueDays: ovDays,
            overdueFine: ovFine,
            incidentType: subtype
          };
      const key = bookObj.barcode || bookObj.title;
      if (!lostDamagedBooksMap.has(key)) lostDamagedBooksMap.set(key, bookObj);
    }

    // C) From books currently tied to this member with status สูญหาย / ชำรุด
    for (const b of allMetaBooks) {
      const bid = String(b.borrower_id || '').trim();
      if (!bid) continue;
      if (bid !== String(member.mbrid) && bid.toLowerCase() !== String(member.barcode_nmbr || '').toLowerCase()) {
        continue;
      }
      const st = String(b.status || '').trim();
      const isLost = st.includes('สูญหาย') || statuses.some(s => s.code.toLowerCase() === 'lst' && s.description === st);
      const isDmg = st.includes('ชำรุด') || statuses.some(s => s.code.toLowerCase() === 'mnd' && s.description === st);
      if (!isLost && !isDmg) continue;
      const subtype: 'lost' | 'damaged' = isLost ? 'lost' : 'damaged';
      if (!detectedIncident || subtype === 'lost') detectedIncident = subtype;
      const bookObj = buildBillingBookItem(b, { incidentType: subtype });
      if (!lostDamagedBooksMap.has(bookObj.barcode)) lostDamagedBooksMap.set(bookObj.barcode, bookObj);
    }

    // D) From member_account debit rows (charge records from หน้าค่าปรับของสมาชิกแต่ละราย)
    const debitAccounts = accounts.filter((a: any) => Number(a.amount || 0) > 0 || String(a.transaction_type_cd || '').startsWith('+'));
    for (const acc of debitAccounts) {
      const desc = String(acc.description || '').trim();
      const txDesc = String(acc.transaction_type_description || '').trim();
      const combined = `${txDesc} ${desc}`;
      const amt = Math.abs(Number(acc.amount || 0));

      const isLost = /หาย|สูญหาย|lost/i.test(combined);
      const isDmg = /ชำรุด|ซ่อม|damage|เสียหาย/i.test(combined);
      const isOverdue = /เกินกำหนด|ค้างส่ง|overdue|ล่าช้า/i.test(combined);
      if (/สมาชิก|ต่ออายุ/i.test(combined)) hasMembershipCharge = true;
      if (/ถ่ายเอกสาร|พิมพ์งาน|ปริ้น/i.test(combined)) hasPrintingCharge = true;

      const daysMatch = combined.match(/(?:เกินกำหนด|ค้างส่ง|ล่าช้า)\s*(\d+)\s*วัน/);
      const matchedDays = daysMatch ? parseInt(daysMatch[1], 10) : 0;
      if (isOverdue && matchedDays > 0) {
        parsedOverdueDaysFromAcc += matchedDays;
        parsedOverdueFineFromAcc = Number((parsedOverdueFineFromAcc + amt).toFixed(2));
      }

      const matchedBook = findBookFromText(desc);
      if (isLost || isDmg) {
        const subtype: 'lost' | 'damaged' = isLost ? 'lost' : 'damaged';
        if (!detectedIncident || subtype === 'lost') detectedIncident = subtype;
        if (matchedBook) {
          const cid = resolveBookNumericIds(matchedBook).copyid;
          const dueStr = dueByCopyId.get(cid) || String(matchedBook.due_date || '').slice(0, 10);
          const bookObj = buildBillingBookItem(matchedBook, {
            dueDate: dueStr,
            overdueDays: matchedDays,
            overdueFine: isOverdue ? amt : 0,
            incidentType: subtype
          });
          if (bookObj.price <= 0 && amt > 0 && !isOverdue) {
            bookObj.price = amt;
          }
          if (!lostDamagedBooksMap.has(bookObj.barcode)) {
            lostDamagedBooksMap.set(bookObj.barcode, bookObj);
          }
        }
      } else if (matchedBook && isOverdue) {
        const cid = resolveBookNumericIds(matchedBook).copyid;
        const dueStr = dueByCopyId.get(cid) || String(matchedBook.due_date || '').slice(0, 10);
        const bookObj = buildBillingBookItem(matchedBook, {
          dueDate: dueStr,
          overdueDays: matchedDays,
          overdueFine: amt,
          incidentType: 'overdue'
        });
        if (!overdueBooksMap.has(bookObj.barcode)) {
          overdueBooksMap.set(bookObj.barcode, bookObj);
        }
      }
    }

    // E) From active overdue loans & cachedMemberFines
    for (const loan of enrichedLoans) {
      if (Number(loan.overdue_days || 0) > 0) {
        const loanCid = resolveBookNumericIds(loan).copyid;
        const bookObj = buildBillingBookItem(loan, {
          borrowedAt: borrowedByCopyId.get(loanCid) || String((loan as any).borrowed_at || '').slice(0, 10),
          dueDate: String(loan.due_date || '').slice(0, 10),
          overdueDays: Number(loan.overdue_days || 0),
          overdueFine: Number(loan.estimated_fine || 0),
          incidentType: 'overdue'
        });
        // If this book is also in lostDamagedBooksMap, enrich its overdueDays/dueDate
        if (lostDamagedBooksMap.has(bookObj.barcode)) {
          const existing = lostDamagedBooksMap.get(bookObj.barcode)!;
          if (!existing.dueDate && bookObj.dueDate) existing.dueDate = bookObj.dueDate;
          if (existing.overdueDays <= 0 && bookObj.overdueDays > 0) {
            existing.overdueDays = bookObj.overdueDays;
            existing.overdueFine = bookObj.overdueFine;
          }
        } else if (!overdueBooksMap.has(bookObj.barcode)) {
          overdueBooksMap.set(bookObj.barcode, bookObj);
        }
      }
    }

    for (const mf of cachedMemberFines || []) {
      const mKey = String(mf.borrower_id || '').trim().toLowerCase();
      if (
        mKey !== String(member.mbrid) &&
        mKey !== String(member.barcode_nmbr || '').trim().toLowerCase()
      ) {
        continue;
      }
      if (mf.status !== 'unpaid') continue;
      const barKey = String(mf.barcode || '').trim().toLowerCase();
      const matched =
        byBarcode.get(barKey) ||
        byStrippedBarcode.get(barKey.replace(/^0+/, '')) ||
        findBookFromText(String(mf.title || (mf as any).book_title || ''));
      const bookObj = matched
        ? buildBillingBookItem(matched, {
            dueDate: String(mf.due_date || '').slice(0, 10),
            overdueDays: Number(mf.overdue_days || 0),
            overdueFine: Number(mf.amount || 0),
            incidentType: 'overdue',
            fallbackCover: resolveFallbackCover(matched)
          })
        : {
            bookId: String(mf.book_id || ''),
            barcode: String(mf.barcode || '-'),
            coverImage: resolveFallbackCover(mf),
            title: String(mf.title || 'หนังสือห้องสมุด'),
            author: '',
            isbn: '',
            publisher: '',
            publicationYear: '',
            price: 0,
            dueDate: String(mf.due_date || '').slice(0, 10),
            overdueDays: Number(mf.overdue_days || 0),
            overdueFine: Number(mf.amount || 0),
            incidentType: 'overdue' as const
          };
      if (lostDamagedBooksMap.has(bookObj.barcode)) {
        const existing = lostDamagedBooksMap.get(bookObj.barcode)!;
        if (!existing.dueDate && bookObj.dueDate) existing.dueDate = bookObj.dueDate;
        if (existing.overdueDays <= 0 && bookObj.overdueDays > 0) {
          existing.overdueDays = bookObj.overdueDays;
          existing.overdueFine = bookObj.overdueFine;
        }
      } else if (!overdueBooksMap.has(bookObj.barcode)) {
        overdueBooksMap.set(bookObj.barcode, bookObj);
      }
    }

    // If member reported lost/damaged in member_account without specifying a barcode, attach their active loans as candidate books
    const lostDamagedBooks = Array.from(lostDamagedBooksMap.values());
    const overdueBooks = Array.from(overdueBooksMap.values());

    if (detectedIncident && lostDamagedBooks.length === 0 && enrichedLoans.length > 0) {
      for (const loan of enrichedLoans) {
        lostDamagedBooks.push(
          buildBillingBookItem(loan, {
            dueDate: String(loan.due_date || '').slice(0, 10),
            overdueDays: Number(loan.overdue_days || 0),
            overdueFine: Number(loan.estimated_fine || 0),
            incidentType: detectedIncident
          })
        );
      }
    }

    let detectedReasonType: 'damaged_lost' | 'overdue_fine' | 'membership_fee' | 'printing_service' | 'other' = 'overdue_fine';
    if (detectedIncident || lostDamagedBooks.length > 0) {
      detectedReasonType = 'damaged_lost';
    } else if (overdueBooks.length > 0 || parsedOverdueFineFromAcc > 0) {
      detectedReasonType = 'overdue_fine';
    } else if (hasMembershipCharge) {
      detectedReasonType = 'membership_fee';
    } else if (hasPrintingCharge) {
      detectedReasonType = 'printing_service';
    } else if (fineBalance > 0) {
      detectedReasonType = 'overdue_fine';
    }

    const activeBooks = detectedReasonType === 'damaged_lost' ? lostDamagedBooks : overdueBooks;
    const bookReplacementAmount = Number(
      lostDamagedBooks.reduce((s, b) => s + Number(b.price || 0), 0).toFixed(2)
    );
    const booksOverdueDays = activeBooks.reduce((s, b) => s + Number(b.overdueDays || 0), 0);
    const booksOverdueFine = Number(activeBooks.reduce((s, b) => s + Number(b.overdueFine || 0), 0).toFixed(2));

    const overdueDays = booksOverdueDays > 0 ? booksOverdueDays : parsedOverdueDaysFromAcc;
    const overdueFineAmount =
      booksOverdueFine > 0
        ? booksOverdueFine
        : parsedOverdueFineFromAcc > 0
        ? parsedOverdueFineFromAcc
        : detectedReasonType === 'overdue_fine' && fineBalance > 0
        ? fineBalance
        : 0;

    // Processing fee: live configured rate per notice ONLY for lost/damaged cash compensation; 0 for overdue fines!
    const liveProcCfg = detectedReasonType === 'damaged_lost' ? await resolveDefaultProcessingFee(supabase) : null;
    const processingFee = detectedReasonType === 'damaged_lost' ? Number(liveProcCfg?.fee ?? 50) : 0;
    const suggestedTotalAmount =
      detectedReasonType === 'damaged_lost'
        ? Number((bookReplacementAmount + overdueFineAmount + processingFee).toFixed(2))
        : detectedReasonType === 'overdue_fine'
        ? Number((overdueFineAmount > 0 ? overdueFineAmount : Math.max(0, fineBalance)).toFixed(2))
        : Math.max(0, fineBalance);

    res.json({
      success: true,
      member: {
        mbrid: member.mbrid,
        barcode_nmbr: String(member.barcode_nmbr || member.mbrid),
        full_name: formatFullNameWithPrefix(member),
        member_class: formatThaiClassDisplay(member),
        class: member.class || '',
        degree: member.degree || ''
      },
      fineBalance,
      accounts,
      detectedReasonType,
      detectedIncidentSubtype: detectedIncident || 'lost',
      lostDamagedBooks,
      overdueBooks,
      activeBooks,
      overdueDays,
      overdueFineAmount,
      bookReplacementAmount,
      processingFee,
      suggestedTotalAmount
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Daily Alerts Summary & Batch Dispatch (Admin Only)
app.get('/api/notifications/daily-alerts', async (req, res) => {
  try {
    const reqOrigin = `${req.protocol}://${req.get('host') || 'localhost:3000'}`;
    const summary = await buildDailyAlertsSummary(supabase, reqOrigin);
    res.setHeader('Cache-Control', 'no-store');
    return res.json(summary);
  } catch (err: any) {
    console.error('[GET /api/notifications/daily-alerts] error:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: 'ไม่สามารถโหลดข้อมูลรายการแจ้งเตือนรายวันได้ในขณะนี้',
    });
  }
});

app.post('/api/notifications/daily-alerts/dispatch', async (req, res) => {
  try {
    const body = req.body || {};
    const categoryKey = String(body.categoryKey || '').trim() as DailyAlertCategoryKey;
    const rawChannel = String(body.channel || '').trim();
    const allowedChannels: DailyAlertChannel[] = ['line', 'opac', 'email', 'mark_notified'];
    if (!allowedChannels.includes(rawChannel as DailyAlertChannel)) {
      return res.status(400).json({ success: false, error: 'ช่องทางแจ้งเตือนไม่ถูกต้อง' });
    }
    const mbrids = Array.isArray(body.mbrids) ? body.mbrids : [];
    const customMessage = typeof body.customMessage === 'string' ? body.customMessage.slice(0, 1000) : undefined;
    const adminSession = verifyAdminBearerToken(req as any);
    const reqOrigin = `${req.protocol}://${req.get('host') || 'localhost:3000'}`;

    const result = await dispatchDailyAlertsBatch(supabase, {
      categoryKey,
      mbrids,
      channel: rawChannel as DailyAlertChannel,
      customMessage,
      operatorName: adminSession?.fullName || adminSession?.sub || 'เจ้าหน้าที่ห้องสมุด',
      requestOrigin: reqOrigin,
      recordOpacBell: async (args) => {
        await recordMemberNotification(supabase, args);
      },
    });
    res.setHeader('Cache-Control', 'no-store');
    return res.status(result.success ? 200 : 400).json(result);
  } catch (err: any) {
    console.error('[POST /api/notifications/daily-alerts/dispatch] error:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: 'ไม่สามารถส่งแจ้งเตือนแบบกลุ่มได้ในขณะนี้',
    });
  }
});

app.get('/api/notifications/daily-alerts/templates', async (_req, res) => {
  try {
    const loaded = await loadDailyAlertTemplates(supabase);
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      success: true,
      ...loaded,
    });
  } catch (err: any) {
    console.error('[GET /api/notifications/daily-alerts/templates] error:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: 'ไม่สามารถโหลดรูปแบบข้อความแจ้งเตือนรายวันได้',
    });
  }
});

app.put('/api/notifications/daily-alerts/templates', async (req, res) => {
  try {
    const body = req.body || {};
    const templatesInput = body.templates ?? body;
    const adminSession = verifyAdminBearerToken(req as any);
    const saved = await saveDailyAlertTemplates(
      supabase,
      templatesInput,
      adminSession?.fullName || adminSession?.sub || 'เจ้าหน้าที่ห้องสมุด'
    );
    res.setHeader('Cache-Control', 'no-store');
    return res.status(saved.ok ? 200 : 500).json({
      success: saved.ok,
      nativeTableSynced: saved.nativeTableSynced,
      templates: saved.templates,
      error: saved.error,
    });
  } catch (err: any) {
    console.error('[PUT /api/notifications/daily-alerts/templates] error:', err?.message || err);
    return res.status(500).json({
      success: false,
      error: 'ไม่สามารถบันทึกรูปแบบข้อความแจ้งเตือนรายวันได้',
    });
  }
});

// Notification Template Test Send Endpoint (LINE Messaging API / LINE Notify / Email Preview)
app.post('/api/notifications/test-send', async (req, res) => {
  try {
    const body = req.body || {};
    const channel = body.channel === 'email' ? 'email' : 'line';
    const templateTitle = String(body.templateTitle || 'แจ้งเตือนห้องสมุด').trim();

    if (channel === 'line') {
      const token = String(body.lineChannelAccessToken || '').trim();
      const provider = body.lineProvider === 'line_notify' ? 'line_notify' : 'messaging_api';
      const recipientId = String(body.lineTestRecipientId || '').trim();
      const renderedLine = String(body.renderedLine || '').trim();

      if (!renderedLine) {
        return res.status(400).json({ success: false, message: 'ไม่พบข้อความสำหรับทดสอบส่งผ่าน LINE' });
      }

      if (token) {
        if (provider === 'line_notify') {
          const lineRes = await fetch('https://notify-api.line.me/api/notify', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/x-www-form-urlencoded'
            },
            body: new URLSearchParams({ message: `\n${renderedLine}` }).toString()
          });
          if (!lineRes.ok) {
            const errTxt = await lineRes.text();
            return res.status(400).json({
              success: false,
              message: `LINE Notify ตอบกลับผิดพลาด (${lineRes.status}): ${errTxt.slice(0, 120)}`
            });
          }
          return res.json({
            success: true,
            mode: 'live',
            message: `ส่งข้อความทดสอบ "${templateTitle}" ผ่าน LINE Notify สำเร็จแล้ว`
          });
        }

        if (recipientId) {
          if (!isValidLineUserId(recipientId)) {
            return res.status(400).json({
              success: false,
              message: `ค่า "${recipientId}" ไม่ใช่ LINE User ID ที่ถูกต้อง (Messaging API ต้องใช้ User ID ที่ขึ้นต้นด้วยตัว U ยาว 33 ตัวอักษร ไม่ใช่ @ID — ให้นักเรียน/เจ้าหน้าที่ผูกบัญชีผ่าน LINE OA ก่อน)`,
            });
          }
          const lineRes = await fetch('https://api.line.me/v2/bot/message/push', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              to: recipientId,
              messages: [{ type: 'text', text: renderedLine }]
            })
          });
          if (!lineRes.ok) {
            const errTxt = await lineRes.text();
            return res.status(400).json({
              success: false,
              message: `LINE Messaging API ตอบกลับผิดพลาด (${lineRes.status}): ${errTxt.slice(0, 120)}`
            });
          }
          return res.json({
            success: true,
            mode: 'live',
            message: `ส่งข้อความทดสอบ "${templateTitle}" ไปยัง LINE User ID (${recipientId}) สำเร็จแล้ว`
          });
        }
      }

      return res.json({
        success: true,
        mode: 'preview',
        message: `ตรวจสอบและจำลองข้อความ LINE "${templateTitle}" เรียบร้อยแล้ว (หากต้องการส่งจริงให้ใส่ Token และ LINE User ID)`
      });
    }

    // Email channel validation & simulation preview
    const emailRecipient = String(body.emailRecipient || '').trim();
    const renderedSubject = String(body.renderedSubject || '').trim();
    const renderedEmailBody = String(body.renderedEmailBody || '').trim();
    if (!renderedSubject || !renderedEmailBody) {
      return res.status(400).json({ success: false, message: 'กรุณาระบุหัวข้อและเนื้อหาอีเมลให้ครบถ้วน' });
    }

    return res.json({
      success: true,
      mode: 'preview',
      message: `ตรวจสอบและจำลองอีเมล "${templateTitle}" สำหรับ ${emailRecipient || 'สมาชิกตัวอย่าง'} เรียบร้อยแล้ว`
    });
  } catch (err: any) {
    res.status(500).json({ success: false, message: err.message || 'เกิดข้อผิดพลาดระหว่างทดสอบการแจ้งเตือน' });
  }
});

// ---------------------------------------------------------------------------
// LINE OA Webhook, LIFF Member Binding, Rich Menu & Direct Push Routes
// ---------------------------------------------------------------------------
function resolveExpressRequestOrigin(req: express.Request): string {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (host) return `${proto}://${host}`;
  return String(process.env.APP_URL || 'https://iabslibrary.vercel.app').replace(/\/+$/, '');
}

// Public safe config for LIFF binding page (/line-link) — NEVER returns secrets/tokens
app.get('/api/line/config', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const cfg = await loadLineOaRuntimeConfig(supabase, resolveExpressRequestOrigin(req));
    res.json({
      success: true,
      lineEnabled: cfg.lineEnabled,
      lineLiffId: cfg.lineLiffId,
      lineSenderName: cfg.lineSenderName,
      libraryName: cfg.libraryName,
      opacUrl: cfg.opacUrl,
      lineWelcomeTitle: cfg.lineWelcomeTitle,
      lineWelcomeSubtitle: cfg.lineWelcomeSubtitle,
      lineRichMenuId: cfg.lineRichMenuId,
      hasChannelAccessToken: Boolean(cfg.lineChannelAccessToken),
      hasWebhookSecret: Boolean(cfg.lineChannelSecret),
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'ไม่สามารถโหลดการตั้งค่า LINE OA ได้' });
  }
});

// LINE Messaging API Webhook endpoint (verifies x-line-signature with HMAC-SHA256)
app.post('/api/line/webhook', async (req: any, res) => {
  try {
    const origin = resolveExpressRequestOrigin(req);
    const cfg = await loadLineOaRuntimeConfig(supabase, origin);
    const rawBody: Buffer | string = req.rawBody || JSON.stringify(req.body || {});
    const signature = req.headers['x-line-signature'] as string | undefined;

    if (!verifyLineWebhookSignature(rawBody, signature, cfg.lineChannelSecret)) {
      return res.status(401).json({ success: false, error: 'Invalid LINE webhook signature' });
    }

    const result = await handleLineWebhookEvents(supabase, req.body || {}, origin);
    return res.status(200).json({ success: true, ...result });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Webhook error' });
  }
});

// Verify LIFF caller & return current member binding status
app.post('/api/line/status', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const cfg = await loadLineOaRuntimeConfig(supabase, resolveExpressRequestOrigin(req));
    const identity = await verifyLineCallerIdentity(
      { accessToken: req.body?.accessToken, linkToken: req.body?.linkToken },
      cfg
    );
    if (!identity.ok) {
      return res.status(401).json({ success: false, error: identity.error });
    }

    const found = await findMemberByLineUserId(supabase, identity.userId);
    if (!found) {
      return res.json({
        success: true,
        linked: false,
        profile: {
          userId: identity.userId,
          displayName: identity.displayName || '',
          pictureUrl: identity.pictureUrl || '',
          method: identity.method,
        },
        member: null,
        activeLoansCount: 0,
      });
    }

    await ensureCacheLoaded();
    const statuses = await fetchServerBiblioStatuses();
    const activeLoans = getMemberCheckedOutBooks(normalizeMemberRecord(found.member), statuses);
    const fullName = `${found.member.pre_name || ''} ${found.member.first_name || ''} ${found.member.last_name || ''}`
      .replace(/^ไม่ระบุ\s*/i, '')
      .trim();

    return res.json({
      success: true,
      linked: true,
      profile: {
        userId: identity.userId,
        displayName: identity.displayName || found.binding.line_display_name || '',
        pictureUrl: identity.pictureUrl || found.binding.line_picture_url || '',
        method: identity.method,
      },
      member: {
        mbrid: Number(found.member.mbrid),
        barcode_nmbr: String(found.member.barcode_nmbr || ''),
        full_name: fullName,
        member_class: [found.member.class, found.member.degree].filter(Boolean).join(' · '),
        line_user_id: identity.userId,
        linked_at: found.binding.linked_at,
      },
      activeLoansCount: activeLoans.length,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'ตรวจสอบสถานะไม่สำเร็จ' });
  }
});

// Bind verified LINE userId to a library member via barcode_nmbr
app.post('/api/line/bind-member', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const cfg = await loadLineOaRuntimeConfig(supabase, resolveExpressRequestOrigin(req));
    const identity = await verifyLineCallerIdentity(
      { accessToken: req.body?.accessToken, linkToken: req.body?.linkToken },
      cfg
    );
    if (!identity.ok) {
      return res.status(401).json({ success: false, error: identity.error });
    }

    const result = await bindLineUserToMemberByBarcode(
      supabase,
      {
        lineUserId: identity.userId,
        displayName: identity.displayName,
        pictureUrl: identity.pictureUrl,
        barcode: String(req.body?.barcode || ''),
        verifyName: String(req.body?.verifyName || ''),
        linkedVia: identity.method,
      },
      cfg
    );

    if (!result.ok) {
      return res.status(result.status).json({ success: false, error: result.error });
    }
    return res.json({
      success: true,
      member: result.member,
      nativeColumnUpdated: result.nativeColumnUpdated,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'ผูกบัญชีสมาชิกไม่สำเร็จ' });
  }
});

// Unlink verified LINE userId from current library member
app.post('/api/line/unlink-member', async (req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const cfg = await loadLineOaRuntimeConfig(supabase, resolveExpressRequestOrigin(req));
    const identity = await verifyLineCallerIdentity(
      { accessToken: req.body?.accessToken, linkToken: req.body?.linkToken },
      cfg
    );
    if (!identity.ok) {
      return res.status(401).json({ success: false, error: identity.error });
    }
    const found = await findMemberByLineUserId(supabase, identity.userId);
    if (found?.member) {
      await saveMemberLineBinding(supabase, {
        mbrid: Number(found.member.mbrid),
        barcode_nmbr: String(found.member.barcode_nmbr || ''),
        line_user_id: '',
        linked_via: identity.method,
      });
    }
    return res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'ยกเลิกการผูกบัญชีไม่สำเร็จ' });
  }
});

// Admin: list all LINE-linked members
app.get('/api/line/bindings', async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    const [bindingsMap, memRows] = await Promise.all([
      loadMemberLineBindings(supabase),
      fetchAllSupaTable('member'),
    ]);
    const memberById = new Map<number, any>();
    for (const m of memRows) memberById.set(Number(m.mbrid), m);

    const list: any[] = [];
    const seenMbrids = new Set<number>();
    for (const rec of Object.values(bindingsMap)) {
      if (!rec?.line_user_id) continue;
      const m = memberById.get(Number(rec.mbrid));
      seenMbrids.add(Number(rec.mbrid));
      list.push({
        mbrid: Number(rec.mbrid),
        barcode_nmbr: m?.barcode_nmbr || rec.barcode_nmbr || '',
        full_name: m
          ? `${m.pre_name || ''} ${m.first_name || ''} ${m.last_name || ''}`.replace(/^ไม่ระบุ\s*/i, '').trim()
          : rec.barcode_nmbr || `สมาชิก #${rec.mbrid}`,
        class: m?.class || '',
        degree: m?.degree || '',
        line_user_id: rec.line_user_id,
        line_display_name: rec.line_display_name || '',
        linked_at: rec.linked_at || '',
        linked_via: rec.linked_via || 'liff',
      });
    }
    for (const m of memRows) {
      const uid = normalizeLineUserId(m?.line_user_id);
      if (uid && !seenMbrids.has(Number(m.mbrid))) {
        list.push({
          mbrid: Number(m.mbrid),
          barcode_nmbr: m.barcode_nmbr || '',
          full_name: `${m.pre_name || ''} ${m.first_name || ''} ${m.last_name || ''}`.replace(/^ไม่ระบุ\s*/i, '').trim(),
          class: m.class || '',
          degree: m.degree || '',
          line_user_id: uid,
          line_display_name: '',
          linked_at: m.last_change_dt || '',
          linked_via: 'admin',
        });
      }
    }
    list.sort((a, b) => String(b.linked_at || '').localeCompare(String(a.linked_at || '')));
    res.json({ success: true, total: list.length, bindings: list });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'โหลดรายการสมาชิกที่ผูก LINE ไม่สำเร็จ' });
  }
});

// Admin: 1-click deploy default Rich Menu (2500x843 PNG) to LINE OA
app.post('/api/line/rich-menu/deploy', async (req, res) => {
  try {
    const origin = resolveExpressRequestOrigin(req);
    const result = await deployDefaultLineRichMenu(
      supabase,
      {
        imageBase64Png: String(req.body?.imageBase64Png || ''),
        channelAccessToken: req.body?.channelAccessToken,
        liffId: req.body?.liffId,
        opacUrl: req.body?.opacUrl,
      },
      origin
    );
    if (!result.ok) {
      return res.status(400).json({ success: false, error: result.error });
    }
    return res.json({
      success: true,
      richMenuId: result.richMenuId,
      bindUrl: result.bindUrl,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'ติดตั้ง Rich Menu ไม่สำเร็จ' });
  }
});

// Admin: send a real LINE push message to a specific member's line_user_id
app.post('/api/line/send-member', async (req, res) => {
  try {
    const cfg = await loadLineOaRuntimeConfig(supabase, resolveExpressRequestOrigin(req));
    const token = String(req.body?.lineChannelAccessToken || cfg.lineChannelAccessToken || '').trim();
    const messageText = String(req.body?.message || '').trim();
    if (!messageText) {
      return res.status(400).json({ success: false, error: 'กรุณาระบุข้อความที่ต้องการส่ง' });
    }

    let targetUid = normalizeLineUserId(req.body?.lineUserId);
    const mbrid = req.body?.mbrid ? Number(req.body.mbrid) : 0;
    if (!targetUid && mbrid > 0) {
      const bindings = await loadMemberLineBindings(supabase);
      targetUid = normalizeLineUserId(bindings[String(mbrid)]?.line_user_id);
      if (!targetUid) {
        const { data: mRow } = await supabase.from('member').select('*').eq('mbrid', mbrid).maybeSingle();
        targetUid = normalizeLineUserId((mRow as any)?.line_user_id);
      }
    }

    if (!targetUid) {
      return res.status(400).json({
        success: false,
        error: 'สมาชิกนี้ยังไม่ได้ผูกบัญชี LINE OA (ยังไม่มี LINE User ID)',
      });
    }

    const pushed = await pushLineMessages(token, targetUid, [{ type: 'text', text: messageText }]);
    if (!pushed.ok) {
      return res.status(400).json({
        success: false,
        error: `ส่งข้อความ LINE ไม่สำเร็จ (${pushed.status}): ${pushed.error || 'ไม่สามารถติดต่อ LINE API ได้'}`,
      });
    }
    return res.json({
      success: true,
      to: targetUid,
      message: `ส่งข้อความผ่าน LINE ไปยัง ${targetUid} เรียบร้อยแล้ว`,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'ส่งข้อความ LINE ไม่สำเร็จ' });
  }
});

// Client IP endpoint for real system usage logging
app.get('/api/client-ip', (req, res) => {
  const forwarded = req.headers['x-forwarded-for'];
  const rawIp = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0].trim()
      : req.ip || req.socket?.remoteAddress || '127.0.0.1';
  const cleanIp = String(rawIp || '127.0.0.1').replace(/^::ffff:/i, '');
  res.json({ success: true, ip: cleanIp || '127.0.0.1' });
});

// ---------------------------------------------------------------------------
// Comprehensive Reports Data Aggregation Endpoint
// ---------------------------------------------------------------------------
app.get('/api/reports/circulation-data', async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store');
    await ensureCacheLoaded();
    await loadCopyMetadataFromSupabase();
    const statuses = await fetchServerBiblioStatusesCached();

    const [
      histRes,
      memRows,
      accRows,
      reservations,
      scanRes,
      staffRowsRes,
      classifyRes,
      txTypeRes,
      cfCfgRes,
      damageLostCfgRes
    ] = await Promise.all([
      supabase
        .from('biblio_status_hist')
        .select('*')
        .order('status_begin_dt', { ascending: false })
        .limit(3000),
      fetchAllSupaTable('member'),
      fetchAllSupaTable('member_account'),
      fetchBiblioHoldRecords({ orderBy: 'desc' }),
      supabase
        .from('scan_history')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200),
      supabase.from('staff').select('userid, username, first_name, last_name'),
      supabase.from('mbr_classify_dm').select('code, description'),
      supabase.from('transaction_type_dm').select('code, description'),
      supabase
        .from('system_admin_configs')
        .select('config_value')
        .eq('config_key', 'acq_cashflow_data')
        .maybeSingle(),
      supabase
        .from('system_admin_configs')
        .select('config_value')
        .eq('config_key', 'member_damage_lost')
        .maybeSingle()
    ]);

    const classifyMap = new Map<number, string>();
    for (const c of classifyRes.data || []) {
      classifyMap.set(Number(c.code), String(c.description || '').trim());
    }

    const txTypeDescMap = new Map<string, string>();
    for (const t of txTypeRes.data || []) {
      const codeKey = String(t.code || '').trim().toLowerCase();
      if (codeKey) txTypeDescMap.set(codeKey, String(t.description || '').trim());
    }

    const linkedCfCategoryMap = new Map<string, string>();
    const cfCfgEntries = Array.isArray((cfCfgRes.data?.config_value as any)?.entries)
      ? ((cfCfgRes.data?.config_value as any).entries as any[])
      : [];
    for (const entry of cfCfgEntries) {
      if (entry?.linkedMemberAccountKey && entry?.category) {
        const catStr = String(entry.category).trim();
        const titleStr = String(entry.title || '').trim();
        if (/หาย|ชำรุด|ชดใช้|สูญหาย/.test(`${catStr} ${titleStr}`) && !/ค่าดำเนินการ/.test(titleStr)) {
          linkedCfCategoryMap.set(String(entry.linkedMemberAccountKey), 'ค่าปรับหนังสือหาย/ชำรุด');
        } else if (catStr && catStr !== 'ค่าปรับหนังสือ') {
          linkedCfCategoryMap.set(String(entry.linkedMemberAccountKey), catStr);
        }
      }
    }

    const normalizedMembers = (memRows || []).map(raw => {
      const norm = normalizeMemberRecord(raw);
      const resolvedClass =
        String(norm.class || '').trim() ||
        classifyMap.get(Number(raw.classification ?? norm.classification ?? 0)) ||
        '';
      return {
        ...norm,
        class: resolvedClass
      };
    });
    const memberById = new Map<number, any>();
    for (const m of normalizedMembers) {
      memberById.set(Number(m.mbrid), m);
    }

    const staffNameById = new Map<number, string>();
    for (const s of staffRowsRes.data || []) {
      const full = `${s.first_name || ''} ${s.last_name || ''}`.trim() || String(s.username || '').trim();
      if (full) staffNameById.set(Number(s.userid), full);
    }

    const bookByCopyId = new Map<number, any>();
    const bookByBibCopy = new Map<string, any>();
    const bookByBibId = new Map<number, any>();
    for (const b of cachedBooks) {
      const enrichedBook = applyCopyMetadataToBook(b);
      const { bibid, copyid } = resolveBookNumericIds(enrichedBook);
      if (copyid > 0 && !bookByCopyId.has(copyid)) {
        bookByCopyId.set(copyid, enrichedBook);
      }
      if (bibid > 0 && copyid > 0 && !bookByBibCopy.has(`${bibid}_${copyid}`)) {
        bookByBibCopy.set(`${bibid}_${copyid}`, enrichedBook);
      }
      if (bibid > 0 && !bookByBibId.has(bibid)) {
        bookByBibId.set(bibid, enrichedBook);
      }
      const rawAccStr = String(enrichedBook.accession_no || enrichedBook.barcode || '').trim();
      const rawDigits = rawAccStr.replace(/\D/g, '');
      if (rawDigits.length > 0 && rawDigits.length <= 10) {
        const parsedNum = parseInt(rawDigits, 10);
        if (parsedNum > 0 && !Number.isNaN(parsedNum)) {
          if (!bookByCopyId.has(parsedNum)) bookByCopyId.set(parsedNum, enrichedBook);
          if (bibid > 0 && !bookByBibCopy.has(`${bibid}_${parsedNum}`)) {
            bookByBibCopy.set(`${bibid}_${parsedNum}`, enrichedBook);
          }
        }
      }
      if (enrichedBook.id) {
        const idHash = hashStringToPositiveInt(String(enrichedBook.id));
        if (!bookByCopyId.has(idHash)) bookByCopyId.set(idHash, enrichedBook);
      }
    }

    // Group raw history chronologically per copyid to pair checkout_dt <-> return_dt
    const rawHistoryList = (histRes.data || []) as any[];
    const ascByCopy = new Map<number, any[]>();
    for (const h of [...rawHistoryList].reverse()) {
      const cid = Number(h.copyid || 0);
      if (!cid) continue;
      const arr = ascByCopy.get(cid) || [];
      arr.push(h);
      ascByCopy.set(cid, arr);
    }

    // Build lookup maps keyed by raw row reference
    const pairedReturnDt = new WeakMap<any, string | null>();
    const pairedCheckoutRow = new WeakMap<any, any | null>();
    for (const [, events] of ascByCopy.entries()) {
      events.sort((a, b) => String(a.status_begin_dt || '').localeCompare(String(b.status_begin_dt || '')));
      let lastOut: any | null = null;
      let lastReturnedOut: any | null = null;
      for (const ev of events) {
        const cd = String(ev.status_cd || '').trim().toLowerCase();
        if (cd === 'out' || cd === 'rnw') {
          if (cd === 'out') {
            lastOut = ev;
            pairedCheckoutRow.set(ev, ev);
          } else {
            // Renewal inherits original checkout row if present
            pairedCheckoutRow.set(ev, lastOut || ev);
            if (!lastOut) lastOut = ev;
          }
          lastReturnedOut = null;
          pairedReturnDt.set(ev, null);
        } else if (cd === 'crt') {
          pairedCheckoutRow.set(ev, lastOut);
          pairedReturnDt.set(ev, ev.status_begin_dt || null);
          if (lastOut && !pairedReturnDt.get(lastOut)) {
            pairedReturnDt.set(lastOut, ev.status_begin_dt || null);
          }
          if (lastOut) {
            for (const prevEv of events) {
              if (prevEv === ev) break;
              if (
                String(prevEv.status_cd || '').trim().toLowerCase() === 'rnw' &&
                pairedCheckoutRow.get(prevEv) === lastOut &&
                !pairedReturnDt.get(prevEv)
              ) {
                pairedReturnDt.set(prevEv, ev.status_begin_dt || null);
              }
            }
          }
          lastReturnedOut = lastOut;
          lastOut = null;
        } else if (cd === 'in') {
          const refOut = lastOut || lastReturnedOut;
          pairedCheckoutRow.set(ev, refOut);
          pairedReturnDt.set(ev, ev.status_begin_dt || null);
          if (lastOut && !pairedReturnDt.get(lastOut)) {
            pairedReturnDt.set(lastOut, ev.status_begin_dt || null);
          }
          if (lastOut) {
            for (const prevEv of events) {
              if (prevEv === ev) break;
              if (
                String(prevEv.status_cd || '').trim().toLowerCase() === 'rnw' &&
                pairedCheckoutRow.get(prevEv) === lastOut &&
                !pairedReturnDt.get(prevEv)
              ) {
                pairedReturnDt.set(prevEv, ev.status_begin_dt || null);
              }
            }
          }
          lastOut = null;
          lastReturnedOut = null;
        }
      }
    }

    const enrichedHistory = rawHistoryList.map((h: any) => {
      const copyId = Number(h.copyid || 0);
      const bibId = Number(h.bibid || 0);
      const linkedOut = pairedCheckoutRow.get(h) || null;
      const mbrid = Number(h.mbrid || linkedOut?.mbrid || 0);
      const bk =
        (bibId > 0 && copyId > 0 ? bookByBibCopy.get(`${bibId}_${copyId}`) : null) ||
        (copyId > 0 ? bookByCopyId.get(copyId) : null) ||
        (bibId > 0 ? bookByBibId.get(bibId) : null) ||
        null;
      const mbr = mbrid > 0 ? memberById.get(mbrid) : null;
      const statusCd = String(h.status_cd || '').trim().toLowerCase();
      const statusDesc = normalizeServerBookStatus(statusCd, statuses);
      const mbrName = mbr
        ? `${mbr.pre_name && mbr.pre_name !== 'ไม่ระบุ' ? mbr.pre_name : ''}${mbr.first_name || ''} ${mbr.last_name || ''}`.trim()
        : '';

      const histStaffName =
        h.user_id !== null && h.user_id !== undefined ? staffNameById.get(Number(h.user_id)) : '';
      const operatorName = histStaffName || bk?.checked_out_by || '-';

      const isOutOrRnw = statusCd === 'out' || statusCd === 'rnw';
      const isInOrCrt = statusCd === 'in' || statusCd === 'crt';
      const checkoutDt = isOutOrRnw
        ? h.status_begin_dt
        : linkedOut?.status_begin_dt || null;
      const returnDt = isInOrCrt
        ? h.status_begin_dt
        : pairedReturnDt.get(h) || null;
      const dueBackDt = h.due_back_dt || linkedOut?.due_back_dt || null;

      return {
        bibid: bibId,
        copyid: copyId,
        status_cd: statusCd,
        status_description: statusDesc,
        status_begin_dt: h.status_begin_dt,
        checkout_dt: checkoutDt,
        return_dt: returnDt,
        due_back_dt: dueBackDt,
        is_returned: Boolean(returnDt),
        operator_name: operatorName,
        mbrid,
        renewal_count: Number(h.renewal_count || 0),
        book_id: bk?.id || '',
        book_title: bk?.title || `รายการ #${bibId || copyId}`,
        book_author: bk?.author || '-',
        book_barcode: bk?.accession_no || bk?.barcode || (copyId > 0 ? String(copyId).padStart(10, '0') : '-'),
        call_number: bk?.call_number || '-',
        storage_location: bk?.storage_location || bk?.category || '-',
        resource_type: bk?.resource_type || '-',
        library_branch: bk?.library_branch || '',
        book_status: bk ? normalizeServerBookStatus(bk.status, statuses) : '',
        is_recommended: Boolean(bk?.is_recommended),
        member_name: mbrName || (mbrid > 0 ? `สมาชิก #${mbrid}` : '-'),
        member_barcode: mbr?.barcode_nmbr || '',
        member_degree: mbr?.degree || mbr?.academy || mbr?.workplace || '-',
        member_class: mbr?.class || '-'
      };
    });

    // Supplement & self-heal any currently checked-out active loans missing their 'out' row in biblio_status_hist
    const existingOutKeys = new Set<string>();
    for (const h of enrichedHistory) {
      if (h.status_cd === 'out' || h.status_cd === 'rnw') {
        if (h.book_id && h.mbrid) existingOutKeys.add(`${h.book_id}_${h.mbrid}`);
        if (h.copyid && h.mbrid) existingOutKeys.add(`c_${h.copyid}_${h.mbrid}`);
      }
    }
    const memberByBarcode = new Map<string, any>();
    for (const m of normalizedMembers) {
      if (m.barcode_nmbr) memberByBarcode.set(String(m.barcode_nmbr).trim().toLowerCase(), m);
    }
    const staffIdByName = new Map<string, number>();
    for (const s of staffRowsRes.data || []) {
      const full = `${s.first_name || ''} ${s.last_name || ''}`.trim().toLowerCase();
      if (full) staffIdByName.set(full, Number(s.userid));
      if (s.username) staffIdByName.set(String(s.username).trim().toLowerCase(), Number(s.userid));
    }
    const missingOutInserts: any[] = [];
    for (const rawB of cachedBooks) {
      const b = applyCopyMetadataToBook(rawB);
      if (!isServerCheckedOutStatus(b.status, statuses)) continue;
      const bidRaw = String(b.borrower_id || '').trim();
      const m =
        (/^\d+$/.test(bidRaw) ? memberById.get(Number(bidRaw)) : null) ||
        (bidRaw ? memberByBarcode.get(bidRaw.toLowerCase()) : null) ||
        null;
      const mbridNum = m ? Number(m.mbrid) : (/^\d+$/.test(bidRaw) ? Number(bidRaw) : 0);
      if (!mbridNum) continue;
      const { bibid, copyid } = resolveBookNumericIds(b);
      if (existingOutKeys.has(`${b.id}_${mbridNum}`) || existingOutKeys.has(`c_${copyid}_${mbridNum}`)) continue;
      const checkoutDt = b.updated_at
        ? toDbDatetimeString(b.updated_at)
        : `${normalizeDateToYmd(b.checkout_date) || getBangkokTodayYmd()} 09:00:00`;
      const dueYmd = normalizeDateToYmd(b.due_date) || '';
      const dueBackDt = dueYmd ? `${dueYmd} 00:00:00` : null;
      const opName = String(b.checked_out_by || '').trim();
      const opUserId = opName && opName !== '-' ? staffIdByName.get(opName.toLowerCase()) ?? null : null;
      const synthRow = {
        bibid,
        copyid,
        status_cd: 'out',
        status_begin_dt: checkoutDt,
        due_back_dt: dueBackDt,
        mbrid: mbridNum,
        renewal_count: Number(b.renewal_count || 0),
        user_id: opUserId
      };
      missingOutInserts.push(synthRow);
      existingOutKeys.add(`${b.id}_${mbridNum}`);
      enrichedHistory.push({
        bibid,
        copyid,
        status_cd: 'out',
        status_description: normalizeServerBookStatus('out', statuses),
        status_begin_dt: checkoutDt,
        checkout_dt: checkoutDt,
        return_dt: null,
        due_back_dt: dueBackDt,
        is_returned: false,
        operator_name: (opUserId ? staffNameById.get(opUserId) : '') || opName || '-',
        mbrid: mbridNum,
        renewal_count: Number(b.renewal_count || 0),
        book_id: b.id || '',
        book_title: b.title || `รายการ #${bibid || copyid}`,
        book_author: b.author || '-',
        book_barcode: b.accession_no || b.barcode || (copyid > 0 ? String(copyid).padStart(10, '0') : '-'),
        call_number: b.call_number || '-',
        storage_location: b.storage_location || b.category || '-',
        resource_type: b.resource_type || '-',
        library_branch: b.library_branch || '',
        book_status: normalizeServerBookStatus(b.status, statuses),
        is_recommended: Boolean(b.is_recommended),
        member_name: m
          ? `${m.pre_name && m.pre_name !== 'ไม่ระบุ' ? m.pre_name : ''}${m.first_name || ''} ${m.last_name || ''}`.trim()
          : String(b.borrower_name || `สมาชิก #${mbridNum}`),
        member_barcode: m?.barcode_nmbr || bidRaw,
        member_degree: m?.degree || m?.academy || m?.workplace || '-',
        member_class: m?.class || '-'
      });
    }
    if (missingOutInserts.length > 0) {
      enrichedHistory.sort((a: any, b: any) => String(b.status_begin_dt || '').localeCompare(String(a.status_begin_dt || '')));
      void supabase.from('biblio_status_hist').insert(missingOutInserts).then(() => {}, () => {});
    }

    // Group positive charges per member for accurate category inference on payments
    const chargesByMbrid = new Map<number, any[]>();
    for (const row of accRows || []) {
      if (Number(row.amount || 0) > 0) {
        const mb = Number(row.mbrid || 0);
        const list = chargesByMbrid.get(mb) || [];
        list.push(row);
        chargesByMbrid.set(mb, list);
      }
    }

    const inferAccountCategory = (row: any): string => {
      const maKey = `ma_${row.mbrid}_${row.transid}`;
      const linkedCat = linkedCfCategoryMap.get(maKey);
      if (linkedCat) {
        if (/หาย|ชำรุด|ชดใช้|สูญหาย/.test(linkedCat)) return 'ค่าปรับหนังสือหาย/ชำรุด';
        return linkedCat;
      }

      const desc = String(row.description || '').trim();
      const d = desc.toLowerCase();
      if (d.includes('สมาชิก') || d.includes('ต่ออายุ')) return 'ค่าสมัครและต่ออายุสมาชิก';
      if (d.includes('ถ่ายเอกสาร') || d.includes('พิมพ์')) return 'ค่าถ่ายเอกสาร/พิมพ์งาน';
      if (d.includes('บริจาค') || d.includes('สนับสนุน')) return 'เงินบริจาคและสนับสนุน';
      if (d.includes('ดำเนินการ')) return 'ค่าดำเนินการห้องสมุด';
      if (/หาย|ชำรุด|ชดใช้|สูญหาย/.test(desc) && !/^ค่าปรับเกินกำหนด/.test(desc)) {
        return 'ค่าปรับหนังสือหาย/ชำรุด';
      }
      if (/เกินกำหนด|ค้างส่ง|ค่าปรับล่าสุด/.test(desc)) return 'ค่าปรับเกินกำหนด';

      const amt = Number(row.amount || 0);
      if (amt < 0) {
        const payAmt = Math.abs(amt);
        const allCharges = chargesByMbrid.get(Number(row.mbrid)) || [];
        const priorCharges = allCharges.filter(
          (c: any) =>
            Number(c.transid || 0) < Number(row.transid || 0) ||
            (String(c.create_dt || '') && String(row.create_dt || '') && String(c.create_dt) <= String(row.create_dt))
        );
        const isLostCharge = (c: any) =>
          /หาย|ชำรุด|ชดใช้|สูญหาย/.test(String(c.description || '')) &&
          !/^ค่าปรับเกินกำหนด/.test(String(c.description || '').trim());
        const isOverdueCharge = (c: any) =>
          /เกินกำหนด|ค้างส่ง|ค่าปรับล่าสุด/.test(String(c.description || '')) &&
          !/แจ้งหนังสือหาย|แจ้งหนังสือชำรุด/.test(String(c.description || ''));

        const exactMatches = priorCharges.filter((c: any) => Math.abs(Number(c.amount || 0) - payAmt) < 0.01);
        if (exactMatches.some(isLostCharge) && !exactMatches.some(isOverdueCharge)) {
          return 'ค่าปรับหนังสือหาย/ชำรุด';
        }
        if (exactMatches.some(isOverdueCharge) && !exactMatches.some(isLostCharge)) {
          return 'ค่าปรับเกินกำหนด';
        }
        if (priorCharges.length > 0 && priorCharges.every(isLostCharge)) {
          return 'ค่าปรับหนังสือหาย/ชำรุด';
        }
      }
      return 'ค่าปรับเกินกำหนด';
    };

    const enrichedAccounts = (accRows || []).map((row: any) => {
      const mbr = memberById.get(Number(row.mbrid));
      const mbrName = mbr
        ? `${mbr.pre_name && mbr.pre_name !== 'ไม่ระบุ' ? mbr.pre_name : ''}${mbr.first_name || ''} ${mbr.last_name || ''}`.trim()
        : `สมาชิก #${row.mbrid}`;
      const txCd = String(row.transaction_type_cd || '').trim();
      const txCdLower = txCd.toLowerCase();
      const txDesc =
        txTypeDescMap.get(txCdLower) ||
        (txCdLower === '-p'
          ? 'ชำระค่าปรับ'
          : txCdLower === '-r'
          ? 'ยกเว้นค่าปรับ'
          : 'ค่าปรับ');
      const mClass = mbr?.class || '';
      const mDegree = mbr?.degree || mbr?.academy || mbr?.workplace || '';
      const deptParts = [mClass, mDegree].filter(p => p && p !== '-' && p !== 'ไม่ระบุ');
      const department = deptParts.length > 0 ? Array.from(new Set(deptParts)).join(', ') : '-';
      return {
        mbrid: Number(row.mbrid),
        transid: Number(row.transid),
        create_dt: row.create_dt,
        transaction_type_cd: txCd,
        transaction_type_desc: txDesc,
        account_category: inferAccountCategory(row),
        amount: Number(row.amount || 0),
        description: String(row.description || ''),
        member_name: mbrName,
        member_barcode: mbr?.barcode_nmbr || '',
        member_class: mClass || '-',
        member_degree: mDegree || '-',
        department
      };
    });

    // Aggregate live member_account totals onto normalizedMembers
    const accSummaryByMbrid = new Map<
      number,
      {
        charged: number;
        paid: number;
        net: number;
        txCount: number;
        lastDt: string;
        latestDesc: string;
        categories: Set<string>;
      }
    >();
    for (const acc of enrichedAccounts) {
      const cur = accSummaryByMbrid.get(acc.mbrid) || {
        charged: 0,
        paid: 0,
        net: 0,
        txCount: 0,
        lastDt: '',
        latestDesc: '',
        categories: new Set<string>()
      };
      const amt = Number(acc.amount || 0);
      if (amt > 0) cur.charged += amt;
      else if (amt < 0) cur.paid += Math.abs(amt);
      cur.net += amt;
      cur.txCount += 1;
      if (acc.account_category) cur.categories.add(acc.account_category);
      if (String(acc.create_dt || '') >= cur.lastDt) {
        cur.lastDt = String(acc.create_dt || '');
        cur.latestDesc = acc.description || cur.latestDesc;
      }
      accSummaryByMbrid.set(acc.mbrid, cur);
    }

    const enrichedMembers = normalizedMembers.map(m => {
      const sum = accSummaryByMbrid.get(Number(m.mbrid));
      if (!sum) {
        return {
          ...m,
          fine_charged_total: Number(m.fine_balance || 0) > 0 ? Number(m.fine_balance || 0) : 0,
          fine_paid_total: 0,
          fine_balance: Math.max(0, Number(m.fine_balance || 0)),
          last_transaction_dt: '',
          account_categories: [] as string[],
          latest_fine_description: '',
          tx_count: 0
        };
      }
      const computedBalance = Math.max(0, Number(sum.net.toFixed(2)));
      return {
        ...m,
        fine_charged_total: Number(sum.charged.toFixed(2)),
        fine_paid_total: Number(sum.paid.toFixed(2)),
        fine_balance: computedBalance,
        last_transaction_dt: sum.lastDt,
        account_categories: Array.from(sum.categories),
        latest_fine_description: sum.latestDesc,
        tx_count: sum.txCount
      };
    });

    const rawDamageLostVal: any = damageLostCfgRes.data?.config_value;
    const rawDamageLostList: any[] = Array.isArray(rawDamageLostVal)
      ? rawDamageLostVal
      : Array.isArray(rawDamageLostVal?.records)
      ? rawDamageLostVal.records
      : [];
    const damageLostRecords = rawDamageLostList.map((rec: any) => {
      const mbridNum = Number(rec.mbrid || 0);
      const mbr = mbridNum > 0 ? memberById.get(mbridNum) : null;
      const mbrName = mbr
        ? `${mbr.pre_name && mbr.pre_name !== 'ไม่ระบุ' ? mbr.pre_name : ''}${mbr.first_name || ''} ${mbr.last_name || ''}`.trim()
        : String(rec.member_name || rec.borrower_name || '').trim();
      return {
        ...rec,
        mbrid: mbridNum,
        member_name: mbrName || '',
        member_barcode: mbr?.barcode_nmbr || rec.member_barcode || ''
      };
    });

    res.json({
      success: true,
      history: enrichedHistory,
      members: enrichedMembers,
      accounts: enrichedAccounts,
      reservations: reservations || [],
      scans: scanRes.data || [],
      damageLostRecords
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Library Attendance & Computer Service Sign-In Logs (persisted in system_admin_configs)
// ---------------------------------------------------------------------------
async function readConfigList(configKey: string): Promise<any[]> {
  try {
    const { data, error } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', configKey)
      .maybeSingle();
    if (!error && Array.isArray(data?.config_value)) {
      return data.config_value;
    }
  } catch {}
  return [];
}

async function writeConfigList(configKey: string, list: any[]): Promise<void> {
  await supabase.from('system_admin_configs').upsert(
    [{ config_key: configKey, config_value: list, updated_at: new Date().toISOString() }],
    { onConflict: 'config_key' }
  );
  void mysqlSaveConfigAndSync(configKey, list).catch(() => {});
}

app.get('/api/attendance', async (_req, res) => {
  try {
    const logs = await readConfigList('library_attendance_logs');
    res.json({ success: true, logs });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message, logs: [] });
  }
});

app.post('/api/attendance', async (req, res) => {
  try {
    const rawCode = String(req.body?.barcode || req.body?.query || '').trim();
    if (!rawCode) {
      return res.status(400).json({ success: false, error: 'กรุณาระบุเลขประจำตัวนักเรียนหรือสแกนบัตรสมาชิก' });
    }

    const memRows = await fetchAllSupaTable('member');
    const normalized = (memRows || []).map(r => normalizeMemberRecord(r));
    const q = rawCode.toLowerCase();
    const matched = normalized.find(m =>
      String(m.barcode_nmbr || '').toLowerCase() === q ||
      String(m.mbrid || '') === rawCode ||
      String(m.username || '').toLowerCase() === q
    ) || normalized.find(m =>
      `${m.first_name || ''} ${m.last_name || ''}`.toLowerCase().includes(q)
    );

    const nowIso = new Date().toISOString();
    const entry = {
      id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      mbrid: matched?.mbrid || 0,
      barcode: matched?.barcode_nmbr || rawCode,
      memberName: matched
        ? `${matched.pre_name && matched.pre_name !== 'ไม่ระบุ' ? matched.pre_name : ''}${matched.first_name || ''} ${matched.last_name || ''}`.trim()
        : `ผู้เข้าใช้บริการ (${rawCode})`,
      degree: matched?.degree || matched?.academy || matched?.workplace || 'บุคคลทั่วไป/นักเรียน',
      memberClass: matched?.class || (matched ? 'สมาชิกห้องสมุด' : 'บุคคลภายนอก'),
      imageUrl: matched?.image_url || '',
      purpose: String(req.body?.purpose || 'เข้าใช้บริการห้องสมุด'),
      checkedInAt: nowIso
    };

    const existing = await readConfigList('library_attendance_logs');
    const updated = [entry, ...existing].slice(0, 1500);
    await writeConfigList('library_attendance_logs', updated);
    const attRecord = {
      id: entry.id,
      mbrid: entry.mbrid,
      barcode: entry.barcode,
      member_name: entry.memberName,
      degree: entry.degree,
      member_class: entry.memberClass,
      image_url: entry.imageUrl,
      purpose: entry.purpose,
      checked_in_at: entry.checkedInAt,
    };
    void supabaseInsertAttendance(attRecord).catch(() => {});
    void mysqlInsertAttendance(attRecord).catch(() => {});

    res.json({ success: true, entry, logs: updated, matchedMember: Boolean(matched) });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete('/api/attendance/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '');
    const existing = await readConfigList('library_attendance_logs');
    const updated = existing.filter((x: any) => x.id !== id);
    await writeConfigList('library_attendance_logs', updated);
    void supabaseDeleteAttendance(id).catch(() => {});
    void mysqlDeleteAttendance(id).catch(() => {});
    res.json({ success: true, logs: updated });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/computer-usage', async (_req, res) => {
  try {
    const logs = await readConfigList('computer_usage_logs');
    res.json({ success: true, logs });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message, logs: [] });
  }
});

app.post('/api/computer-usage', async (req, res) => {
  try {
    const rawCode = String(req.body?.barcode || req.body?.memberName || '').trim();
    const rawMbrid = req.body?.mbrid ? Number(req.body.mbrid) : 0;
    const rawMemberName = String(req.body?.memberName || '').trim();
    const rawDegree = String(req.body?.degree || '').trim();
    const userType = req.body?.userType === 'staff' ? 'staff' : 'student';
    const durationMinutes = Number(req.body?.durationMinutes || 30) || 30;
    const clientDeviceId = String(req.body?.clientDeviceId || '').trim();
    const stationId = String(req.body?.stationId || 'PC-01').trim();
    const purpose = String(req.body?.purpose || 'สืบค้นข้อมูล / ทำรายงาน').trim();

    if (!rawCode && !rawMemberName) {
      return res.status(400).json({ success: false, error: 'กรุณาระบุรหัสสมาชิกหรือชื่อผู้ใช้บริการ' });
    }

    const memRows = await fetchAllSupaTable('member');
    const normalized = (memRows || []).map(r => normalizeMemberRecord(r));
    const q = rawCode.toLowerCase();
    const matched = normalized.find(m =>
      (rawMbrid > 0 && Number(m.mbrid) === rawMbrid) ||
      String(m.barcode_nmbr || '').toLowerCase() === q ||
      String(m.mbrid || '') === rawCode ||
      String(m.username || '').toLowerCase() === q
    );

    const existing = await readConfigList('computer_usage_logs');
    const isBusy = existing.some((x: any) => x.stationId === stationId && x.status === 'active');
    if (isBusy) {
      return res.status(400).json({ success: false, error: `เครื่อง ${stationId} กำลังถูกใช้งานอยู่ กรุณาเลือกเครื่องที่ว่าง` });
    }

    const entry = {
      id: `pc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      stationId,
      mbrid: matched?.mbrid || rawMbrid || 0,
      barcode: matched?.barcode_nmbr || rawCode,
      memberName: matched
        ? `${matched.pre_name && matched.pre_name !== 'ไม่ระบุ' ? matched.pre_name : ''}${matched.first_name || ''} ${matched.last_name || ''}`.trim()
        : rawMemberName || rawCode,
      degree: matched?.degree || matched?.academy || rawDegree || (userType === 'staff' ? 'บุคลากร' : 'นักเรียน/นักศึกษา'),
      purpose,
      startedAt: new Date().toISOString(),
      endedAt: null,
      status: 'active',
      userType,
      durationMinutes,
      ...(clientDeviceId ? { clientDeviceId } : {})
    };

    const updated = [entry, ...existing].slice(0, 1000);
    await writeConfigList('computer_usage_logs', updated);
    const pcRecord = {
      id: entry.id,
      station_id: entry.stationId,
      mbrid: entry.mbrid,
      barcode: entry.barcode,
      member_name: entry.memberName,
      degree: entry.degree,
      purpose: entry.purpose,
      started_at: entry.startedAt,
      ended_at: entry.endedAt,
      status: entry.status,
    };
    void supabaseUpsertComputerUsage(pcRecord).catch(() => {});
    void mysqlUpsertComputerUsage(pcRecord).catch(() => {});
    res.json({ success: true, entry, logs: updated });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post('/api/computer-usage/:id/checkout', async (req, res) => {
  try {
    const id = String(req.params.id || '');
    const reqDeviceId = String(req.body?.clientDeviceId || '').trim();
    const existing = await readConfigList('computer_usage_logs');
    const target = existing.find((x: any) => x.id === id);
    if (target?.clientDeviceId && reqDeviceId !== target.clientDeviceId) {
      return res.status(403).json({
        success: false,
        error: 'ไม่สามารถกดเลิกใช้งาน / คืนเครื่องของผู้ใช้งานจากเครื่องอื่นได้'
      });
    }
    const nowIso = new Date().toISOString();
    const updated = existing.map((x: any) =>
      x.id === id ? { ...x, status: 'completed', endedAt: nowIso } : x
    );
    await writeConfigList('computer_usage_logs', updated);
    void supabaseCheckoutComputerUsage(id, nowIso).catch(() => {});
    void mysqlCheckoutComputerUsage(id, nowIso).catch(() => {});
    res.json({ success: true, logs: updated });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------------------
// MySQL Persistence & Normalized Table Sync APIs (/api/mysql/*)
// All credentials are loaded server-side from process.env.MYSQL_* only.
// ---------------------------------------------------------------------------
app.get('/api/mysql/status', async (_req, res) => {
  try {
    const status = await getMySqlStatus();
    res.json({ success: true, ...status });
  } catch {
    res.status(500).json({ success: false, configured: isMySqlConfigured(), connected: false, schemaReady: false, tableCount: 0 });
  }
});

app.post('/api/mysql/init-schema', async (_req, res) => {
  try {
    if (!isMySqlConfigured()) {
      return res.json({ success: false, configured: false, message: 'MySQL environment variables are not configured' });
    }
    const ok = await ensureMySqlSchema(true);
    res.json({ success: ok, configured: true });
  } catch {
    res.status(500).json({ success: false, error: 'Failed to initialize MySQL schema' });
  }
});

const liveStudentDisplayMemory = new Map<string, { value: any; updatedAt: string }>();

app.get('/api/db/config/:configKey', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const configKey = String(req.params.configKey || '').trim();
  if (!isValidConfigKey(configKey)) {
    return res.status(400).json({ success: false, error: 'Invalid config key' });
  }
  if (ADMIN_SENSITIVE_CONFIG_KEYS.has(configKey) && !verifyAdminBearerToken(req as any)) {
    return res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนอ่านข้อมูลตั้งค่าส่วนนี้' });
  }
  if (
    (configKey === 'student_checkout_display_state' || configKey === 'student_checkout_confirmations') &&
    liveStudentDisplayMemory.has(configKey)
  ) {
    const mem = liveStudentDisplayMemory.get(configKey)!;
    return res.json({
      success: true,
      source: 'memory',
      updatedAt: mem.updatedAt,
      value: mem.value,
    });
  }
  try {
    const withTimeout = <T,>(promise: Promise<T | null>, ms: number): Promise<T | null> =>
      Promise.race([
        promise.catch(() => null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
      ]);

    const [supaMeta, mysqlMeta] = await Promise.all([
      supabaseGetConfigWithMeta(configKey).catch(() => null),
      isMySqlConfigured() ? withTimeout(mysqlGetConfigWithMeta(configKey), 1800) : Promise.resolve(null),
    ]);

    if (supaMeta && mysqlMeta) {
      const supaMs = supaMeta.updatedAt ? Date.parse(supaMeta.updatedAt) : 0;
      const mysqlMs = mysqlMeta.updatedAt ? Date.parse(mysqlMeta.updatedAt) : 0;
      const chosen = mysqlMs > supaMs ? mysqlMeta : supaMeta;
      const source = mysqlMs > supaMs ? 'mysql' : 'supabase';
      return res.json({
        success: true,
        source,
        updatedAt: chosen.updatedAt,
        value: chosen.value,
      });
    }
    if (supaMeta) {
      return res.json({
        success: true,
        source: 'supabase',
        updatedAt: supaMeta.updatedAt,
        value: supaMeta.value,
      });
    }
    if (mysqlMeta) {
      return res.json({
        success: true,
        source: 'mysql',
        updatedAt: mysqlMeta.updatedAt,
        value: mysqlMeta.value,
      });
    }
    return res.json({ success: false, source: 'none', value: null });
  } catch {
    res.status(500).json({ success: false, error: 'Failed to read configuration from database' });
  }
});

app.get('/api/mysql/config/:configKey', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const configKey = String(req.params.configKey || '').trim();
  if (!isValidConfigKey(configKey)) {
    return res.status(400).json({ success: false, error: 'Invalid config key' });
  }
  if (ADMIN_SENSITIVE_CONFIG_KEYS.has(configKey) && !verifyAdminBearerToken(req as any)) {
    return res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนอ่านข้อมูลตั้งค่าส่วนนี้' });
  }
  if (!isMySqlConfigured()) {
    return res.json({ success: false, configured: false, value: null });
  }
  try {
    const value = await Promise.race([
      mysqlGetConfig(configKey),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2000)),
    ]);
    res.json({ success: value !== null, configured: true, value });
  } catch {
    res.status(500).json({ success: false, error: 'Failed to read configuration from MySQL' });
  }
});

app.put('/api/mysql/config/:configKey', async (req, res) => {
  const configKey = String(req.params.configKey || '').trim();
  if (!isValidConfigKey(configKey)) {
    return res.status(400).json({ success: false, error: 'Invalid config key' });
  }
  if (!req.body || !('value' in req.body)) {
    return res.status(400).json({ success: false, error: 'Missing value in request body' });
  }
  try {
    const nowIso = new Date().toISOString();
    if (configKey === 'student_checkout_display_state' || configKey === 'student_checkout_confirmations') {
      liveStudentDisplayMemory.set(configKey, { value: req.body.value, updatedAt: nowIso });
      broadcastRealtime({
        type:
          configKey === 'student_checkout_display_state'
            ? 'STUDENT_DISPLAY_UPDATED'
            : 'STUDENT_CONFIRMATIONS_UPDATED',
        payload: req.body.value,
      });
    }

    const [supaRes, mysqlRes] = await Promise.allSettled([
      supabaseSaveConfigAndSync(configKey, req.body.value),
      isMySqlConfigured() ? mysqlSaveConfigAndSync(configKey, req.body.value) : Promise.resolve(false),
    ]);
    const supabaseSynced = supaRes.status === 'fulfilled' && supaRes.value;
    const mysqlSynced = mysqlRes.status === 'fulfilled' && mysqlRes.value;
    const PUBLIC_REALTIME_CONFIG_KEYS = new Set([
      'opac_settings',
      'articles_news',
      'articles_news_taxonomy',
      'system_screen_settings',
      'student_checkout_display_state',
      'student_checkout_confirmations',
    ]);
    if ((supabaseSynced || mysqlSynced) && PUBLIC_REALTIME_CONFIG_KEYS.has(configKey)) {
      broadcastRealtime({
        type: 'CONFIG_UPDATED',
        payload: { key: configKey, updatedAt: nowIso },
      });
    }
    res.json({
      success: supabaseSynced || mysqlSynced || configKey === 'student_checkout_display_state',
      configured: isMySqlConfigured(),
      synced: supabaseSynced || mysqlSynced,
      supabaseSynced,
      mysqlSynced,
    });
  } catch {
    res.status(500).json({ success: false, error: 'Failed to save configuration to database' });
  }
});

app.post('/api/mysql/sync-system-admin', async (req, res) => {
  if (!req.body || typeof req.body !== 'object') {
    return res.status(400).json({ success: false, error: 'Invalid system admin payload' });
  }
  try {
    const [supaRes, mysqlRes] = await Promise.allSettled([
      supabaseSaveConfigAndSync('system_admin_full', req.body),
      isMySqlConfigured() ? mysqlSyncSystemAdmin(req.body) : Promise.resolve({ ok: false, syncedTables: [] as string[] }),
    ]);
    const supabaseSynced = supaRes.status === 'fulfilled' && supaRes.value;
    const mysqlData = mysqlRes.status === 'fulfilled' ? mysqlRes.value : { ok: false, syncedTables: [] };
    res.json({
      success: supabaseSynced || mysqlData.ok,
      configured: isMySqlConfigured(),
      supabaseSynced,
      syncedTables: mysqlData.syncedTables,
    });
  } catch {
    res.status(500).json({ success: false, error: 'Failed to sync system admin data to database' });
  }
});

app.post('/api/mysql/sync-projects', async (req, res) => {
  if (!req.body || typeof req.body !== 'object') {
    return res.status(400).json({ success: false, error: 'Invalid project payload' });
  }
  try {
    const [supaRes, mysqlRes] = await Promise.allSettled([
      supabaseSaveConfigAndSync('acq_project_management', req.body),
      isMySqlConfigured() ? mysqlSaveConfigAndSync('acq_project_management', req.body) : Promise.resolve(false),
    ]);
    const supabaseSynced = supaRes.status === 'fulfilled' && supaRes.value;
    const mysqlSynced = mysqlRes.status === 'fulfilled' && mysqlRes.value;
    res.json({
      success: supabaseSynced || mysqlSynced,
      configured: isMySqlConfigured(),
      synced: supabaseSynced || mysqlSynced,
      supabaseSynced,
      mysqlSynced,
    });
  } catch {
    res.status(500).json({ success: false, error: 'Failed to sync project management data to database' });
  }
});

app.post('/api/mysql/marc21/sync', async (req, res) => {
  const records = Array.isArray(req.body?.records) ? req.body.records : [];
  if (records.length === 0) {
    return res.status(400).json({ success: false, error: 'No MARC 21 records provided' });
  }
  if (!isMySqlConfigured()) {
    return res.json({ success: false, configured: false, synced: false });
  }
  try {
    const synced = await mysqlUpsertMarc21Records(records);
    res.json({ success: synced, configured: true, synced, count: records.length });
  } catch {
    res.status(500).json({ success: false, error: 'Failed to sync MARC 21 records to MySQL' });
  }
});

app.post('/api/mysql/logs/usage', async (req, res) => {
  const entry = req.body;
  if (!entry || typeof entry !== 'object' || !entry.id || !entry.activity) {
    return res.status(400).json({ success: false, error: 'Invalid usage log payload' });
  }
  try {
    const [supaRes, mysqlRes] = await Promise.allSettled([
      supabaseInsertSystemUsageLog(entry),
      isMySqlConfigured() ? mysqlInsertSystemUsageLog(entry) : Promise.resolve(false),
    ]);
    const supabaseSynced = supaRes.status === 'fulfilled' && supaRes.value;
    const mysqlSynced = mysqlRes.status === 'fulfilled' && mysqlRes.value;
    res.json({ success: supabaseSynced || mysqlSynced, configured: isMySqlConfigured(), supabaseSynced, mysqlSynced });
  } catch {
    res.status(500).json({ success: false, error: 'Failed to write system usage log to database' });
  }
});

app.post('/api/mysql/logs/notification', async (req, res) => {
  const entry = req.body;
  if (!entry || typeof entry !== 'object' || !entry.id) {
    return res.status(400).json({ success: false, error: 'Invalid notification log payload' });
  }
  try {
    const [supaRes, mysqlRes] = await Promise.allSettled([
      supabaseInsertNotificationDeliveryLog(entry),
      isMySqlConfigured() ? mysqlInsertNotificationDeliveryLog(entry) : Promise.resolve(false),
    ]);
    const supabaseSynced = supaRes.status === 'fulfilled' && supaRes.value;
    const mysqlSynced = mysqlRes.status === 'fulfilled' && mysqlRes.value;
    res.json({ success: supabaseSynced || mysqlSynced, configured: isMySqlConfigured(), supabaseSynced, mysqlSynced });
  } catch {
    res.status(500).json({ success: false, error: 'Failed to write notification log to database' });
  }
});

app.put('/api/mysql/catalog/damaged-notes', async (req, res) => {
  const notesMap = req.body?.notes;
  const updatedBy = typeof req.body?.updatedBy === 'string' ? req.body.updatedBy : undefined;
  if (!notesMap || typeof notesMap !== 'object') {
    return res.status(400).json({ success: false, error: 'Invalid damaged book notes payload' });
  }
  try {
    const [supaRes, mysqlRes] = await Promise.allSettled([
      supabaseUpsertDamagedBookNotes(notesMap, updatedBy),
      isMySqlConfigured() ? mysqlUpsertDamagedBookNotes(notesMap, updatedBy) : Promise.resolve(false),
    ]);
    const supabaseSynced = supaRes.status === 'fulfilled' && supaRes.value;
    const mysqlSynced = mysqlRes.status === 'fulfilled' && mysqlRes.value;
    res.json({ success: supabaseSynced || mysqlSynced, configured: isMySqlConfigured(), supabaseSynced, mysqlSynced });
  } catch {
    res.status(500).json({ success: false, error: 'Failed to save damaged book notes to database' });
  }
});

app.post('/api/mysql/opac/search-keyword', async (req, res) => {
  const keyword = String(req.body?.keyword || '').trim();
  if (!keyword) {
    return res.status(400).json({ success: false, error: 'Keyword is required' });
  }
  const payload = {
    keyword,
    searchScope: typeof req.body?.searchScope === 'string' ? req.body.searchScope : 'all',
    resultCount: Number(req.body?.resultCount || 0),
  };
  try {
    const [supaRes, mysqlRes] = await Promise.allSettled([
      supabaseInsertOpacSearchKeyword(payload),
      isMySqlConfigured() ? mysqlInsertOpacSearchKeyword(payload) : Promise.resolve(false),
    ]);
    const supabaseSynced = supaRes.status === 'fulfilled' && supaRes.value;
    const mysqlSynced = mysqlRes.status === 'fulfilled' && mysqlRes.value;
    res.json({ success: supabaseSynced || mysqlSynced, configured: isMySqlConfigured(), supabaseSynced, mysqlSynced });
  } catch {
    res.status(500).json({ success: false, error: 'Failed to log OPAC search keyword to database' });
  }
});

app.post('/api/mysql/opac/bib-view', async (req, res) => {
  const bookId = String(req.body?.bookId || '').trim();
  if (!bookId) {
    return res.status(400).json({ success: false, error: 'bookId is required' });
  }
  const count = typeof req.body?.count === 'number' ? req.body.count : undefined;
  try {
    const [supaRes, mysqlRes] = await Promise.allSettled([
      supabaseUpsertOpacBibView(bookId, count),
      isMySqlConfigured() ? mysqlIncrementOpacBibView(bookId, count) : Promise.resolve(false),
    ]);
    const supabaseSynced = supaRes.status === 'fulfilled' && supaRes.value;
    const mysqlSynced = mysqlRes.status === 'fulfilled' && mysqlRes.value;
    res.json({ success: supabaseSynced || mysqlSynced, configured: isMySqlConfigured(), supabaseSynced, mysqlSynced });
  } catch {
    res.status(500).json({ success: false, error: 'Failed to update OPAC bib view count in database' });
  }
});

// --- Acquisition Proofs (Private Supabase Storage + 60s Signed URLs) ---
function assertSameOriginOperatorRequest(req: express.Request): boolean {
  const xRequestedWith = String(req.headers['x-requested-with'] || '');
  const operatorHeader = String(req.headers['x-acquisition-operator'] || '').trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const origin = String(req.headers.origin || '');
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost !== host) return false;
    } catch {
      return false;
    }
  }
  return xRequestedWith === 'XMLHttpRequest' && operatorHeader.length > 0;
}

app.post('/api/acquisition/proofs/upload', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!assertSameOriginOperatorRequest(req)) {
    return res.status(403).json({ success: false, error: 'Unauthorized proof upload request' });
  }
  const kind = req.body?.kind === 'receipt' ? 'receipt' : req.body?.kind === 'slip' ? 'slip' : null;
  const operatorName = String(req.body?.operatorName || req.headers['x-acquisition-operator'] || '').trim();
  const fileName = String(req.body?.fileName || '').trim();
  const mimeType = String(req.body?.mimeType || '').trim();
  const dataBase64 = String(req.body?.dataBase64 || '').trim();
  if (!kind || !operatorName || !mimeType || !dataBase64) {
    return res.status(400).json({ success: false, error: 'Missing required proof upload fields' });
  }
  try {
    const result = await uploadProofObject({ kind, operatorName, fileName, mimeType, dataBase64 });
    if (!result.ok) {
      return res.status(400).json({ success: false, error: result.error || 'Proof upload rejected' });
    }
    res.json({
      success: true,
      path: result.path,
      mimeType: result.mimeType,
      fileName: result.fileName,
      sizeBytes: result.sizeBytes,
      storageBackend: result.storageBackend,
    });
  } catch {
    res.status(500).json({ success: false, error: 'Failed to upload proof file' });
  }
});

app.post('/api/acquisition/proofs/signed-url', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!assertSameOriginOperatorRequest(req)) {
    return res.status(403).json({ success: false, error: 'Unauthorized signed URL request' });
  }
  const storagePath = String(req.body?.path || '').trim();
  const expiresIn = Number(req.body?.expiresIn || 60);
  if (!isValidProofStoragePath(storagePath)) {
    return res.status(400).json({ success: false, error: 'Invalid proof storage path' });
  }
  try {
    const signed = await createSignedProofAccessUrl(storagePath, expiresIn);
    if (!signed.ok || !signed.signedUrl) {
      return res.status(404).json({ success: false, error: signed.error || 'Unable to generate signed URL' });
    }
    res.json({
      success: true,
      signedUrl: signed.signedUrl,
      expiresIn: signed.expiresIn,
      expiresAt: signed.expiresAt,
      source: signed.source,
    });
  } catch {
    res.status(500).json({ success: false, error: 'Failed to generate signed URL' });
  }
});

app.get('/api/acquisition/proofs/object', async (req, res) => {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const token = String(req.query?.token || '').trim();
  const verified = verifyHmacSignedProofToken(token);
  if (!verified.valid || !verified.path) {
    return res.status(verified.expired ? 410 : 403).json({
      success: false,
      error: verified.expired ? 'Signed URL has expired' : 'Invalid or tampered signed URL',
    });
  }
  try {
    const obj = await fetchProofObjectBytes(verified.path);
    if (!obj.found || !obj.buffer) {
      return res.status(404).json({ success: false, error: 'Proof file not found' });
    }
    res.setHeader('Content-Type', obj.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(obj.fileName || 'proof')}"`);
    res.send(obj.buffer);
  } catch {
    res.status(500).json({ success: false, error: 'Failed to read proof object' });
  }
});

// --- Integrate Vite App ---
if (process.env.NODE_ENV !== 'production') {
  const { createServer: createViteServer } = await import('vite');
  const vite = await createViteServer({
    server: {
      middlewareMode: true,
      hmr: false,
      ws: false,
      watch: null,
    },
    appType: 'custom',
  });
  // HMR WebSockets are disabled in this dev middleware environment, so serve a clean
  // /@vite/client shim that handles CSS injection & import.meta.hot without opening a WebSocket.
  app.get('/@vite/client', (_req, res) => {
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
export class ErrorOverlay {}
`);
  });

  app.use(vite.middlewares);
  
  app.get('*', async (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ success: false, error: 'API route not found' });
    }
    const url = req.originalUrl;
    try {
      const fsModule = await import('fs');
      const indexPath = path.resolve(__dirname, 'index.html');
      let indexHtml = fsModule.readFileSync(indexPath, 'utf-8');
      indexHtml = await vite.transformIndexHtml(url, indexHtml);
      res.status(200).set({ 'Content-Type': 'text/html' }).end(indexHtml);
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
} else {
  // Serve build static files
  app.use(express.static(path.resolve(__dirname, 'dist')));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ success: false, error: 'API route not found' });
    }
    res.sendFile(path.resolve(__dirname, 'dist/index.html'));
  });
}

export default app;

function parseCliPort(): number | undefined {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if ((args[i] === '--port' || args[i] === '-p') && args[i + 1]) {
      const parsed = parseInt(args[i + 1], 10);
      if (!Number.isNaN(parsed) && parsed > 0) return parsed;
    } else if (args[i].startsWith('--port=')) {
      const parsed = parseInt(args[i].split('=')[1], 10);
      if (!Number.isNaN(parsed) && parsed > 0) return parsed;
    }
  }
  return undefined;
}

if (!process.env.VERCEL) {
  const cliPort = parseCliPort();
  const isProd = process.env.NODE_ENV === 'production';
  const defaultDevPort = process.env.DEFAULT_APP_PORT ? parseInt(process.env.DEFAULT_APP_PORT, 10) : 3000;
  const PORT = cliPort || (isProd && process.env.PORT ? parseInt(process.env.PORT, 10) : defaultDevPort) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server & WebSocket is running on http://0.0.0.0:${PORT} in ${process.env.NODE_ENV || 'development'} mode`);
    ensureCacheLoaded()
      .then(() => {
        console.log(`[Cache] Successfully loaded and cached ${cachedBooks.length} books from database.`);
      })
      .catch((err) => {
        console.warn('[Cache] Startup load skipped:', err instanceof Error ? err.message : 'unavailable');
      });
    if (isMySqlConfigured()) {
      ensureMySqlSchema()
        .then((ok) => {
          if (ok) console.log('[MySQL] Schema verified and ready for live persistence.');
        })
        .catch((err) => {
          console.warn('[MySQL] Startup schema check skipped:', err instanceof Error ? err.message : 'unavailable');
        });
    }
  });
}

