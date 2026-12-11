import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  MessageSquare,
  Mail,
  Save,
  RotateCcw,
  Plus,
  Send,
  Eye,
  EyeOff,
  CheckCircle,
  Clock,
  Trash2,
  Sliders
} from 'lucide-react';
import {
  DEFAULT_NOTIFICATION_DISPLAY_DURATIONS,
  DEFAULT_NOTIFICATION_SETTINGS,
  DEFAULT_NOTIFICATION_TEMPLATES,
  NOTIFICATION_DISPLAY_DURATION_ITEMS,
  NOTIFICATION_VARIABLES,
  NotificationChannelType,
  NotificationSettingsConfig,
  NotificationTemplate,
  interpolateNotificationTemplate,
  loadPortalConfigFromDb,
  savePortalConfigToDb
} from '../../types/systemAdminPortal';
import { recordNotificationDelivery } from '../../utils/systemActivityLog';

interface NotificationManagerViewProps {
  activeSubItemId?: string;
  libraryName?: string;
  opacUrl?: string;
  adminAuthToken?: string;
  onNotify: (msg: string, isError?: boolean) => void;
}

export const NotificationManagerView: React.FC<NotificationManagerViewProps> = ({
  activeSubItemId = 'notif_templates',
  libraryName,
  opacUrl,
  adminAuthToken,
  onNotify
}) => {
  const [config, setConfig] = useState<NotificationSettingsConfig>(() => {
    try {
      const saved = localStorage.getItem('iab_sys_notification_settings');
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          ...DEFAULT_NOTIFICATION_SETTINGS,
          ...parsed,
          defaultDisplayDurationDays:
            Number.isFinite(Number(parsed.defaultDisplayDurationDays)) && Number(parsed.defaultDisplayDurationDays) >= 1
              ? Math.min(365, Math.floor(Number(parsed.defaultDisplayDurationDays)))
              : 14,
          databaseRetentionDays:
            Number.isFinite(Number(parsed.databaseRetentionDays)) && Number(parsed.databaseRetentionDays) >= 14
              ? Math.min(365, Math.floor(Number(parsed.databaseRetentionDays)))
              : 90,
          displayDurationDaysByType: {
            ...DEFAULT_NOTIFICATION_DISPLAY_DURATIONS,
            ...(parsed.displayDurationDaysByType && typeof parsed.displayDurationDaysByType === 'object'
              ? parsed.displayDurationDaysByType
              : {})
          },
          templates:
            Array.isArray(parsed.templates) && parsed.templates.length > 0
              ? parsed.templates
              : DEFAULT_NOTIFICATION_TEMPLATES
        };
      }
    } catch {}
    return DEFAULT_NOTIFICATION_SETTINGS;
  });

  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    () => config.templates[0]?.id || 'tpl_return_reminder'
  );
  const [previewChannel, setPreviewChannel] = useState<'line' | 'email'>('line');
  const [activeFieldTarget, setActiveFieldTarget] = useState<'line' | 'emailSubject' | 'emailBody'>('line');
  const [showToken, setShowToken] = useState(false);
  const [isTestingSend, setIsTestingSend] = useState(false);
  const [testEmailTarget, setTestEmailTarget] = useState('library@iabs.ac.th');
  const [opacTargetMode, setOpacTargetMode] = useState<'all' | 'member'>('all');
  const [opacMemberTarget, setOpacMemberTarget] = useState('');
  const [isSendingOpac, setIsSendingOpac] = useState(false);
  const [testResultLog, setTestResultLog] = useState<{
    ok: boolean;
    channel: string;
    message: string;
    rendered: string;
    timestamp: string;
  } | null>(null);

  const lineTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const emailSubjectRef = useRef<HTMLInputElement | null>(null);
  const emailBodyRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    let active = true;
    loadPortalConfigFromDb<NotificationSettingsConfig>(
      'notification_settings',
      'iab_sys_notification_settings',
      DEFAULT_NOTIFICATION_SETTINGS
    ).then(loaded => {
      if (active && loaded) {
        const merged: NotificationSettingsConfig = {
          ...DEFAULT_NOTIFICATION_SETTINGS,
          ...loaded,
          defaultDisplayDurationDays:
            typeof loaded.defaultDisplayDurationDays === 'number' && loaded.defaultDisplayDurationDays > 0
              ? loaded.defaultDisplayDurationDays
              : DEFAULT_NOTIFICATION_SETTINGS.defaultDisplayDurationDays,
          databaseRetentionDays:
            typeof loaded.databaseRetentionDays === 'number' && loaded.databaseRetentionDays >= 14
              ? Math.min(365, Math.floor(loaded.databaseRetentionDays))
              : 90,
          displayDurationDaysByType: {
            ...DEFAULT_NOTIFICATION_DISPLAY_DURATIONS,
            ...(loaded.displayDurationDaysByType || {})
          },
          templates:
            Array.isArray(loaded.templates) && loaded.templates.length > 0
              ? loaded.templates
              : DEFAULT_NOTIFICATION_TEMPLATES
        };
        setConfig(merged);
        if (!merged.templates.some(t => t.id === selectedTemplateId)) {
          setSelectedTemplateId(merged.templates[0]?.id || 'tpl_return_reminder');
        }
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const selectedTemplate =
    config.templates.find(t => t.id === selectedTemplateId) || config.templates[0];

  const updateSelectedTemplate = (patch: Partial<NotificationTemplate>) => {
    if (!selectedTemplate) return;
    setConfig(prev => ({
      ...prev,
      templates: prev.templates.map(t => (t.id === selectedTemplate.id ? { ...t, ...patch } : t))
    }));
  };

  const toggleTemplateChannel = (tpl: NotificationTemplate, ch: NotificationChannelType) => {
    const has = tpl.channels.includes(ch);
    const nextChannels: NotificationChannelType[] = has
      ? tpl.channels.filter(c => c !== ch)
      : [...tpl.channels, ch];
    setConfig(prev => ({
      ...prev,
      templates: prev.templates.map(t => (t.id === tpl.id ? { ...t, channels: nextChannels } : t))
    }));
  };

  const handleInsertVariable = (token: string) => {
    if (!selectedTemplate) return;
    if (activeFieldTarget === 'line') {
      const el = lineTextareaRef.current;
      const cur = selectedTemplate.lineMessage || '';
      if (el && typeof el.selectionStart === 'number') {
        const start = el.selectionStart;
        const end = el.selectionEnd ?? start;
        const nextVal = cur.slice(0, start) + token + cur.slice(end);
        updateSelectedTemplate({ lineMessage: nextVal });
        setTimeout(() => {
          el.focus();
          el.setSelectionRange(start + token.length, start + token.length);
        }, 0);
      } else {
        updateSelectedTemplate({ lineMessage: cur + token });
      }
    } else if (activeFieldTarget === 'emailSubject') {
      const el = emailSubjectRef.current;
      const cur = selectedTemplate.emailSubject || '';
      if (el && typeof el.selectionStart === 'number') {
        const start = el.selectionStart;
        const end = el.selectionEnd ?? start;
        const nextVal = cur.slice(0, start) + token + cur.slice(end);
        updateSelectedTemplate({ emailSubject: nextVal });
        setTimeout(() => {
          el.focus();
          el.setSelectionRange(start + token.length, start + token.length);
        }, 0);
      } else {
        updateSelectedTemplate({ emailSubject: cur + token });
      }
    } else {
      const el = emailBodyRef.current;
      const cur = selectedTemplate.emailBody || '';
      if (el && typeof el.selectionStart === 'number') {
        const start = el.selectionStart;
        const end = el.selectionEnd ?? start;
        const nextVal = cur.slice(0, start) + token + cur.slice(end);
        updateSelectedTemplate({ emailBody: nextVal });
        setTimeout(() => {
          el.focus();
          el.setSelectionRange(start + token.length, start + token.length);
        }, 0);
      } else {
        updateSelectedTemplate({ emailBody: cur + token });
      }
    }
  };

  const handleAddTemplate = () => {
    const newId = `tpl_custom_${Date.now()}`;
    const newTpl: NotificationTemplate = {
      id: newId,
      eventKey: 'custom',
      title: 'ต้นแบบข้อความแจ้งเตือนใหม่',
      description: 'กำหนดข้อความแจ้งเตือนเพิ่มเติมสำหรับสมาชิกห้องสมุด',
      enabled: true,
      channels: ['line', 'email', 'web_push'],
      triggerTimingLabel: 'กำหนดส่งตามรอบอัตโนมัติ',
      daysOffset: 0,
      sendTime: '08:30',
      lineMessage:
        'แจ้งข่าวสารจาก {library_name}\nเรียนคุณ {member_name} ({member_barcode})\nรายละเอียด: "{book_title}"\nกำหนดคืน: {due_date}',
      emailSubject: '[แจ้งเตือน] ข่าวสารจาก {library_name}',
      emailBody:
        'เรียนคุณ {member_name} (รหัสสมาชิก {member_barcode})\n\nระบบห้องสมุดขอแจ้งรายละเอียดรายการ "{book_title}" กำหนดวันที่ {due_date}\n\nขอแสดงความนับถือ\n{library_name}'
    };
    setConfig(prev => ({
      ...prev,
      templates: [...prev.templates, newTpl]
    }));
    setSelectedTemplateId(newId);
    onNotify('สร้างต้นแบบข้อความแจ้งเตือนใหม่แล้ว กรุณาแก้ไขและกดบันทึก');
  };

  const handleDeleteTemplate = (tplId: string) => {
    if (config.templates.length <= 1) {
      onNotify('ต้องมีต้นแบบข้อความแจ้งเตือนอย่างน้อย 1 รายการ', true);
      return;
    }
    const nextList = config.templates.filter(t => t.id !== tplId);
    setConfig(prev => ({ ...prev, templates: nextList }));
    if (selectedTemplateId === tplId) {
      setSelectedTemplateId(nextList[0]?.id || '');
    }
    onNotify('ลบต้นแบบข้อความแจ้งเตือนแล้ว (กดบันทึกเพื่อยืนยันลงฐานข้อมูล)');
  };

  const handleResetTemplateToDefault = () => {
    if (!selectedTemplate) return;
    const def = DEFAULT_NOTIFICATION_TEMPLATES.find(d => d.id === selectedTemplate.id);
    if (!def) {
      onNotify('ต้นแบบที่สร้างเองไม่มีค่าเริ่มต้นระบบ', true);
      return;
    }
    updateSelectedTemplate({ ...def });
    onNotify(`คืนค่าข้อความต้นแบบ "${def.title}" เป็นค่ามาตรฐานแล้ว`);
  };

  const handleSaveAll = async () => {
    const ok = await savePortalConfigToDb(
      'notification_settings',
      'iab_sys_notification_settings',
      config,
      'iab_notification_settings_updated'
    );
    onNotify(
      ok
        ? 'บันทึกการตั้งค่าช่องทางและต้นแบบข้อความแจ้งเตือนลงฐานข้อมูล Supabase เรียบร้อยแล้ว'
        : 'บันทึกในเครื่องแล้ว แต่ไม่สามารถบันทึกลงฐานข้อมูล Supabase ได้',
      !ok
    );
  };

  const handleResetAll = async () => {
    setConfig(DEFAULT_NOTIFICATION_SETTINGS);
    setSelectedTemplateId(DEFAULT_NOTIFICATION_TEMPLATES[0].id);
    const ok = await savePortalConfigToDb(
      'notification_settings',
      'iab_sys_notification_settings',
      DEFAULT_NOTIFICATION_SETTINGS,
      'iab_notification_settings_updated'
    );
    onNotify(
      ok
        ? 'คืนค่าการตั้งค่าและต้นแบบการแจ้งเตือนทั้งหมดลงฐานข้อมูล Supabase เรียบร้อยแล้ว'
        : 'คืนค่าเริ่มต้นในเครื่องแล้ว แต่ไม่สามารถบันทึกลงฐานข้อมูล Supabase ได้',
      !ok
    );
  };

  const handleTestSend = async (channel: 'line' | 'email') => {
    if (!selectedTemplate) return;
    setIsTestingSend(true);
    setTestResultLog(null);

    const renderedLine = interpolateNotificationTemplate(selectedTemplate.lineMessage, libraryName, opacUrl);
    const renderedSubject = interpolateNotificationTemplate(selectedTemplate.emailSubject, libraryName, opacUrl);
    const renderedEmailBody = interpolateNotificationTemplate(selectedTemplate.emailBody, libraryName, opacUrl);

    try {
      const resp = await fetch('/api/notifications/test-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel,
          templateId: selectedTemplate.id,
          templateTitle: selectedTemplate.title,
          lineProvider: config.lineProvider,
          lineChannelAccessToken: config.lineChannelAccessToken,
          lineTestRecipientId: config.lineTestRecipientId,
          emailSenderName: config.emailSenderName,
          emailSenderAddress: config.emailSenderAddress,
          emailRecipient: testEmailTarget,
          renderedLine,
          renderedSubject,
          renderedEmailBody
        })
      });
      const json = await resp.json();
      setTestResultLog({
        ok: Boolean(json.success),
        channel: channel === 'line' ? 'LINE' : 'Email',
        message: json.message || 'ทดสอบสร้างข้อความแจ้งเตือนสำเร็จ',
        rendered: channel === 'line' ? renderedLine : `${renderedSubject}\n\n${renderedEmailBody}`,
        timestamp: new Date().toLocaleTimeString('th-TH')
      });
      recordNotificationDelivery({
        templateId: selectedTemplate.id,
        templateTitle: selectedTemplate.title,
        channel: channel === 'line' ? 'LINE' : 'Email',
        recipientName:
          channel === 'line'
            ? config.lineTestRecipientId || 'ผู้รับทดสอบ LINE'
            : testEmailTarget || 'ผู้รับทดสอบ Email',
        recipientContact:
          channel === 'line'
            ? config.lineTestRecipientId || config.lineProvider || 'LINE OA'
            : testEmailTarget || config.emailSenderAddress || '-',
        status: json.success
          ? json.mode === 'live'
            ? 'ส่งสำเร็จ (Live)'
            : 'ส่งทดสอบ/จำลองสำเร็จ'
          : 'ส่งไม่สำเร็จ',
        mode: json.mode === 'live' ? 'live' : 'preview'
      });
      onNotify(json.message || 'ทดสอบส่งแจ้งเตือนเรียบร้อยแล้ว', !json.success);
    } catch {
      setTestResultLog({
        ok: true,
        channel: channel === 'line' ? 'LINE' : 'Email',
        message: 'จำลองการส่งและแสดงตัวอย่างข้อความต้นแบบสำเร็จ',
        rendered: channel === 'line' ? renderedLine : `${renderedSubject}\n\n${renderedEmailBody}`,
        timestamp: new Date().toLocaleTimeString('th-TH')
      });
      recordNotificationDelivery({
        templateId: selectedTemplate.id,
        templateTitle: selectedTemplate.title,
        channel: channel === 'line' ? 'LINE' : 'Email',
        recipientName:
          channel === 'line'
            ? config.lineTestRecipientId || 'ผู้รับทดสอบ LINE'
            : testEmailTarget || 'ผู้รับทดสอบ Email',
        recipientContact:
          channel === 'line'
            ? config.lineTestRecipientId || config.lineProvider || 'LINE OA'
            : testEmailTarget || config.emailSenderAddress || '-',
        status: 'จำลองการส่งสำเร็จ',
        mode: 'preview'
      });
    } finally {
      setIsTestingSend(false);
    }
  };

  const mapTemplateEventToOpacType = (eventKey: NotificationTemplate['eventKey']): {
    type: string;
    severity: 'info' | 'success' | 'warning' | 'urgent';
  } => {
    switch (eventKey) {
      case 'return_reminder':
        return { type: 'due_soon', severity: 'warning' };
      case 'overdue_notice':
        return { type: 'overdue', severity: 'urgent' };
      case 'checkout_receipt':
        return { type: 'checkout', severity: 'info' };
      case 'return_confirmation':
        return { type: 'return', severity: 'success' };
      case 'reservation_ready':
        return { type: 'pickup_ready', severity: 'success' };
      case 'membership_expiry':
        return { type: 'membership_expiry', severity: 'warning' };
      case 'fine_notice':
        return { type: 'fine_notice', severity: 'warning' };
      default:
        return { type: 'admin_broadcast', severity: 'info' };
    }
  };

  const handleSendToOpacBell = async () => {
    if (!selectedTemplate || isSendingOpac) return;
    if (!adminAuthToken) {
      onNotify('กรุณาเข้าสู่ระบบเจ้าหน้าที่ก่อนส่งแจ้งเตือนไปยังหน้า OPAC', true);
      return;
    }
    if (opacTargetMode === 'member' && !opacMemberTarget.trim()) {
      onNotify('กรุณาระบุรหัสสมาชิกหรือบาร์โค้ดผู้รับ', true);
      return;
    }

    setIsSendingOpac(true);
    setTestResultLog(null);
    const renderedMsg = interpolateNotificationTemplate(
      selectedTemplate.lineMessage || selectedTemplate.emailBody,
      libraryName,
      opacUrl
    )
      .replace(/\s*\n\s*/g, ' · ')
      .trim();
    const mapped = mapTemplateEventToOpacType(selectedTemplate.eventKey);

    try {
      const resp = await fetch('/api/auth/admin/member-notifications-broadcast', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminAuthToken}`,
          Accept: 'application/json',
        },
        body: JSON.stringify({
          targetMode: opacTargetMode,
          memberIdentifier: opacTargetMode === 'member' ? opacMemberTarget.trim() : '',
          type: mapped.type,
          severity: mapped.severity,
          title: selectedTemplate.title,
          message: renderedMsg,
        }),
      });
      const json = await resp.json().catch(() => ({}));
      const ok = Boolean(resp.ok && json.success);
      const resultMsg =
        json.message ||
        json.error ||
        (ok ? 'ส่งแจ้งเตือนไปยังกระดิ่ง OPAC เรียบร้อยแล้ว' : 'ไม่สามารถส่งแจ้งเตือนไปยังหน้า OPAC ได้');

      setTestResultLog({
        ok,
        channel: 'OPAC Bell / Web Push',
        message: resultMsg,
        rendered: renderedMsg,
        timestamp: new Date().toLocaleTimeString('th-TH'),
      });
      if (ok) {
        recordNotificationDelivery({
          templateId: selectedTemplate.id,
          templateTitle: selectedTemplate.title,
          channel: 'LINE',
          recipientName:
            opacTargetMode === 'all'
              ? 'สมาชิก OPAC ทุกคน (กระดิ่งแจ้งเตือน)'
              : json.recipientName || opacMemberTarget.trim(),
          recipientContact:
            opacTargetMode === 'all' ? 'OPAC Notification Bell' : `OPAC #${opacMemberTarget.trim()}`,
          status: 'ส่งสำเร็จ (Live)',
          mode: 'live',
        });
      }
      onNotify(resultMsg, !ok);
    } catch {
      onNotify('เกิดข้อผิดพลาดในการเชื่อมต่อเซิร์ฟเวอร์ขณะส่งแจ้งเตือน OPAC', true);
    } finally {
      setIsSendingOpac(false);
    }
  };

  const previewLineText = selectedTemplate
    ? interpolateNotificationTemplate(selectedTemplate.lineMessage, libraryName, opacUrl)
    : '';
  const previewEmailSubject = selectedTemplate
    ? interpolateNotificationTemplate(selectedTemplate.emailSubject, libraryName, opacUrl)
    : '';
  const previewEmailBody = selectedTemplate
    ? interpolateNotificationTemplate(selectedTemplate.emailBody, libraryName, opacUrl)
    : '';

  const activeTemplatesCount = config.templates.filter(t => t.enabled).length;
  const effectiveSection =
    activeSubItemId === 'notif_duration' ||
    activeSubItemId === 'notif_channels' ||
    activeSubItemId === 'notif_chat' ||
    activeSubItemId === 'notif_preview_test'
      ? activeSubItemId
      : 'notif_templates';

  const getDurationForType = (typeKey: string): number => {
    const raw = Number(
      config.displayDurationDaysByType?.[typeKey] ?? config.defaultDisplayDurationDays ?? 14
    );
    if (!Number.isFinite(raw) || raw < 1) return 14;
    return Math.min(365, Math.floor(raw));
  };

  const setDurationForType = (typeKey: string, rawVal: string) => {
    const parsed = parseInt(rawVal, 10);
    const clamped = Number.isFinite(parsed) ? Math.max(1, Math.min(365, parsed)) : 1;
    setConfig(prev => ({
      ...prev,
      displayDurationDaysByType: {
        ...DEFAULT_NOTIFICATION_DISPLAY_DURATIONS,
        ...(prev.displayDurationDaysByType || {}),
        [typeKey]: clamped
      }
    }));
  };

  const applyPresetDurationToAll = (days: number) => {
    const clamped = Math.max(1, Math.min(365, Math.floor(days)));
    const nextMap: Record<string, number> = {};
    for (const item of NOTIFICATION_DISPLAY_DURATION_ITEMS) {
      nextMap[item.typeKey] = clamped;
    }
    setConfig(prev => ({
      ...prev,
      defaultDisplayDurationDays: clamped,
      displayDurationDaysByType: nextMap
    }));
    onNotify(`กำหนดระยะเวลาแสดงทุกประเภทเป็น ${clamped} วันแล้ว (กดบันทึกเพื่อยืนยันลงฐานข้อมูล)`);
  };

  const formatDurationHint = (days: number): string => {
    if (days === 14) return '2 สัปดาห์ (ค่าเริ่มต้น)';
    if (days === 7) return '1 สัปดาห์';
    if (days === 30) return 'ประมาณ 1 เดือน';
    if (days % 7 === 0) return `${days / 7} สัปดาห์`;
    return `${days} วัน`;
  };

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            {effectiveSection === 'notif_duration'
              ? 'กำหนดระยะเวลาแสดงการแจ้งเตือน (Auto-Expire Duration)'
              : effectiveSection === 'notif_channels'
                ? 'ตั้งค่าช่องทางส่งข้อความ LINE และอีเมล (Channels & SMTP)'
                : effectiveSection === 'notif_chat'
                  ? 'ตั้งค่าระบบแชตส่วนตัวและการแจ้งเตือนข้อความ (Private Chat)'
                  : effectiveSection === 'notif_preview_test'
                    ? 'ตัวอย่างข้อความแจ้งเตือนและทดสอบการส่ง (Live Preview & Test)'
                    : 'ต้นแบบข้อความแจ้งเตือนอัตโนมัติ (LINE & Email Templates)'}
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            เปิดใช้งาน {activeTemplatesCount} จาก {config.templates.length} ต้นแบบ · LINE:{' '}
            <strong className={config.lineEnabled ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500 dark:text-slate-400'}>
              {config.lineEnabled ? 'เปิดใช้งาน' : 'ปิด'}
            </strong>{' '}
            · อีเมล:{' '}
            <strong className={config.emailEnabled ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500 dark:text-slate-400'}>
              {config.emailEnabled ? 'เปิดใช้งาน' : 'ปิด'}
            </strong>{' '}
            · แชตส่วนตัว:{' '}
            <strong className={config.chatEnabled !== false ? 'text-blue-700 dark:text-blue-300' : 'text-slate-500 dark:text-slate-400'}>
              {config.chatEnabled !== false ? 'เปิดใช้งาน' : 'ปิด'}
            </strong>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleResetAll}
            className="px-3.5 py-2 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/80 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>คืนค่าเริ่มต้น</span>
          </button>
          {effectiveSection === 'notif_templates' && (
            <button
              type="button"
              onClick={handleAddTemplate}
              className="px-3.5 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-amber-400" />
              <span>เพิ่มต้นแบบข้อความ</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleSaveAll}
            className="px-4 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer shadow-xs whitespace-nowrap shrink-0"
          >
            <Save className="w-4 h-4" />
            <span>บันทึกการตั้งค่าแจ้งเตือน</span>
          </button>
        </div>
      </div>

      {/* Section 1B: Private Chat Settings (notif_chat) */}
      {effectiveSection === 'notif_chat' && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs">
          <div className="p-5 bg-slate-50/70 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/70 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <MessageSquare className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100">
                  ตั้งค่าแชตส่วนตัวระหว่างแอดมินและสมาชิก (Private Chat)
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  ควบคุมการเปิดใช้งานห้องแชต ข้อความต้อนรับ ข้อความตอบกลับอัตโนมัติ และการแจ้งเตือนเมื่อมีข้อความใหม่
                </p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold">
              <input
                type="checkbox"
                checked={config.chatEnabled !== false}
                onChange={e => setConfig({ ...config, chatEnabled: e.target.checked })}
                className="w-4 h-4 accent-blue-600 cursor-pointer"
              />
              <span className={config.chatEnabled !== false ? 'text-blue-700 dark:text-blue-300' : 'text-slate-500'}>
                {config.chatEnabled !== false ? 'เปิดใช้งานระบบแชต' : 'ปิดระบบแชตชั่วคราว'}
              </span>
            </label>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs sm:text-sm">
            <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-100">ข้อความต้อนรับเมื่อสมาชิกเปิดห้องแชต</div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  แสดงด้านบนสุดของห้องแชตสมาชิกเมื่อเริ่มสนทนากับบรรณารักษ์
                </p>
              </div>
              <div className="md:col-span-2">
                <textarea
                  rows={3}
                  value={config.chatWelcomeMessage ?? DEFAULT_NOTIFICATION_SETTINGS.chatWelcomeMessage ?? ''}
                  onChange={e => setConfig({ ...config, chatWelcomeMessage: e.target.value })}
                  placeholder="พิมพ์ข้อความต้อนรับ..."
                  className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-600 rounded-xl text-xs sm:text-sm text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-950 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-100">ข้อความตอบกลับอัตโนมัติ (Auto-Reply / นอกเวลาทำการ)</div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  เมื่อเปิดใช้งาน ระบบจะส่งข้อความตอบกลับอัตโนมัติทันทีเมื่อสมาชิกส่งข้อความใหม่
                </p>
              </div>
              <div className="md:col-span-2 space-y-3">
                <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={Boolean(config.chatAutoReplyEnabled)}
                    onChange={e => setConfig({ ...config, chatAutoReplyEnabled: e.target.checked })}
                    className="w-4 h-4 accent-blue-600 cursor-pointer"
                  />
                  <span>เปิดใช้การส่งข้อความตอบกลับอัตโนมัติ</span>
                </label>
                <textarea
                  rows={3}
                  value={config.chatAwayMessage ?? DEFAULT_NOTIFICATION_SETTINGS.chatAwayMessage ?? ''}
                  onChange={e => setConfig({ ...config, chatAwayMessage: e.target.value })}
                  placeholder="เช่น ขณะนี้เจ้าหน้าที่ได้รับข้อความของท่านแล้ว..."
                  className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-600 rounded-xl text-xs sm:text-sm text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-950 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            <div className="p-5 grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
              <div>
                <div className="font-semibold text-slate-800 dark:text-slate-100">การแจ้งเตือนข้อความใหม่แบบเรียลไทม์</div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  เชื่อมต่อกระดิ่งแจ้งเตือนแอดมินและกระดิ่งแจ้งเตือนสมาชิกบนหน้า OPAC โดยตรง
                </p>
              </div>
              <div className="md:col-span-2 space-y-3">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.chatNotifyAdminOnMessage !== false}
                    onChange={e => setConfig({ ...config, chatNotifyAdminOnMessage: e.target.checked })}
                    className="w-4 h-4 mt-0.5 accent-blue-600 cursor-pointer"
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      แจ้งเตือนแอดมินทันทีเมื่อสมาชิกส่งข้อความแชตใหม่
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      แสดงตัวเลขข้อความยังไม่อ่านที่ปุ่มแชตและในกระดิ่งศูนย์แจ้งเตือนเจ้าหน้าที่
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.chatNotifyMemberOnReply !== false}
                    onChange={e => setConfig({ ...config, chatNotifyMemberOnReply: e.target.checked })}
                    className="w-4 h-4 mt-0.5 accent-blue-600 cursor-pointer"
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      แจ้งเตือนสมาชิกทันทีเมื่อแอดมินตอบกลับข้อความแชต
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      ส่งรายการแจ้งเตือนไปยังกระดิ่ง OPAC ของสมาชิกพร้อมลิงก์เปิดห้องแชต
                    </div>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.chatSoundEnabled !== false}
                    onChange={e => setConfig({ ...config, chatSoundEnabled: e.target.checked })}
                    className="w-4 h-4 mt-0.5 accent-blue-600 cursor-pointer"
                  />
                  <div>
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      เปิดเสียงแจ้งเตือนเบาๆ เมื่อมีข้อความเข้าใหม่
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      ส่งเสียงแจ้งเตือนสั้นๆ เมื่อเปิดหน้าห้องแชตค้างไว้
                    </div>
                  </div>
                </label>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Section 1: LINE & Email Channel Setup */}
      {effectiveSection === 'notif_channels' && (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* LINE Channel Card */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
                <MessageSquare className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">ช่องทางแจ้งเตือนผ่าน LINE</h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">LINE Messaging API (LINE OA) หรือ LINE Notify</p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold">
              <input
                type="checkbox"
                checked={config.lineEnabled}
                onChange={e => setConfig({ ...config, lineEnabled: e.target.checked })}
                className="w-4 h-4 accent-emerald-600 cursor-pointer"
              />
              <span className={config.lineEnabled ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500 dark:text-slate-400'}>
                {config.lineEnabled ? 'เปิดใช้งาน' : 'ปิด'}
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-200 block">รูปแบบการเชื่อมต่อ</label>
              <select
                value={config.lineProvider}
                onChange={e =>
                  setConfig({
                    ...config,
                    lineProvider: e.target.value as NotificationSettingsConfig['lineProvider']
                  })
                }
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-600"
              >
                <option value="messaging_api">LINE Messaging API (Official Account)</option>
                <option value="line_notify">LINE Notify Webhook Token</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-200 block">ชื่อบอท / บัญชีผู้ส่ง LINE</label>
              <input
                type="text"
                value={config.lineSenderName}
                onChange={e => setConfig({ ...config, lineSenderName: e.target.value })}
                placeholder="เช่น IAB Library Bot"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-600"
              />
            </div>
          </div>

          <div className="space-y-1 text-xs">
            <label className="font-semibold text-slate-700 dark:text-slate-200 block">
              {config.lineProvider === 'messaging_api' ? 'Channel Access Token (LINE OA)' : 'LINE Notify Access Token'}
            </label>
            <div className="flex items-center gap-2">
              <input
                type={showToken ? 'text' : 'password'}
                value={config.lineChannelAccessToken}
                onChange={e => setConfig({ ...config, lineChannelAccessToken: e.target.value })}
                placeholder="วาง Token เพื่อเปิดส่งข้อความจริง (เว้นว่างได้หากต้องการตั้งค่าต้นแบบ)"
                className="flex-1 px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-600"
              />
              <button
                type="button"
                onClick={() => setShowToken(prev => !prev)}
                className="p-2 border border-slate-300 dark:border-slate-600 rounded-lg bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                title={showToken ? 'ซ่อน Token' : 'แสดง Token'}
              >
                {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {config.lineProvider === 'messaging_api' && (
            <div className="space-y-1 text-xs">
              <label className="font-semibold text-slate-700 dark:text-slate-200 block">LINE User ID สำหรับทดสอบส่ง (Test Recipient)</label>
              <input
                type="text"
                value={config.lineTestRecipientId}
                onChange={e => setConfig({ ...config, lineTestRecipientId: e.target.value })}
                placeholder="เช่น Uxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:border-emerald-600"
              />
            </div>
          )}
        </div>

        {/* Email Channel Card */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/70 text-indigo-700 dark:text-indigo-300 flex items-center justify-center">
                <Mail className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">ช่องทางแจ้งเตือนผ่านอีเมล (Email / SMTP)</h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">กำหนดผู้ส่งอีเมลกลางและเซิร์ฟเวอร์ SMTP ห้องสมุด</p>
              </div>
            </div>
            <label className="inline-flex items-center gap-2 cursor-pointer text-xs font-bold">
              <input
                type="checkbox"
                checked={config.emailEnabled}
                onChange={e => setConfig({ ...config, emailEnabled: e.target.checked })}
                className="w-4 h-4 accent-indigo-600 cursor-pointer"
              />
              <span className={config.emailEnabled ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500 dark:text-slate-400'}>
                {config.emailEnabled ? 'เปิดใช้งาน' : 'ปิด'}
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-200 block">ชื่อผู้ส่งอีเมล (Sender Name)</label>
              <input
                type="text"
                value={config.emailSenderName}
                onChange={e => setConfig({ ...config, emailSenderName: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-600"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-200 block">อีเมลผู้ส่ง (From Address)</label>
              <input
                type="email"
                value={config.emailSenderAddress}
                onChange={e => setConfig({ ...config, emailSenderAddress: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="sm:col-span-2 space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-200 block">SMTP Host</label>
              <input
                type="text"
                value={config.smtpHost}
                onChange={e => setConfig({ ...config, smtpHost: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:border-indigo-600"
              />
            </div>
            <div className="space-y-1">
              <label className="font-semibold text-slate-700 dark:text-slate-200 block">Port & เวลาส่งประจำวัน</label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={config.smtpPort}
                  onChange={e => setConfig({ ...config, smtpPort: Number(e.target.value) || 587 })}
                  className="w-20 px-2.5 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono tabular-nums text-slate-800 dark:text-slate-100"
                />
                <input
                  type="time"
                  value={config.autoSendDailyTime}
                  onChange={e => setConfig({ ...config, autoSendDailyTime: e.target.value })}
                  className="flex-1 px-2.5 py-2 border border-slate-300 dark:border-slate-600 rounded-lg font-mono tabular-nums text-slate-800 dark:text-slate-100"
                  title="เวลาส่งแจ้งเตือนอัตโนมัติประจำวัน"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* Section 2: Master-Detail Template Selector + Editor */}
      {effectiveSection === 'notif_templates' && (
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: Template List */}
        <div className="xl:col-span-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs">
          <div className="px-4 py-3.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
              <Bell className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <span>รายการต้นแบบข้อความ ({config.templates.length})</span>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">เลือกเพื่อแก้ไข</span>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-slate-700/80">
            {config.templates.map(tpl => {
              const isSelected = selectedTemplate?.id === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => setSelectedTemplateId(tpl.id)}
                  className={`w-full text-left p-4 transition cursor-pointer space-y-1.5 ${
                    isSelected ? 'bg-amber-50/70 dark:bg-amber-950/40' : 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className={`text-xs font-bold leading-snug ${isSelected ? 'text-amber-950 dark:text-amber-200' : 'text-slate-900 dark:text-slate-100'}`}>
                      {tpl.title}
                    </span>
                    <span
                      className={`text-[11px] font-semibold shrink-0 ${
                        tpl.enabled ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-400'
                      }`}
                    >
                      {tpl.enabled ? 'เปิดใช้' : 'ปิดอยู่'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">{tpl.description}</p>
                  <div className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 pt-0.5 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3 text-slate-400" />
                      {tpl.triggerTimingLabel}
                    </span>
                    <span>·</span>
                    <span>
                      {tpl.channels.length > 0
                        ? tpl.channels
                            .map(c => (c === 'line' ? 'LINE' : c === 'web_push' ? 'OPAC Bell' : 'อีเมล'))
                            .join(' + ')
                        : 'ยังไม่เลือกช่องทาง'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Active Template Editor + Live Preview */}
        {selectedTemplate && (
          <div className="xl:col-span-8 space-y-5">
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 overflow-hidden shadow-xs">
              <div className="p-4 sm:p-5 bg-slate-50/70 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <Sliders className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <input
                      type="text"
                      value={selectedTemplate.title}
                      onChange={e => updateSelectedTemplate({ title: e.target.value })}
                      className="text-sm font-bold text-slate-900 dark:text-slate-100 bg-transparent border-b border-dashed border-slate-300 dark:border-slate-600 focus:border-amber-500 focus:outline-none w-full"
                    />
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{selectedTemplate.description}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-xs font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedTemplate.enabled}
                      onChange={e => updateSelectedTemplate({ enabled: e.target.checked })}
                      className="w-4 h-4 accent-emerald-600 cursor-pointer"
                    />
                    <span className={selectedTemplate.enabled ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-500 dark:text-slate-400'}>
                      {selectedTemplate.enabled ? 'เปิดใช้งานต้นแบบนี้' : 'ปิดใช้งาน'}
                    </span>
                  </label>
                  {selectedTemplate.eventKey !== 'custom' && (
                    <button
                      type="button"
                      onClick={handleResetTemplateToDefault}
                      title="คืนค่าข้อความต้นแบบนี้เป็นค่ามาตรฐาน"
                      className="p-2 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDeleteTemplate(selectedTemplate.id)}
                    title="ลบต้นแบบข้อความนี้"
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-500 dark:text-slate-400 hover:text-rose-700 dark:hover:text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="p-5 space-y-5 text-xs">
                {/* Channel & Timing Settings */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80">
                  <div className="space-y-1.5">
                    <span className="font-bold text-slate-700 dark:text-slate-200 block">ช่องทางที่ใช้ส่งสำหรับเหตุการณ์นี้</span>
                    <div className="flex flex-wrap items-center gap-3.5 pt-1">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-800 dark:text-slate-100">
                        <input
                          type="checkbox"
                          checked={selectedTemplate.channels.includes('line')}
                          onChange={() => toggleTemplateChannel(selectedTemplate, 'line')}
                          className="w-4 h-4 accent-emerald-600 cursor-pointer"
                        />
                        <span>LINE</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-800 dark:text-slate-100">
                        <input
                          type="checkbox"
                          checked={selectedTemplate.channels.includes('email')}
                          onChange={() => toggleTemplateChannel(selectedTemplate, 'email')}
                          className="w-4 h-4 accent-indigo-600 cursor-pointer"
                        />
                        <span>อีเมล</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-800 dark:text-slate-100">
                        <input
                          type="checkbox"
                          checked={selectedTemplate.channels.includes('web_push')}
                          onChange={() => toggleTemplateChannel(selectedTemplate, 'web_push')}
                          className="w-4 h-4 accent-amber-600 cursor-pointer"
                        />
                        <span>กระดิ่ง OPAC / Web Push</span>
                      </label>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 dark:text-slate-200 block">เงื่อนไข / รอบวันแจ้งเตือน</label>
                    <input
                      type="text"
                      value={selectedTemplate.triggerTimingLabel}
                      onChange={e => updateSelectedTemplate({ triggerTimingLabel: e.target.value })}
                      className="w-full px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200 block">จำนวนวัน (+/-)</label>
                      <input
                        type="number"
                        value={selectedTemplate.daysOffset}
                        onChange={e => updateSelectedTemplate({ daysOffset: Number(e.target.value) || 0 })}
                        className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-mono tabular-nums text-slate-800 dark:text-slate-100"
                        title="ค่าติดลบ = ล่วงหน้าก่อนกำหนดคืน, 0 = ทันที, ค่าบวก = หลังเกินกำหนด"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-200 block">เวลาที่ส่ง</label>
                      <input
                        type="time"
                        value={selectedTemplate.sendTime}
                        onChange={e => updateSelectedTemplate({ sendTime: e.target.value })}
                        className="w-full px-2.5 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-mono tabular-nums text-slate-800 dark:text-slate-100"
                      />
                    </div>
                  </div>
                </div>

                {/* Click-to-Insert Dynamic Variable Buttons */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-700 dark:text-slate-200">
                      ตัวแปรข้อมูลอัตโนมัติ (คลิกเพื่อแทรกลงในช่องที่กำลังพิมพ์):
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      ช่องที่เลือก:{' '}
                      <strong className="text-amber-700 dark:text-amber-300">
                        {activeFieldTarget === 'line'
                          ? 'ข้อความ LINE'
                          : activeFieldTarget === 'emailSubject'
                            ? 'หัวข้ออีเมล'
                            : 'เนื้อหาอีเมล'}
                      </strong>
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {NOTIFICATION_VARIABLES.map(v => (
                      <button
                        key={v.token}
                        type="button"
                        onClick={() => handleInsertVariable(v.token)}
                        title={`แทรก ${v.token} (ตัวอย่าง: ${v.sample})`}
                        className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 hover:bg-amber-50 dark:hover:bg-amber-950/40 hover:border-amber-300 dark:hover:border-amber-700/80 text-slate-700 dark:text-slate-200 hover:text-amber-900 dark:hover:text-amber-200 font-mono text-[11px] transition cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {v.token} <span className="font-sans text-slate-400">({v.label})</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* LINE Message Template Input */}
                <div className="space-y-1.5">
                  <label className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <MessageSquare className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>ต้นแบบข้อความแจ้งเตือนผ่าน LINE</span>
                  </label>
                  <textarea
                    ref={lineTextareaRef}
                    rows={5}
                    onFocus={() => setActiveFieldTarget('line')}
                    value={selectedTemplate.lineMessage}
                    onChange={e => updateSelectedTemplate({ lineMessage: e.target.value })}
                    className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-600 rounded-xl text-slate-800 dark:text-slate-100 leading-relaxed focus:outline-none focus:border-emerald-600"
                  />
                </div>

                {/* Email Subject & Body Inputs */}
                <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-700/80">
                  <div className="space-y-1.5">
                    <label className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>หัวข้ออีเมล (Email Subject)</span>
                    </label>
                    <input
                      ref={emailSubjectRef}
                      type="text"
                      onFocus={() => setActiveFieldTarget('emailSubject')}
                      value={selectedTemplate.emailSubject}
                      onChange={e => updateSelectedTemplate({ emailSubject: e.target.value })}
                      className="w-full px-3.5 py-2 border border-slate-300 dark:border-slate-600 rounded-xl text-slate-900 dark:text-slate-100 font-semibold focus:outline-none focus:border-indigo-600"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="font-bold text-slate-800 dark:text-slate-100 block">เนื้อหาอีเมล (Email Body)</label>
                    <textarea
                      ref={emailBodyRef}
                      rows={6}
                      onFocus={() => setActiveFieldTarget('emailBody')}
                      value={selectedTemplate.emailBody}
                      onChange={e => updateSelectedTemplate({ emailBody: e.target.value })}
                      className="w-full px-3.5 py-2.5 border border-slate-300 dark:border-slate-600 rounded-xl text-slate-800 dark:text-slate-100 leading-relaxed focus:outline-none focus:border-indigo-600"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      )}

      {/* Section 3: Live Preview & Test Dispatch Panel */}
      {effectiveSection === 'notif_preview_test' && selectedTemplate && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-slate-700 dark:text-slate-200">เลือกต้นแบบที่จะแสดงตัวอย่าง / ทดสอบส่ง:</span>
              <select
                value={selectedTemplate.id}
                onChange={e => setSelectedTemplateId(e.target.value)}
                className="px-3 py-2 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-bold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900 focus:outline-none focus:border-amber-500"
              >
                {config.templates.map(t => (
                  <option key={t.id} value={t.id}>
                    {t.title} ({t.triggerTimingLabel})
                  </option>
                ))}
              </select>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              เวลาส่งอัตโนมัติ: {selectedTemplate.sendTime || '08:30'}
            </span>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-5 space-y-4 shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <Eye className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">ตัวอย่างข้อความที่จะส่งจริง (Live Preview)</h4>
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setPreviewChannel('line')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      previewChannel === 'line'
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>ตัวอย่าง LINE</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewChannel('email')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                      previewChannel === 'email'
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100'
                    }`}
                  >
                    <Mail className="w-3.5 h-3.5" />
                    <span>ตัวอย่างอีเมล</span>
                  </button>
                </div>
              </div>

              {previewChannel === 'line' ? (
                <div className="rounded-xl bg-[#8cabd9]/25 border border-slate-200 dark:border-slate-700/80 p-4 space-y-3">
                  <div className="flex items-start gap-2.5 max-w-md">
                    <div className="w-8 h-8 rounded-full bg-emerald-600 text-white font-bold text-[10px] flex items-center justify-center shrink-0">
                      LIB
                    </div>
                    <div className="space-y-1">
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 block">
                        {config.lineSenderName || 'IAB Library Bot'}
                      </span>
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 rounded-2xl rounded-tl-xs p-3.5 text-xs text-slate-800 dark:text-slate-100 whitespace-pre-line leading-relaxed shadow-2xs">
                        {previewLineText}
                      </div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block font-mono tabular-nums">
                        {selectedTemplate.sendTime || '08:30'}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-800/60 overflow-hidden text-xs">
                  <div className="px-4 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700/80 space-y-1">
                    <div className="text-slate-500 dark:text-slate-400">
                      จาก: <strong className="text-slate-800 dark:text-slate-100">{config.emailSenderName}</strong>{' '}
                      <span className="font-mono text-slate-500 dark:text-slate-400">&lt;{config.emailSenderAddress}&gt;</span>
                    </div>
                    <div className="text-slate-500 dark:text-slate-400">
                      ถึง: <span className="text-slate-800 dark:text-slate-100 font-medium">เด็กหญิง ซุลฮา ยูโซะ &lt;sulha@example.com&gt;</span>
                    </div>
                    <div className="text-slate-900 dark:text-slate-100 font-bold text-sm pt-1">หัวข้อ: {previewEmailSubject}</div>
                  </div>
                  <div className="p-4 whitespace-pre-line text-slate-700 dark:text-slate-200 leading-relaxed bg-white dark:bg-slate-900">
                    {previewEmailBody}
                  </div>
                </div>
              )}

              {/* Direct Send to OPAC Notification Bell & Web Push */}
              <div className="p-4 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/70 space-y-3">
                <div className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <h5 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    ส่งแจ้งเตือนเข้ากระดิ่งแจ้งเตือนหน้า OPAC & Web Push (ส่งถึงสมาชิกทันที)
                  </h5>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <select
                      value={opacTargetMode}
                      onChange={e => setOpacTargetMode(e.target.value === 'member' ? 'member' : 'all')}
                      className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-100"
                    >
                      <option value="all">สมาชิก OPAC ทุกคน (ประกาศทั้งหมด)</option>
                      <option value="member">ส่งเฉพาะรหัสสมาชิก</option>
                    </select>
                    {opacTargetMode === 'member' && (
                      <input
                        type="text"
                        value={opacMemberTarget}
                        onChange={e => setOpacMemberTarget(e.target.value)}
                        placeholder="รหัสสมาชิก / บาร์โค้ด เช่น 691377"
                        className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-900 font-mono text-xs text-slate-800 dark:text-slate-100 w-56"
                      />
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={isSendingOpac}
                    onClick={handleSendToOpacBell}
                    className="px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    <span>{isSendingOpac ? 'กำลังส่งแจ้งเตือน...' : 'ส่งเข้ากระดิ่ง OPAC / Web Push'}</span>
                  </button>
                </div>
              </div>

              {/* Test Send Bar */}
              <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-700 dark:text-slate-200">อีเมลทดสอบ:</span>
                  <input
                    type="email"
                    value={testEmailTarget}
                    onChange={e => setTestEmailTarget(e.target.value)}
                    className="px-3 py-1.5 border border-slate-300 dark:border-slate-600 rounded-lg font-mono text-xs text-slate-800 dark:text-slate-100 w-56"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isTestingSend}
                    onClick={() => handleTestSend(previewChannel)}
                    className="px-4 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 disabled:opacity-50 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Send className="w-3.5 h-3.5 text-amber-400" />
                    <span>
                      {isTestingSend
                        ? 'กำลังทดสอบส่ง...'
                        : previewChannel === 'line'
                          ? 'ทดสอบส่งข้อความ LINE'
                          : 'ทดสอบส่งอีเมลแจ้งเตือน'}
                    </span>
                  </button>
                </div>
              </div>

              {testResultLog && (
                <div
                  className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                    testResultLog.ok
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                      : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/70 text-rose-900 dark:text-rose-200'
                  }`}
                >
                  <div className="font-bold flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5">
                      <CheckCircle className="w-4 h-4 shrink-0" />
                      [{testResultLog.channel}] {testResultLog.message}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums">{testResultLog.timestamp}</span>
                  </div>
                </div>
              )}
            </div>
        </div>
      )}

      {/* =====================================================================
          SECTION 5: กำหนดระยะเวลาแสดงการแจ้งเตือน (notif_duration)
         ===================================================================== */}
      {effectiveSection === 'notif_duration' && (
        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    ระยะเวลาแสดงข้อความแจ้งเตือนแต่ละประเภท
                  </h4>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  ข้อความแจ้งเตือนแต่ละรายการจะแสดงไม่เกินจำนวนวันที่กำหนด (ค่าเริ่มต้น 14 วัน หรือ 2 สัปดาห์) เมื่อเกินกำหนดข้อความจะหายไปจากกระดิ่งแจ้งเตือนโดยอัตโนมัติ
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => applyPresetDurationToAll(7)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  ตั้งทั้งหมด 7 วัน (1 สัปดาห์)
                </button>
                <button
                  type="button"
                  onClick={() => applyPresetDurationToAll(14)}
                  className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-xs font-bold text-amber-800 dark:text-amber-200 cursor-pointer"
                >
                  ตั้งทั้งหมด 14 วัน (2 สัปดาห์)
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 text-xs">
              <div>
                <div className="font-bold text-slate-800 dark:text-slate-100">
                  ค่าเริ่มต้นทั่วไป (Default Display Duration)
                </div>
                <div className="text-slate-500 dark:text-slate-400">
                  ใช้สำหรับประเภทแจ้งเตือนที่ไม่ได้ระบุจำนวนวันแยกไว้ (แนะนำไม่เกิน 14 วัน)
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={config.defaultDisplayDurationDays ?? 14}
                  onChange={e => {
                    const parsed = parseInt(e.target.value, 10);
                    setConfig(prev => ({
                      ...prev,
                      defaultDisplayDurationDays: Number.isFinite(parsed)
                        ? Math.max(1, Math.min(365, parsed))
                        : 14
                    }));
                  }}
                  className="w-20 px-2.5 py-1.5 text-center font-mono font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-lg text-slate-900 dark:text-slate-100 tabular-nums"
                />
                <span className="font-semibold text-slate-600 dark:text-slate-300">วัน</span>
              </div>
            </div>

            {/* Member OPAC Notification Types */}
            <div className="space-y-2.5">
              <h5 className="text-xs font-bold text-indigo-700 dark:text-indigo-300 uppercase tracking-wide flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5" />
                <span>การแจ้งเตือนฝั่งสมาชิก (หน้าบ้าน OPAC)</span>
              </h5>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
                {NOTIFICATION_DISPLAY_DURATION_ITEMS.filter(item => item.group === 'member').map(item => {
                  const days = getDurationForType(item.typeKey);
                  return (
                    <div
                      key={item.typeKey}
                      className="px-4 py-3 bg-white dark:bg-slate-900 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100">{item.label}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{item.description}</div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums hidden md:inline">
                          ({formatDurationHint(days)})
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={365}
                          value={days}
                          onChange={e => setDurationForType(item.typeKey, e.target.value)}
                          aria-label={item.label}
                          className="w-20 px-2.5 py-1.5 text-center font-mono font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-600 rounded-lg text-xs text-slate-900 dark:text-slate-100 tabular-nums"
                        />
                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 w-6">วัน</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Staff Back-Office Notification Types */}
            <div className="space-y-2.5 pt-2">
              <h5 className="text-xs font-bold text-amber-700 dark:text-amber-300 uppercase tracking-wide flex items-center gap-1.5">
                <Sliders className="w-3.5 h-3.5" />
                <span>การแจ้งเตือนฝั่งเจ้าหน้าที่ / หลังบ้าน (Admin Bell)</span>
              </h5>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-700/80 overflow-hidden">
                {NOTIFICATION_DISPLAY_DURATION_ITEMS.filter(item => item.group === 'admin').map(item => {
                  const days = getDurationForType(item.typeKey);
                  return (
                    <div
                      key={item.typeKey}
                      className="px-4 py-3 bg-white dark:bg-slate-900 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-slate-100">{item.label}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{item.description}</div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums hidden md:inline">
                          ({formatDurationHint(days)})
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={365}
                          value={days}
                          onChange={e => setDurationForType(item.typeKey, e.target.value)}
                          aria-label={item.label}
                          className="w-20 px-2.5 py-1.5 text-center font-mono font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-600 rounded-lg text-xs text-slate-900 dark:text-slate-100 tabular-nums"
                        />
                        <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 w-6">วัน</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Automatic Database Purge (90-day Retention) */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700/80 p-5 shadow-xs space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Trash2 className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    ลบข้อมูลแจ้งเตือนย้อนหลังออกจากฐานข้อมูลอัตโนมัติ (Database Auto-Purge)
                  </h4>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  ป้องกันการสะสมข้อมูลจำนวนมากเกินไปในฐานข้อมูล Supabase ระบบจะลบประวัติข้อความแจ้งเตือนที่เก็บไว้นานเกินจำนวนวันที่กำหนด (ค่าเริ่มต้น 90 วัน) ออกจากฐานข้อมูลโดยอัตโนมัติ
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {[30, 60, 90, 180].map(preset => {
                  const active = (config.databaseRetentionDays ?? 90) === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        setConfig(prev => ({
                          ...prev,
                          databaseRetentionDays: preset
                        }))
                      }
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition ${
                        active
                          ? 'border-rose-400 dark:border-rose-600 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-200 font-bold'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {preset} วัน
                    </button>
                  );
                })}
                <div className="flex items-center gap-1.5 ml-1">
                  <input
                    type="number"
                    min={14}
                    max={365}
                    value={config.databaseRetentionDays ?? 90}
                    onChange={e => {
                      const parsed = parseInt(e.target.value, 10);
                      setConfig(prev => ({
                        ...prev,
                        databaseRetentionDays: Number.isFinite(parsed)
                          ? Math.max(14, Math.min(365, parsed))
                          : 90
                      }));
                    }}
                    aria-label="จำนวนวันเก็บข้อมูลแจ้งเตือนย้อนหลังในฐานข้อมูล"
                    className="w-20 px-2.5 py-1.5 text-center font-mono font-bold bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-600 rounded-lg text-xs text-slate-900 dark:text-slate-100 tabular-nums"
                  />
                  <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">วัน</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
