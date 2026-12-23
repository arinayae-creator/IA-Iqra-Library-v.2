import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Database,
  Loader2,
  MessageSquare,
  RotateCcw,
  Save,
  Sparkles,
} from 'lucide-react';

export type DailyAlertCategoryKey =
  | 'due_in_2'
  | 'due_in_1'
  | 'due_today'
  | 'overdue'
  | 'overdue_14'
  | 'overdue_21'
  | 'unpaid_fines'
  | 'reservations_ready'
  | 'lost_books';

export interface DailyAlertMessageTemplate {
  category_key: DailyAlertCategoryKey;
  label: string;
  title_template: string;
  body_template: string;
  item_line_template: string;
  email_subject_template: string;
  is_enabled: boolean;
  updated_by?: string;
  updated_at?: string;
}

const CATEGORY_ORDER: DailyAlertCategoryKey[] = [
  'due_in_2',
  'due_in_1',
  'due_today',
  'overdue',
  'overdue_14',
  'overdue_21',
  'unpaid_fines',
  'reservations_ready',
  'lost_books',
];

const DEFAULT_TEMPLATES: Record<DailyAlertCategoryKey, DailyAlertMessageTemplate> = {
  due_in_2: {
    category_key: 'due_in_2',
    label: 'ก่อนครบกำหนด 2 วัน',
    title_template: 'แจ้งเตือนกำหนดคืนหนังสือ (อีก 2 วัน)',
    body_template:
      'เรียนคุณ {member_name} ({member_barcode})\nรายการยืมต่อไปนี้จะครบกำหนดส่งคืนในอีก 2 วัน (จำนวน {item_count} เล่ม):\n{book_list}\nกรุณานำส่งคืนหรือต่ออายุการยืมภายในกำหนด',
    item_line_template: '{index}. {book_title} (กำหนดคืน {due_date})',
    email_subject_template: 'แจ้งเตือนกำหนดคืนหนังสือ (อีก 2 วัน) - {library_name}',
    is_enabled: true,
  },
  due_in_1: {
    category_key: 'due_in_1',
    label: 'ก่อนครบกำหนด 1 วัน',
    title_template: 'แจ้งเตือนกำหนดคืนหนังสือ (พรุ่งนี้)',
    body_template:
      'เรียนคุณ {member_name} ({member_barcode})\nรายการยืมต่อไปนี้จะครบกำหนดส่งคืนในวันพรุ่งนี้ (จำนวน {item_count} เล่ม):\n{book_list}\nกรุณานำส่งคืนหนังสือภายในวันพรุ่งนี้เพื่อหลีกเลี่ยงค่าปรับ',
    item_line_template: '{index}. {book_title} (กำหนดคืน {due_date})',
    email_subject_template: 'แจ้งเตือนกำหนดคืนหนังสือ (วันพรุ่งนี้) - {library_name}',
    is_enabled: true,
  },
  due_today: {
    category_key: 'due_today',
    label: 'ครบกำหนดวันนี้',
    title_template: 'แจ้งเตือนหนังสือครบกำหนดส่งคืนวันนี้',
    body_template:
      'เรียนคุณ {member_name} ({member_barcode})\nรายการยืมต่อไปนี้ครบกำหนดส่งคืนภายในวันนี้ (จำนวน {item_count} เล่ม):\n{book_list}\nกรุณานำส่งคืนที่เคาน์เตอร์ห้องสมุดภายในวันนี้',
    item_line_template: '{index}. {book_title} (กำหนดคืน {due_date})',
    email_subject_template: 'แจ้งเตือนหนังสือครบกำหนดส่งคืนวันนี้ - {library_name}',
    is_enabled: true,
  },
  overdue: {
    category_key: 'overdue',
    label: 'เกินกำหนด',
    title_template: 'แจ้งเตือนหนังสือเกินกำหนดส่งคืน (มีค่าปรับ {fine_amount} บาท)',
    body_template:
      'เรียนคุณ {member_name} ({member_barcode})\nท่านมีรายการหนังสือเกินกำหนดส่งคืน จำนวน {item_count} เล่ม :\n{book_list}\n\nกรุณารีบนำหนังสือมาส่งคืนและติดต่อเจ้าหน้าที่ห้องสมุด',
    item_line_template: '{index}. {book_title} (กำหนดคืน {due_date}) - เกินกำหนด {overdue_days} วัน',
    email_subject_template: 'แจ้งเตือนหนังสือเกินกำหนดส่งคืน (มีค่าปรับ {fine_amount} บาท) - {library_name}',
    is_enabled: true,
  },
  overdue_14: {
    category_key: 'overdue_14',
    label: 'รายการยืม ที่เกินกำหนด 14 วัน',
    title_template: 'แจ้งเตือนหนังสือเกินกำหนดส่งคืน 14 วัน (มีค่าปรับ {fine_amount} บาท)',
    body_template:
      'เรียนคุณ {member_name} ({member_barcode})\nท่านมีรายการหนังสือเกินกำหนดส่งคืนตั้งแต่ 14 วันขึ้นไป จำนวน {item_count} เล่ม :\n{book_list}\n\nกรุณารีบนำหนังสือมาส่งคืนและติดต่อเจ้าหน้าที่ห้องสมุดโดยด่วน',
    item_line_template: '{index}. {book_title} (กำหนดคืน {due_date}) - เกินกำหนด {overdue_days} วัน',
    email_subject_template: 'แจ้งเตือนครั้งที่ 2: หนังสือเกินกำหนด 14 วัน (มีค่าปรับ {fine_amount} บาท) - {library_name}',
    is_enabled: true,
  },
  overdue_21: {
    category_key: 'overdue_21',
    label: 'รายการยืม ที่เกินกำหนด 21 วัน',
    title_template: 'แจ้งเตือนหนังสือเกินกำหนดส่งคืน 21 วัน (มีค่าปรับ {fine_amount} บาท)',
    body_template:
      'เรียนคุณ {member_name} ({member_barcode})\nท่านมีรายการหนังสือเกินกำหนดส่งคืนตั้งแต่ 21 วันขึ้นไป จำนวน {item_count} เล่ม :\n{book_list}\n\nกรุณาติดต่อบรรณารักษ์เพื่อส่งคืนหนังสือหรือชำระค่าปรับโดยด่วนที่สุด',
    item_line_template: '{index}. {book_title} (กำหนดคืน {due_date}) - เกินกำหนด {overdue_days} วัน',
    email_subject_template: 'แจ้งเตือนเร่งด่วน: หนังสือเกินกำหนด 21 วัน (มีค่าปรับ {fine_amount} บาท) - {library_name}',
    is_enabled: true,
  },
  unpaid_fines: {
    category_key: 'unpaid_fines',
    label: 'รายการที่ค้างค่าปรับ',
    title_template: 'แจ้งเตือนยอดค่าปรับค้างชำระ',
    body_template:
      'เรียนคุณ {member_name} ({member_barcode})\nท่านมียอดค่าปรับค้างชำระรวม {fine_amount} บาท (จำนวน {item_count} รายการ):\n{book_list}\nกรุณาติดต่อชำระค่าปรับที่เคาน์เตอร์ห้องสมุดเพื่อรักษาสิทธิ์การยืมหนังสือ',
    item_line_template: '{index}. {book_title} ({amount} บาท)',
    email_subject_template: 'แจ้งเตือนยอดค่าปรับค้างชำระ {fine_amount} บาท - {library_name}',
    is_enabled: true,
  },
  reservations_ready: {
    category_key: 'reservations_ready',
    label: 'จองรอรับหนังสือ',
    title_template: 'แจ้งเตือนหนังสือที่จองพร้อมรับแล้ว',
    body_template:
      'เรียนคุณ {member_name} ({member_barcode})\nรายการหนังสือที่ท่านจองไว้ (จำนวน {item_count} เล่ม):\n{book_list}\nกรุณาติดต่อรับหนังสือที่เคาน์เตอร์บริการห้องสมุด',
    item_line_template: '{index}. {book_title} ({status_label})',
    email_subject_template: 'หนังสือที่ท่านจองพร้อมรับแล้ว - {library_name}',
    is_enabled: true,
  },
  lost_books: {
    category_key: 'lost_books',
    label: 'รายการนักเรียนที่แจ้งหนังสือสูญหาย',
    title_template: 'แจ้งติดตามรายการหนังสือสูญหาย',
    body_template:
      'เรียนคุณ {member_name} ({member_barcode})\nห้องสมุดขอแจ้งติดตามรายการหนังสือที่แจ้งสูญหาย จำนวน {item_count} รายการ:\n{book_list}\nกรุณาติดต่อเจ้าหน้าที่ห้องสมุด',
    item_line_template: '{index}. {book_title}',
    email_subject_template: 'แจ้งติดตามรายการหนังสือสูญหาย - {library_name}',
    is_enabled: true,
  },
};

