import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Newspaper,
  Plus,
  Search,
  Edit3,
  Trash2,
  Eye,
  Pin,
  CheckCircle,
  XCircle,
  Save,
  BookOpen,
  Calendar,
  User,
  Upload,
  Tag,
  Clock,
  Link2,
  BarChart3,
  FileText,
  Sparkles,
  ExternalLink,
  Paperclip,
  Download,
  X
} from 'lucide-react';
import {
  ArticleAttachment,
  ArticleNewsItem,
  ArticlePublishStatus,
  ArticleTaxonomyConfig,
  DEFAULT_ARTICLES_NEWS,
  DEFAULT_ARTICLE_TAXONOMY,
  filterLegacySampleArticles,
  LinkedBookRef,
  loadPortalConfigFromDb,
  savePortalConfigToDb
} from '../../types/systemAdminPortal';

const createEmptyArticleDraft = (): ArticleNewsItem => ({
  id: `art_${Date.now()}`,
  title: '',
  category: 'ประกาศสำคัญ',
  tags: [],
  summary: '',
  content: '',
  coverImageUrl: '',
  mediaUrl: '',
  linkedBooks: [],
  author: 'บรรณารักษ์ห้องสมุด',
  publishedAt: new Date().toISOString().slice(0, 10),
  publishStatus: 'draft',
  scheduledAt: '',
  expiresAt: '',
  isPublished: false,
  isPinned: false,
  featuredOnOpac: false,
  views: 0
});
import {
  RichTextEditor,
  isSafeAttachmentUrl,
  isSafeWebUrl,
  sanitizeRichHtml,
  stripHtmlToText
} from './RichTextEditor';

interface ArticlesNewsManagerProps {
  activeSubItemId?: string;
  onSelectSubItemId?: (id: string) => void;
  libraryBooks?: any[];
  onNotify: (msg: string, isError?: boolean) => void;
}

