import type { Request, Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AdminSessionPayload, ChatUpdatedHook } from './adminAuth';

export interface ChatMessageRecord {
  id: string;
  conversationId: string;
  mbrid: number;
  senderRole: 'member' | 'admin';
  senderName: string;
  senderAvatar?: string;
  content: string;
  isRead: boolean;
  isAutoReply?: boolean;
  createdAt: string;
}

export interface ChatConversationRecord {
  id: string;
  mbrid: number;
  memberBarcode: string;
  memberName: string;
  memberAvatar?: string;
  isPinned: boolean;
  unreadForAdmin: number;
  unreadForMember: number;
  lastMessageText: string;
  lastMessageSender: 'member' | 'admin' | null;
  lastMessageAt: string | null;
  updatedAt: string;
}

interface ChatStorePayload {
  conversations: ChatConversationRecord[];
  messages: ChatMessageRecord[];
  updatedAt: string;
}

interface ChatRuntimeSettings {
  chatEnabled: boolean;
  chatWelcomeMessage: string;
  chatAutoReplyEnabled: boolean;
  chatAwayMessage: string;
  chatNotifyAdminOnMessage: boolean;
  chatNotifyMemberOnReply: boolean;
  chatSoundEnabled: boolean;
}

export interface PrivateChatDeps {
  supabase: SupabaseClient | null;
  verifyMemberSession: (req: Request) => {
    mbrid: number;
    barcode_nmbr: string;
    fullName: string;
  } | null;
  verifyAdminBearer: (req: Request) => AdminSessionPayload | null;
  recordMemberNotification: (
    supabase: SupabaseClient | null,
    mbrid: number,
    entry: {
      type: string;
      title: string;
      body: string;
      bookId?: string;
      bookTitle?: string;
      dueDate?: string;
    }
  ) => Promise<void>;
  onChatUpdated?: ChatUpdatedHook;
}

const CHAT_STORE_KEY = 'private_chat_store';
const MAX_MESSAGE_LENGTH = 2000;
const MAX_MESSAGES_PER_CONVERSATION = 250;

const DEFAULT_CHAT_RUNTIME_SETTINGS: ChatRuntimeSettings = {
  chatEnabled: true,
  chatWelcomeMessage:
    'สวัสดีครับ/ค่ะ ยินดีต้อนรับสู่บริการแชตสอบถามบรรณารักษ์ ห้องสมุดสถาบันการศึกษาอิบนุอับบาส พิมพ์คำถามไว้ได้เลยครับ/ค่ะ',
  chatAutoReplyEnabled: false,
  chatAwayMessage:
    'ขณะนี้เจ้าหน้าที่ห้องสมุดได้รับข้อความของท่านแล้ว จะรีบติดต่อกลับในเวลาทำการ (จันทร์-ศุกร์ 08:00 - 17:00 น.) ครับ/ค่ะ',
  chatNotifyAdminOnMessage: true,
  chatNotifyMemberOnReply: true,
  chatSoundEnabled: true,
};

let inMemoryChatStore: ChatStorePayload = {
  conversations: [],
  messages: [],
  updatedAt: new Date(0).toISOString(),
};

function sanitizeChatText(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, MAX_MESSAGE_LENGTH);
}

let cachedChatRuntimeSettings: { ts: number; data: ChatRuntimeSettings } | null = null;
const CHAT_SETTINGS_CACHE_TTL_MS = 60_000;

async function loadChatRuntimeSettings(supabase: SupabaseClient | null): Promise<ChatRuntimeSettings> {
  if (!supabase) return DEFAULT_CHAT_RUNTIME_SETTINGS;
  const now = Date.now();
  if (cachedChatRuntimeSettings && now - cachedChatRuntimeSettings.ts < CHAT_SETTINGS_CACHE_TTL_MS) {
    return cachedChatRuntimeSettings.data;
  }
  try {
    const { data, error } = await supabase
      .from('system_admin_configs')
      .select('config_value')
      .eq('config_key', 'notification_settings')
      .maybeSingle();
    if (!error && data?.config_value && typeof data.config_value === 'object') {
      const cfg = data.config_value as Record<string, any>;
      const resolved: ChatRuntimeSettings = {
        chatEnabled: cfg.chatEnabled !== false,
        chatWelcomeMessage:
          typeof cfg.chatWelcomeMessage === 'string' && cfg.chatWelcomeMessage.trim()
            ? cfg.chatWelcomeMessage.trim()
            : DEFAULT_CHAT_RUNTIME_SETTINGS.chatWelcomeMessage,
        chatAutoReplyEnabled: Boolean(cfg.chatAutoReplyEnabled),
        chatAwayMessage:
          typeof cfg.chatAwayMessage === 'string' && cfg.chatAwayMessage.trim()
            ? cfg.chatAwayMessage.trim()
            : DEFAULT_CHAT_RUNTIME_SETTINGS.chatAwayMessage,
        chatNotifyAdminOnMessage: cfg.chatNotifyAdminOnMessage !== false,
        chatNotifyMemberOnReply: cfg.chatNotifyMemberOnReply !== false,
        chatSoundEnabled: cfg.chatSoundEnabled !== false,
      };
      cachedChatRuntimeSettings = { ts: Date.now(), data: resolved };
      return resolved;
    }
  } catch {}
  return cachedChatRuntimeSettings?.data || DEFAULT_CHAT_RUNTIME_SETTINGS;
}