const BODY_VARIABLES = [
  { token: '{member_name}', label: 'ชื่อสมาชิก' },
  { token: '{member_barcode}', label: 'รหัสสมาชิก' },
  { token: '{department}', label: 'ชั้น/แผนก' },
  { token: '{item_count}', label: 'จำนวนเล่ม/รายการ' },
  { token: '{book_list}', label: 'รายการหนังสือทั้งหมด' },
  { token: '{max_overdue_days}', label: 'วันเกินกำหนดสูงสุด' },
  { token: '{fine_amount}', label: 'ยอดค่าปรับรวม' },
  { token: '{reference_date}', label: 'วันที่อ้างอิง' },
  { token: '{library_name}', label: 'ชื่อห้องสมุด' },
  { token: '{opac_url}', label: 'ลิงก์ OPAC' },
];

const ITEM_LINE_VARIABLES = [
  { token: '{index}', label: 'ลำดับ' },
  { token: '{book_title}', label: 'ชื่อหนังสือ' },
  { token: '{barcode}', label: 'เลขทะเบียน' },
  { token: '{due_date}', label: 'วันครบกำหนด' },
  { token: '{overdue_days}', label: 'วันเกินกำหนด' },
  { token: '{amount}', label: 'จำนวนเงิน' },
  { token: '{status_label}', label: 'สถานะ' },
];

