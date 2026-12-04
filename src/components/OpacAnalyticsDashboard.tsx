import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  DoughnutController,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js';
import {
  ArrowLeftRight,
  Award,
  BarChart3,
  BookOpen,
  Calendar,
  Filter,
  Layers,
  RefreshCw,
  ScanLine,
  Search,
  TrendingUp,
  Trophy,
  User,
} from 'lucide-react';
interface OpacCatalogBook {
  id: string;
  title: string;
  author?: string;
  category?: string;
  call_number?: string;
  cover_image?: string;
  [key: string]: any;
}

Chart.register(
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  DoughnutController,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip
);

interface KeywordTrend {
  keyword: string;
  count: number;
  lastSearchedAt: string;
}

interface TopBookTrend {
  bookId: string;
  title: string;
  author: string;
  category: string;
  callNumber: string;
  coverImage: string;
  viewCount: number;
  scanCount: number;
  searchMatches: number;
  totalScore: number;
}

interface CategoryDistItem {
  category: string;
  bookCount: number;
  scanCount: number;
  viewCount: number;
  percentage: number;
}

interface TimelinePoint {
  date: string;
  scans: number;
  searches: number;
}

interface RecentScanItem {
  id: string;
  detected_title: string;
  detected_author: string;
  matched_book_id: string;
  category: string;
  search_status: string;
  similarity_score: number;
  created_at: string;
}

interface DailyCirculationPoint {
  date: string;
  borrows: number;
  returns: number;
}

interface YearlyBorrowStat {
  year: number;
  buddhistYear: number;
  borrows: number;
  returns: number;
}

interface MonthlyTopReader {
  mbrid: number;
  fullName: string;
  grade: string;
  gradeGroup: string;
  memberType: string;
  imageUrl: string;
  borrowCount: number;
  returnCount: number;
}

interface MonthlyTopBorrowedBook {
  bookId: string;
  title: string;
  author: string;
  category: string;
  callNumber: string;
  coverImage: string;
  borrowCount: number;
}

interface AnalyticsApiData {
  totals: {
    totalBooks: number;
    totalScans: number;
    matchedScans: number;
    totalSearches: number;
    totalViews: number;
    uniqueCategories: number;
    totalBorrows?: number;
    totalReturns?: number;
    monthlyBorrows?: number;
    monthlyReturns?: number;
    activeReadersMonth?: number;
  };
  topSearchedKeywords: KeywordTrend[];
  topSearchedBooks: TopBookTrend[];
  categoryDistribution: CategoryDistItem[];
  activityTimeline: TimelinePoint[];
  recentScans: RecentScanItem[];
  dailyCirculationTrend?: DailyCirculationPoint[];
  yearlyBorrowingStats?: YearlyBorrowStat[];
  selectedMonth?: string;
  availableMonths?: string[];
  availableGrades?: string[];
  availableRooms?: string[];
  monthlyTopReaders?: MonthlyTopReader[];
  monthlyTopBorrowedBooks?: MonthlyTopBorrowedBook[];
  generatedAt: string;
}

interface OpacAnalyticsDashboardProps {
  books: OpacCatalogBook[];
  resolvedAccent: string;
  uiLang: 'th' | 'en';
  isDark: boolean;
  onOpenBookDetail?: (book: any) => void;
}

const CHART_PALETTE = [
  '#2563eb',
  '#0d9488',
  '#d97706',
  '#7c3aed',
  '#e11d48',
  '#0284c7',
  '#65a30d',
  '#ea580c',
  '#4f46e5',
  '#64748b',
];

function truncateLabel(text: string, maxLen = 28): string {
  const s = String(text || '').trim();
  if (s.length <= maxLen) return s;
  return `${s.slice(0, maxLen - 1)}…`;
}

function readLocalSearchKeywords(): Array<{ keyword: string; created_at: string }> {
  try {
    const raw = localStorage.getItem('iab_opac_search_keywords');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item: any) => ({
        keyword: String(item?.keyword || '').trim(),
        created_at: String(item?.created_at || item?.ts || ''),
      }))
      .filter((x) => x.keyword.length >= 2);
  } catch {
    return [];
  }
}

function readLocalBibViewCounts(): Record<string, number> {
  try {
    const raw = localStorage.getItem('iab_bib_view_counts');
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, number>;
  } catch {
    return {};
  }
}