interface LoadedChatStore extends ChatStorePayload {
  loadedFromDb: boolean;
}

function mapDbConversationRow(row: any): ChatConversationRecord {
  const mbrid = Number(row.mbrid || 0);
  return {
    id: String(row.id || `chat_${mbrid}`),
    mbrid,
    memberBarcode: String(row.member_barcode || '').trim(),
    memberName: String(row.member_name || '').trim() || `สมาชิก #${mbrid}`,
    memberAvatar: row.member_avatar ? String(row.member_avatar).trim() : undefined,
    isPinned: Boolean(row.is_pinned),
    unreadForAdmin: Number(row.unread_for_admin || 0),
    unreadForMember: Number(row.unread_for_member || 0),
    lastMessageText: String(row.last_message_text || ''),
    lastMessageSender:
      row.last_message_sender === 'member' || row.last_message_sender === 'admin'
        ? row.last_message_sender
        : null,
    lastMessageAt: row.last_message_at ? String(row.last_message_at) : null,
    updatedAt: String(row.updated_at || row.last_message_at || new Date().toISOString()),
  };
}

function mapDbMessageRow(row: any): ChatMessageRecord {
  const mbrid = Number(row.mbrid || 0);
  return {
    id: String(row.id || ''),
    conversationId: String(row.conversation_id || `chat_${mbrid}`),
    mbrid,
    senderRole: row.sender_role === 'admin' ? 'admin' : 'member',
    senderName: String(row.sender_name || ''),
    senderAvatar: row.sender_avatar ? String(row.sender_avatar).trim() : undefined,
    content: String(row.content || ''),
    isRead: Boolean(row.is_read),
    isAutoReply: Boolean(row.is_auto_reply),
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

function mergeChatStores(sources: ChatStorePayload[]): ChatStorePayload {
  const convByMbrid = new Map<number, ChatConversationRecord>();
  const msgById = new Map<string, ChatMessageRecord>();
  let latestUpdated = new Date(0).toISOString();

  for (const src of sources) {
    if (src.updatedAt && src.updatedAt > latestUpdated) {
      latestUpdated = src.updatedAt;
    }
    for (const c of src.conversations || []) {
      const mbrid = Number(c?.mbrid || 0);
      if (!Number.isInteger(mbrid) || mbrid <= 0) continue;
      const existing = convByMbrid.get(mbrid);
      if (!existing) {
        convByMbrid.set(mbrid, { ...c, id: c.id || `chat_${mbrid}`, mbrid });
      } else {
        const curTs = String(c.updatedAt || c.lastMessageAt || '');
        const prevTs = String(existing.updatedAt || existing.lastMessageAt || '');
        if (curTs >= prevTs) {
          convByMbrid.set(mbrid, {
            ...existing,
            ...c,
            id: c.id || existing.id || `chat_${mbrid}`,
            mbrid,
            memberBarcode: c.memberBarcode || existing.memberBarcode,
            memberName: c.memberName || existing.memberName,
            memberAvatar: c.memberAvatar || existing.memberAvatar,
          });
        }
      }
    }
    for (const m of src.messages || []) {
      if (!m?.id) continue;
      const existing = msgById.get(m.id);
      if (!existing) {
        msgById.set(m.id, { ...m });
      } else {
        msgById.set(m.id, {
          ...existing,
          ...m,
          isRead: Boolean(existing.isRead || m.isRead),
        });
      }
    }
  }

  // Ensure every message has a corresponding conversation and accurate lastMessage metadata
  const mergedMessages = Array.from(msgById.values()).sort((a, b) =>
    String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
  );
  for (const m of mergedMessages) {
    const mbrid = Number(m.mbrid || 0);
    if (!Number.isInteger(mbrid) || mbrid <= 0) continue;
    let conv = convByMbrid.get(mbrid);
    if (!conv) {
      conv = {
        id: m.conversationId || `chat_${mbrid}`,
        mbrid,
        memberBarcode: '',
        memberName: m.senderRole === 'member' ? m.senderName || `สมาชิก #${mbrid}` : `สมาชิก #${mbrid}`,
        memberAvatar: m.senderRole === 'member' ? m.senderAvatar : undefined,
        isPinned: false,
        unreadForAdmin: 0,
        unreadForMember: 0,
        lastMessageText: m.content,
        lastMessageSender: m.senderRole,
        lastMessageAt: m.createdAt,
        updatedAt: m.createdAt,
      };
      convByMbrid.set(mbrid, conv);
    } else if (!conv.lastMessageAt || m.createdAt > conv.lastMessageAt) {
      conv.lastMessageText = m.content;
      conv.lastMessageSender = m.senderRole;
      conv.lastMessageAt = m.createdAt;
      if (!conv.updatedAt || m.createdAt > conv.updatedAt) {
        conv.updatedAt = m.createdAt;
      }
    }
  }

  return {
    conversations: Array.from(convByMbrid.values()),
    messages: mergedMessages,
    updatedAt: latestUpdated === new Date(0).toISOString() ? new Date().toISOString() : latestUpdated,
  };
}

let backfilledNormalizedTables = false;

async function backfillNormalizedTablesIfNeeded(
  supabase: SupabaseClient,
  merged: ChatStorePayload,
  dbConvIds: Set<string>,
  dbMsgIds: Set<string>
): Promise<void> {
  if (backfilledNormalizedTables) return;
  const missingConvs = merged.conversations.filter((c) => !dbConvIds.has(c.id));
  const missingMsgs = merged.messages.filter((m) => !dbMsgIds.has(m.id));
  if (missingConvs.length === 0 && missingMsgs.length === 0) {
    backfilledNormalizedTables = true;
    return;
  }
  try {
    if (missingConvs.length > 0) {
      await supabase.from('chat_conversations').upsert(
        missingConvs.map((c) => ({
          id: c.id,
          mbrid: c.mbrid,
          member_barcode: c.memberBarcode || '',
          member_name: c.memberName || `สมาชิก #${c.mbrid}`,
          member_avatar: c.memberAvatar || null,
          is_pinned: Boolean(c.isPinned),
          unread_for_admin: Number(c.unreadForAdmin || 0),
          unread_for_member: Number(c.unreadForMember || 0),
          last_message_text: c.lastMessageText || '',
          last_message_sender: c.lastMessageSender,
          last_message_at: c.lastMessageAt,
          updated_at: c.updatedAt || new Date().toISOString(),
        })),
        { onConflict: 'id' }
      );
    }
    if (missingMsgs.length > 0) {
      await supabase.from('chat_messages').upsert(
        missingMsgs.map((m) => ({
          id: m.id,
          conversation_id: m.conversationId,
          mbrid: m.mbrid,
          sender_role: m.senderRole,
          sender_name: m.senderName,
          sender_avatar: m.senderAvatar || null,
          content: m.content,
          is_read: Boolean(m.isRead),
          created_at: m.createdAt,
        })),
        { onConflict: 'id' }
      );
    }
    backfilledNormalizedTables = true;
  } catch {
    // Non-fatal; will retry on next request
  }
}

let cachedChatStoreAt = 0;
let chatStoreInFlight: Promise<LoadedChatStore> | null = null;
const CHAT_STORE_CACHE_TTL_MS = 10_000;

async function loadChatStore(supabase: SupabaseClient | null, force = false): Promise<LoadedChatStore> {
  if (!supabase) {
    return {
      conversations: [...inMemoryChatStore.conversations],
      messages: [...inMemoryChatStore.messages],
      updatedAt: inMemoryChatStore.updatedAt,
      loadedFromDb: true,
    };
  }

  if (!force && cachedChatStoreAt > 0 && Date.now() - cachedChatStoreAt < CHAT_STORE_CACHE_TTL_MS) {
    return {
      conversations: [...inMemoryChatStore.conversations],
      messages: [...inMemoryChatStore.messages],
      updatedAt: inMemoryChatStore.updatedAt,
      loadedFromDb: true,
    };
  }

  if (!force && chatStoreInFlight) {
    return chatStoreInFlight;
  }

  const task = (async (): Promise<LoadedChatStore> => {
    const sources: ChatStorePayload[] = [];
    let anyDbReadSucceeded = false;
    let normalizedTablesAvailable = false;
    const dbConvIds = new Set<string>();
    const dbMsgIds = new Set<string>();

    try {
      const [convRes, msgRes, cfgRes] = await Promise.all([
        supabase.from('chat_conversations').select('*').limit(1000),
        supabase
          .from('chat_messages')
          .select('*')
          .order('created_at', { ascending: true })
          .limit(5000),
        supabase
          .from('system_admin_configs')
          .select('config_value, updated_at')
          .eq('config_key', CHAT_STORE_KEY)
          .maybeSingle(),
      ]);

      if (!convRes.error && !msgRes.error) {
        anyDbReadSucceeded = true;
        normalizedTablesAvailable = true;
        const convs = Array.isArray(convRes.data) ? convRes.data.map(mapDbConversationRow) : [];
        const msgs = Array.isArray(msgRes.data) ? msgRes.data.map(mapDbMessageRow) : [];
        for (const c of convs) dbConvIds.add(c.id);
        for (const m of msgs) dbMsgIds.add(m.id);
        sources.push({
          conversations: convs,
          messages: msgs,
          updatedAt: new Date().toISOString(),
        });
      }

      if (!cfgRes.error) {
        anyDbReadSucceeded = true;
        if (cfgRes.data?.config_value && typeof cfgRes.data.config_value === 'object') {
          const val = cfgRes.data.config_value as Partial<ChatStorePayload>;
          sources.push({
            conversations: Array.isArray(val.conversations) ? val.conversations : [],
            messages: Array.isArray(val.messages) ? val.messages : [],
            updatedAt: String(cfgRes.data.updated_at || val.updatedAt || new Date().toISOString()),
          });
        }
      }
    } catch {
      // Handled below via anyDbReadSucceeded flag
    }

    if (!anyDbReadSucceeded) {
      return {
        conversations: [...inMemoryChatStore.conversations],
        messages: [...inMemoryChatStore.messages],
        updatedAt: inMemoryChatStore.updatedAt,
        loadedFromDb: false,
      };
    }

    const merged = mergeChatStores(sources);
    inMemoryChatStore = merged;
    cachedChatStoreAt = Date.now();

    if (normalizedTablesAvailable && (merged.conversations.length > 0 || merged.messages.length > 0)) {
      void backfillNormalizedTablesIfNeeded(supabase, merged, dbConvIds, dbMsgIds);
    }

    return { ...merged, loadedFromDb: true };
  })().finally(() => {
    chatStoreInFlight = null;
  });

  chatStoreInFlight = task;
  return task;
}

async function saveChatStore(
  supabase: SupabaseClient | null,
  store: LoadedChatStore,
  touchedConversation?: ChatConversationRecord,
  newMessages?: ChatMessageRecord[],
  markReadTarget?: { conversationId: string; senderRole: 'member' | 'admin' }
): Promise<{ persisted: boolean }> {
  const nowIso = new Date().toISOString();
  const nextStore: ChatStorePayload = {
    conversations: store.conversations,
    messages: store.messages,
    updatedAt: nowIso,
  };
  inMemoryChatStore = nextStore;
  cachedChatStoreAt = Date.now();
  if (!supabase) return { persisted: true };

  let rowLevelPersisted = false;
  let configBlobPersisted = false;

  // 1. Primary row-level persistence into chat_conversations & chat_messages (immune to race/cold-start wipes)
  if (touchedConversation) {
    try {
      const { error: convErr } = await supabase.from('chat_conversations').upsert(
        [
          {
            id: touchedConversation.id,
            mbrid: touchedConversation.mbrid,
            member_barcode: touchedConversation.memberBarcode || '',
            member_name: touchedConversation.memberName || `สมาชิก #${touchedConversation.mbrid}`,
            member_avatar: touchedConversation.memberAvatar || null,
            is_pinned: Boolean(touchedConversation.isPinned),
            unread_for_admin: Number(touchedConversation.unreadForAdmin || 0),
            unread_for_member: Number(touchedConversation.unreadForMember || 0),
            last_message_text: touchedConversation.lastMessageText || '',
            last_message_sender: touchedConversation.lastMessageSender,
            last_message_at: touchedConversation.lastMessageAt,
            updated_at: nowIso,
          },
        ],
        { onConflict: 'id' }
      );
      if (!convErr) {
        rowLevelPersisted = true;
      }
    } catch {}
  }

  if (Array.isArray(newMessages) && newMessages.length > 0) {
    try {
      const { error: msgErr } = await supabase.from('chat_messages').upsert(
        newMessages.map((m) => ({
          id: m.id,
          conversation_id: m.conversationId,
          mbrid: m.mbrid,
          sender_role: m.senderRole,
          sender_name: m.senderName,
          sender_avatar: m.senderAvatar || null,
          content: m.content,
          is_read: Boolean(m.isRead),
          created_at: m.createdAt,
        })),
        { onConflict: 'id' }
      );
      if (!msgErr) {
        rowLevelPersisted = true;
      }
    } catch {}
  }

  if (markReadTarget) {
    try {
      await supabase
        .from('chat_messages')
        .update({ is_read: true })
        .eq('conversation_id', markReadTarget.conversationId)
        .eq('sender_role', markReadTarget.senderRole)
        .eq('is_read', false);
    } catch {}
  }

  // 2. Safe merge-before-write mirror to system_admin_configs.private_chat_store
  // NEVER overwrite the JSON blob unless we verified the current DB state first.
  try {
    const { data: latestCfg, error: readErr } = await supabase
      .from('system_admin_configs')
      .select('config_value, updated_at')
      .eq('config_key', CHAT_STORE_KEY)
      .maybeSingle();

    if (!readErr) {
      const existingBlob: ChatStorePayload =
        latestCfg?.config_value && typeof latestCfg.config_value === 'object'
          ? {
              conversations: Array.isArray((latestCfg.config_value as any).conversations)
                ? (latestCfg.config_value as any).conversations
                : [],
              messages: Array.isArray((latestCfg.config_value as any).messages)
                ? (latestCfg.config_value as any).messages
                : [],
              updatedAt: String(latestCfg.updated_at || nowIso),
            }
          : { conversations: [], messages: [], updatedAt: new Date(0).toISOString() };

      const deltaSource: ChatStorePayload = {
        conversations: store.loadedFromDb
          ? store.conversations
          : touchedConversation
            ? [touchedConversation]
            : [],
        messages: store.loadedFromDb ? store.messages : newMessages || [],
        updatedAt: nowIso,
      };

      const safeMerged = mergeChatStores([existingBlob, deltaSource]);
      if (markReadTarget) {
        for (const m of safeMerged.messages) {
          if (
            m.conversationId === markReadTarget.conversationId &&
            m.senderRole === markReadTarget.senderRole &&
            !m.isRead
          ) {
            m.isRead = true;
          }
        }
        const targetConv = safeMerged.conversations.find(
          (c) => c.id === markReadTarget.conversationId
        );
        if (targetConv) {
          if (markReadTarget.senderRole === 'admin') targetConv.unreadForMember = 0;
          else targetConv.unreadForAdmin = 0;
          targetConv.updatedAt = nowIso;
        }
      }
      safeMerged.updatedAt = nowIso;

      const { error: upsertErr } = await supabase.from('system_admin_configs').upsert(
        [
          {
            config_key: CHAT_STORE_KEY,
            config_value: safeMerged,
            updated_at: nowIso,
          },
        ],
        { onConflict: 'config_key' }
      );
      if (!upsertErr) {
        configBlobPersisted = true;
        inMemoryChatStore = safeMerged;
      }
    }
  } catch {}

  return { persisted: rowLevelPersisted || configBlobPersisted };
}

async function lookupMemberInfo(
  supabase: SupabaseClient | null,
  mbrid: number
): Promise<{ mbrid: number; barcode: string; fullName: string; avatar?: string } | null> {
  if (!supabase || !Number.isInteger(mbrid) || mbrid <= 0) return null;
  try {
    const { data, error } = await supabase
      .from('member')
      .select('mbrid, barcode_nmbr, first_name, last_name, image_url')
      .eq('mbrid', mbrid)
      .maybeSingle();
    if (!error && data) {
      const fullName = `${String((data as any).first_name || '').trim()} ${String((data as any).last_name || '').trim()}`.trim();
      return {
        mbrid: Number((data as any).mbrid),
        barcode: String((data as any).barcode_nmbr || '').trim(),
        fullName: fullName || `สมาชิก #${mbrid}`,
        avatar: String((data as any).image_url || '').trim() || undefined,
      };
    }
  } catch {}
  return null;
}

function getOrCreateConversation(
  store: ChatStorePayload,
  member: { mbrid: number; barcode: string; fullName: string; avatar?: string }
): ChatConversationRecord {
  let conv = store.conversations.find((c) => Number(c.mbrid) === Number(member.mbrid));
  if (!conv) {
    const nowIso = new Date().toISOString();
    conv = {
      id: `chat_${member.mbrid}`,
      mbrid: member.mbrid,
      memberBarcode: member.barcode || '',
      memberName: member.fullName || `สมาชิก #${member.mbrid}`,
      memberAvatar: member.avatar,
      isPinned: false,
      unreadForAdmin: 0,
      unreadForMember: 0,
      lastMessageText: '',
      lastMessageSender: null,
      lastMessageAt: null,
      updatedAt: nowIso,
    };
    store.conversations.push(conv);
  } else {
    if (member.fullName) conv.memberName = member.fullName;
    if (member.barcode) conv.memberBarcode = member.barcode;
    if (member.avatar) conv.memberAvatar = member.avatar;
  }
  return conv;
}

function trimConversationMessages(store: ChatStorePayload, conversationId: string): void {
  const convMsgs = store.messages.filter((m) => m.conversationId === conversationId);
  if (convMsgs.length <= MAX_MESSAGES_PER_CONVERSATION) return;
  const keepIds = new Set(convMsgs.slice(-MAX_MESSAGES_PER_CONVERSATION).map((m) => m.id));
  store.messages = store.messages.filter(
    (m) => m.conversationId !== conversationId || keepIds.has(m.id)
  );
}

export async function getAdminUnreadChatSummary(supabase: SupabaseClient | null): Promise<{
  totalUnread: number;
  notifyAdminEnabled: boolean;
  soundEnabled: boolean;
  items: Array<{
    id: string;
    mbrid: number;
    memberName: string;
    memberBarcode: string;
    memberAvatar?: string;
    lastMessageText: string;
    lastMessageAt: string;
    unreadCount: number;
  }>;
}> {
  const [settings, store] = await Promise.all([
    loadChatRuntimeSettings(supabase),
    loadChatStore(supabase),
  ]);
  if (!settings.chatEnabled) {
    return {
      totalUnread: 0,
      notifyAdminEnabled: false,
      soundEnabled: settings.chatSoundEnabled !== false,
      items: [],
    };
  }
  const unreadConvs = store.conversations
    .filter((c) => (c.unreadForAdmin || 0) > 0)
    .sort((a, b) => String(b.lastMessageAt || '').localeCompare(String(a.lastMessageAt || '')));
  const totalUnread = unreadConvs.reduce((sum, c) => sum + Number(c.unreadForAdmin || 0), 0);
  return {
    totalUnread,
    notifyAdminEnabled: settings.chatNotifyAdminOnMessage !== false,
    soundEnabled: settings.chatSoundEnabled !== false,
    items: unreadConvs.slice(0, 20).map((c) => ({
      id: `chat_unread_${c.mbrid}`,
      mbrid: c.mbrid,
      memberName: c.memberName,
      memberBarcode: c.memberBarcode,
      memberAvatar: c.memberAvatar,
      lastMessageText: c.lastMessageText,
      lastMessageAt: c.lastMessageAt || c.updatedAt,
      unreadCount: Number(c.unreadForAdmin || 0),
    })),
  };
}

export async function handlePrivateChatAction(
  cleanAction: string,
  req: Request,
  res: Response,
  deps: PrivateChatDeps
): Promise<boolean> {
  if (!cleanAction.startsWith('chat-')) return false;

  const method = String(req.method || 'GET').toUpperCase();
  res.setHeader('Cache-Control', 'no-store');

  // 1. GET /api/auth/admin/chat-settings-public — safe public subset for OPAC
  if (cleanAction === 'chat-settings-public' && method === 'GET') {
    const settings = await loadChatRuntimeSettings(deps.supabase);
    res.json({
      success: true,
      settings: {
        chatEnabled: settings.chatEnabled,
        chatWelcomeMessage: settings.chatWelcomeMessage,
        chatSoundEnabled: settings.chatSoundEnabled,
      },
    });
    return true;
  }

  // 2. GET /api/auth/admin/chat-member-unread — Member unread count
  if (cleanAction === 'chat-member-unread' && method === 'GET') {
    const memberSession = deps.verifyMemberSession(req);
    if (!memberSession) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนใช้งานแชต' });
      return true;
    }
    const [settings, store] = await Promise.all([
      loadChatRuntimeSettings(deps.supabase),
      loadChatStore(deps.supabase),
    ]);
    const conv = store.conversations.find((c) => Number(c.mbrid) === Number(memberSession.mbrid));
    const adminMsgs = conv
      ? store.messages.filter((m) => m.conversationId === conv.id && m.senderRole === 'admin')
      : [];
    const latestAdminMsg =
      adminMsgs
        .slice()
        .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0] || null;
    const unreadAdminMsgCount = adminMsgs.filter((m) => !m.isRead && !m.isAutoReply).length;
    const effectiveUnreadCount = Math.max(Number(conv?.unreadForMember || 0), unreadAdminMsgCount);
    res.json({
      success: true,
      chatEnabled: settings.chatEnabled,
      soundEnabled: settings.chatSoundEnabled !== false,
      unreadCount: effectiveUnreadCount,
      lastMessageAt: latestAdminMsg?.createdAt || conv?.lastMessageAt || null,
      lastMessageText: latestAdminMsg?.content || (conv?.lastMessageSender === 'admin' ? conv.lastMessageText : ''),
      lastSenderName: latestAdminMsg?.senderName || '',
    });
    return true;
  }

  // 3. GET /api/auth/admin/chat-member-thread — Member's own private conversation
  if (cleanAction === 'chat-member-thread' && method === 'GET') {
    const memberSession = deps.verifyMemberSession(req);
    if (!memberSession) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนใช้งานแชต' });
      return true;
    }
    const [settings, store, memberDb] = await Promise.all([
      loadChatRuntimeSettings(deps.supabase),
      loadChatStore(deps.supabase),
      lookupMemberInfo(deps.supabase, memberSession.mbrid),
    ]);

    const conv = getOrCreateConversation(store, {
      mbrid: memberSession.mbrid,
      barcode: memberDb?.barcode || memberSession.barcode_nmbr,
      fullName: memberDb?.fullName || memberSession.fullName,
      avatar: memberDb?.avatar,
    });

    const convMsgs = store.messages
      .filter((m) => m.conversationId === conv.id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    // Mark admin messages as read when member opens thread
    let changed = false;
    if (conv.unreadForMember > 0) {
      conv.unreadForMember = 0;
      changed = true;
    }
    for (const m of convMsgs) {
      if (m.senderRole === 'admin' && !m.isRead) {
        m.isRead = true;
        changed = true;
      }
    }
    if (changed) {
      conv.updatedAt = new Date().toISOString();
      await saveChatStore(deps.supabase, store, conv, undefined, {
        conversationId: conv.id,
        senderRole: 'admin',
      });
    }

    res.json({
      success: true,
      settings: {
        chatEnabled: settings.chatEnabled,
        chatWelcomeMessage: settings.chatWelcomeMessage,
        chatSoundEnabled: settings.chatSoundEnabled,
      },
      conversation: conv,
      messages: convMsgs,
    });
    return true;
  }

  // 4. POST /api/auth/admin/chat-member-send — Member sends a message to library admin
  if (cleanAction === 'chat-member-send' && method === 'POST') {
    const memberSession = deps.verifyMemberSession(req);
    if (!memberSession) {
      res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบสมาชิกก่อนส่งข้อความ' });
      return true;
    }
    const settings = await loadChatRuntimeSettings(deps.supabase);
    if (!settings.chatEnabled) {
      res.status(403).json({ success: false, error: 'ขณะนี้ห้องสมุดปิดใช้งานระบบแชตชั่วคราว' });
      return true;
    }

    const content = sanitizeChatText(req.body?.content);
    if (!content) {
      res.status(400).json({ success: false, error: 'กรุณาพิมพ์ข้อความก่อนส่ง' });
      return true;
    }

    const [store, memberDb] = await Promise.all([
      loadChatStore(deps.supabase),
      lookupMemberInfo(deps.supabase, memberSession.mbrid),
    ]);

    const conv = getOrCreateConversation(store, {
      mbrid: memberSession.mbrid,
      barcode: memberDb?.barcode || memberSession.barcode_nmbr,
      fullName: memberDb?.fullName || memberSession.fullName,
      avatar: memberDb?.avatar,
    });

    const nowIso = new Date().toISOString();
    const newMsg: ChatMessageRecord = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      conversationId: conv.id,
      mbrid: conv.mbrid,
      senderRole: 'member',
      senderName: conv.memberName,
      senderAvatar: conv.memberAvatar,
      content,
      isRead: false,
      createdAt: nowIso,
    };

    store.messages.push(newMsg);
    conv.lastMessageText = content;
    conv.lastMessageSender = 'member';
    conv.lastMessageAt = nowIso;
    conv.updatedAt = nowIso;
    conv.unreadForAdmin = Number(conv.unreadForAdmin || 0) + 1;

    const appended: ChatMessageRecord[] = [newMsg];

    // Optional Auto-Reply / Away message configured in Notification Manager (throttled 15 min)
    if (settings.chatAutoReplyEnabled && settings.chatAwayMessage) {
      const recentAutoReply = store.messages
        .filter((m) => m.conversationId === conv.id && m.isAutoReply)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
      const elapsedMs = recentAutoReply ? Date.now() - Date.parse(recentAutoReply.createdAt) : Infinity;
      if (elapsedMs > 15 * 60 * 1000) {
        const replyIso = new Date(Date.now() + 200).toISOString();
        const autoMsg: ChatMessageRecord = {
          id: `msg_${Date.now() + 1}_auto`,
          conversationId: conv.id,
          mbrid: conv.mbrid,
          senderRole: 'admin',
          senderName: 'ระบบตอบรับอัตโนมัติ (ห้องสมุด)',
          content: settings.chatAwayMessage,
          isRead: true,
          isAutoReply: true,
          createdAt: replyIso,
        };
        store.messages.push(autoMsg);
        appended.push(autoMsg);
      }
    }

    trimConversationMessages(store, conv.id);
    const saveResult = await saveChatStore(deps.supabase, store, conv, appended);
    if (!saveResult.persisted) {
      res.status(503).json({
        success: false,
        error: 'ไม่สามารถบันทึกข้อความแชตลงฐานข้อมูลได้ชั่วคราว กรุณาลองส่งใหม่อีกครั้ง',
      });
      return true;
    }

    deps.onChatUpdated?.({
      conversationId: conv.id,
      mbrid: conv.mbrid,
      senderRole: 'member',
      updatedAt: nowIso,
    });

    res.json({
      success: true,
      message: newMsg,
      appended,
      conversation: conv,
    });
    return true;
  }

  // =========================================================================
  // ADMIN-ONLY CHAT ENDPOINTS
  // =========================================================================
  const adminSession = deps.verifyAdminBearer(req);
  if (!adminSession) {
    res.status(401).json({ success: false, error: 'กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนใช้งานแชตหลังบ้าน' });
    return true;
  }

  // 5. GET /api/auth/admin/chat-admin-unread — Admin unread badge count
  if (cleanAction === 'chat-admin-unread' && method === 'GET') {
    const summary = await getAdminUnreadChatSummary(deps.supabase);
    const latest = summary.items[0] || null;
    res.json({
      success: true,
      unreadCount: summary.totalUnread,
      totalUnread: summary.totalUnread,
      notifyAdminEnabled: summary.notifyAdminEnabled,
      soundEnabled: summary.soundEnabled,
      latestMessage: latest
        ? {
            mbrid: latest.mbrid,
            memberName: latest.memberName,
            lastMessageText: latest.lastMessageText,
            lastMessageAt: latest.lastMessageAt,
          }
        : null,
    });
    return true;
  }

  // 6. GET /api/auth/admin/chat-admin-conversations — All conversations for Admin sidebar
  if (cleanAction === 'chat-admin-conversations' && method === 'GET') {
    const [settings, store] = await Promise.all([
      loadChatRuntimeSettings(deps.supabase),
      loadChatStore(deps.supabase),
    ]);
    const sorted = [...store.conversations].sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      return String(b.lastMessageAt || b.updatedAt || '').localeCompare(
        String(a.lastMessageAt || a.updatedAt || '')
      );
    });
    const totalUnread = sorted.reduce((sum, c) => sum + Number(c.unreadForAdmin || 0), 0);
    res.json({
      success: true,
      settings,
      totalUnread,
      conversations: sorted,
    });
    return true;
  }

  // 7. GET /api/auth/admin/chat-admin-thread?mbrid=123 — Messages for a specific member
  if (cleanAction === 'chat-admin-thread' && method === 'GET') {
    const mbrid = Number(req.query?.mbrid);
    if (!Number.isInteger(mbrid) || mbrid <= 0) {
      res.status(400).json({ success: false, error: 'รหัสสมาชิก (mbrid) ไม่ถูกต้อง' });
      return true;
    }

    const [store, memberDb] = await Promise.all([
      loadChatStore(deps.supabase),
      lookupMemberInfo(deps.supabase, mbrid),
    ]);

    const existingConv = store.conversations.find((c) => Number(c.mbrid) === mbrid);
    const conv = existingConv
      ? existingConv
      : getOrCreateConversation(store, {
          mbrid,
          barcode: memberDb?.barcode || '',
          fullName: memberDb?.fullName || `สมาชิก #${mbrid}`,
          avatar: memberDb?.avatar,
        });

    const convMsgs = store.messages
      .filter((m) => m.conversationId === conv.id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    let changed = !existingConv;
    if (conv.unreadForAdmin > 0) {
      conv.unreadForAdmin = 0;
      changed = true;
    }
    for (const m of convMsgs) {
      if (m.senderRole === 'member' && !m.isRead) {
        m.isRead = true;
        changed = true;
      }
    }
    if (changed) {
      conv.updatedAt = new Date().toISOString();
      await saveChatStore(deps.supabase, store, conv, undefined, {
        conversationId: conv.id,
        senderRole: 'member',
      });
    }

    res.json({
      success: true,
      conversation: conv,
      messages: convMsgs,
    });
    return true;
  }

  // 8. POST /api/auth/admin/chat-admin-send — Admin sends reply to member
  if (cleanAction === 'chat-admin-send' && method === 'POST') {
    const mbrid = Number(req.body?.mbrid);
    if (!Number.isInteger(mbrid) || mbrid <= 0) {
      res.status(400).json({ success: false, error: 'กรุณาระบุสมาชิกผู้รับข้อความ' });
      return true;
    }
    const content = sanitizeChatText(req.body?.content);
    if (!content) {
      res.status(400).json({ success: false, error: 'กรุณาพิมพ์ข้อความก่อนส่ง' });
      return true;
    }

    const [settings, store, memberDb] = await Promise.all([
      loadChatRuntimeSettings(deps.supabase),
      loadChatStore(deps.supabase),
      lookupMemberInfo(deps.supabase, mbrid),
    ]);

    const conv = getOrCreateConversation(store, {
      mbrid,
      barcode: memberDb?.barcode || String(req.body?.memberBarcode || '').trim(),
      fullName: memberDb?.fullName || String(req.body?.memberName || '').trim() || `สมาชิก #${mbrid}`,
      avatar: memberDb?.avatar,
    });

    const nowIso = new Date().toISOString();
    const adminDisplayName = String(adminSession.fullName || adminSession.sub || 'เจ้าหน้าที่ห้องสมุด').trim();

    const newMsg: ChatMessageRecord = {
      id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      conversationId: conv.id,
      mbrid: conv.mbrid,
      senderRole: 'admin',
      senderName: adminDisplayName,
      content,
      isRead: false,
      createdAt: nowIso,
    };

    store.messages.push(newMsg);
    conv.lastMessageText = content;
    conv.lastMessageSender = 'admin';
    conv.lastMessageAt = nowIso;
    conv.updatedAt = nowIso;
    conv.unreadForAdmin = 0;
    conv.unreadForMember = Number(conv.unreadForMember || 0) + 1;

    trimConversationMessages(store, conv.id);
    const saveResult = await saveChatStore(deps.supabase, store, conv, [newMsg]);
    if (!saveResult.persisted) {
      res.status(503).json({
        success: false,
        error: 'ไม่สามารถบันทึกข้อความตอบกลับลงฐานข้อมูลได้ชั่วคราว กรุณาลองส่งใหม่อีกครั้ง',
      });
      return true;
    }

    // Chat notifications are delivered exclusively to the OPAC chat icon & real-time chat channel (not the bell).

    deps.onChatUpdated?.({
      conversationId: conv.id,
      mbrid: conv.mbrid,
      senderRole: 'admin',
      updatedAt: nowIso,
    });

    res.json({
      success: true,
      message: newMsg,
      conversation: conv,
    });
    return true;
  }

  // 9. POST /api/auth/admin/chat-admin-pin — Pin or unpin a conversation
  if (cleanAction === 'chat-admin-pin' && method === 'POST') {
    const mbrid = Number(req.body?.mbrid);
    if (!Number.isInteger(mbrid) || mbrid <= 0) {
      res.status(400).json({ success: false, error: 'รหัสสมาชิกไม่ถูกต้อง' });
      return true;
    }
    const store = await loadChatStore(deps.supabase);
    const conv = store.conversations.find((c) => Number(c.mbrid) === mbrid);
    if (!conv) {
      res.status(404).json({ success: false, error: 'ไม่พบห้องสนทนาที่ระบุ' });
      return true;
    }
    conv.isPinned = typeof req.body?.isPinned === 'boolean' ? req.body.isPinned : !conv.isPinned;
    conv.updatedAt = new Date().toISOString();
    await saveChatStore(deps.supabase, store, conv);
    res.json({ success: true, conversation: conv });
    return true;
  }

  // 10. GET /api/auth/admin/chat-admin-members-search?q=... — Search members to start new chat
  if (cleanAction === 'chat-admin-members-search' && method === 'GET') {
    const q = String(req.query?.q || '').trim().toLowerCase();
    if (!deps.supabase) {
      res.json({ success: true, members: [] });
      return true;
    }
    try {
      const { data, error } = await deps.supabase
        .from('member')
        .select('mbrid, barcode_nmbr, first_name, last_name, image_url')
        .limit(400);
      if (error || !Array.isArray(data)) {
        res.json({ success: true, members: [] });
        return true;
      }
      const mapped = data
        .map((r: any) => {
          const fullName = `${String(r.first_name || '').trim()} ${String(r.last_name || '').trim()}`.trim();
          return {
            mbrid: Number(r.mbrid),
            barcode: String(r.barcode_nmbr || '').trim(),
            fullName: fullName || `สมาชิก #${r.mbrid}`,
            avatar: String(r.image_url || '').trim() || undefined,
          };
        })
        .filter((m) => {
          if (!q) return true;
          return (
            m.fullName.toLowerCase().includes(q) ||
            m.barcode.toLowerCase().includes(q) ||
            String(m.mbrid).includes(q)
          );
        })
        .slice(0, 30);
      res.json({ success: true, members: mapped });
      return true;
    } catch {
      res.json({ success: true, members: [] });
      return true;
    }
  }

  return false;
}