export const DAILY_ALERT_TEMPLATES_SQL = `-- สร้างตารางจัดเก็บรูปแบบข้อความแจ้งเตือนรายวัน (Supabase / PostgreSQL)
CREATE TABLE IF NOT EXISTS public.daily_alert_message_templates (
  category_key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  title_template TEXT NOT NULL,
  body_template TEXT NOT NULL,
  item_line_template TEXT NOT NULL DEFAULT '{index}. {book_title}',
  email_subject_template TEXT,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- เพิ่มสิทธิ์ RLS สำหรับ Supabase (อนุญาตให้ Service Role / ระบบจัดการ)
ALTER TABLE public.daily_alert_message_templates ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'daily_alert_message_templates'
      AND policyname = 'allow_all_daily_alert_templates'
  ) THEN
    CREATE POLICY allow_all_daily_alert_templates
      ON public.daily_alert_message_templates
      FOR ALL
      USING (TRUE)
      WITH CHECK (TRUE);
  END IF;
END $$;

-- ข้อมูลรูปแบบเริ่มต้นทั้ง 9 รายการ (จะไม่ทับข้อมูลเดิมหากมีอยู่แล้ว)
INSERT INTO public.daily_alert_message_templates
  (category_key, label, title_template, body_template, item_line_template, email_subject_template)
VALUES
  ('due_in_2', 'ก่อนครบกำหนด 2 วัน',
   'แจ้งเตือนกำหนดคืนหนังสือ (อีก 2 วัน)',
   E'เรียนคุณ {member_name} ({member_barcode})\\nรายการยืมต่อไปนี้จะครบกำหนดส่งคืนในอีก 2 วัน (จำนวน {item_count} เล่ม):\\n{book_list}\\nกรุณานำส่งคืนหรือต่ออายุการยืมภายในกำหนด',
   '{index}. {book_title} (กำหนดคืน {due_date})',
   'แจ้งเตือนกำหนดคืนหนังสือ (อีก 2 วัน) - {library_name}'),
  ('due_in_1', 'ก่อนครบกำหนด 1 วัน',
   'แจ้งเตือนกำหนดคืนหนังสือ (พรุ่งนี้)',
   E'เรียนคุณ {member_name} ({member_barcode})\\nรายการยืมต่อไปนี้จะครบกำหนดส่งคืนในวันพรุ่งนี้ (จำนวน {item_count} เล่ม):\\n{book_list}\\nกรุณานำส่งคืนหนังสือภายในวันพรุ่งนี้เพื่อหลีกเลี่ยงค่าปรับ',
   '{index}. {book_title} (กำหนดคืน {due_date})',
   'แจ้งเตือนกำหนดคืนหนังสือ (วันพรุ่งนี้) - {library_name}'),
  ('due_today', 'ครบกำหนดวันนี้',
   'แจ้งเตือนหนังสือครบกำหนดส่งคืนวันนี้',
   E'เรียนคุณ {member_name} ({member_barcode})\\nรายการยืมต่อไปนี้ครบกำหนดส่งคืนภายในวันนี้ (จำนวน {item_count} เล่ม):\\n{book_list}\\nกรุณานำส่งคืนที่เคาน์เตอร์ห้องสมุดภายในวันนี้',
   '{index}. {book_title} (กำหนดคืน {due_date})',
   'แจ้งเตือนหนังสือครบกำหนดส่งคืนวันนี้ - {library_name}'),
  ('overdue', 'เกินกำหนด',
   'แจ้งเตือนหนังสือเกินกำหนดส่งคืน (มีค่าปรับ {fine_amount} บาท)',
   E'เรียนคุณ {member_name} ({member_barcode})\\nท่านมีรายการหนังสือเกินกำหนดส่งคืน จำนวน {item_count} เล่ม :\\n{book_list}\\n\\nกรุณารีบนำหนังสือมาส่งคืนและติดต่อเจ้าหน้าที่ห้องสมุด',
   '{index}. {book_title} (กำหนดคืน {due_date}) - เกินกำหนด {overdue_days} วัน',
   'แจ้งเตือนหนังสือเกินกำหนดส่งคืน (มีค่าปรับ {fine_amount} บาท) - {library_name}'),
  ('overdue_14', 'รายการยืม ที่เกินกำหนด 14 วัน',
   'แจ้งเตือนหนังสือเกินกำหนดส่งคืน 14 วัน (มีค่าปรับ {fine_amount} บาท)',
   E'เรียนคุณ {member_name} ({member_barcode})\\nท่านมีรายการหนังสือเกินกำหนดส่งคืนตั้งแต่ 14 วันขึ้นไป จำนวน {item_count} เล่ม :\\n{book_list}\\n\\nกรุณารีบนำหนังสือมาส่งคืนและติดต่อเจ้าหน้าที่ห้องสมุดโดยด่วน',
   '{index}. {book_title} (กำหนดคืน {due_date}) - เกินกำหนด {overdue_days} วัน',
   'แจ้งเตือนครั้งที่ 2: หนังสือเกินกำหนด 14 วัน (มีค่าปรับ {fine_amount} บาท) - {library_name}'),
  ('overdue_21', 'รายการยืม ที่เกินกำหนด 21 วัน',
   'แจ้งเตือนหนังสือเกินกำหนดส่งคืน 21 วัน (มีค่าปรับ {fine_amount} บาท)',
   E'เรียนคุณ {member_name} ({member_barcode})\\nท่านมีรายการหนังสือเกินกำหนดส่งคืนตั้งแต่ 21 วันขึ้นไป จำนวน {item_count} เล่ม :\\n{book_list}\\n\\nกรุณาติดต่อบรรณารักษ์เพื่อส่งคืนหนังสือหรือชำระค่าปรับโดยด่วนที่สุด',
   '{index}. {book_title} (กำหนดคืน {due_date}) - เกินกำหนด {overdue_days} วัน',
   'แจ้งเตือนเร่งด่วน: หนังสือเกินกำหนด 21 วัน (มีค่าปรับ {fine_amount} บาท) - {library_name}'),
  ('unpaid_fines', 'รายการที่ค้างค่าปรับ',
   'แจ้งเตือนยอดค่าปรับค้างชำระ',
   E'เรียนคุณ {member_name} ({member_barcode})\\nท่านมียอดค่าปรับค้างชำระรวม {fine_amount} บาท (จำนวน {item_count} รายการ):\\n{book_list}\\nกรุณาติดต่อชำระค่าปรับที่เคาน์เตอร์ห้องสมุดเพื่อรักษาสิทธิ์การยืมหนังสือ',
   '{index}. {book_title} ({amount} บาท)',
   'แจ้งเตือนยอดค่าปรับค้างชำระ {fine_amount} บาท - {library_name}'),
  ('reservations_ready', 'จองรอรับหนังสือ',
   'แจ้งเตือนหนังสือที่จองพร้อมรับแล้ว',
   E'เรียนคุณ {member_name} ({member_barcode})\\nรายการหนังสือที่ท่านจองไว้ (จำนวน {item_count} เล่ม):\\n{book_list}\\nกรุณาติดต่อรับหนังสือที่เคาน์เตอร์บริการห้องสมุด',
   '{index}. {book_title} ({status_label})',
   'หนังสือที่ท่านจองพร้อมรับแล้ว - {library_name}'),
  ('lost_books', 'รายการนักเรียนที่แจ้งหนังสือสูญหาย',
   'แจ้งติดตามรายการหนังสือสูญหาย',
   E'เรียนคุณ {member_name} ({member_barcode})\\nห้องสมุดขอแจ้งติดตามรายการหนังสือที่แจ้งสูญหาย จำนวน {item_count} รายการ:\\n{book_list}\\nกรุณาติดต่อเจ้าหน้าที่ห้องสมุด',
   '{index}. {book_title}',
   'แจ้งติดตามรายการหนังสือสูญหาย - {library_name}')
ON CONFLICT (category_key) DO NOTHING;`;