export const OpacAnalyticsDashboard: React.FC<OpacAnalyticsDashboardProps> = ({
  books,
  resolvedAccent,
  uiLang,
  isDark,
  onOpenBookDetail,
}) => {
  const isEn = uiLang === 'en';
  const [serverData, setServerData] = useState<AnalyticsApiData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [topChartMode, setTopChartMode] = useState<'books' | 'keywords'>('books');
  const [categoryMode, setCategoryMode] = useState<'catalog' | 'engagement'>('catalog');
  const [timelineRange, setTimelineRange] = useState<'7d' | '30d' | 'all'>('30d');
  const [circRange, setCircRange] = useState<'7d' | '30d' | 'all'>('30d');
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [selectedGrade, setSelectedGrade] = useState<string>('ALL');

  const topBarCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const categoryCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const timelineCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dailyCircCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const yearlyBorrowCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const topBarChartRef = useRef<Chart | null>(null);
  const categoryChartRef = useRef<Chart | null>(null);
  const timelineChartRef = useRef<Chart | null>(null);
  const dailyCircChartRef = useRef<Chart | null>(null);
  const yearlyBorrowChartRef = useRef<Chart | null>(null);

  const fetchAnalytics = useCallback(
    async (monthOverride?: string) => {
      setLoading(true);
      setError(null);
      try {
        const targetMonth = monthOverride !== undefined ? monthOverride : selectedMonth;
        const qs = targetMonth ? `?month=${encodeURIComponent(targetMonth)}` : '';
        const res = await fetch(`/api/auth/admin/opac-analytics${qs}`, {
          headers: { Accept: 'application/json' },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) {
          throw new Error(
            json.error ||
              (isEn ? 'Failed to load analytics data.' : 'ไม่สามารถโหลดข้อมูลสถิติและแนวโน้มได้')
          );
        }
        setServerData(json as AnalyticsApiData);
        if (!targetMonth && json.selectedMonth) {
          setSelectedMonth(String(json.selectedMonth));
        }
      } catch (err: any) {
        setError(
          err?.message ||
            (isEn ? 'Unable to load analytics.' : 'ไม่สามารถเชื่อมต่อข้อมูลสถิติได้')
        );
      } finally {
        setLoading(false);
      }
    },
    [isEn, selectedMonth]
  );

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const bookMapById = useMemo(() => {
    const map = new Map<string, OpacCatalogBook>();
    for (const b of books) {
      if (b?.id) map.set(String(b.id), b);
    }
    return map;
  }, [books]);

  // Merge server data with local browser OPAC search/view logs & live catalog props
  const merged = useMemo(() => {
    const localKeywords = readLocalSearchKeywords();
    const localViews = readLocalBibViewCounts();

    // 1. Merge Keywords
    const kwMap = new Map<string, KeywordTrend>();
    for (const k of serverData?.topSearchedKeywords || []) {
      kwMap.set(k.keyword.toLowerCase(), { ...k });
    }
    for (const lk of localKeywords) {
      const key = lk.keyword.toLowerCase();
      const prev = kwMap.get(key);
      if (!prev) {
        kwMap.set(key, { keyword: lk.keyword, count: 1, lastSearchedAt: lk.created_at });
      } else if (!serverData) {
        kwMap.set(key, {
          ...prev,
          count: prev.count + 1,
          lastSearchedAt: lk.created_at > prev.lastSearchedAt ? lk.created_at : prev.lastSearchedAt,
        });
      }
    }
    const topKeywords = Array.from(kwMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    // 2. Merge Top Searched / Viewed / Scanned Books
    const bookTrendMap = new Map<string, TopBookTrend>();
    for (const tb of serverData?.topSearchedBooks || []) {
      bookTrendMap.set(tb.bookId, { ...tb });
    }
    for (const [bid, cnt] of Object.entries(localViews)) {
      const n = Number(cnt || 0);
      if (n <= 0) continue;
      const existing = bookTrendMap.get(bid);
      if (existing) {
        const maxViews = Math.max(existing.viewCount, n);
        bookTrendMap.set(bid, {
          ...existing,
          viewCount: maxViews,
          totalScore: maxViews + existing.scanCount * 2 + existing.searchMatches,
        });
      } else {
        const b = bookMapById.get(bid);
        if (b) {
          bookTrendMap.set(bid, {
            bookId: bid,
            title: b.title || 'ไม่ระบุชื่อเรื่อง',
            author: b.author || '',
            category: b.category || 'ทั่วไป',
            callNumber: b.call_number || '',
            coverImage: b.cover_image || '',
            viewCount: n,
            scanCount: 0,
            searchMatches: 0,
            totalScore: n,
          });
        }
      }
    }
    const topBooks = Array.from(bookTrendMap.values())
      .sort((a, b) => b.totalScore - a.totalScore)
      .slice(0, 10);

    // 3. Category Distribution (fallback to client books if server returned empty)
    let categoryDist: CategoryDistItem[] = serverData?.categoryDistribution || [];
    if (categoryDist.length === 0 && books.length > 0) {
      const catCounts = new Map<string, { bookCount: number; viewCount: number }>();
      for (const b of books) {
        const cat = String(b.category || 'ไม่ระบุหมวดหมู่').trim() || 'ไม่ระบุหมวดหมู่';
        const prev = catCounts.get(cat) || { bookCount: 0, viewCount: 0 };
        prev.bookCount += 1;
        prev.viewCount += Number(localViews[b.id] || 0);
        catCounts.set(cat, prev);
      }
      categoryDist = Array.from(catCounts.entries())
        .map(([category, v]) => ({
          category,
          bookCount: v.bookCount,
          scanCount: 0,
          viewCount: v.viewCount,
          percentage: Number(((v.bookCount / books.length) * 100).toFixed(1)),
        }))
        .sort((a, b) => b.bookCount - a.bookCount);
    }

    // 4. Activity Timeline
    const timelineMap = new Map<string, { scans: number; searches: number }>();
    for (const pt of serverData?.activityTimeline || []) {
      timelineMap.set(pt.date, { scans: pt.scans, searches: pt.searches });
    }
    if (!serverData) {
      for (const lk of localKeywords) {
        const ymd = lk.created_at.slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
          const prev = timelineMap.get(ymd) || { scans: 0, searches: 0 };
          prev.searches += 1;
          timelineMap.set(ymd, prev);
        }
      }
    }
    const allTimeline = Array.from(timelineMap.entries())
      .map(([date, v]) => ({ date, scans: v.scans, searches: v.searches }))
      .sort((a, b) => a.date.localeCompare(b.date));

    const filteredTimeline =
      timelineRange === '7d'
        ? allTimeline.slice(-7)
        : timelineRange === '30d'
          ? allTimeline.slice(-30)
          : allTimeline;

    const totalBooks = serverData?.totals?.totalBooks || books.length;
    const totalScans = serverData?.totals?.totalScans || 0;
    const matchedScans = serverData?.totals?.matchedScans || 0;
    const totalSearches = Math.max(serverData?.totals?.totalSearches || 0, localKeywords.length);
    const totalViews = Math.max(
      serverData?.totals?.totalViews || 0,
      Object.values(localViews).reduce((sum, n) => sum + Number(n || 0), 0)
    );

    return {
      totals: {
        totalBooks,
        totalScans,
        matchedScans,
        totalSearches,
        totalViews,
        uniqueCategories: categoryDist.length,
      },
      topKeywords,
      topBooks,
      categoryDist,
      timeline: filteredTimeline,
      recentScans: serverData?.recentScans || [],
    };
  }, [serverData, books, bookMapById, timelineRange]);

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // =========================================================================
  // CHART 1: Top Searched Books / Top Keywords (Horizontal Bar Chart)
  // =========================================================================
  useEffect(() => {
    const canvas = topBarCanvasRef.current;
    if (!canvas) return;

    topBarChartRef.current?.destroy();
    topBarChartRef.current = null;

    const tickColor = isDark ? '#94a3b8' : '#475569';
    const gridColor = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(148, 163, 184, 0.22)';

    const showingBooks = topChartMode === 'books';
    const items = showingBooks ? merged.topBooks.slice(0, 8) : merged.topKeywords.slice(0, 8);
    if (items.length === 0) return;

    const labels = showingBooks
      ? (items as TopBookTrend[]).map((b) => truncateLabel(b.title, 30))
      : (items as KeywordTrend[]).map((k) => truncateLabel(k.keyword, 28));

    const fullLabels = showingBooks
      ? (items as TopBookTrend[]).map((b) => b.title)
      : (items as KeywordTrend[]).map((k) => k.keyword);

    const datasets = showingBooks
      ? [
          {
            label: isEn ? 'OPAC Views & Searches' : 'ยอดค้นหา / เข้าชม OPAC',
            data: (items as TopBookTrend[]).map((b) => b.viewCount + b.searchMatches),
            backgroundColor: resolvedAccent || '#2563eb',
            borderRadius: 6,
            barThickness: 16,
          },
          {
            label: isEn ? 'Cover Scans' : 'ยอดสแกนหน้าปก',
            data: (items as TopBookTrend[]).map((b) => b.scanCount),
            backgroundColor: '#0d9488',
            borderRadius: 6,
            barThickness: 16,
          },
        ]
      : [
          {
            label: isEn ? 'Search Frequency' : 'จำนวนครั้งที่ค้นหา',
            data: (items as KeywordTrend[]).map((k) => k.count),
            backgroundColor: resolvedAccent || '#2563eb',
            borderRadius: 6,
            barThickness: 18,
          },
        ];

    topBarChartRef.current = new Chart(canvas, {
      type: 'bar',
      data: { labels, datasets },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        animation: prefersReducedMotion ? false : { duration: 400 },
        plugins: {
          legend: {
            display: showingBooks,
            position: 'bottom',
            labels: { color: tickColor, boxWidth: 10, boxHeight: 10, usePointStyle: true },
          },
          tooltip: {
            callbacks: {
              title: (ctx) => fullLabels[ctx[0]?.dataIndex ?? 0] || '',
            },
          },
        },
        scales: {
          x: {
            stacked: showingBooks,
            beginAtZero: true,
            ticks: { color: tickColor, precision: 0 },
            grid: { color: gridColor },
          },
          y: {
            stacked: showingBooks,
            ticks: { color: tickColor, font: { size: 12 } },
            grid: { display: false },
          },
        },
      },
    });

    return () => {
      topBarChartRef.current?.destroy();
      topBarChartRef.current = null;
    };
  }, [merged.topBooks, merged.topKeywords, topChartMode, isDark, isEn, resolvedAccent, prefersReducedMotion]);

  // =========================================================================
  // CHART 2: Category Distribution (Doughnut Chart)
  // =========================================================================
  const topCategories = useMemo(() => {
    const sorted = [...merged.categoryDist].sort((a, b) =>
      categoryMode === 'catalog'
        ? b.bookCount - a.bookCount
        : b.scanCount + b.viewCount - (a.scanCount + a.viewCount)
    );
    const primary = sorted.slice(0, 7);
    const rest = sorted.slice(7);
    if (rest.length > 0) {
      primary.push({
        category: isEn ? 'Other Categories' : 'หมวดหมู่อื่น ๆ',
        bookCount: rest.reduce((s, x) => s + x.bookCount, 0),
        scanCount: rest.reduce((s, x) => s + x.scanCount, 0),
        viewCount: rest.reduce((s, x) => s + x.viewCount, 0),
        percentage: Number(rest.reduce((s, x) => s + x.percentage, 0).toFixed(1)),
      });
    }
    return primary;
  }, [merged.categoryDist, categoryMode, isEn]);

  useEffect(() => {
    const canvas = categoryCanvasRef.current;
    if (!canvas) return;

    categoryChartRef.current?.destroy();
    categoryChartRef.current = null;

    const values = topCategories.map((c) =>
      categoryMode === 'catalog' ? c.bookCount : c.scanCount + c.viewCount
    );
    const totalVal = values.reduce((a, b) => a + b, 0);
    if (topCategories.length === 0 || totalVal === 0) return;

    categoryChartRef.current = new Chart(canvas, {
      type: 'doughnut',
      data: {
        labels: topCategories.map((c) => c.category),
        datasets: [
          {
            data: values,
            backgroundColor: topCategories.map((_, idx) => CHART_PALETTE[idx % CHART_PALETTE.length]),
            borderColor: isDark ? '#0f172a' : '#ffffff',
            borderWidth: 2,
            hoverOffset: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '64%',
        animation: prefersReducedMotion ? false : { duration: 400 },
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (ctx) => {
                const v = Number(ctx.parsed || 0);
                const pct = totalVal > 0 ? ((v / totalVal) * 100).toFixed(1) : '0.0';
                return ` ${ctx.label}: ${v.toLocaleString()} (${pct}%)`;
              },
            },
          },
        },
      },
    });

    return () => {
      categoryChartRef.current?.destroy();
      categoryChartRef.current = null;
    };
  }, [topCategories, categoryMode, isDark, prefersReducedMotion]);

  // =========================================================================
  // CHART 3: Scan & Search Activity Over Time (Line Chart)
  // =========================================================================
  useEffect(() => {
    const canvas = timelineCanvasRef.current;
    if (!canvas) return;

    timelineChartRef.current?.destroy();
    timelineChartRef.current = null;

    if (merged.timeline.length === 0) return;

    const tickColor = isDark ? '#94a3b8' : '#475569';
    const gridColor = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(148, 163, 184, 0.22)';

    const labels = merged.timeline.map((pt) => {
      const dt = new Date(`${pt.date}T00:00:00`);
      if (Number.isNaN(dt.getTime())) return pt.date;
      return dt.toLocaleDateString(isEn ? 'en-GB' : 'th-TH', { day: '2-digit', month: 'short' });
    });

    timelineChartRef.current = new Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: isEn ? 'OPAC Searches' : 'การสืบค้น OPAC',
            data: merged.timeline.map((pt) => pt.searches),
            borderColor: resolvedAccent || '#2563eb',
            backgroundColor: `${resolvedAccent || '#2563eb'}22`,
            fill: true,
            tension: 0.3,
            pointRadius: 3,
            pointHoverRadius: 5,
            borderWidth: 2,
          },
          {
            label: isEn ? 'Cover Scans' : 'การสแกนหน้าปก',
            data: merged.timeline.map((pt) => pt.scans),
            borderColor: '#0d9488',
            backgroundColor: 'rgba(13, 148, 136, 0.14)',
            fill: true,
            tension: 0.3,
            pointRadius: 3,
            pointHoverRadius: 5,
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: prefersReducedMotion ? false : { duration: 400 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: tickColor, boxWidth: 10, boxHeight: 10, usePointStyle: true },
          },
        },
        scales: {
          x: {
            ticks: { color: tickColor, maxRotation: 0, autoSkip: true, maxTicksLimit: 8 },
            grid: { display: false },
          },
          y: {
            beginAtZero: true,
            ticks: { color: tickColor, precision: 0 },
            grid: { color: gridColor },
          },
        },
      },
    });

    return () => {
      timelineChartRef.current?.destroy();
      timelineChartRef.current = null;
    };
  }, [merged.timeline, isDark, isEn, resolvedAccent, prefersReducedMotion]);

  const dailyCirculationSeries = useMemo(() => {
    const raw = serverData?.dailyCirculationTrend || [];
    if (circRange === '7d') return raw.slice(-7);
    if (circRange === '30d') return raw.slice(-30);
    return raw;
  }, [serverData?.dailyCirculationTrend, circRange]);

  const yearlyBorrowSeries = useMemo(
    () => serverData?.yearlyBorrowingStats || [],
    [serverData?.yearlyBorrowingStats]
  );

  // =========================================================================
  // CHART 4: Daily Borrowing & Returning Trend (Line Chart)
  // =========================================================================
  useEffect(() => {
    const canvas = dailyCircCanvasRef.current;
    if (!canvas) return;

    dailyCircChartRef.current?.destroy();
    dailyCircChartRef.current = null;

    if (dailyCirculationSeries.length === 0) return;

    const tickColor = isDark ? '#94a3b8' : '#475569';
    const gridColor = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(148, 163, 184, 0.22)';

    const labels = dailyCirculationSeries.map((pt) => {
      const dt = new Date(`${pt.date}T00:00:00`);
      if (Number.isNaN(dt.getTime())) return pt.date;
      return dt.toLocaleDateString(isEn ? 'en-GB' : 'th-TH', { day: '2-digit', month: 'short' });
    });

    dailyCircChartRef.current = new Chart(canvas, {
      type: 'line',
      data: {
        labels,
        datasets: [
          {
            label: isEn ? 'Borrowed' : 'ยืมออก (เล่ม)',
            data: dailyCirculationSeries.map((pt) => pt.borrows),
            borderColor: '#4f46e5',
            backgroundColor: 'rgba(79, 70, 229, 0.14)',
            fill: true,
            tension: 0.3,
            pointRadius: 3.5,
            pointHoverRadius: 5.5,
            borderWidth: 2,
          },
          {
            label: isEn ? 'Returned' : 'รับคืน (เล่ม)',
            data: dailyCirculationSeries.map((pt) => pt.returns),
            borderColor: '#10b981',
            backgroundColor: 'rgba(16, 185, 129, 0.14)',
            fill: true,
            tension: 0.3,
            pointRadius: 3.5,
            pointHoverRadius: 5.5,
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: prefersReducedMotion ? false : { duration: 400 },
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: tickColor, boxWidth: 10, boxHeight: 10, usePointStyle: true },
          },
        },
        scales: {
          x: {
            ticks: { color: tickColor, maxRotation: 0, autoSkip: true, maxTicksLimit: 8 },
            grid: { display: false },
          },
          y: {
            beginAtZero: true,
            ticks: { color: tickColor, precision: 0 },
            grid: { color: gridColor },
          },
        },
      },
    });

    return () => {
      dailyCircChartRef.current?.destroy();
      dailyCircChartRef.current = null;
    };
  }, [dailyCirculationSeries, isDark, isEn, prefersReducedMotion]);

  // =========================================================================
  // CHART 5: Yearly Borrowing Statistics (Grouped Bar Chart)
  // =========================================================================
  useEffect(() => {
    const canvas = yearlyBorrowCanvasRef.current;
    if (!canvas) return;

    yearlyBorrowChartRef.current?.destroy();
    yearlyBorrowChartRef.current = null;

    if (yearlyBorrowSeries.length === 0) return;

    const tickColor = isDark ? '#94a3b8' : '#475569';
    const gridColor = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(148, 163, 184, 0.22)';

    const labels = yearlyBorrowSeries.map((pt) =>
      isEn ? `${pt.year}` : `พ.ศ. ${pt.buddhistYear}`
    );

    yearlyBorrowChartRef.current = new Chart(canvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            label: isEn ? 'Borrows' : 'จำนวนการยืม (ครั้ง)',
            data: yearlyBorrowSeries.map((pt) => pt.borrows),
            backgroundColor: resolvedAccent || '#2563eb',
            borderRadius: 6,
            maxBarThickness: 42,
          },
          {
            label: isEn ? 'Returns' : 'จำนวนการคืน (ครั้ง)',
            data: yearlyBorrowSeries.map((pt) => pt.returns),
            backgroundColor: '#0d9488',
            borderRadius: 6,
            maxBarThickness: 42,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: prefersReducedMotion ? false : { duration: 400 },
        plugins: {
          legend: {
            position: 'bottom',
            labels: { color: tickColor, boxWidth: 10, boxHeight: 10, usePointStyle: true },
          },
        },
        scales: {
          x: {
            ticks: { color: tickColor },
            grid: { display: false },
          },
          y: {
            beginAtZero: true,
            ticks: { color: tickColor, precision: 0 },
            grid: { color: gridColor },
          },
        },
      },
    });

    return () => {
      yearlyBorrowChartRef.current?.destroy();
      yearlyBorrowChartRef.current = null;
    };
  }, [yearlyBorrowSeries, isDark, isEn, resolvedAccent, prefersReducedMotion]);

  const formatMonthLabel = useCallback(
    (ym: string): string => {
      if (!ym || ym === 'all') return isEn ? 'All Months' : 'ทุกเดือน (สะสมทั้งหมด)';
      const [yStr, mStr] = ym.split('-');
      const y = Number(yStr);
      const m = Number(mStr);
      if (!y || !m) return ym;
      const dt = new Date(y, m - 1, 1);
      if (isEn) {
        return dt.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
      }
      const thaiMonths = [
        'มกราคม',
        'กุมภาพันธ์',
        'มีนาคม',
        'เมษายน',
        'พฤษภาคม',
        'มิถุนายน',
        'กรกฎาคม',
        'สิงหาคม',
        'กันยายน',
        'ตุลาคม',
        'พฤศจิกายน',
        'ธันวาคม',
      ];
      return `${thaiMonths[m - 1] || mStr} ${y + 543}`;
    },
    [isEn]
  );

  const filteredTopReaders = useMemo(() => {
    const list = serverData?.monthlyTopReaders || [];
    if (selectedGrade === 'ALL') return list;
    return list.filter(
      (r) => r.gradeGroup === selectedGrade || r.grade === selectedGrade
    );
  }, [serverData?.monthlyTopReaders, selectedGrade]);

  const monthlyTopBorrowedBooks = useMemo(
    () => serverData?.monthlyTopBorrowedBooks || [],
    [serverData?.monthlyTopBorrowedBooks]
  );

  const availableMonths = useMemo(
    () => serverData?.availableMonths || [],
    [serverData?.availableMonths]
  );

  const availableGrades = useMemo(
    () => serverData?.availableGrades || [],
    [serverData?.availableGrades]
  );

  const availableRooms = useMemo(
    () => serverData?.availableRooms || [],
    [serverData?.availableRooms]
  );

  const activeMonthDisplay = formatMonthLabel(
    selectedMonth || serverData?.selectedMonth || ''
  );

  const matchRatePct =
    merged.totals.totalScans > 0
      ? Math.round((merged.totals.matchedScans / merged.totals.totalScans) * 100)
      : 0;

  const categoryTotalForMode = useMemo(
    () =>
      topCategories.reduce(
        (sum, c) => sum + (categoryMode === 'catalog' ? c.bookCount : c.scanCount + c.viewCount),
        0
      ),
    [topCategories, categoryMode]
  );

  return (
    <section className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {isEn ? 'Library Search & Scan Analytics' : 'สถิติและแนวโน้มการสืบค้นทรัพยากร (OPAC)'}
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            {isEn
              ? 'Live trends from OPAC search logs, book views, cover scans, and catalog distribution'
              : 'วิเคราะห์ข้อมูลจากการสืบค้น OPAC ยอดเข้าชมหนังสือ การสแกนหน้าปก และสัดส่วนหมวดหมู่ทรัพยากร'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => fetchAnalytics()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap self-start sm:self-auto cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>{isEn ? 'Refresh Data' : 'อัปเดตข้อมูล'}</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-sm"
        >
          {error}
        </div>
      )}

      {/* 4-Column KPI Summary Strip */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
        <div className="p-4 sm:p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <BookOpen className="w-3.5 h-3.5" />
            <span>{isEn ? 'Catalog Resources' : 'ทรัพยากรทั้งหมด'}</span>
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {merged.totals.totalBooks.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {isEn
              ? `${merged.totals.uniqueCategories} distinct categories`
              : `กระจายใน ${merged.totals.uniqueCategories} หมวดหมู่`}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Search className="w-3.5 h-3.5" />
            <span>{isEn ? 'OPAC Searches' : 'การสืบค้นคำค้น OPAC'}</span>
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {merged.totals.totalSearches.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {isEn
              ? `${merged.totals.totalViews.toLocaleString()} detail views`
              : `เข้าชมรายละเอียด ${merged.totals.totalViews.toLocaleString()} ครั้ง`}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <ScanLine className="w-3.5 h-3.5" />
            <span>{isEn ? 'Cover Scans' : 'การสแกนหน้าปก'}</span>
          </div>
          <div className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {merged.totals.totalScans.toLocaleString()}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {merged.totals.totalScans > 0
              ? isEn
                ? `${matchRatePct}% matched catalog`
                : `พบในฐานข้อมูล ${matchRatePct}%`
              : isEn
                ? 'From scan history logs'
                : 'จากประวัติการสแกนหน้าปก'}
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <Layers className="w-3.5 h-3.5" />
            <span>{isEn ? 'Top Category' : 'หมวดหมู่หลักสูงสุด'}</span>
          </div>
          <div className="mt-1.5 text-lg font-bold text-slate-900 dark:text-slate-100 truncate">
            {merged.categoryDist[0]?.category || '-'}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {merged.categoryDist[0]
              ? isEn
                ? `${merged.categoryDist[0].bookCount.toLocaleString()} books (${merged.categoryDist[0].percentage}%)`
                : `${merged.categoryDist[0].bookCount.toLocaleString()} เล่ม (${merged.categoryDist[0].percentage}%)`
              : '-'}
          </div>
        </div>
      </div>

      {/* Primary Charts Row: Top Searched Books & Category Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Top Searched Books / Keywords Horizontal Bar Chart */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                <span>
                  {topChartMode === 'books'
                    ? isEn
                      ? 'Top Searched & Scanned Books'
                      : 'หนังสือที่ถูกค้นหาและสแกนสูงสุด'
                    : isEn
                      ? 'Top Search Keywords'
                      : 'คำค้นหายอดนิยม (OPAC)'}
                </span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {topChartMode === 'books'
                  ? isEn
                    ? 'Ranked by combined OPAC views, keyword matches, and cover scans'
                    : 'จัดอันดับจากยอดเข้าชม คำค้นหาที่ตรงกับชื่อเรื่อง และยอดสแกนหน้าปก'
                  : isEn
                    ? 'Most frequently entered search terms in OPAC'
                    : 'คำสำคัญที่ผู้ใช้บริการพิมพ์ค้นหาบ่อยที่สุดในระบบ OPAC'}
              </p>
            </div>

            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/70 self-start">
              <button
                type="button"
                onClick={() => setTopChartMode('books')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  topChartMode === 'books'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {isEn ? 'Top Books' : 'หนังสือยอดนิยม'}
              </button>
              <button
                type="button"
                onClick={() => setTopChartMode('keywords')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  topChartMode === 'keywords'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {isEn ? 'Keywords' : 'คำค้นหา'}
              </button>
            </div>
          </div>

          <div className="relative flex-1 min-h-[300px]">
            {(topChartMode === 'books' ? merged.topBooks : merged.topKeywords).length === 0 ? (
              <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center text-sm text-slate-500 dark:text-slate-400 gap-2">
                <Search className="w-7 h-7 text-slate-300 dark:text-slate-700" />
                <p>
                  {isEn
                    ? 'No search or scan trends recorded yet. Try searching books in OPAC.'
                    : 'ยังไม่มีข้อมูลสถิติการค้นหาหรือสแกน ลองสืบค้นหนังสือในหน้า OPAC เพื่อเริ่มเก็บแนวโน้ม'}
                </p>
              </div>
            ) : (
              <canvas ref={topBarCanvasRef} aria-label="Top Searched Books Chart" />
            )}
          </div>
        </div>

        {/* Category Distribution Doughnut Chart */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {isEn ? 'Category Distribution' : 'สัดส่วนหมวดหมู่ทรัพยากร'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {categoryMode === 'catalog'
                  ? isEn
                    ? 'Share of total catalog items by category'
                    : 'สัดส่วนหนังสือในคลังแยกตามหมวดหมู่/สถานที่จัดเก็บ'
                  : isEn
                    ? 'Share of scans & OPAC views by category'
                    : 'สัดส่วนยอดสแกนและการเข้าชมแยกตามหมวดหมู่'}
              </p>
            </div>

            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/70 self-start">
              <button
                type="button"
                onClick={() => setCategoryMode('catalog')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  categoryMode === 'catalog'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {isEn ? 'Catalog' : 'คลังหนังสือ'}
              </button>
              <button
                type="button"
                onClick={() => setCategoryMode('engagement')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  categoryMode === 'engagement'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {isEn ? 'Scans & Views' : 'สแกน/เข้าชม'}
              </button>
            </div>
          </div>

          {topCategories.length === 0 || categoryTotalForMode === 0 ? (
            <div className="flex-1 min-h-[260px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
              {isEn ? 'No category metrics available for this view yet.' : 'ยังไม่มีข้อมูลหมวดหมู่สำหรับมุมมองนี้'}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center flex-1">
              <div className="sm:col-span-6 relative h-[210px]">
                <canvas ref={categoryCanvasRef} aria-label="Category Distribution Chart" />
              </div>
              <div className="sm:col-span-6 space-y-2 max-h-[230px] overflow-y-auto pr-1">
                {topCategories.map((cat, idx) => {
                  const val = categoryMode === 'catalog' ? cat.bookCount : cat.scanCount + cat.viewCount;
                  const pct =
                    categoryTotalForMode > 0
                      ? ((val / categoryTotalForMode) * 100).toFixed(1)
                      : '0.0';
                  return (
                    <div
                      key={cat.category}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length] }}
                        />
                        <span className="text-slate-700 dark:text-slate-300 truncate">
                          {cat.category}
                        </span>
                      </div>
                      <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {val.toLocaleString()} ({pct}%)
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Secondary Row: Activity Trend Line Chart + Ranked Top Books Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Scan & Search Activity Timeline */}
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col">
          <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                <span>{isEn ? 'Search & Scan Activity Trend' : 'แนวโน้มการสืบค้นและการสแกนรายวัน'}</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isEn
                  ? 'Daily volume of OPAC queries vs. book cover scans'
                  : 'เปรียบเทียบปริมาณการสืบค้น OPAC และการสแกนหน้าปกรายวัน'}
              </p>
            </div>

            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/70">
              {(
                [
                  { id: '7d', label: isEn ? '7D' : '7 วัน' },
                  { id: '30d', label: isEn ? '30D' : '30 วัน' },
                  { id: 'all', label: isEn ? 'All' : 'ทั้งหมด' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTimelineRange(opt.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    timelineRange === opt.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative flex-1 min-h-[250px]">
            {merged.timeline.length === 0 ? (
              <div className="h-full min-h-[220px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                {isEn ? 'No daily activity history recorded yet.' : 'ยังไม่มีข้อมูลแนวโน้มรายวันในระบบ'}
              </div>
            ) : (
              <canvas ref={timelineCanvasRef} aria-label="Search and Scan Activity Trend Chart" />
            )}
          </div>
        </div>

        {/* Ranked Top Searched Books Table */}
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
          <div className="p-5 pb-3 border-b border-slate-200 dark:border-slate-800">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {isEn ? 'Most Popular Books' : 'อันดับหนังสือยอดนิยมจากการสืบค้นและสแกน'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isEn
                ? 'Click any book in the catalog to inspect details and availability'
                : 'คลิกที่ชื่อหนังสือเพื่อดูรายละเอียดและสถานะพร้อมให้บริการ'}
            </p>
          </div>

          {merged.topBooks.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400 flex-1 flex items-center justify-center">
              {isEn ? 'No book ranking data yet.' : 'ยังไม่มีข้อมูลอันดับหนังสือยอดนิยม'}
            </div>
          ) : (
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/60">
                    <th className="py-2.5 px-4 w-10">#</th>
                    <th className="py-2.5 px-3">{isEn ? 'Title & Category' : 'ชื่อเรื่อง / หมวดหมู่'}</th>
                    <th className="py-2.5 px-3 text-right">{isEn ? 'Views' : 'เข้าชม'}</th>
                    <th className="py-2.5 px-4 text-right">{isEn ? 'Scans' : 'สแกน'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {merged.topBooks.slice(0, 8).map((item, idx) => {
                    const matchedBook = bookMapById.get(item.bookId);
                    return (
                      <tr
                        key={item.bookId}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2.5 px-4 text-xs font-semibold tabular-nums text-slate-400">
                          {idx + 1}
                        </td>
                        <td className="py-2.5 px-3 min-w-[200px]">
                          {matchedBook && onOpenBookDetail ? (
                            <button
                              type="button"
                              onClick={() => onOpenBookDetail(matchedBook)}
                              className="text-left font-medium text-slate-900 dark:text-slate-100 hover:underline line-clamp-1 cursor-pointer"
                            >
                              {item.title}
                            </button>
                          ) : (
                            <div className="font-medium text-slate-900 dark:text-slate-100 line-clamp-1">
                              {item.title}
                            </div>
                          )}
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {[item.author, item.category].filter(Boolean).join(' · ')}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-xs text-right font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                          {(item.viewCount + item.searchMatches).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-right font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                          {item.scanCount.toLocaleString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Circulation Trends Row: Daily Borrow/Return Trend & Yearly Borrowing Statistics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Daily Borrowing & Returning Trend */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col">
          <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-indigo-500" />
                <span>{isEn ? 'Daily Borrowing & Returning Trend' : 'แนวโน้มการยืม-คืนรายวัน'}</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {isEn
                  ? `Total ${(serverData?.totals?.totalBorrows ?? 0).toLocaleString()} borrows · ${(serverData?.totals?.totalReturns ?? 0).toLocaleString()} returns`
                  : `สะสมทั้งหมด ยืมออก ${(serverData?.totals?.totalBorrows ?? 0).toLocaleString()} ครั้ง · รับคืน ${(serverData?.totals?.totalReturns ?? 0).toLocaleString()} ครั้ง`}
              </p>
            </div>

            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-50 dark:bg-slate-800/70">
              {(
                [
                  { id: '7d', label: isEn ? '7D' : '7 วัน' },
                  { id: '30d', label: isEn ? '30D' : '30 วัน' },
                  { id: 'all', label: isEn ? 'All' : 'ทั้งหมด' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCircRange(opt.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    circRange === opt.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative flex-1 min-h-[260px]">
            {dailyCirculationSeries.length === 0 ? (
              <div className="h-full min-h-[220px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                {isEn ? 'No daily borrowing or return records yet.' : 'ยังไม่มีข้อมูลการยืม-คืนรายวันในระบบ'}
              </div>
            ) : (
              <canvas ref={dailyCircCanvasRef} aria-label="Daily Borrowing and Returning Trend Chart" />
            )}
          </div>
        </div>

        {/* Yearly Borrowing Statistics */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-col">
          <div className="mb-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <span>{isEn ? 'Yearly Borrowing Statistics' : 'สถิติการยืมจำแนกตามปี'}</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isEn
                ? 'Annual comparison of library checkouts and returns'
                : 'เปรียบเทียบยอดการยืมและรับคืนทรัพยากรรายปี (พ.ศ.)'}
            </p>
          </div>

          <div className="relative flex-1 min-h-[260px]">
            {yearlyBorrowSeries.length === 0 ? (
              <div className="h-full min-h-[220px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
                {isEn ? 'No yearly borrowing records yet.' : 'ยังไม่มีข้อมูลสถิติการยืมรายปี'}
              </div>
            ) : (
              <canvas ref={yearlyBorrowCanvasRef} aria-label="Yearly Borrowing Statistics Chart" />
            )}
          </div>
        </div>
      </div>

      {/* Monthly Rankings Filter Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Trophy className="w-5 h-5 text-amber-500 shrink-0" />
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {isEn ? 'Monthly Reading & Borrowing Leaderboards' : 'อันดับยอดนักอ่านและหนังสือยอดนิยมประจำเดือน'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {isEn
                ? `Period: ${activeMonthDisplay} · ${(serverData?.totals?.monthlyBorrows ?? 0).toLocaleString()} checkouts`
                : `ประจำเดือน ${activeMonthDisplay} · ยืมรวม ${(serverData?.totals?.monthlyBorrows ?? 0).toLocaleString()} เล่ม · นักอ่าน ${(serverData?.totals?.activeReadersMonth ?? 0).toLocaleString()} คน`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
            <Calendar className="w-3.5 h-3.5 text-slate-400" />
            <span>{isEn ? 'Month:' : 'เดือน:'}</span>
            <select
              value={selectedMonth || serverData?.selectedMonth || ''}
              onChange={(e) => {
                const nextM = e.target.value;
                setSelectedMonth(nextM);
                fetchAnalytics(nextM);
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            >
              {availableMonths.map((ym) => (
                <option key={ym} value={ym}>
                  {formatMonthLabel(ym)}
                </option>
              ))}
              <option value="all">{formatMonthLabel('all')}</option>
            </select>
          </label>
        </div>
      </div>

      {/* Monthly Rankings Row: Top Readers (with Grade Filter) & Most Borrowed Books */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Monthly Top Readers with Grade Filter */}
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
          <div className="p-5 pb-3 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Award className="w-4 h-4 text-amber-500" />
                <span>{isEn ? 'Monthly Top Readers' : 'อันดับยอดนักอ่าน ประจำเดือน'}</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {isEn
                  ? 'Ranked by books borrowed in selected period (filterable by grade)'
                  : 'จัดอันดับสมาชิกที่ยืมหนังสือมากที่สุด สามารถกรองตามระดับชั้นหรือห้องเรียนได้'}
              </p>
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 self-start sm:self-auto">
              <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <select
                value={selectedGrade}
                onChange={(e) => setSelectedGrade(e.target.value)}
                aria-label={isEn ? 'Filter by grade level' : 'กรองตามระดับชั้น'}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs font-semibold max-w-[190px] focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              >
                <option value="ALL">{isEn ? 'All Grades' : 'ทุกระดับชั้น'}</option>
                {availableGrades.length > 0 && (
                  <optgroup label={isEn ? 'By Grade Level' : 'แยกตามระดับชั้น'}>
                    {availableGrades.map((g) => (
                      <option key={`grp_${g}`} value={g}>
                        {g}
                      </option>
                    ))}
                  </optgroup>
                )}
                {availableRooms.length > 0 && (
                  <optgroup label={isEn ? 'By Classroom / Group' : 'แยกตามห้องเรียน / กลุ่ม'}>
                    {availableRooms.map((rm) => (
                      <option key={`rm_${rm}`} value={rm}>
                        {rm}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
          </div>

          {filteredTopReaders.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400 flex-1 flex items-center justify-center">
              {selectedGrade === 'ALL'
                ? isEn
                  ? 'No reader borrowing records for this period yet.'
                  : 'ยังไม่มีข้อมูลการยืมของสมาชิกในช่วงเวลาที่เลือก'
                : isEn
                  ? `No readers found in "${selectedGrade}" for this period.`
                  : `ไม่พบยอดการยืมในระดับชั้น "${selectedGrade}" สำหรับช่วงเวลาที่เลือก`}
            </div>
          ) : (
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/60">
                    <th className="py-2.5 px-4 w-12 text-center">#</th>
                    <th className="py-2.5 px-3">{isEn ? 'Reader & Grade' : 'ชื่อนักอ่าน / ระดับชั้น'}</th>
                    <th className="py-2.5 px-4 text-right">{isEn ? 'Borrowed' : 'จำนวนยืม'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {filteredTopReaders.slice(0, 10).map((reader, idx) => {
                    const rankClass =
                      idx === 0
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                        : idx === 1
                          ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                          : idx === 2
                            ? 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-300'
                            : 'text-slate-500 dark:text-slate-400';
                    return (
                      <tr
                        key={reader.mbrid}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2.5 px-4 text-center">
                          <span
                            className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold tabular-nums ${rankClass}`}
                          >
                            {idx + 1}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {reader.imageUrl ? (
                              <img
                                src={reader.imageUrl}
                                alt={reader.fullName}
                                className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 flex items-center justify-center shrink-0">
                                <User className="w-4 h-4" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {reader.fullName}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {[reader.grade, reader.memberType].filter(Boolean).join(' · ')}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <span className="font-bold tabular-nums text-indigo-700 dark:text-indigo-400">
                            {reader.borrowCount.toLocaleString()}
                          </span>
                          <span className="ml-1 text-xs text-slate-500 dark:text-slate-400">
                            {isEn ? 'books' : 'เล่ม'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Monthly Top Most Borrowed Books */}
        <div className="lg:col-span-6 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden flex flex-col">
          <div className="p-5 pb-3 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-indigo-500" />
              <span>
                {isEn ? 'Most Borrowed Books (Monthly)' : 'อันดับหนังสือยอดนิยมที่ถูกยืมมากที่สุด ประจำเดือน'}
              </span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isEn
                ? 'Most checked-out titles in the selected month'
                : `รายการหนังสือที่ถูกยืมมากที่สุดประจำเดือน ${activeMonthDisplay}`}
            </p>
          </div>

          {monthlyTopBorrowedBooks.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400 flex-1 flex items-center justify-center">
              {isEn ? 'No book borrowing records for this period yet.' : 'ยังไม่มีข้อมูลสถิติการยืมหนังสือในช่วงเวลาที่เลือก'}
            </div>
          ) : (
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-900/60">
                    <th className="py-2.5 px-4 w-12 text-center">#</th>
                    <th className="py-2.5 px-3">{isEn ? 'Title & Category' : 'ชื่อหนังสือ / หมวดหมู่'}</th>
                    <th className="py-2.5 px-4 text-right">{isEn ? 'Borrows' : 'ถูกยืม'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {monthlyTopBorrowedBooks.slice(0, 10).map((item, idx) => {
                    const matchedBook = bookMapById.get(item.bookId);
                    const safeCover =
                      /^https?:\/\//i.test(item.coverImage) || item.coverImage.startsWith('/')
                        ? item.coverImage
                        : '';
                    const rankClass =
                      idx === 0
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                        : idx === 1
                          ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                          : idx === 2
                            ? 'bg-orange-100 text-orange-800 dark:bg-orange-900/50 dark:text-orange-300'
                            : 'text-slate-500 dark:text-slate-400';
                    return (
                      <tr
                        key={item.bookId}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-2.5 px-4 text-center">
                          <span
                            className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold tabular-nums ${rankClass}`}
                          >
                            {idx + 1}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 min-w-[200px]">
                          <div className="flex items-center gap-2.5">
                            {safeCover ? (
                              <img
                                src={safeCover}
                                alt={item.title}
                                className="w-8 h-11 rounded object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                              />
                            ) : (
                              <div className="w-8 h-11 rounded bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center shrink-0">
                                <BookOpen className="w-4 h-4" />
                              </div>
                            )}
                            <div className="min-w-0">
                              {matchedBook && onOpenBookDetail ? (
                                <button
                                  type="button"
                                  onClick={() => onOpenBookDetail(matchedBook)}
                                  className="text-left font-semibold text-slate-900 dark:text-slate-100 hover:underline line-clamp-1 cursor-pointer"
                                >
                                  {item.title}
                                </button>
                              ) : (
                                <div className="font-semibold text-slate-900 dark:text-slate-100 line-clamp-1">
                                  {item.title}
                                </div>
                              )}
                              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                {[item.author, item.category, item.callNumber]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <span className="font-bold tabular-nums text-teal-700 dark:text-teal-400">
                            {item.borrowCount.toLocaleString()}
                          </span>
                          <span className="ml-1 text-xs text-slate-500 dark:text-slate-400">
                            {isEn ? 'times' : 'ครั้ง'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
