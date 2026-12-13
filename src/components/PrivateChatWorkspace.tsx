import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  ChevronsLeft,
  ChevronsRight,
  MessageSquare,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Smile,
  User,
  X,
} from 'lucide-react';

export interface ChatMessageItem {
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

export interface ChatConversationItem {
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

interface MemberSearchRow {
  mbrid: number;
  barcode: string;
  fullName: string;
  avatar?: string;
}

interface LockedChatMemberInfo {
  mbrid: number;
  fullName: string;
  barcode?: string;
  avatar?: string;
}

interface PrivateChatWorkspaceProps {
  mode: 'admin' | 'member';
  authToken: string;
  currentUserName: string;
  currentUserSubtitle?: string;
  currentUserAvatar?: string;
  initialTargetMbrid?: number | null;
  lockedMember?: LockedChatMemberInfo | null;
  libraryName?: string;
  uiLang?: 'th' | 'en';
  onBack?: () => void;
  onOpenChatSettings?: () => void;
  onUnreadCountChange?: (count: number) => void;
  embedded?: boolean;
  mobileFullFrame?: boolean;
}

const QUICK_EMOJIS = ['😊', '🙏', '👍', '📚', '✅', '❓', '🕒', '✨', '🎉', '❤️', '👌', '📖'];

function formatChatTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
}

function formatMessageBubbleTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
}