interface DailyAlertTemplatesEditorProps {
  libraryName?: string;
  opacUrl?: string;
  lineSenderName?: string;
  adminAuthToken?: string;
  onNotify: (msg: string, isError?: boolean) => void;
}

function interpolateTokens(text: string, tokens: Record<string, string>): string {
  return String(text || '').replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(tokens, key) ? tokens[key] : match
  );
}

export const DailyAlertTemplatesEditor: React.FC<DailyAlertTemplatesEditorProps> = ({
  libraryName = 'ห้องสมุดอิกเราะอฺ โรงเรียนอิบนูอัฟฟานบูรณวิทย์',
  opacUrl = 'https://iabslibrary.vercel.app',
  lineSenderName = 'IAB Library',
  adminAuthToken,
  onNotify,
}) => {
  const [templates, setTemplates] =
    useState<Record<DailyAlertCategoryKey, DailyAlertMessageTemplate>>(DEFAULT_TEMPLATES);
  const [activeKey, setActiveKey] = useState<DailyAlertCategoryKey>('overdue');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [nativeTableAvailable, setNativeTableAvailable] = useState<boolean>(false);
  const [activeField, setActiveField] = useState<'title' | 'body' | 'itemLine' | 'emailSubject'>('body');
  const [copiedSql, setCopiedSql] = useState<boolean>(false);
  const [showSqlPanel, setShowSqlPanel] = useState<boolean>(false);

  const titleRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const itemLineRef = useRef<HTMLInputElement | null>(null);
  const emailSubjectRef = useRef<HTMLInputElement | null>(null);

  const loadTemplates = useCallback(async () => {
    setIsLoading(true);
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      if (adminAuthToken) headers.Authorization = `Bearer ${adminAuthToken}`;
      const resp = await fetch('/api/notifications/daily-alerts/templates', {
        method: 'GET',
        headers,
        cache: 'no-store',
      });
      const json = await resp.json().catch(() => null);
      if (resp.ok && json?.success && json.templates) {
        setTemplates({ ...DEFAULT_TEMPLATES, ...json.templates });
        setNativeTableAvailable(Boolean(json.nativeTableAvailable));
      }
    } catch {
      // Keep defaults on transient error
    } finally {
      setIsLoading(false);
    }
  }, [adminAuthToken]);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  const currentTpl = templates[activeKey] || DEFAULT_TEMPLATES[activeKey];

  const updateCurrent = (patch: Partial<DailyAlertMessageTemplate>) => {
    setTemplates((prev) => ({
      ...prev,
      [activeKey]: {
        ...prev[activeKey],
        ...patch,
      },
    }));
  };

  const insertToken = (token: string, forceTarget?: 'itemLine') => {
    const target = forceTarget || activeField;
    const fieldMap = {
      title: { key: 'title_template' as const, ref: titleRef },
      body: { key: 'body_template' as const, ref: bodyRef },
      itemLine: { key: 'item_line_template' as const, ref: itemLineRef },
      emailSubject: { key: 'email_subject_template' as const, ref: emailSubjectRef },
    };
    const cfg = fieldMap[target];
    const el = cfg.ref.current;
    const oldVal = String(currentTpl[cfg.key] || '');
    if (el && typeof el.selectionStart === 'number' && typeof el.selectionEnd === 'number') {
      const start = el.selectionStart;
      const end = el.selectionEnd;
      const nextVal = oldVal.slice(0, start) + token + oldVal.slice(end);
      updateCurrent({ [cfg.key]: nextVal });
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(start + token.length, start + token.length);
      });
    } else {
      updateCurrent({ [cfg.key]: oldVal + token });
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      if (adminAuthToken) headers.Authorization = `Bearer ${adminAuthToken}`;
      const resp = await fetch('/api/notifications/daily-alerts/templates', {
        method: 'PUT',
        headers,
        body: JSON.stringify({ templates }),
      });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.success) {
        onNotify(json?.error || 'บันทึกรูปแบบข้อความแจ้งเตือนรายวันไม่สำเร็จ', true);
        return;
      }
      if (json.templates) {
        setTemplates({ ...DEFAULT_TEMPLATES, ...json.templates });
      }
      setNativeTableAvailable(Boolean(json.nativeTableSynced));
      onNotify(
        json.nativeTableSynced
          ? 'บันทึกรูปแบบข้อความลงตาราง daily_alert_message_templates เรียบร้อยแล้ว'
          : 'บันทึกรูปแบบข้อความแจ้งเตือนรายวันลงฐานข้อมูลเรียบร้อยแล้ว (มีผลทันทีเมื่อส่งแจ้งเตือน)'
      );
    } catch {
      onNotify('ไม่สามารถติดต่อเซิร์ฟเวอร์เพื่อบันทึกรูปแบบข้อความได้', true);
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetActive = () => {
    setTemplates((prev) => ({
      ...prev,
      [activeKey]: { ...DEFAULT_TEMPLATES[activeKey] },
    }));
    onNotify(`คืนค่ารูปแบบข้อความ "${DEFAULT_TEMPLATES[activeKey].label}" เป็นค่ามาตรฐานแล้ว (กดบันทึกเพื่อยืนยัน)`);
  };

  const handleCopySql = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(DAILY_ALERT_TEMPLATES_SQL);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 2000);
      onNotify('คัดลอกคำสั่ง SQL สำหรับสร้างตาราง daily_alert_message_templates เรียบร้อยแล้ว');
    }
  };

  const previewRendered = useMemo(() => {
    const sampleItems =
      activeKey === 'unpaid_fines'
        ? [
            { title: 'ค่าปรับเกินกำหนด 6 วัน: สุดยอดความคิด 70 ยอดคน', barcode: '0000000002', dueDate: '14 ธ.ค. 2569', overdueDays: 6, amountNum: 6, statusLabel: 'ค้างชำระ' },
            { title: 'ค่าปรับเกินกำหนด 9 วัน: ปัญหาแค่นี้ฉันรับมือได้', barcode: '0000000004', dueDate: '9 ธ.ค. 2569', overdueDays: 9, amountNum: 9, statusLabel: 'ค้างชำระ' },
          ]
        : activeKey === 'reservations_ready'
        ? [
            { title: 'ปลูกผักสนุกจัง', barcode: '0000000108', dueDate: '23 ธ.ค. 2569', overdueDays: 0, amountNum: 0, statusLabel: 'พร้อมรับหนังสือแล้ว' },
            { title: 'ไขกุญแจเคล็ดลับเรียนเก่ง', barcode: '0000000005', dueDate: '23 ธ.ค. 2569', overdueDays: 0, amountNum: 0, statusLabel: 'พร้อมรับหนังสือแล้ว' },
          ]
        : [
            {
              title: 'สุดยอดความคิด 70 ยอดคน',
              barcode: '0000000002',
              dueDate: '14 ธ.ค. 2569',
              overdueDays: activeKey === 'overdue_21' ? 22 : activeKey === 'overdue_14' ? 15 : 6,
              amountNum: activeKey === 'overdue_21' ? 22 : activeKey === 'overdue_14' ? 15 : 6,
              statusLabel: 'แจ้งหนังสือสูญหาย',
            },
            {
              title: 'ปัญหาแค่นี้ฉันรับมือได้',
              barcode: '0000000004',
              dueDate: '9 ธ.ค. 2569',
              overdueDays: activeKey === 'overdue_21' ? 25 : activeKey === 'overdue_14' ? 18 : 9,
              amountNum: activeKey === 'overdue_21' ? 25 : activeKey === 'overdue_14' ? 18 : 9,
              statusLabel: 'แจ้งหนังสือสูญหาย',
            },
          ];

    const fmtAmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
    const bookList = sampleItems
      .map((it, idx) =>
        interpolateTokens(currentTpl.item_line_template || '{index}. {book_title}', {
          index: String(idx + 1),
          book_title: it.title,
          barcode: it.barcode,
          due_date: it.dueDate,
          overdue_days: String(it.overdueDays),
          amount: fmtAmt(it.amountNum),
          date: '23 ธ.ค. 2569',
          status_label: it.statusLabel,
        }).trim()
      )
      .join('\n');

    const maxOver = Math.max(...sampleItems.map((i) => i.overdueDays));
    const totalFineSample = sampleItems.reduce((sum, i) => sum + i.amountNum, 0);
    const tokens: Record<string, string> = {
      member_name: 'นางสาว อารีนา แยนา',
      member_barcode: '6501064',
      department: 'มัธยมศึกษาปีที่ 6/1',
      item_count: String(sampleItems.length),
      book_list: bookList,
      book_title: sampleItems[0].title,
      due_date: sampleItems[0].dueDate,
      overdue_days: String(maxOver),
      max_overdue_days: String(maxOver),
      fine_amount: fmtAmt(totalFineSample),
      reference_date: '23 ธันวาคม 2569',
      library_name: libraryName,
      opac_url: `${opacUrl.replace(/\/+$/, '')}/opac/home`,
    };

    return {
      title: interpolateTokens(currentTpl.title_template, tokens),
      body: interpolateTokens(currentTpl.body_template, tokens),
      emailSubject: interpolateTokens(currentTpl.email_subject_template || currentTpl.title_template, tokens),
    };
  }, [activeKey, currentTpl, libraryName, opacUrl]);

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
              ตั้งค่ารูปแบบข้อความแจ้งเตือนรายวัน (ครบทั้ง 9 กลุ่ม)
            </h4>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                nativeTableAvailable
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
              }`}
            >
              {nativeTableAvailable ? 'เชื่อมตาราง daily_alert_message_templates แล้ว' : 'เก็บใน system_admin_configs (รองรับตารางแยก)'}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            ปรับแต่งหัวข้อและเนื้อหาข้อความที่จะส่งออกจริงเมื่อเจ้าหน้าที่กดส่ง LINE OA, กระดิ่ง OPAC / Web Push หรืออีเมล จากหน้ารายการแจ้งเตือนรายวัน
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowSqlPanel((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer transition"
          >
            <Database className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            <span>{showSqlPanel ? 'ซ่อนคำสั่ง SQL' : 'ดูคำสั่ง SQL สร้างตาราง'}</span>
          </button>

          <button
            type="button"
            onClick={handleResetActive}
            disabled={isLoading || isSaving}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer transition disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>คืนค่ากลุ่มนี้</span>
          </button>

          <button
            type="button"
            onClick={handleSave}
            disabled={isLoading || isSaving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer transition disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>{isSaving ? 'กำลังบันทึก...' : 'บันทึกรูปแบบทั้ง 9 กลุ่ม'}</span>
          </button>
        </div>
      </div>

      {/* Collapsible SQL Migration Box */}
      {showSqlPanel && (
        <div className="bg-slate-950 text-slate-100 rounded-2xl border border-slate-800 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-emerald-400">
                คำสั่ง SQL สำหรับสร้างตารางจัดเก็บรูปแบบข้อความใน Supabase (PostgreSQL)
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                วางและกด Run ใน Supabase SQL Editor ได้ทันที — หลังจากสร้างตารางแล้ว ระบบจะซิงก์ข้อมูลเข้าตารางนี้ให้อัตโนมัติทุกครั้งที่กดบันทึก
              </div>
            </div>
            <button
              type="button"
              onClick={handleCopySql}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer transition"
            >
              {copiedSql ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedSql ? 'คัดลอกแล้ว' : 'คัดลอกคำสั่ง SQL'}</span>
            </button>
          </div>
          <pre className="text-[11px] leading-relaxed font-mono bg-slate-900 border border-slate-800 rounded-xl p-3.5 overflow-x-auto max-h-64 text-slate-200">
            {DAILY_ALERT_TEMPLATES_SQL}
          </pre>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: 9 Category List */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-3 space-y-1">
          <div className="px-2.5 py-2 text-xs font-bold text-slate-500 dark:text-slate-400">
            เลือกกลุ่มรายการแจ้งเตือนรายวัน (9 รายการ)
          </div>
          {CATEGORY_ORDER.map((key, idx) => {
            const tpl = templates[key] || DEFAULT_TEMPLATES[key];
            const isActive = key === activeKey;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveKey(key)}
                className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-left text-xs font-semibold transition cursor-pointer ${
                  isActive
                    ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span className="truncate">
                  {idx + 1}. {tpl.label}
                </span>
                <span
                  className={`text-[10px] font-mono shrink-0 px-1.5 py-0.5 rounded ${
                    isActive
                      ? 'bg-white/20 dark:bg-slate-900/15 text-white dark:text-slate-900'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {key}
                </span>
              </button>
            );
          })}
        </div>

        {/* Right: Template Editor + Live LINE Preview */}
        <div className="lg:col-span-8 space-y-5">
          {isLoading ? (
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-12 text-center text-xs text-slate-500">
              กำลังโหลดรูปแบบข้อความแจ้งเตือนรายวัน...
            </div>
          ) : (
            <>
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {currentTpl.label}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      รหัสกลุ่ม: <span className="font-mono">{currentTpl.category_key}</span>
                      {currentTpl.updated_at && (
                        <span className="ml-2">
                          · อัปเดตล่าสุด {new Date(currentTpl.updated_at).toLocaleString('th-TH')}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Title Input */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                    หัวข้อแจ้งเตือน (บรรทัดแรกใน LINE และหัวข้อกระดิ่ง OPAC)
                  </label>
                  <input
                    ref={titleRef}
                    type="text"
                    value={currentTpl.title_template}
                    onFocus={() => setActiveField('title')}
                    onChange={(e) => updateCurrent({ title_template: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                  />
                </div>

                {/* Clickable Body Variables */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    <span>คลิกเพื่อแทรกตัวแปรอัตโนมัติลงในช่องที่กำลังพิมพ์:</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {BODY_VARIABLES.map((v) => (
                      <button
                        key={v.token}
                        type="button"
                        onClick={() => insertToken(v.token)}
                        className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/50 border border-slate-200 dark:border-slate-700 hover:border-teal-300 text-[11px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer transition"
                      >
                        <span className="font-mono text-teal-700 dark:text-teal-300">{v.token}</span>{' '}
                        <span className="text-slate-500 dark:text-slate-400">({v.label})</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Body Textarea */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                    เนื้อหาข้อความแจ้งเตือน (Body)
                  </label>
                  <textarea
                    ref={bodyRef}
                    rows={6}
                    value={currentTpl.body_template}
                    onFocus={() => setActiveField('body')}
                    onChange={(e) => updateCurrent({ body_template: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-slate-100 leading-relaxed focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                  />
                </div>

                {/* Item Line Format */}
                <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                    รูปแบบแต่ละบรรทัดหนังสือภายในตัวแปร <span className="font-mono text-teal-700 dark:text-teal-300">{'{book_list}'}</span>
                  </label>
                  <input
                    ref={itemLineRef}
                    type="text"
                    value={currentTpl.item_line_template}
                    onFocus={() => setActiveField('itemLine')}
                    onChange={(e) => updateCurrent({ item_line_template: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                  />
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {ITEM_LINE_VARIABLES.map((v) => (
                      <button
                        key={v.token}
                        type="button"
                        onClick={() => insertToken(v.token, 'itemLine')}
                        className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 hover:bg-teal-50 dark:hover:bg-teal-950/50 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        <span className="font-mono text-teal-700 dark:text-teal-300">{v.token}</span> ({v.label})
                      </button>
                    ))}
                  </div>
                </div>

                {/* Email Subject */}
                <div className="space-y-1.5">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
                    หัวข้ออีเมล (Email Subject)
                  </label>
                  <input
                    ref={emailSubjectRef}
                    type="text"
                    value={currentTpl.email_subject_template}
                    onFocus={() => setActiveField('emailSubject')}
                    onChange={(e) => updateCurrent({ email_subject_template: e.target.value })}
                    className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-500"
                  />
                </div>
              </div>

              {/* Live LINE Preview Card */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                    <MessageSquare className="w-4 h-4 text-[#06C755]" />
                    <span>ตัวอย่างข้อความจริงเมื่อส่งเข้า LINE OA (จำลองสมาชิกยืม 2 เล่ม)</span>
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Email Subject: {previewRendered.emailSubject}
                  </span>
                </div>

                <div className="rounded-xl bg-[#8CABD9]/80 dark:bg-slate-800 p-4">
                  <div className="max-w-md bg-white dark:bg-slate-900 rounded-2xl rounded-tl-sm px-4 py-3 shadow-xs border border-slate-200/70 dark:border-slate-700 text-xs sm:text-[13px] text-slate-800 dark:text-slate-100 whitespace-pre-wrap leading-relaxed">
                    {`[${lineSenderName || 'IAB Library'}] ${previewRendered.title}\n\n${previewRendered.body}`}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