export const ArticlesNewsManager: React.FC<ArticlesNewsManagerProps> = ({
  activeSubItemId = 'art_editor',
  onSelectSubItemId,
  libraryBooks = [],
  onNotify
}) => {
  const [items, setItems] = useState<ArticleNewsItem[]>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_articles_news');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return filterLegacySampleArticles(parsed);
      }
    } catch {}
    return DEFAULT_ARTICLES_NEWS;
  });

  const [taxonomy, setTaxonomy] = useState<ArticleTaxonomyConfig>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_articles_taxonomy');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && Array.isArray(parsed.categories)) return parsed;
      }
    } catch {}
    return DEFAULT_ARTICLE_TAXONOMY;
  });

  const [selectedArticleId, setSelectedArticleId] = useState<string>(() => items[0]?.id || '');
  const [draft, setDraft] = useState<ArticleNewsItem>(() => items[0] || createEmptyArticleDraft());
  const [isNewDraft, setIsNewDraft] = useState(() => items.length === 0);

  // List & Reader filters
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PUBLISHED' | 'SCHEDULED' | 'DRAFT'>('ALL');
  const [showLivePreview, setShowLivePreview] = useState(false);
  const [readerModalItem, setReaderModalItem] = useState<ArticleNewsItem | null>(null);

  // Category & Tag & Book linking inputs
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [newTagInput, setNewTagInput] = useState('');
  const [editorNewCategoryInput, setEditorNewCategoryInput] = useState('');
  const [editorNewTagInput, setEditorNewTagInput] = useState('');
  const [bookSearchInput, setBookSearchInput] = useState('');

  useEffect(() => {
    let active = true;
    loadPortalConfigFromDb<ArticleNewsItem[]>(
      'articles_news',
      'iab_sys_articles_news',
      DEFAULT_ARTICLES_NEWS
    ).then(loaded => {
      if (active && Array.isArray(loaded)) {
        const cleaned = filterLegacySampleArticles(loaded);
        setItems(cleaned);
        if (cleaned.length > 0) {
          const match = cleaned.find(i => i.id === selectedArticleId) || cleaned[0];
          if (match && !isNewDraft) {
            setSelectedArticleId(match.id);
            setDraft({ ...match });
          }
        } else {
          setSelectedArticleId('');
          setIsNewDraft(true);
        }
      }
    });
    loadPortalConfigFromDb<ArticleTaxonomyConfig>(
      'articles_news_taxonomy',
      'iab_sys_articles_taxonomy',
      DEFAULT_ARTICLE_TAXONOMY
    ).then(loadedTax => {
      if (active && loadedTax && Array.isArray(loadedTax.categories)) {
        setTaxonomy(loadedTax);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const persistItems = async (nextItems: ArticleNewsItem[], toastMsg?: string) => {
    setItems(nextItems);
    const ok = await savePortalConfigToDb(
      'articles_news',
      'iab_sys_articles_news',
      nextItems,
      'iab_articles_news_updated'
    );
    if (toastMsg) {
      onNotify(
        ok ? toastMsg : `${toastMsg} (บันทึกลงเครื่องแล้ว แต่ซิงค์ Supabase ไม่สำเร็จ)`,
        !ok
      );
    }
  };

  const persistTaxonomy = async (nextTax: ArticleTaxonomyConfig, toastMsg?: string) => {
    setTaxonomy(nextTax);
    const ok = await savePortalConfigToDb('articles_news_taxonomy', 'iab_sys_articles_taxonomy', nextTax);
    if (toastMsg) {
      onNotify(
        ok ? toastMsg : `${toastMsg} (บันทึกลงเครื่องแล้ว แต่ซิงค์ Supabase ไม่สำเร็จ)`,
        !ok
      );
    }
  };

  const selectArticleForWork = (item: ArticleNewsItem, targetSubTab?: string) => {
    setIsNewDraft(false);
    setSelectedArticleId(item.id);
    setDraft({
      ...item,
      tags: item.tags || [],
      galleryImages: Array.isArray(item.galleryImages) ? item.galleryImages : [],
      linkedBooks: item.linkedBooks || [],
      attachments: item.attachments || []
    });
    if (targetSubTab && onSelectSubItemId) {
      onSelectSubItemId(targetSubTab);
    }
  };

  const handleCreateNewArticle = (goToEditor = true) => {
    const newArt: ArticleNewsItem = {
      id: `art_${Date.now()}`,
      title: '',
      category: taxonomy.categories[0] || 'ข่าวประชาสัมพันธ์',
      tags: [],
      summary: '',
      content: '',
      coverImageUrl: '',
      galleryImages: [],
      mediaUrl: '',
      attachments: [],
      linkedBooks: [],
      author: 'บรรณารักษ์ห้องสมุด',
      publishedAt: new Date().toISOString().slice(0, 10),
      publishStatus: 'draft',
      scheduledAt: '',
      expiresAt: '',
      isPublished: false,
      isPinned: false,
      featuredOnOpac: false,
      views: 0
    };
    setIsNewDraft(true);
    setSelectedArticleId(newArt.id);
    setDraft(newArt);
    setShowLivePreview(false);
    if (goToEditor && onSelectSubItemId) {
      onSelectSubItemId('art_editor');
    }
  };

  const handleSaveDraft = async (overrideStatus?: ArticlePublishStatus) => {
    if (!draft.title.trim()) {
      onNotify('กรุณากรอกหัวข้อบทความหรือข่าวสาร', true);
      return;
    }
    const statusToSave: ArticlePublishStatus =
      overrideStatus || draft.publishStatus || (draft.isPublished ? 'published' : 'draft');
    const cleanRichHtml = sanitizeRichHtml(draft.content || '');
    const plainContentText = stripHtmlToText(cleanRichHtml);

    const cleanItem: ArticleNewsItem = {
      ...draft,
      title: draft.title.trim(),
      summary: draft.summary.trim() || plainContentText.slice(0, 140),
      content: cleanRichHtml,
      coverImageUrl: (draft.coverImageUrl || '').trim(),
      galleryImages: Array.isArray(draft.galleryImages)
        ? draft.galleryImages.map(u => String(u || '').trim()).filter(Boolean)
        : [],
      mediaUrl: (draft.mediaUrl || '').trim(),
      attachments: Array.isArray(draft.attachments) ? draft.attachments : [],
      author: (draft.author || '').trim() || 'บรรณารักษ์ห้องสมุด',
      tags: Array.isArray(draft.tags) ? draft.tags : [],
      linkedBooks: Array.isArray(draft.linkedBooks) ? draft.linkedBooks : [],
      publishStatus: statusToSave,
      isPublished: statusToSave === 'published'
    };

    const exists = items.some(it => it.id === cleanItem.id);
    const nextItems = exists
      ? items.map(it => (it.id === cleanItem.id ? cleanItem : it))
      : [cleanItem, ...items];

    setIsNewDraft(false);
    setDraft(cleanItem);
    await persistItems(
      nextItems,
      exists
        ? `บันทึกการเปลี่ยนแปลงบทความ "${cleanItem.title}" เรียบร้อยแล้ว`
        : `สร้างและบันทึกบทความ "${cleanItem.title}" เรียบร้อยแล้ว`
    );
  };

  // Real click-to-read tracking: increments views & persists to DB
  const handleReadArticleAndCountClick = async (item: ArticleNewsItem) => {
    const nowTime = new Date().toISOString();
    const updatedItem: ArticleNewsItem = {
      ...item,
      views: Number(item.views || 0) + 1,
      lastViewedAt: nowTime
    };
    const nextItems = items.map(it => (it.id === item.id ? updatedItem : it));
    setReaderModalItem(updatedItem);
    if (draft.id === item.id) {
      setDraft(prev => ({ ...prev, views: updatedItem.views, lastViewedAt: nowTime }));
    }
    await persistItems(nextItems);
  };

  const [pendingDeleteArticle, setPendingDeleteArticle] = useState<ArticleNewsItem | null>(null);
  const [galleryUrlInput, setGalleryUrlInput] = useState('');

  const handleDeleteArticle = (item: ArticleNewsItem) => {
    setPendingDeleteArticle(item);
  };

  const confirmDeleteArticle = async () => {
    if (!pendingDeleteArticle) return;
    const item = pendingDeleteArticle;
    setPendingDeleteArticle(null);
    const nextItems = items.filter(it => it.id !== item.id);
    await persistItems(nextItems, `ลบบทความ "${item.title}" ออกจากระบบแล้ว`);
    if (selectedArticleId === item.id && nextItems.length > 0) {
      selectArticleForWork(nextItems[0]);
    }
  };

  const handleUploadGalleryImages = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    Array.from(files).forEach(file => {
      if (!file.type.startsWith('image/')) {
        onNotify(`ไฟล์ "${file.name}" ไม่ใช่รูปภาพ`, true);
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        onNotify(`รูปภาพ "${file.name}" มีขนาดเกิน 10 MB`, true);
        return;
      }
      const reader = new FileReader();
      reader.onload = ev => {
        const raw = String(ev.target?.result || '');
        const img = new Image();
        img.onload = () => {
          const maxW = 1280;
          const scale = img.width > maxW ? maxW / img.width : 1;
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext('2d');
          let outUrl = raw;
          if (ctx) {
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            try {
              outUrl = canvas.toDataURL('image/webp', 0.8);
            } catch {
              outUrl = canvas.toDataURL('image/jpeg', 0.8);
            }
          }
          setDraft(prev => ({
            ...prev,
            galleryImages: [...(prev.galleryImages || []), outUrl]
          }));
        };
        img.src = raw;
      };
      reader.readAsDataURL(file);
    });
  };

  const formatFileSize = (bytes: number): string => {
    if (!bytes || bytes < 1024) return `${bytes || 0} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const handleUploadAttachments = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    Array.from(files).forEach(file => {
      if (file.size > 8 * 1024 * 1024) {
        onNotify(`ไฟล์ "${file.name}" มีขนาดเกิน 8 MB กรุณาลดขนาดไฟล์หรือใส่เป็นลิงก์แทน`, true);
        return;
      }
      const reader = new FileReader();
      reader.onload = ev => {
        const dataUrl = String(ev.target?.result || '');
        if (!isSafeAttachmentUrl(dataUrl)) {
          onNotify(`ไม่รองรับประเภทไฟล์ "${file.name}" กรุณาอัปโหลด PDF, Word, Excel, PowerPoint, CSV, TXT, ZIP หรือรูปภาพ`, true);
          return;
        }
        const newAtt: ArticleAttachment = {
          id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          sizeBytes: file.size,
          mimeType: file.type || 'application/octet-stream',
          dataUrl,
          uploadedAt: new Date().toLocaleDateString('th-TH')
        };
        setDraft(prev => ({
          ...prev,
          attachments: [...(prev.attachments || []), newAtt]
        }));
      };
      reader.readAsDataURL(file);
    });
  };

  const handleRemoveAttachment = (attId: string) => {
    setDraft(prev => ({
      ...prev,
      attachments: (prev.attachments || []).filter(a => a.id !== attId)
    }));
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...items]
      .sort((a, b) => {
        if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
        return b.publishedAt.localeCompare(a.publishedAt);
      })
      .filter(item => {
        const effStatus = item.publishStatus || (item.isPublished ? 'published' : 'draft');
        if (categoryFilter !== 'ALL' && item.category !== categoryFilter) return false;
        if (statusFilter === 'PUBLISHED' && effStatus !== 'published') return false;
        if (statusFilter === 'SCHEDULED' && effStatus !== 'scheduled') return false;
        if (statusFilter === 'DRAFT' && effStatus !== 'draft') return false;
        if (q) {
          const hay = `${item.title} ${item.summary} ${item.author} ${item.category} ${(item.tags || []).join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [items, searchQuery, categoryFilter, statusFilter]);

  const matchingBooks = useMemo(() => {
    const q = bookSearchInput.trim().toLowerCase();
    const list = Array.isArray(libraryBooks) ? libraryBooks : [];
    const linkedIds = new Set((draft.linkedBooks || []).map(b => String(b.id)));
    return list
      .filter(b => {
        if (!b || linkedIds.has(String(b.id))) return false;
        if (!q) return true;
        const hay = `${b.title || ''} ${b.author || ''} ${b.isbn || ''} ${b.accession_no || ''} ${b.call_number || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 12);
  }, [libraryBooks, bookSearchInput, draft.linkedBooks]);

  const totalViews = useMemo(() => items.reduce((s, i) => s + Number(i.views || 0), 0), [items]);
  const publishedCount = items.filter(i => (i.publishStatus || (i.isPublished ? 'published' : 'draft')) === 'published').length;
  const pinnedCount = items.filter(i => i.isPinned).length;

  const getStatusLabel = (item: ArticleNewsItem) => {
    const st = item.publishStatus || (item.isPublished ? 'published' : 'draft');
    if (st === 'published') return { label: 'เผยแพร่แล้ว', cls: 'text-emerald-700 dark:text-emerald-300' };
    if (st === 'scheduled') return { label: 'ตั้งเวลาโพสต์', cls: 'text-indigo-700 dark:text-indigo-300' };
    if (st === 'archived') return { label: 'หมดอายุ / เก็บถาวร', cls: 'text-slate-500 dark:text-slate-400' };
    return { label: 'ฉบับร่าง', cls: 'text-amber-700 dark:text-amber-300' };
  };

  // Shared Article Selector Bar for Editor / Taxonomy / Publish Settings modes
  const renderArticleSelectorBar = () => (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-4 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">
        <span className="text-xs font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0">
          บทความที่กำลังจัดการ:
        </span>
        <select
          value={isNewDraft ? '__NEW__' : draft.id}
          onChange={e => {
            const val = e.target.value;
            if (val === '__NEW__') {
              handleCreateNewArticle(false);
              return;
            }
            const found = items.find(i => i.id === val);
            if (found) selectArticleForWork(found);
          }}
          className="flex-1 min-w-[240px] max-w-xl px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 focus:outline-none focus:border-amber-500"
        >
          {isNewDraft && <option value="__NEW__">+ บทความใหม่ (ยังไม่บันทึก)</option>}
          {items.map(it => (
            <option key={it.id} value={it.id}>
              {it.isPinned ? '[ปักหมุด] ' : ''}
              {it.title} ({Number(it.views || 0).toLocaleString()} คลิกอ่าน)
            </option>
          ))}
        </select>
        <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
          ยอดคลิกอ่าน: <strong className="text-slate-900 dark:text-slate-100">{Number(draft.views || 0).toLocaleString()}</strong> ครั้ง
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => handleCreateNewArticle(true)}
          className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>สร้างบทความใหม่</span>
        </button>
        <button
          type="button"
          onClick={() => setShowLivePreview(true)}
          className="px-3.5 py-2 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800/70 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <Eye className="w-3.5 h-3.5" />
          <span>ดูตัวอย่างก่อนโพสต์ (Preview)</span>
        </button>
        <button
          type="button"
          onClick={() => handleSaveDraft()}
          className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap"
        >
          <Save className="w-4 h-4" />
          <span>บันทึกบทความ</span>
        </button>
      </div>
    </div>
  );

  const effectiveMode =
    activeSubItemId === 'art_list' ||
    activeSubItemId === 'art_editor' ||
    activeSubItemId === 'art_categories_tags' ||
    activeSubItemId === 'art_publish_settings'
      ? activeSubItemId
      : 'art_editor';

  return (
    <div className="space-y-5">
      {/* MODE 1: รายการบทความทั้งหมด & นับยอดคลิกอ่าน */}
      {effectiveMode === 'art_list' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs">
          <div className="p-5 bg-slate-50/70 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">รายการบทความและข่าวสารห้องสมุด</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                ทั้งหมด {items.length} รายการ · เผยแพร่ {publishedCount} รายการ · ปักหมุด {pinnedCount} รายการ · ยอดคลิกอ่านรวม {totalViews.toLocaleString()} ครั้ง
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleCreateNewArticle(true)}
              className="px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-xl text-xs font-bold inline-flex items-center gap-2 transition cursor-pointer whitespace-nowrap shrink-0 self-start md:self-auto"
            >
              <Plus className="w-4 h-4 text-amber-400" />
              <span>เขียนบทความ / ข่าวสารใหม่</span>
            </button>
          </div>

          <div className="p-4 border-b border-slate-200 dark:border-slate-700/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white dark:bg-slate-900">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="ค้นหาหัวข้อบทความ, แท็ก, หมวดหมู่, ผู้เขียน..."
                className="w-full pl-9 pr-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:border-amber-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={categoryFilter}
                onChange={e => setCategoryFilter(e.target.value)}
                className="px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900"
              >
                <option value="ALL">หมวดหมู่: ทั้งหมด</option>
                {taxonomy.categories.map(cat => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
                {(['ALL', 'PUBLISHED', 'SCHEDULED', 'DRAFT'] as const).map(st => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                      statusFilter === st ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    {st === 'ALL'
                      ? 'ทั้งหมด'
                      : st === 'PUBLISHED'
                        ? 'เผยแพร่'
                        : st === 'SCHEDULED'
                          ? 'ตั้งเวลา'
                          : 'ฉบับร่าง'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredItems.length === 0 ? (
            <div className="p-12 text-center space-y-3">
              <Newspaper className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-sm font-bold text-slate-800 dark:text-slate-100">ไม่พบบทความหรือข่าวสารที่ค้นหา</p>
              <button
                type="button"
                onClick={() => handleCreateNewArticle(true)}
                className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>สร้างบทความแรก</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 font-semibold">
                  <tr>
                    <th className="py-3 px-4 w-20">ภาพปก</th>
                    <th className="py-3 px-4">หัวข้อบทความ / ข่าวสาร</th>
                    <th className="py-3 px-4 whitespace-nowrap">หมวดหมู่และแท็ก</th>
                    <th className="py-3 px-4 whitespace-nowrap">หนังสือเชื่อมโยง</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">ยอดคลิกอ่าน</th>
                    <th className="py-3 px-4 whitespace-nowrap">สถานะเผยแพร่</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80">
                  {filteredItems.map(item => {
                    const st = getStatusLabel(item);
                    const linkedCount = Array.isArray(item.linkedBooks) ? item.linkedBooks.length : 0;
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/70 transition">
                        <td className="py-3 px-4 align-middle">
                          {item.coverImageUrl ? (
                            <img
                              src={item.coverImageUrl}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="w-16 h-12 object-cover rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800"
                            />
                          ) : (
                            <div className="w-16 h-12 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                              <BookOpen className="w-5 h-5" />
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 align-middle max-w-md">
                          <button
                            type="button"
                            onClick={() => handleReadArticleAndCountClick(item)}
                            className="text-left font-bold text-slate-900 dark:text-slate-100 hover:text-amber-700 dark:hover:text-amber-300 text-sm leading-snug cursor-pointer"
                            title="คลิกเพื่อเปิดอ่านและนับยอดคลิกอ่าน +1"
                          >
                            {item.isPinned && <span className="text-amber-700 dark:text-amber-300 mr-1.5">[ปักหมุด]</span>}
                            {item.title}
                          </button>
                          <p className="text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">{item.summary}</p>
                          <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-1.5">
                            <span>โดย {item.author}</span>
                            <span>·</span>
                            <span className="font-mono tabular-nums">{item.publishedAt}</span>
                            {Array.isArray(item.attachments) && item.attachments.length > 0 && (
                              <>
                                <span>·</span>
                                <span className="inline-flex items-center gap-1 text-indigo-700 dark:text-indigo-300 font-semibold font-mono tabular-nums">
                                  <Paperclip className="w-3 h-3" />
                                  แนบ {item.attachments.length} ไฟล์
                                </span>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4 align-middle">
                          <div className="font-semibold text-slate-800 dark:text-slate-100">{item.category}</div>
                          {Array.isArray(item.tags) && item.tags.length > 0 && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {item.tags.map(t => `#${t}`).join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 align-middle font-mono tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                          {linkedCount > 0 ? `${linkedCount} เล่ม` : '-'}
                        </td>
                        <td className="py-3 px-4 align-middle text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleReadArticleAndCountClick(item)}
                            className="font-mono tabular-nums font-bold text-indigo-700 dark:text-indigo-300 hover:underline cursor-pointer"
                            title="คลิกเพื่อเปิดอ่าน (+1 ยอดคลิกอ่าน)"
                          >
                            {Number(item.views || 0).toLocaleString()} ครั้ง
                          </button>
                        </td>
                        <td className="py-3 px-4 align-middle whitespace-nowrap">
                          <span className={`font-semibold ${st.cls}`}>{st.label}</span>
                          {item.expiresAt && (
                            <div className="text-[10px] text-slate-400 font-mono tabular-nums">
                              หมดอายุ: {item.expiresAt.replace('T', ' ')}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 align-middle text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleReadArticleAndCountClick(item)}
                              title="เปิดอ่านและนับยอดคลิก (+1)"
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-indigo-700 dark:hover:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => selectArticleForWork(item, 'art_editor')}
                              title="แก้ไขเนื้อหาและสื่อ"
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-amber-700 dark:hover:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => selectArticleForWork(item, 'art_categories_tags')}
                              title="จัดการแท็กและเชื่อมโยงหนังสือ"
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                            >
                              <Link2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => selectArticleForWork(item, 'art_publish_settings')}
                              title="ตั้งค่าการเผยแพร่"
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              <Clock className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteArticle(item)}
                              title="ลบบทความ"
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MODE 2: เนื้อหาบทความและสื่อ (Content Editor + Preview + Click/Read View Counter) */}
      {effectiveMode === 'art_editor' && (
        <div className="space-y-5">
          {renderArticleSelectorBar()}

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Left/Main Content & Media Editor */}
            <div className="xl:col-span-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs">
              <div className="px-5 py-4 bg-slate-50/70 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    ส่วนกรอกเนื้อหาบทความและสื่อประกอบ (Content Editor)
                  </h4>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  ความยาว {stripHtmlToText(draft.content).length.toLocaleString()} ตัวอักษร
                </span>
              </div>

              <div className="p-5 space-y-4 text-xs">
                <div className="space-y-1.5">
                  <label className="font-bold text-slate-700 dark:text-slate-200 block">หัวข้อบทความ / ข่าวสาร *</label>
                  <input
                    type="text"
                    value={draft.title}
                    onChange={e => setDraft({ ...draft, title: e.target.value })}
                    placeholder="กรอกหัวข้อข่าวประชาสัมพันธ์ หรือชื่อบทความ..."
                    className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-600 rounded-xl text-sm font-bold text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="font-bold text-slate-700 dark:text-slate-200 block">ผู้เขียน / ฝ่ายงานที่เผยแพร่</label>
                    <input
                      type="text"
                      value={draft.author}
                      onChange={e => setDraft({ ...draft, author: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl text-slate-800 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="font-bold text-slate-700 dark:text-slate-200 block">วันที่บทความ / ข่าวสาร</label>
                    <input
                      type="date"
                      value={draft.publishedAt}
                      onChange={e => setDraft({ ...draft, publishedAt: e.target.value })}
                      className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl font-mono tabular-nums text-slate-800 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="font-bold text-slate-700 dark:text-slate-200 block">คำโปรย / บทคัดย่อ (Excerpt)</label>
                  <input
                    type="text"
                    value={draft.summary}
                    onChange={e => setDraft({ ...draft, summary: e.target.value })}
                    placeholder="ข้อความสรุปสั้นๆ 1-2 บรรทัดสำหรับแสดงหน้าแรก"
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl text-slate-800 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                  />
                </div>

                {/* Inline Category & Tags Assignment inside Content Editor */}
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-3">
                  <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-100">
                    <Tag className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    <span>หมวดหมู่และแท็กบทความ</span>
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="font-semibold text-slate-700 dark:text-slate-200 block">หมวดหมู่บทความ</label>
                      <select
                        value={draft.category}
                        onChange={e => setDraft({ ...draft, category: e.target.value })}
                        className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                      >
                        {taxonomy.categories.map(cat => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={editorNewCategoryInput}
                          onChange={e => setEditorNewCategoryInput(e.target.value)}
                          placeholder="เพิ่มหมวดหมู่ใหม่..."
                          className="flex-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const val = editorNewCategoryInput.trim();
                            if (!val) return;
                            if (!taxonomy.categories.includes(val)) {
                              const nextTax = { ...taxonomy, categories: [...taxonomy.categories, val] };
                              persistTaxonomy(nextTax, `เพิ่มหมวดหมู่ "${val}" แล้ว`);
                            }
                            setDraft(prev => ({ ...prev, category: val }));
                            setEditorNewCategoryInput('');
                          }}
                          className="px-2.5 py-1.5 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg font-bold cursor-pointer whitespace-nowrap shrink-0"
                        >
                          + หมวดหมู่
                        </button>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="font-semibold text-slate-700 dark:text-slate-200 block">
                        แท็ก (เลือกแล้ว {(draft.tags || []).length} แท็ก)
                      </label>
                      <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-lg">
                        {taxonomy.tags.map(tag => {
                          const active = (draft.tags || []).includes(tag);
                          return (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => {
                                const cur = draft.tags || [];
                                setDraft({
                                  ...draft,
                                  tags: active ? cur.filter(t => t !== tag) : [...cur, tag]
                                });
                              }}
                              className={`px-2 py-1 rounded-md border text-[11px] font-semibold transition cursor-pointer whitespace-nowrap ${
                                active
                                  ? 'bg-slate-900 dark:bg-slate-700 text-white border-slate-900'
                                  : 'bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              #{tag}
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={editorNewTagInput}
                          onChange={e => setEditorNewTagInput(e.target.value)}
                          placeholder="เพิ่มแท็กใหม่ (เช่น สัปดาห์ห้องสมุด)..."
                          className="flex-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const val = editorNewTagInput.trim().replace(/^#/, '');
                            if (!val) return;
                            if (!taxonomy.tags.includes(val)) {
                              const nextTax = { ...taxonomy, tags: [...taxonomy.tags, val] };
                              persistTaxonomy(nextTax, `เพิ่มแท็ก "#${val}" แล้ว`);
                            }
                            const cur = draft.tags || [];
                            if (!cur.includes(val)) {
                              setDraft(prev => ({ ...prev, tags: [...cur, val] }));
                            }
                            setEditorNewTagInput('');
                          }}
                          className="px-2.5 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg font-bold cursor-pointer whitespace-nowrap shrink-0"
                        >
                          + แท็ก
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Rich Text Editor */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="font-bold text-slate-700 dark:text-slate-200">
                      เนื้อหาบทความ / ข่าวสารฉบับเต็ม (Rich Text Editor)
                    </label>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      รองรับตัวหนา ตัวเอียง ขนาดอักษร จัดย่อหน้า ลิงก์ รูปภาพ และวิดีโอในเนื้อหา
                    </span>
                  </div>
                  <RichTextEditor
                    articleKey={draft.id}
                    value={draft.content}
                    onChange={html => setDraft(prev => ({ ...prev, content: html }))}
                    onNotify={onNotify}
                  />
                </div>

                {/* Cover Image & External Media */}
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-3">
                  <div className="font-bold text-slate-800 dark:text-slate-100">ภาพหน้าปกบทความ และลิงก์สื่อภายนอก</div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                    <div className="w-28 h-20 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 overflow-hidden flex items-center justify-center shrink-0">
                      {draft.coverImageUrl ? (
                        <img
                          src={draft.coverImageUrl}
                          alt="Cover Preview"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <BookOpen className="w-6 h-6 text-slate-300" />
                      )}
                    </div>
                    <div className="flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="px-3.5 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                          <Upload className="w-3.5 h-3.5 text-amber-400" />
                          <span>อัปโหลดรูปหน้าปกจากเครื่อง</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={e => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              const reader = new FileReader();
                              reader.onload = ev => {
                                const dataUrl = ev.target?.result as string;
                                if (dataUrl) setDraft(prev => ({ ...prev, coverImageUrl: dataUrl }));
                              };
                              reader.readAsDataURL(file);
                            }}
                          />
                        </label>
                        {draft.coverImageUrl && (
                          <button
                            type="button"
                            onClick={() => setDraft({ ...draft, coverImageUrl: '' })}
                            className="p-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-xl cursor-pointer transition"
                            title="ลบรูปปก"
                            aria-label="ลบรูปปก"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                      <input
                        type="url"
                        value={draft.coverImageUrl}
                        onChange={e => setDraft({ ...draft, coverImageUrl: e.target.value })}
                        placeholder="หรือวาง URL รูปภาพหน้าปก (https://...)"
                        className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-mono text-slate-700 dark:text-slate-200"
                      />
                    </div>
                  </div>

                  {/* Multi-Image Bento Gallery Uploader */}
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-700/80 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-800 dark:text-slate-100">
                          แกลเลอรีภาพประกอบหลายภาพ (แสดงผลแบบคอลลาจเมื่อมีหลายภาพ)
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          เพิ่มภาพกิจกรรมหรือภาพประกอบหลายภาพได้ เมื่อมี 4 ภาพขึ้นไปจะแสดงแบบ Bento Collage พร้อมปุ่ม "ดูทั้งหมด"
                        </p>
                      </div>
                      <label className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0">
                        <Upload className="w-3.5 h-3.5" />
                        <span>เพิ่มรูปเข้าแกลเลอรี (เลือกได้หลายรูป)</span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          className="hidden"
                          onChange={e => {
                            handleUploadGalleryImages(e.target.files);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="url"
                        value={galleryUrlInput}
                        onChange={e => setGalleryUrlInput(e.target.value)}
                        placeholder="หรือวาง URL รูปภาพเพิ่มเติม (https://...) แล้วกดเพิ่ม"
                        className="flex-1 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-mono text-xs text-slate-700 dark:text-slate-200"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const url = galleryUrlInput.trim();
                          if (!url) return;
                          setDraft(prev => ({
                            ...prev,
                            galleryImages: [...(prev.galleryImages || []), url]
                          }));
                          setGalleryUrlInput('');
                        }}
                        className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                      >
                        เพิ่ม URL
                      </button>
                    </div>

                    {Array.isArray(draft.galleryImages) && draft.galleryImages.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5 pt-1">
                        {draft.galleryImages.map((imgUrl, idx) => (
                          <div
                            key={`gal_edit_${idx}`}
                            className="relative group rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 aspect-[4/3] bg-white dark:bg-slate-900"
                          >
                            <img
                              src={imgUrl}
                              alt={`Gallery ${idx + 1}`}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setDraft(prev => ({
                                  ...prev,
                                  galleryImages: (prev.galleryImages || []).filter((_, i) => i !== idx)
                                }))
                              }
                              aria-label="ลบรูปภาพนี้"
                              className="absolute top-1.5 right-1.5 p-1 rounded-lg bg-slate-950/75 hover:bg-rose-600 text-white cursor-pointer transition"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                            <span className="absolute bottom-1 left-1.5 text-[10px] font-bold text-white bg-slate-950/65 px-1.5 py-0.5 rounded tabular-nums">
                              #{idx + 1}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1 pt-1">
                    <label className="font-semibold text-slate-700 dark:text-slate-200 block">
                      ลิงก์สื่อวิดีโอ / หน้ากิจกรรมเพิ่มเติม (YouTube / Google Drive URL)
                    </label>
                    <input
                      type="url"
                      value={draft.mediaUrl || ''}
                      onChange={e => setDraft({ ...draft, mediaUrl: e.target.value })}
                      placeholder="https://..."
                      className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-mono text-slate-700 dark:text-slate-200"
                    />
                  </div>
                </div>

                {/* Attachments Upload & Download Management */}
                <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                        <Paperclip className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        <span>ไฟล์แนบเอกสารเพิ่มเติมสำหรับสมาชิกดาวน์โหลด (Attachments)</span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        รองรับไฟล์ PDF กำหนดการกิจกรรม, รายชื่อหนังสือแนะนำประจำเดือน, Word, Excel, PowerPoint (ไม่เกิน 8 MB/ไฟล์)
                      </p>
                    </div>
                    <label className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto">
                      <Upload className="w-3.5 h-3.5" />
                      <span>อัปโหลดไฟล์แนบ</span>
                      <input
                        type="file"
                        multiple
                        accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.zip,image/*"
                        className="hidden"
                        onChange={e => {
                          handleUploadAttachments(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>

                  {(draft.attachments || []).length === 0 ? (
                    <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 bg-slate-50/70 dark:bg-slate-800/60 text-center text-slate-500 dark:text-slate-400">
                      ยังไม่มีไฟล์แนบในบทความนี้ กดปุ่ม "อัปโหลดไฟล์แนบ" เพื่อเพิ่มเอกสาร PDF หรือไฟล์ข้อมูลให้สมาชิกดาวน์โหลด
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-700/80 border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-hidden">
                      {(draft.attachments || []).map(att => (
                        <div
                          key={att.id}
                          className="p-3 bg-slate-50/40 dark:bg-slate-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/70 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
                              <FileText className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 dark:text-slate-100 truncate">{att.name}</div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                ขนาด {formatFileSize(att.sizeBytes)} · อัปโหลด {att.uploadedAt}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
                            {isSafeAttachmentUrl(att.dataUrl) && (
                              <a
                                href={att.dataUrl}
                                download={att.name}
                                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span>ดาวน์โหลด</span>
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemoveAttachment(att.id)}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 cursor-pointer transition"
                              title="ลบไฟล์แนบ"
                              aria-label="ลบไฟล์แนบ"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Right Column: Read/Click Analytics & Quick Actions */}
            <div className="xl:col-span-4 space-y-5">
              {/* Click Counter Card */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-5 space-y-4 shadow-xs">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">สถิติยอดคลิกอ่านบทความ</h4>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 space-y-1">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">จำนวนการคลิกอ่านบทความนี้</span>
                  <div className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {Number(draft.views || 0).toLocaleString()} <span className="text-xs font-sans font-medium text-slate-500 dark:text-slate-400">ครั้ง</span>
                  </div>
                  {draft.lastViewedAt && (
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 block font-mono tabular-nums">
                      อ่านล่าสุด: {new Date(draft.lastViewedAt).toLocaleString('th-TH')}
                    </span>
                  )}
                </div>

                <div className="flex flex-col gap-2 text-xs">
                  <button
                    type="button"
                    disabled={isNewDraft}
                    onClick={() => {
                      const target = items.find(i => i.id === draft.id);
                      if (target) handleReadArticleAndCountClick(target);
                    }}
                    className="w-full py-2.5 px-3 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-xl font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Eye className="w-4 h-4" />
                    <span>เปิดอ่านหน้าบทความ (+1 ยอดคลิกอ่าน)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowLivePreview(true)}
                    className="w-full py-2.5 px-3 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-xl font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                    <span>ดูตัวอย่างก่อนโพสต์ (ไม่นับยอดคลิก)</span>
                  </button>
                </div>

                {/* Top Articles Ranking by Clicks */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-200">อันดับบทความยอดนิยม (เรียงตามยอดคลิกอ่าน)</div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {[...items]
                      .sort((a, b) => Number(b.views || 0) - Number(a.views || 0))
                      .slice(0, 5)
                      .map((it, idx) => (
                        <button
                          key={it.id}
                          type="button"
                          onClick={() => selectArticleForWork(it)}
                          className="w-full py-2 text-left flex items-center justify-between gap-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/70 rounded px-1.5 cursor-pointer"
                        >
                          <span className="truncate text-slate-700 dark:text-slate-200 font-medium">
                            <span className="font-mono text-slate-400 mr-1.5">{idx + 1}.</span>
                            {it.title}
                          </span>
                          <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 shrink-0">
                            {Number(it.views || 0).toLocaleString()}
                          </span>
                        </button>
                      ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODE 3: จัดหมวดหมู่และแท็ก + เชื่อมโยงรายการหนังสือ */}
      {effectiveMode === 'art_categories_tags' && (
        <div className="space-y-5">
          {renderArticleSelectorBar()}

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Left: Category & Tags Assignment */}
            <div className="xl:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-5 space-y-5 shadow-xs text-xs">
              <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <Tag className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">กำหนดหมวดหมู่และแท็กประจำบทความ</h4>
              </div>

              {/* Category selector & add new category */}
              <div className="space-y-2">
                <label className="font-bold text-slate-700 dark:text-slate-200 block">หมวดหมู่หลักของบทความ</label>
                <select
                  value={draft.category}
                  onChange={e => setDraft({ ...draft, category: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl bg-white dark:bg-slate-900 font-semibold text-slate-900 dark:text-slate-100"
                >
                  {taxonomy.categories.map(cat => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={newCategoryInput}
                    onChange={e => setNewCategoryInput(e.target.value)}
                    placeholder="เพิ่มหมวดหมู่ใหม่..."
                    className="flex-1 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-800 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = newCategoryInput.trim();
                      if (!val) return;
                      if (!taxonomy.categories.includes(val)) {
                        const nextTax = { ...taxonomy, categories: [...taxonomy.categories, val] };
                        persistTaxonomy(nextTax, `เพิ่มหมวดหมู่ "${val}" แล้ว`);
                      }
                      setDraft(prev => ({ ...prev, category: val }));
                      setNewCategoryInput('');
                    }}
                    className="px-3 py-1.5 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-lg font-bold cursor-pointer whitespace-nowrap"
                  >
                    + เพิ่มหมวดหมู่
                  </button>
                </div>
              </div>

              {/* Tags multi-select + add new tag */}
              <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <label className="font-bold text-slate-700 dark:text-slate-200 block">
                  แท็กที่เลือก ({(draft.tags || []).length} แท็ก)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {taxonomy.tags.map(tag => {
                    const active = (draft.tags || []).includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          const curTags = draft.tags || [];
                          const nextTags = active ? curTags.filter(t => t !== tag) : [...curTags, tag];
                          setDraft({ ...draft, tags: nextTags });
                        }}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                          active
                            ? 'bg-slate-900 dark:bg-slate-700 text-white border-slate-900'
                            : 'bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700/80 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        #{tag}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 pt-2">
                  <input
                    type="text"
                    value={newTagInput}
                    onChange={e => setNewTagInput(e.target.value)}
                    placeholder="สร้างแท็กใหม่ (เช่น กิจกรรมรักการอ่าน)..."
                    className="flex-1 px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-800 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const val = newTagInput.trim().replace(/^#/, '');
                      if (!val) return;
                      if (!taxonomy.tags.includes(val)) {
                        const nextTax = { ...taxonomy, tags: [...taxonomy.tags, val] };
                        persistTaxonomy(nextTax, `เพิ่มแท็ก "#${val}" แล้ว`);
                      }
                      const curTags = draft.tags || [];
                      if (!curTags.includes(val)) {
                        setDraft(prev => ({ ...prev, tags: [...curTags, val] }));
                      }
                      setNewTagInput('');
                    }}
                    className="px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white rounded-lg font-bold cursor-pointer whitespace-nowrap"
                  >
                    + เพิ่มแท็ก
                  </button>
                </div>
              </div>
            </div>

            {/* Right: Link Library Books to Article */}
            <div className="xl:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-5 space-y-4 shadow-xs text-xs">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    เชื่อมโยงรายการหนังสือในห้องสมุด ({(draft.linkedBooks || []).length} เล่ม)
                  </h4>
                </div>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">แสดงท้ายบทความเพื่อให้ผู้ใช้คลิกยืมหรือดูข้อมูลหนังสือ</span>
              </div>

              {/* Currently Linked Books */}
              {(draft.linkedBooks || []).length === 0 ? (
                <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 text-center text-slate-500 dark:text-slate-400">
                  ยังไม่มีรายการหนังสือที่เชื่อมโยงกับบทความนี้ ค้นหาจากคลังหนังสือด้านล่างเพื่อเชื่อมโยง
                </div>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-700/80 border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-hidden">
                  {(draft.linkedBooks || []).map(bk => (
                    <div key={bk.id} className="p-3 bg-white dark:bg-slate-900 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        {bk.cover_image ? (
                          <img
                            src={bk.cover_image}
                            alt={bk.title}
                            referrerPolicy="no-referrer"
                            className="w-9 h-12 object-cover rounded border border-slate-200 dark:border-slate-700/80 shrink-0"
                          />
                        ) : (
                          <div className="w-9 h-12 rounded border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-center text-slate-400 shrink-0">
                            <BookOpen className="w-4 h-4" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 dark:text-slate-100 truncate">{bk.title}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {bk.author || 'ไม่ระบุผู้แต่ง'} · เลขทะเบียน{' '}
                            <span className="font-mono">{bk.accession_no || '-'}</span> · เลขเรียก{' '}
                            <span className="font-mono">{bk.call_number || '-'}</span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft(prev => ({
                            ...prev,
                            linkedBooks: (prev.linkedBooks || []).filter(x => x.id !== bk.id)
                          }))
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-semibold cursor-pointer shrink-0"
                      >
                        ยกเลิกเชื่อมโยง
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Book Search Picker */}
              <div className="space-y-2.5 pt-2">
                <label className="font-bold text-slate-700 dark:text-slate-200 block">
                  ค้นหาหนังสือในคลังห้องสมุดเพื่อเชื่อมโยง ({libraryBooks.length.toLocaleString()} รายการในระบบ)
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={bookSearchInput}
                    onChange={e => setBookSearchInput(e.target.value)}
                    placeholder="พิมพ์ชื่อเรื่อง, ผู้แต่ง, ISBN, เลขทะเบียน หรือเลขเรียกหนังสือ..."
                    className="w-full pl-9 pr-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-600"
                  />
                </div>

                <div className="max-h-64 overflow-y-auto border border-slate-200 dark:border-slate-700/80 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
                  {matchingBooks.length === 0 ? (
                    <div className="p-4 text-center text-slate-500 dark:text-slate-400">ไม่พบรายการหนังสือที่ตรงกับคำค้นหา</div>
                  ) : (
                    matchingBooks.map(bk => {
                      const refItem: LinkedBookRef = {
                        id: String(bk.id),
                        title: String(bk.title || 'ไม่มีชื่อเรื่อง'),
                        author: String(bk.author || ''),
                        accession_no: String(bk.accession_no || bk.barcode || ''),
                        call_number: String(bk.call_number || ''),
                        cover_image: String(bk.cover_image || '')
                      };
                      return (
                        <div key={refItem.id} className="p-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/70 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">{refItem.title}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {refItem.author || '-'} · ทะเบียน {refItem.accession_no || '-'} · {refItem.call_number || '-'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setDraft(prev => ({
                                ...prev,
                                linkedBooks: [...(prev.linkedBooks || []), refItem]
                              }))
                            }
                            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-bold inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>เชื่อมโยงหนังสือ</span>
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODE 4: ตั้งค่าการเผยแพร่ (Status, Schedule Post, Expiration Date, Pin Important News) */}
      {effectiveMode === 'art_publish_settings' && (
        <div className="space-y-5">
          {renderArticleSelectorBar()}

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs text-xs">
            <div className="px-5 py-4 bg-slate-50/70 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  ตั้งค่าการเผยแพร่ กำหนดเวลาโพสต์ วันหมดอายุ และการปักหมุดข่าวสำคัญ
                </h4>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <tbody className="divide-y divide-slate-200 dark:divide-slate-700/80">
                  <tr>
                    <td className="w-1/3 sm:w-80 py-4 px-5 font-semibold text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80">
                      สถานะบทความ (Article Status):
                    </td>
                    <td className="py-4 px-5">
                      <div className="flex flex-wrap gap-3">
                        {(
                          [
                            { id: 'published', label: 'เผยแพร่ออนไลน์ทันที (Published)' },
                            { id: 'scheduled', label: 'ตั้งเวลาโพสต์ล่วงหน้า (Scheduled)' },
                            { id: 'draft', label: 'ฉบับร่าง (Draft)' },
                            { id: 'archived', label: 'หมดอายุ / เก็บถาวร (Archived)' }
                          ] as const
                        ).map(opt => {
                          const currentSt = draft.publishStatus || (draft.isPublished ? 'published' : 'draft');
                          return (
                            <label
                              key={opt.id}
                              className={`px-3.5 py-2 rounded-xl border cursor-pointer inline-flex items-center gap-2 font-semibold ${
                                currentSt === opt.id
                                  ? 'border-slate-900 bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                                  : 'border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                              }`}
                            >
                              <input
                                type="radio"
                                name="article_publish_status"
                                checked={currentSt === opt.id}
                                onChange={() =>
                                  setDraft({
                                    ...draft,
                                    publishStatus: opt.id,
                                    isPublished: opt.id === 'published'
                                  })
                                }
                                className="w-4 h-4 accent-amber-600 cursor-pointer"
                              />
                              <span>{opt.label}</span>
                            </label>
                          );
                        })}
                      </div>
                    </td>
                  </tr>

                  <tr>
                    <td className="py-4 px-5 font-semibold text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80">
                      ตั้งเวลาโพสต์อัตโนมัติ (Publish Schedule):
                    </td>
                    <td className="py-4 px-5">
                      <div className="flex flex-wrap items-center gap-3">
                        <input
                          type="datetime-local"
                          value={draft.scheduledAt || ''}
                          onChange={e => setDraft({ ...draft, scheduledAt: e.target.value })}
                          className="px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl font-mono tabular-nums text-slate-800 dark:text-slate-100"
                        />
                        {draft.scheduledAt && (
                          <button
                            type="button"
                            onClick={() => setDraft({ ...draft, scheduledAt: '' })}
                            className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg font-semibold cursor-pointer"
                          >
                            ล้างเวลาตั้งโพสต์
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>

                  <tr>
                    <td className="py-4 px-5 font-semibold text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80">
                      วันและเวลาหมดอายุบทความ (Expiration Date):
                    </td>
                    <td className="py-4 px-5">
                      <div className="flex flex-wrap items-center gap-3">
                        <input
                          type="datetime-local"
                          value={draft.expiresAt || ''}
                          onChange={e => setDraft({ ...draft, expiresAt: e.target.value })}
                          className="px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl font-mono tabular-nums text-slate-800 dark:text-slate-100"
                        />
                        {draft.expiresAt ? (
                          <button
                            type="button"
                            onClick={() => setDraft({ ...draft, expiresAt: '' })}
                            className="px-3 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg font-semibold cursor-pointer"
                          >
                            ไม่กำหนดวันหมดอายุ
                          </button>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400">ไม่มีกำหนดหมดอายุ (แสดงถาวรจนกว่าจะปิด)</span>
                        )}
                      </div>
                    </td>
                  </tr>

                  <tr>
                    <td className="py-4 px-5 font-semibold text-slate-800 dark:text-slate-100 bg-slate-50/40 dark:bg-slate-800/60 border-r border-slate-200 dark:border-slate-700/80">
                      ปักหมุดข่าวสำคัญและการแสดงผลเด่น:
                    </td>
                    <td className="py-4 px-5 space-y-2.5">
                      <label className="flex items-center gap-2.5 cursor-pointer font-semibold text-slate-800 dark:text-slate-100">
                        <input
                          type="checkbox"
                          checked={Boolean(draft.isPinned)}
                          onChange={e => setDraft({ ...draft, isPinned: e.target.checked })}
                          className="w-4 h-4 accent-amber-600 cursor-pointer"
                        />
                        <span>ปักหมุดข่าวสำคัญไว้ลำดับบนสุดเสมอ (Pin Important News)</span>
                      </label>
                      <label className="flex items-center gap-2.5 cursor-pointer font-semibold text-slate-800 dark:text-slate-100">
                        <input
                          type="checkbox"
                          checked={Boolean(draft.featuredOnOpac)}
                          onChange={e => setDraft({ ...draft, featuredOnOpac: e.target.checked })}
                          className="w-4 h-4 accent-indigo-600 cursor-pointer"
                        />
                        <span>แสดงในแบนเนอร์เด่นหน้าแรกพอร์ทัล OPAC</span>
                      </label>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Quick Publish Overview Table for All Articles */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs text-xs">
            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 font-bold text-slate-800 dark:text-slate-100">
              ตารางสรุปกำหนดการเผยแพร่และการปักหมุดทั้งหมด ({items.length} รายการ)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50/70 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="py-2.5 px-4">หัวข้อบทความ</th>
                    <th className="py-2.5 px-4">สถานะ</th>
                    <th className="py-2.5 px-4">เวลาเริ่มโพสต์</th>
                    <th className="py-2.5 px-4">วันหมดอายุ</th>
                    <th className="py-2.5 px-4">ปักหมุด</th>
                    <th className="py-2.5 px-4 text-right">สลับสถานะด่วน</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {items.map(it => {
                    const st = getStatusLabel(it);
                    return (
                      <tr key={it.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/70">
                        <td className="py-2.5 px-4 font-semibold text-slate-900 dark:text-slate-100">
                          <button
                            type="button"
                            onClick={() => selectArticleForWork(it)}
                            className="hover:text-amber-700 dark:hover:text-amber-300 text-left cursor-pointer"
                          >
                            {it.title}
                          </button>
                        </td>
                        <td className={`py-2.5 px-4 font-semibold ${st.cls}`}>{st.label}</td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {it.scheduledAt ? it.scheduledAt.replace('T', ' ') : it.publishedAt}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {it.expiresAt ? it.expiresAt.replace('T', ' ') : 'ไม่มีกำหนด'}
                        </td>
                        <td className="py-2.5 px-4">
                          <button
                            type="button"
                            onClick={() => {
                              const next = items.map(x => (x.id === it.id ? { ...x, isPinned: !x.isPinned } : x));
                              persistItems(
                                next,
                                !it.isPinned ? `ปักหมุด "${it.title}" แล้ว` : `ยกเลิกปักหมุด "${it.title}" แล้ว`
                              );
                            }}
                            className={`inline-flex items-center gap-1 font-semibold cursor-pointer ${
                              it.isPinned ? 'text-amber-700 dark:text-amber-300' : 'text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
                            }`}
                          >
                            <Pin className="w-3.5 h-3.5" />
                            <span>{it.isPinned ? 'ปักหมุดอยู่' : 'ปกติ'}</span>
                          </button>
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              const nextPub = !it.isPublished;
                              const next = items.map(x =>
                                x.id === it.id
                                  ? {
                                      ...x,
                                      isPublished: nextPub,
                                      publishStatus: (nextPub ? 'published' : 'draft') as ArticlePublishStatus
                                    }
                                  : x
                              );
                              persistItems(next, nextPub ? `เผยแพร่ "${it.title}" แล้ว` : `พักเป็นฉบับร่าง "${it.title}" แล้ว`);
                            }}
                            className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-slate-100 cursor-pointer"
                          >
                            {it.isPublished ? (
                              <>
                                <CheckCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                <span>เผยแพร่อยู่</span>
                              </>
                            ) : (
                              <>
                                <XCircle className="w-3.5 h-3.5 text-slate-400" />
                                <span>ฉบับร่าง</span>
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* LIVE PREVIEW / READER MODAL */}
      {(showLivePreview || readerModalItem) && (() => {
        const target = readerModalItem || draft;
        const isCountingRead = Boolean(readerModalItem);
        return (
          <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-2xl w-full max-h-[88vh] flex flex-col border border-slate-200 dark:border-slate-700/80 shadow-2xl overflow-hidden">
              <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  {isCountingRead
                    ? `มุมมองผู้อ่าน (บันทึกยอดคลิกอ่านแล้ว · รวม ${Number(target.views || 0).toLocaleString()} ครั้ง)`
                    : 'ตัวอย่างก่อนโพสต์ (Preview Mode — ยังไม่นับยอดคลิก)'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowLivePreview(false);
                    setReaderModalItem(null);
                  }}
                  className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 font-bold text-sm px-2 cursor-pointer"
                >
                  ✕
                </button>
              </div>
              <div className="p-6 overflow-y-auto space-y-4">
                {target.coverImageUrl && (
                  <img
                    src={target.coverImageUrl}
                    alt={target.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-56 object-cover rounded-xl border border-slate-200 dark:border-slate-700/80"
                  />
                )}
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-semibold text-amber-800 dark:text-amber-300">{target.category}</span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                    <Calendar className="w-3.5 h-3.5" /> {target.publishedAt}
                  </span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    <User className="w-3.5 h-3.5" /> {target.author}
                  </span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                    <Eye className="w-3.5 h-3.5" /> {Number(target.views || 0).toLocaleString()} ครั้ง
                  </span>
                </div>
                <h4 className="text-xl font-bold text-slate-900 dark:text-slate-100 leading-snug">
                  {target.isPinned && <span className="text-amber-700 dark:text-amber-300 mr-1.5">[ปักหมุด]</span>}
                  {target.title || 'ยังไม่ได้ระบุหัวข้อ'}
                </h4>
                {target.summary && (
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 rounded-xl p-3">
                    {target.summary}
                  </p>
                )}
                <div
                  className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed space-y-2 [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-slate-900 [&_h3]:text-base [&_h3]:font-bold [&_h3]:text-slate-900 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6 [&_a]:text-indigo-700 [&_a]:underline"
                  dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(target.content || '') || '-' }}
                />

                {target.mediaUrl && isSafeWebUrl(target.mediaUrl) && (
                  <div className="pt-2">
                    <a
                      href={target.mediaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-indigo-700 dark:text-indigo-300 hover:underline"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>เปิดสื่อประกอบ / ลิงก์เพิ่มเติม</span>
                    </a>
                  </div>
                )}

                {Array.isArray(target.attachments) && target.attachments.length > 0 && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-700/80 space-y-2">
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Paperclip className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>เอกสารแนบสำหรับดาวน์โหลด ({target.attachments.length} ไฟล์)</span>
                    </div>
                    <div className="space-y-1.5">
                      {target.attachments
                        .filter(att => isSafeAttachmentUrl(att.dataUrl))
                        .map(att => (
                          <div
                            key={att.id}
                            className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                              <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">{att.name}</span>
                              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums shrink-0">
                                ({formatFileSize(att.sizeBytes)})
                              </span>
                            </div>
                            <a
                              href={att.dataUrl}
                              download={att.name}
                              className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>ดาวน์โหลด</span>
                            </a>
                          </div>
                        ))}
                    </div>
                  </div>
                )}

                {Array.isArray(target.tags) && target.tags.length > 0 && (
                  <div className="pt-2 flex flex-wrap gap-2 text-xs text-slate-500 dark:text-slate-400">
                    {target.tags.map(t => (
                      <span key={t}>#{t}</span>
                    ))}
                  </div>
                )}

                {Array.isArray(target.linkedBooks) && target.linkedBooks.length > 0 && (
                  <div className="pt-4 border-t border-slate-200 dark:border-slate-700/80 space-y-2.5">
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      หนังสือที่เชื่อมโยงกับบทความนี้ ({target.linkedBooks.length} เล่ม)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {target.linkedBooks.map(bk => (
                        <div key={bk.id} className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 flex items-center gap-2.5 text-xs">
                          <div className="w-8 h-10 rounded border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 flex items-center justify-center shrink-0 overflow-hidden">
                            {bk.cover_image ? (
                              <img src={bk.cover_image} alt={bk.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                            ) : (
                              <BookOpen className="w-4 h-4 text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 dark:text-slate-100 truncate">{bk.title}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{bk.author || bk.call_number || '-'}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <div className="px-5 py-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-700/80 flex justify-end gap-2">
                {!isCountingRead && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowLivePreview(false);
                      handleSaveDraft('published');
                    }}
                    className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold cursor-pointer"
                  >
                    บันทึกและเผยแพร่ทันที
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowLivePreview(false);
                    setReaderModalItem(null);
                  }}
                  className="px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-xl text-xs font-bold cursor-pointer"
                >
                  ปิดหน้าต่าง
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Delete Article Confirmation Modal */}
      {pendingDeleteArticle && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-2xs flex items-center justify-center p-4"
          onClick={() => setPendingDeleteArticle(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl max-w-md w-full p-6 space-y-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0 space-y-1">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  ยืนยันการลบบทความ / ข่าวสาร
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  คุณต้องการลบข่าวสารเรื่อง{' '}
                  <span className="font-bold text-slate-900 dark:text-white">
                    "{pendingDeleteArticle.title}"
                  </span>{' '}
                  ออกจากระบบและหน้าเว็บ OPAC ใช่หรือไม่? การลบนี้ไม่สามารถย้อนกลับได้
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setPendingDeleteArticle(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={confirmDeleteArticle}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer transition shadow-xs"
              >
                ยืนยันการลบ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