function getInitials(name: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[1][0] || ''}`.toUpperCase();
}

function playSoftChatChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(784, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1046, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.24);
  } catch {}
}

export const PrivateChatWorkspace: React.FC<PrivateChatWorkspaceProps> = ({
  mode,
  authToken,
  currentUserName,
  currentUserSubtitle,
  currentUserAvatar,
  initialTargetMbrid = null,
  lockedMember = null,
  libraryName = 'ห้องสมุดสถาบันการศึกษาอิบนุอับบาส',
  uiLang = 'th',
  onBack,
  onOpenChatSettings,
  onUnreadCountChange,
  embedded = false,
  mobileFullFrame = false,
}) => {
  const isEn = uiLang === 'en';
  const isLockedSingleMember = mode === 'admin' && Boolean(lockedMember?.mbrid);
  const effectiveTargetMbrid = isLockedSingleMember ? lockedMember!.mbrid : initialTargetMbrid;
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileShowThread, setMobileShowThread] = useState(mode === 'member' || isLockedSingleMember);
  const [searchQuery, setSearchQuery] = useState('');
  const [conversations, setConversations] = useState<ChatConversationItem[]>([]);
  const [activeMbrid, setActiveMbrid] = useState<number | null>(effectiveTargetMbrid);
  const [activeConversation, setActiveConversation] = useState<ChatConversationItem | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [draftText, setDraftText] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);

  // Runtime chat settings from Notification Manager
  const [chatEnabled, setChatEnabled] = useState(true);
  const [welcomeMessage, setWelcomeMessage] = useState(
    'สวัสดีครับ/ค่ะ ยินดีต้อนรับสู่บริการแชตสอบถามบรรณารักษ์ พิมพ์คำถามไว้ได้เลยครับ/ค่ะ'
  );
  const [soundEnabled, setSoundEnabled] = useState(true);

  // New Chat Member Picker (Admin only)
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [memberPickerQuery, setMemberPickerQuery] = useState('');
  const [memberPickerList, setMemberPickerList] = useState<MemberSearchRow[]>([]);
  const [isSearchingMembers, setIsSearchingMembers] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const prevMsgCountRef = useRef<number>(0);

  const authHeaders = useMemo(
    () => ({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    }),
    [authToken]
  );

  // Scroll to bottom when messages change
  useEffect(() => {
    try {
      messagesEndRef.current?.scrollIntoView?.({ behavior: 'smooth' });
    } catch {
      // Ignore WebView scrollIntoView quirks
    }
  }, [messages.length, activeMbrid]);

  // Load Member Thread (Member mode)
  const loadMemberThread = useCallback(
    async (silent = false) => {
      if (!authToken) return;
      if (!silent) setIsLoading(true);
      try {
        const res = await fetch('/api/auth/admin/chat-member-thread', {
          headers: { Authorization: `Bearer ${authToken}` },
          cache: 'no-store',
        });
        const json = await res.json();
        if (res.ok && json?.success) {
          if (json.settings) {
            setChatEnabled(json.settings.chatEnabled !== false);
            if (json.settings.chatWelcomeMessage) setWelcomeMessage(json.settings.chatWelcomeMessage);
            setSoundEnabled(json.settings.chatSoundEnabled !== false);
          }
          setActiveConversation(json.conversation || null);
          const list: ChatMessageItem[] = Array.isArray(json.messages) ? json.messages : [];
          if (
            silent &&
            list.length > prevMsgCountRef.current &&
            list[list.length - 1]?.senderRole === 'admin' &&
            soundEnabled
          ) {
            playSoftChatChime();
          }
          prevMsgCountRef.current = list.length;
          setMessages(list);
          onUnreadCountChange?.(0);
          setErrorMsg(null);
        } else if (!silent) {
          setErrorMsg(json?.error || 'ไม่สามารถโหลดห้องสนทนาได้');
        }
      } catch {
        if (!silent) setErrorMsg('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์แชตได้');
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [authToken, onUnreadCountChange, soundEnabled]
  );

  // Load Admin Conversations List (Admin mode)
  const loadAdminConversations = useCallback(
    async (silent = false) => {
      if (!authToken) return;
      if (!silent) setIsLoading(true);
      try {
        const res = await fetch('/api/auth/admin/chat-admin-conversations', {
          headers: { Authorization: `Bearer ${authToken}` },
          cache: 'no-store',
        });
        const json = await res.json();
        if (res.ok && json?.success) {
          if (json.settings) {
            setChatEnabled(json.settings.chatEnabled !== false);
            if (json.settings.chatWelcomeMessage) setWelcomeMessage(json.settings.chatWelcomeMessage);
            setSoundEnabled(json.settings.chatSoundEnabled !== false);
          }
          const list: ChatConversationItem[] = Array.isArray(json.conversations) ? json.conversations : [];
          setConversations(list);
          onUnreadCountChange?.(Number(json.totalUnread || 0));
          setActiveMbrid((prev) => {
            if (prev) return prev;
            if (initialTargetMbrid) return initialTargetMbrid;
            return list.length > 0 ? list[0].mbrid : null;
          });
          setErrorMsg(null);
        } else if (!silent) {
          setErrorMsg(json?.error || 'ไม่สามารถโหลดรายการข้อความได้');
        }
      } catch {
        if (!silent) setErrorMsg('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์แชตได้');
      } finally {
        if (!silent) setIsLoading(false);
      }
    },
    [authToken, initialTargetMbrid, onUnreadCountChange]
  );

  // Load Specific Member Thread for Admin
  const loadAdminThread = useCallback(
    async (mbrid: number, silent = false) => {
      if (!authToken || !mbrid) return;
      if (isLockedSingleMember && !silent) setIsLoading(true);
      try {
        const res = await fetch(`/api/auth/admin/chat-admin-thread?mbrid=${encodeURIComponent(String(mbrid))}`, {
          headers: { Authorization: `Bearer ${authToken}` },
          cache: 'no-store',
        });
        const json = await res.json();
        if (res.ok && json?.success) {
          setActiveConversation(json.conversation || null);
          const list: ChatMessageItem[] = Array.isArray(json.messages) ? json.messages : [];
          if (
            silent &&
            list.length > prevMsgCountRef.current &&
            list[list.length - 1]?.senderRole === 'member' &&
            soundEnabled
          ) {
            playSoftChatChime();
          }
          prevMsgCountRef.current = list.length;
          setMessages(list);
          setErrorMsg(null);
          if (!isLockedSingleMember) {
            setConversations((prev) => {
              const exists = prev.some((c) => c.mbrid === mbrid);
              if (exists) {
                return prev.map((c) => (c.mbrid === mbrid ? { ...c, unreadForAdmin: 0 } : c));
              }
              return json.conversation ? [json.conversation, ...prev] : prev;
            });
          }
        } else if (isLockedSingleMember && !silent) {
          setErrorMsg(json?.error || 'ไม่สามารถโหลดห้องสนทนาของสมาชิกนี้ได้');
        }
      } catch {
        if (isLockedSingleMember && !silent) {
          setErrorMsg('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์แชตได้');
        }
      } finally {
        if (isLockedSingleMember && !silent) setIsLoading(false);
      }
    },
    [authToken, isLockedSingleMember, soundEnabled]
  );

  useEffect(() => {
    if (isLockedSingleMember && lockedMember?.mbrid) {
      setActiveMbrid(lockedMember.mbrid);
      setActiveConversation(null);
      setMessages([]);
      setMobileShowThread(true);
      return;
    }
    if (initialTargetMbrid && mode === 'admin') {
      setActiveMbrid(initialTargetMbrid);
      setMobileShowThread(true);
    }
  }, [initialTargetMbrid, isLockedSingleMember, lockedMember?.mbrid, mode]);

  useEffect(() => {
    if (mode === 'member') {
      loadMemberThread(false);
    } else if (!isLockedSingleMember) {
      loadAdminConversations(false);
    }
  }, [mode, isLockedSingleMember, loadMemberThread, loadAdminConversations]);

  useEffect(() => {
    const targetMbrid = isLockedSingleMember ? lockedMember?.mbrid || null : activeMbrid;
    if (mode === 'admin' && targetMbrid) {
      prevMsgCountRef.current = 0;
      loadAdminThread(targetMbrid, false);
    }
  }, [mode, activeMbrid, isLockedSingleMember, lockedMember?.mbrid, loadAdminThread]);

  // Real-time WebSocket signal listener (`iab_chat_updated`) + fallback sync
  useEffect(() => {
    const onRealtimeChat = () => {
      if (mode === 'member') {
        loadMemberThread(true);
      } else if (isLockedSingleMember && lockedMember?.mbrid) {
        loadAdminThread(lockedMember.mbrid, true);
      } else {
        loadAdminConversations(true);
        if (activeMbrid) loadAdminThread(activeMbrid, true);
      }
    };
    window.addEventListener('iab_chat_updated', onRealtimeChat);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        onRealtimeChat();
      }
    }, 15000);
    return () => {
      window.removeEventListener('iab_chat_updated', onRealtimeChat);
      window.clearInterval(timer);
    };
  }, [mode, activeMbrid, isLockedSingleMember, lockedMember?.mbrid, loadMemberThread, loadAdminConversations, loadAdminThread]);

  // Member search for Admin "New Chat" modal
  useEffect(() => {
    if (!showNewChatModal || mode !== 'admin' || !authToken) return;
    let active = true;
    setIsSearchingMembers(true);
    const timer = setTimeout(() => {
      fetch(`/api/auth/admin/chat-admin-members-search?q=${encodeURIComponent(memberPickerQuery)}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      })
        .then((r) => r.json())
        .then((json) => {
          if (active && json?.success && Array.isArray(json.members)) {
            setMemberPickerList(json.members);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (active) setIsSearchingMembers(false);
        });
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [showNewChatModal, memberPickerQuery, mode, authToken]);

  const resolvedAdminMbrid = isLockedSingleMember ? lockedMember?.mbrid || null : activeMbrid;

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draftText.trim();
    if (!text || isSending) return;
    if (mode === 'admin' && !resolvedAdminMbrid) return;

    setIsSending(true);
    setShowEmojiPicker(false);
    setErrorMsg(null);
    try {
      const endpoint =
        mode === 'member' ? '/api/auth/admin/chat-member-send' : '/api/auth/admin/chat-admin-send';
      const bodyPayload =
        mode === 'member'
          ? { content: text }
          : {
              mbrid: resolvedAdminMbrid,
              memberName: activeConversation?.memberName || lockedMember?.fullName,
              memberBarcode: activeConversation?.memberBarcode || lockedMember?.barcode,
              content: text,
            };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(bodyPayload),
      });
      const json = await res.json();
      if (res.ok && json?.success) {
        setDraftText('');
        if (mode === 'member') {
          const appended: ChatMessageItem[] = Array.isArray(json.appended)
            ? json.appended
            : json.message
              ? [json.message]
              : [];
          setMessages((prev) => [...prev, ...appended]);
          prevMsgCountRef.current += appended.length;
          if (json.conversation) setActiveConversation(json.conversation);
        } else {
          if (json.message) {
            setMessages((prev) => [...prev, json.message]);
            prevMsgCountRef.current += 1;
          }
          if (json.conversation) {
            setActiveConversation(json.conversation);
            setConversations((prev) => {
              const others = prev.filter((c) => c.mbrid !== json.conversation.mbrid);
              return [json.conversation, ...others].sort((a, b) => {
                if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
                return String(b.lastMessageAt || b.updatedAt || '').localeCompare(
                  String(a.lastMessageAt || a.updatedAt || '')
                );
              });
            });
          }
        }
      } else {
        setErrorMsg(json?.error || 'ส่งข้อความไม่สำเร็จ');
      }
    } catch {
      setErrorMsg('ไม่สามารถส่งข้อความได้ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setIsSending(false);
    }
  };

  const handleTogglePin = async (conv: ChatConversationItem) => {
    if (mode !== 'admin') return;
    try {
      const res = await fetch('/api/auth/admin/chat-admin-pin', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ mbrid: conv.mbrid, isPinned: !conv.isPinned }),
      });
      const json = await res.json();
      if (res.ok && json?.success && json.conversation) {
        setConversations((prev) =>
          prev
            .map((c) => (c.mbrid === conv.mbrid ? json.conversation : c))
            .sort((a, b) => {
              if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
              return String(b.lastMessageAt || b.updatedAt || '').localeCompare(
                String(a.lastMessageAt || a.updatedAt || '')
              );
            })
        );
        if (activeConversation?.mbrid === conv.mbrid) {
          setActiveConversation(json.conversation);
        }
      }
    } catch {}
  };

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.memberName.toLowerCase().includes(q) ||
        c.memberBarcode.toLowerCase().includes(q) ||
        c.lastMessageText.toLowerCase().includes(q)
    );
  }, [conversations, searchQuery]);

  const pinnedConversations = useMemo(
    () => filteredConversations.filter((c) => c.isPinned),
    [filteredConversations]
  );
  const regularConversations = useMemo(
    () => filteredConversations.filter((c) => !c.isPinned),
    [filteredConversations]
  );

  const renderConversationRow = (conv: ChatConversationItem) => {
    const isSelected = activeMbrid === conv.mbrid;
    const unread = Number(conv.unreadForAdmin || 0);
    return (
      <button
        key={conv.id}
        type="button"
        onClick={() => {
          setActiveMbrid(conv.mbrid);
          setMobileShowThread(true);
        }}
        className={`w-full text-left px-4 py-3 flex items-center gap-3 transition cursor-pointer ${
          isSelected
            ? 'bg-blue-50/90 dark:bg-blue-950/40'
            : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
        }`}
      >
        <div className="relative shrink-0">
          {conv.memberAvatar ? (
            <img
              src={conv.memberAvatar}
              alt={conv.memberName}
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-full object-cover border border-slate-200 dark:border-slate-700"
            />
          ) : (
            <div className="w-11 h-11 rounded-full bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 font-bold text-xs flex items-center justify-center border border-indigo-200/70 dark:border-indigo-800">
              {getInitials(conv.memberName)}
            </div>
          )}
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900 absolute bottom-0 right-0" />
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
              {conv.memberName}
            </span>
            <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0 tabular-nums">
              {formatChatTime(conv.lastMessageAt || conv.updatedAt)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 mt-0.5">
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {conv.lastMessageText || (conv.memberBarcode ? `รหัส ${conv.memberBarcode}` : 'เริ่มการสนทนา')}
            </p>
            {unread > 0 ? (
              <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#4f5eff] text-white text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                {unread > 99 ? '99+' : unread}
              </span>
            ) : conv.lastMessageSender === 'admin' ? (
              <CheckCheck className="w-3.5 h-3.5 text-blue-500 shrink-0" />
            ) : null}
          </div>
        </div>
      </button>
    );
  };

  return (
    <div className={embedded || mode === 'admin' ? 'w-full' : 'max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6'}>
      {onBack && !embedded && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold transition cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{isEn ? 'Back' : 'ย้อนกลับ'}</span>
          </button>
          <div className="text-xs text-slate-500 dark:text-slate-400 font-medium">
            {mode === 'admin'
              ? 'แชตส่วนตัวระหว่างเจ้าหน้าที่และสมาชิกห้องสมุด (เรียลไทม์)'
              : isEn
                ? 'Private Chat with Librarian'
                : 'แชตสอบถามบรรณารักษ์แบบส่วนตัว (เรียลไทม์)'}
          </div>
        </div>
      )}

      {/* Main Two-Column Chat Card */}
      <div
        className={
          embedded
            ? mobileFullFrame
              ? 'bg-white dark:bg-slate-900 overflow-hidden flex h-[calc(100dvh-44px-68px-env(safe-area-inset-bottom,0px))] md:h-[calc(100vh-260px)] md:min-h-[500px] md:max-h-[720px]'
              : 'bg-white dark:bg-slate-900 overflow-hidden flex h-[calc(100vh-260px)] min-h-[500px] max-h-[720px]'
            : 'bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-sm overflow-hidden flex h-[calc(100vh-200px)] min-h-[540px] max-h-[780px]'
        }
      >
        {/* LEFT SIDEBAR (Hidden completely in locked single-member view) */}
        {!isLockedSingleMember && !sidebarCollapsed && (
          <aside
            className={`w-full md:w-[320px] lg:w-[350px] border-r border-slate-200/80 dark:border-slate-800 flex flex-col bg-white dark:bg-slate-900 shrink-0 ${
              mobileShowThread ? 'hidden md:flex' : 'flex'
            }`}
          >
            {/* Current User Profile Header (Image 7 top-left) */}
            <div className="px-4 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {currentUserAvatar ? (
                  <img
                    src={currentUserAvatar}
                    alt={currentUserName}
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-[#4f5eff]/15 text-[#4f5eff] dark:text-blue-300 font-bold text-sm flex items-center justify-center shrink-0">
                    {getInitials(currentUserName)}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                    {currentUserName}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {currentUserSubtitle || (mode === 'admin' ? 'เจ้าหน้าที่ห้องสมุด' : 'สมาชิกห้องสมุด')}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {mode === 'admin' && (
                  <button
                    type="button"
                    onClick={() => setShowNewChatModal(true)}
                    title="เริ่มแชตกับสมาชิกใหม่"
                    className="p-2 rounded-xl text-slate-500 hover:text-[#4f5eff] hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                )}
                {mode === 'admin' && onOpenChatSettings && (
                  <button
                    type="button"
                    onClick={onOpenChatSettings}
                    title="ตั้งค่าระบบแชตและการแจ้งเตือน"
                    className="p-2 rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                  >
                    <Settings className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Search Input (Admin) */}
            {mode === 'admin' && (
              <div className="p-3.5 border-b border-slate-100 dark:border-slate-800">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ค้นหาชื่อสมาชิก หรือรหัสบาร์โค้ด..."
                    className="w-full pl-9 pr-3.5 py-2 rounded-xl bg-slate-100/90 dark:bg-slate-800/80 text-xs sm:text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#4f5eff]/30"
                  />
                </div>
              </div>
            )}

            {/* Conversation List */}
            <div className="flex-1 overflow-y-auto py-2">
              {mode === 'member' ? (
                <div className="space-y-1">
                  <div className="px-4 py-1.5 text-[11px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider flex items-center gap-1.5">
                    <Pin className="w-3 h-3" />
                    <span>{isEn ? 'Library Support' : 'ช่องทางติดต่อห้องสมุด'}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileShowThread(true)}
                    className="w-full text-left px-4 py-3 flex items-center gap-3 bg-blue-50/90 dark:bg-blue-950/40 cursor-pointer"
                  >
                    <div className="relative shrink-0">
                      <div className="w-11 h-11 rounded-full bg-[#4f5eff] text-white font-bold text-sm flex items-center justify-center">
                        <MessageSquare className="w-5 h-5" />
                      </div>
                      <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900 absolute bottom-0 right-0" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {isEn ? 'Librarian Desk' : 'บรรณารักษ์ / แอดมินห้องสมุด'}
                        </span>
                        <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">
                          {formatChatTime(activeConversation?.lastMessageAt)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {activeConversation?.lastMessageText || libraryName}
                      </p>
                    </div>
                  </button>
                </div>
              ) : isLoading ? (
                <div className="py-12 text-center text-xs text-slate-400">กำลังโหลดห้องสนทนา...</div>
              ) : filteredConversations.length === 0 ? (
                <div className="px-6 py-12 text-center space-y-3">
                  <MessageSquare className="w-9 h-9 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    ยังไม่มีรายการสนทนาจากสมาชิก
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowNewChatModal(true)}
                    className="px-3.5 py-2 rounded-xl bg-[#4f5eff] hover:bg-[#3f4ee8] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>เริ่มทักหาสมาชิก</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {pinnedConversations.length > 0 && (
                    <div>
                      <div className="px-4 py-1.5 text-[11px] font-bold text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                        <Pin className="w-3 h-3" />
                        <span>ปักหมุด (Pinned)</span>
                      </div>
                      <div className="divide-y divide-slate-100/70 dark:divide-slate-800/60">
                        {pinnedConversations.map(renderConversationRow)}
                      </div>
                    </div>
                  )}

                  <div>
                    <div className="px-4 py-1.5 text-[11px] font-bold text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                      <MessageSquare className="w-3 h-3" />
                      <span>ข้อความทั้งหมด ({regularConversations.length})</span>
                    </div>
                    <div className="divide-y divide-slate-100/70 dark:divide-slate-800/60">
                      {regularConversations.map(renderConversationRow)}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </aside>
        )}

        {/* RIGHT THREAD AREA */}
        <section
          className={`flex-1 flex flex-col min-w-0 ${
            mobileFullFrame
              ? 'bg-white md:bg-[#f8f9fc] dark:bg-slate-950'
              : 'bg-[#f8f9fc] dark:bg-slate-950/60'
          } ${
            !mobileShowThread && mode === 'admin' && !isLockedSingleMember ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* Thread Header */}
          <div className="px-3.5 sm:px-5 py-2.5 md:py-3.5 bg-white dark:bg-slate-900 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              {mode === 'admin' && !isLockedSingleMember && (
                <button
                  type="button"
                  onClick={() => setMobileShowThread(false)}
                  className="md:hidden p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                  aria-label="กลับไปรายการแชต"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
              )}
              {!isLockedSingleMember && (
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed((v) => !v)}
                  title={sidebarCollapsed ? 'แสดงแถบรายชื่อ' : 'ซ่อนแถบรายชื่อ'}
                  className="hidden md:flex p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-500 dark:text-slate-300 cursor-pointer transition"
                >
                  {sidebarCollapsed ? (
                    <ChevronsRight className="w-4 h-4" />
                  ) : (
                    <ChevronsLeft className="w-4 h-4" />
                  )}
                </button>
              )}

              {mode === 'member' ? (
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-[#4f5eff] text-white font-bold text-sm flex items-center justify-center shrink-0">
                    <MessageSquare className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                      {isEn ? 'Library Support Desk' : 'บรรณารักษ์ / แอดมินห้องสมุด'}
                    </h2>
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-emerald-500" />
                      <span>{libraryName}</span>
                    </div>
                  </div>
                </div>
              ) : activeConversation || lockedMember ? (
                (() => {
                  const displayName = activeConversation?.memberName || lockedMember?.fullName || '';
                  const displayBarcode =
                    activeConversation?.memberBarcode ||
                    lockedMember?.barcode ||
                    `#${activeConversation?.mbrid || lockedMember?.mbrid || ''}`;
                  const displayAvatar = activeConversation?.memberAvatar || lockedMember?.avatar;
                  return (
                    <div className="flex items-center gap-3 min-w-0">
                      {displayAvatar ? (
                        <img
                          src={displayAvatar}
                          alt={displayName}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-full bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 font-bold text-xs flex items-center justify-center shrink-0">
                          {getInitials(displayName)}
                        </div>
                      )}
                      <div className="min-w-0">
                        <h2 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                          {displayName}
                        </h2>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
                          <span>รหัสสมาชิก: {displayBarcode}</span>
                          {isLockedSingleMember && (
                            <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                              · แชทส่วนตัวเฉพาะสมาชิกรายนี้
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })()
              ) : (
                <div className="text-sm font-semibold text-slate-400">เลือกสมาชิกจากด้านซ้ายเพื่อเริ่มสนทนา</div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {mode === 'admin' && !isLockedSingleMember && activeConversation && (
                <button
                  type="button"
                  onClick={() => handleTogglePin(activeConversation)}
                  title={activeConversation.isPinned ? 'เลิกปักหมุด' : 'ปักหมุดการสนทนา'}
                  className={`p-2 rounded-xl border transition cursor-pointer ${
                    activeConversation.isPinned
                      ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-600 dark:text-amber-400'
                      : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Pin className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (mode === 'member') loadMemberThread(false);
                  else if (isLockedSingleMember && lockedMember?.mbrid) {
                    loadAdminThread(lockedMember.mbrid, false);
                  } else {
                    loadAdminConversations(true);
                    if (activeMbrid) loadAdminThread(activeMbrid, false);
                  }
                }}
                title="รีเฟรชข้อความ"
                className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Messages Stream */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4">
            {!chatEnabled && mode === 'member' && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs sm:text-sm text-amber-800 dark:text-amber-200 text-center">
                ขณะนี้ห้องสมุดปิดให้บริการแชตส่วนตัวชั่วคราว สามารถติดต่อได้ที่เคาน์เตอร์บริการยืม-คืน
              </div>
            )}

            {mode === 'member' && welcomeMessage && (
              <div className="flex items-start gap-2.5 max-w-xl">
                <div className="w-8 h-8 rounded-full bg-[#4f5eff] text-white flex items-center justify-center shrink-0 mt-0.5">
                  <MessageSquare className="w-4 h-4" />
                </div>
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {libraryName}
                  </div>
                  <div className="rounded-2xl rounded-tl-md bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 px-4 py-3 text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed shadow-2xs">
                    {welcomeMessage}
                  </div>
                </div>
              </div>
            )}

            {isLockedSingleMember && isLoading && messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 space-y-2 py-16">
                <RefreshCw className="w-7 h-7 text-slate-300 dark:text-slate-600 animate-spin" />
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  กำลังโหลดประวัติการสนทนาส่วนตัว...
                </p>
              </div>
            ) : mode === 'admin' && !isLockedSingleMember && !activeConversation ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-slate-400 space-y-2 py-16">
                <MessageSquare className="w-10 h-10 text-slate-300 dark:text-slate-600" />
                <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                  เลือกห้องสนทนาจากรายการทางซ้าย หรือกดปุ่ม + เพื่อทักหาสมาชิก
                </p>
              </div>
            ) : messages.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400 dark:text-slate-500">
                {mode === 'member'
                  ? 'พิมพ์ข้อความด้านล่างเพื่อเริ่มต้นสนทนากับบรรณารักษ์'
                  : 'ยังไม่มีข้อความในห้องสนทนานี้ พิมพ์ข้อความด้านล่างเพื่อเริ่มคุยกับสมาชิก'}
              </div>
            ) : (
              messages.map((msg) => {
                const isOwn =
                  (mode === 'admin' && msg.senderRole === 'admin') ||
                  (mode === 'member' && msg.senderRole === 'member');
                return (
                  <div
                    key={msg.id}
                    className={`flex items-end gap-2.5 ${isOwn ? 'justify-end' : 'justify-start'}`}
                  >
                    {!isOwn && (
                      <div className="w-8 h-8 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-[11px] flex items-center justify-center shrink-0 overflow-hidden">
                        {msg.senderAvatar ? (
                          <img
                            src={msg.senderAvatar}
                            alt={msg.senderName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          getInitials(msg.senderName)
                        )}
                      </div>
                    )}

                    <div className={`max-w-[78%] sm:max-w-[68%] space-y-1 ${isOwn ? 'items-end flex flex-col' : ''}`}>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 px-1 flex items-center gap-1.5">
                        {!isOwn && <span className="font-semibold text-slate-600 dark:text-slate-300">{msg.senderName}</span>}
                        <span className="tabular-nums">{formatMessageBubbleTime(msg.createdAt)}</span>
                        {isOwn && (
                          msg.isRead ? (
                            <CheckCheck className="w-3.5 h-3.5 text-blue-500" />
                          ) : (
                            <Check className="w-3.5 h-3.5 text-slate-400" />
                          )
                        )}
                      </div>
                      <div
                        className={`px-3.5 sm:px-4 py-2 sm:py-2.5 text-[13px] sm:text-sm leading-relaxed whitespace-pre-wrap break-words ${
                          isOwn
                            ? 'bg-[#4f5eff] text-white rounded-[20px] rounded-br-md shadow-xs'
                            : 'bg-[#f0f2f5] dark:bg-slate-800 text-slate-800 dark:text-slate-100 rounded-[20px] rounded-bl-md'
                        }`}
                      >
                        {msg.content}
                      </div>
                    </div>

                    {isOwn && (
                      <div className="w-8 h-8 rounded-full bg-[#4f5eff]/15 text-[#4f5eff] dark:text-blue-300 font-bold text-[11px] flex items-center justify-center shrink-0 overflow-hidden">
                        {currentUserAvatar ? (
                          <img
                            src={currentUserAvatar}
                            alt={currentUserName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          getInitials(currentUserName)
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {errorMsg && (
            <div className="mx-4 mb-2 px-3.5 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}

          {/* Bottom Message Input Composer */}
          <form
            onSubmit={handleSendMessage}
            className={`relative px-3 sm:px-4 pt-2.5 bg-white dark:bg-slate-900 border-t border-slate-100 md:border-slate-200/80 dark:border-slate-800 flex items-center gap-2 sm:gap-2.5 shrink-0 ${
              mobileFullFrame ? 'pb-8 md:pb-3' : 'pb-3'
            }`}
          >
            {showEmojiPicker && (
              <div className="absolute bottom-20 md:bottom-16 left-4 z-20 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-lg p-2.5 flex flex-wrap gap-1 max-w-[260px]">
                {QUICK_EMOJIS.map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => {
                      setDraftText((prev) => `${prev}${em}`);
                      setShowEmojiPicker(false);
                    }}
                    className="w-9 h-9 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 text-lg flex items-center justify-center cursor-pointer"
                  >
                    {em}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowEmojiPicker((v) => !v)}
              disabled={(mode === 'member' && !chatEnabled) || (mode === 'admin' && !resolvedAdminMbrid)}
              aria-label="เลือกอีโมจิ"
              className="p-2.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer disabled:opacity-40"
            >
              <Smile className="w-5 h-5" />
            </button>

            <input
              type="text"
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              disabled={(mode === 'member' && !chatEnabled) || (mode === 'admin' && !resolvedAdminMbrid)}
              placeholder={
                mode === 'member' && !chatEnabled
                  ? 'ระบบแชตปิดให้บริการชั่วคราว'
                  : isEn
                    ? 'Write a message...'
                    : 'ส่งข้อความ...'
              }
              className={`flex-1 min-w-0 px-4 py-2.5 bg-slate-100/90 dark:bg-slate-800/80 text-sm text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#4f5eff]/30 disabled:opacity-50 ${
                mobileFullFrame ? 'rounded-full md:rounded-xl' : 'rounded-xl'
              }`}
            />

            <button
              type="submit"
              disabled={
                !draftText.trim() ||
                isSending ||
                (mode === 'member' && !chatEnabled) ||
                (mode === 'admin' && !resolvedAdminMbrid)
              }
              aria-label="ส่งข้อความ"
              className={`w-10 h-10 bg-emerald-500 hover:bg-emerald-600 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white flex items-center justify-center shrink-0 transition cursor-pointer shadow-xs ${
                mobileFullFrame ? 'rounded-full md:rounded-xl' : 'rounded-xl'
              }`}
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>
      </div>

      {/* Admin New Chat Member Picker Modal */}
      {showNewChatModal && mode === 'admin' && !isLockedSingleMember && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-2xs flex items-center justify-center p-4"
          onClick={() => setShowNewChatModal(false)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl max-w-md w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                เลือกสมาชิกเพื่อเริ่มการสนทนาส่วนตัว
              </h3>
              <button
                type="button"
                onClick={() => setShowNewChatModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={memberPickerQuery}
                  onChange={(e) => setMemberPickerQuery(e.target.value)}
                  placeholder="พิมพ์ชื่อสมาชิก หรือรหัสบาร์โค้ด..."
                  autoFocus
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs sm:text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:border-[#4f5eff]"
                />
              </div>

              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {isSearchingMembers ? (
                  <div className="py-8 text-center text-xs text-slate-400">กำลังค้นหาสมาชิก...</div>
                ) : memberPickerList.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400">ไม่พบรายชื่อสมาชิก</div>
                ) : (
                  memberPickerList.map((m) => (
                    <button
                      key={m.mbrid}
                      type="button"
                      onClick={() => {
                        setShowNewChatModal(false);
                        setActiveMbrid(m.mbrid);
                        setMobileShowThread(true);
                      }}
                      className="w-full text-left py-2.5 px-2 hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded-lg flex items-center gap-3 cursor-pointer transition"
                    >
                      <div className="w-9 h-9 rounded-full bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 font-bold text-xs flex items-center justify-center shrink-0 overflow-hidden">
                        {m.avatar ? (
                          <img
                            src={m.avatar}
                            alt={m.fullName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <User className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {m.fullName}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                          {m.barcode || `#${m.mbrid}`}
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
