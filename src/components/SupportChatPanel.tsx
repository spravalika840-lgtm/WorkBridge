import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  FileText,
  Lock,
  MessageSquarePlus,
  Paperclip,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  ComplaintCategory,
  ComplaintItem,
  JobPosting,
  SupportAttachment,
} from '../../shared/types.ts';
import { apiFetch, formatDateTime } from '../lib/api.ts';
import { EmptyState, FeedbackBanner, LoadingRows, StatusLabel } from './ui/Primitives.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import { DynText } from '../lib/dynamicTranslator.tsx';

export const SUPPORT_CATEGORIES: Array<{ value: ComplaintCategory; key: string }> = [
  { value: 'Job Issue', key: 'sup.catJob' },
  { value: 'Wage / Payment', key: 'sup.catWage' },
  { value: 'Attendance', key: 'sup.catAttendance' },
  { value: 'Verification', key: 'sup.catVerification' },
  { value: 'Account Access', key: 'sup.catAccount' },
  { value: 'Safety / Conduct', key: 'sup.catSafety' },
  { value: 'Technical', key: 'sup.catTechnical' },
  { value: 'General', key: 'sup.catGeneral' },
];

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'application/pdf',
  'text/plain',
]);

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_FILES = 3;

export function readFileAsAttachment(file: File): Promise<SupportAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve({
        id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        dataUrl: typeof reader.result === 'string' ? reader.result : undefined,
        uploadedAt: new Date().toISOString(),
      });
    };
    reader.onerror = () => reject(new Error('Could not read selected file.'));
    reader.readAsDataURL(file);
  });
}

export function AttachmentList({
  attachments,
  t,
}: {
  attachments?: SupportAttachment[];
  t: (key: string) => string;
}) {
  if (!attachments || attachments.length === 0) return null;
  return (
    <div className="mt-2.5 flex flex-wrap gap-2">
      {attachments.map((att) => {
        const isImage = att.mimeType.startsWith('image/') && Boolean(att.dataUrl);
        return (
          <div
            key={att.id}
            className="rounded-lg border border-black/10 bg-white/90 text-[#0F172A] px-2.5 py-1.5 text-xs flex items-center gap-2 max-w-[240px]"
          >
            {isImage ? (
              <img
                src={att.dataUrl}
                alt={att.fileName}
                className="h-8 w-8 rounded object-cover shrink-0 border border-[#E5E7EB]"
              />
            ) : (
              <FileText className="w-4 h-4 text-[#080B55] shrink-0" />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{att.fileName}</p>
              <p className="text-[10px] text-[#6B7280] tabular-nums">
                {Math.max(1, Math.round(att.sizeBytes / 1024))} KB
              </p>
            </div>
            {att.dataUrl && (
              <a
                href={att.dataUrl}
                download={att.fileName}
                title={t('sup.viewAttachment')}
                aria-label={t('sup.viewAttachment')}
                className="rounded p-1 text-[#080B55] hover:bg-[#F5F6FA] shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function SupportChatPanel({
  role,
  jobs = [],
  onUpdated,
}: {
  role: 'worker' | 'employer';
  jobs?: JobPosting[];
  onUpdated?: () => void;
}) {
  const { t } = useLanguage();
  const basePath = role === 'worker' ? '/api/worker/complaints' : '/api/employer/complaints';

  const [tickets, setTickets] = useState<ComplaintItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Create form state
  const [category, setCategory] = useState<ComplaintCategory>('General');
  const [priority, setPriority] = useState<'Low' | 'Medium' | 'High'>('Medium');
  const [relatedJobId, setRelatedJobId] = useState('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [createAttachments, setCreateAttachments] = useState<SupportAttachment[]>([]);

  // Reply state
  const [replyText, setReplyText] = useState('');
  const [replyAttachments, setReplyAttachments] = useState<SupportAttachment[]>([]);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const createFileRef = useRef<HTMLInputElement | null>(null);
  const replyFileRef = useRef<HTMLInputElement | null>(null);

  const loadTickets = async (keepSelection = true) => {
    try {
      const res = await apiFetch<{ complaints: ComplaintItem[] }>(basePath);
      const list = res.complaints || [];
      setTickets(list);
      if (list.length === 0) {
        setSelectedId('');
      } else if (!keepSelection || !list.some((c) => c.id === selectedId)) {
        setSelectedId(list[0].id);
      }
    } catch (err) {
      setFeedback({
        msg: err instanceof Error ? err.message : 'Could not load support conversations.',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTickets(false);
  }, [basePath]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [selectedId, tickets]);

  const selectedTicket = tickets.find((c) => c.id === selectedId) || null;

  const handlePickFiles = async (
    files: FileList | null,
    existing: SupportAttachment[],
    setter: (next: SupportAttachment[]) => void,
  ) => {
    if (!files || files.length === 0) return;
    if (existing.length + files.length > MAX_FILES) {
      setFeedback({ msg: t('sup.maxFiles'), type: 'error' });
      return;
    }
    const next = [...existing];
    for (const file of Array.from(files)) {
      if (!ALLOWED_MIME_TYPES.has(file.type)) {
        setFeedback({ msg: t('sup.fileTypeBlocked'), type: 'error' });
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        setFeedback({ msg: t('sup.fileTooLarge'), type: 'error' });
        continue;
      }
      try {
        const att = await readFileAsAttachment(file);
        next.push(att);
      } catch (err) {
        setFeedback({ msg: err instanceof Error ? err.message : 'File read error.', type: 'error' });
      }
    }
    setter(next);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !description.trim()) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ complaint: ComplaintItem }>(basePath, {
        method: 'POST',
        body: JSON.stringify({
          category,
          priority,
          relatedJobId: relatedJobId || undefined,
          subject: subject.trim(),
          description: description.trim(),
          attachments: createAttachments.map((a) => ({
            fileName: a.fileName,
            mimeType: a.mimeType,
            sizeBytes: a.sizeBytes,
            dataUrl: a.dataUrl,
          })),
        }),
      });
      setSubject('');
      setDescription('');
      setRelatedJobId('');
      setCreateAttachments([]);
      setShowCreate(false);
      await loadTickets(false);
      if (res.complaint?.id) setSelectedId(res.complaint.id);
      setFeedback({ msg: `${res.complaint.ticketNo} submitted.`, type: 'success' });
      onUpdated?.();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Could not submit query.', type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyText.trim() || selectedTicket.status === 'Closed') return;
    setSending(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ complaint: ComplaintItem }>(`${basePath}/${selectedTicket.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          body: replyText.trim(),
          attachments: replyAttachments.map((a) => ({
            fileName: a.fileName,
            mimeType: a.mimeType,
            sizeBytes: a.sizeBytes,
            dataUrl: a.dataUrl,
          })),
        }),
      });
      setTickets((prev) => prev.map((c) => (c.id === res.complaint.id ? res.complaint : c)));
      setReplyText('');
      setReplyAttachments([]);
      onUpdated?.();
    } catch (err) {
      setFeedback({ msg: err instanceof Error ? err.message : 'Could not send message.', type: 'error' });
    } finally {
      setSending(false);
    }
  };

  if (loading) return <LoadingRows count={4} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#080B55]">{t('sup.yourTickets')}</h2>
          <p className="text-xs text-[#6B7280] flex items-center gap-1.5 mt-0.5">
            <Lock className="w-3.5 h-3.5 text-[#080B55]" />
            {t('sup.privacyHint')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate((v) => !v)}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#FFC928] px-4 py-2.5 text-sm font-bold text-[#080B55] hover:bg-[#F0B810] whitespace-nowrap"
        >
          <MessageSquarePlus className="w-4 h-4" />
          {t('sup.newTicketTitle')}
        </button>
      </div>

      {feedback && (
        <FeedbackBanner message={feedback.msg} type={feedback.type} onClose={() => setFeedback(null)} />
      )}

      {/* New Conversation Composer */}
      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold text-[#080B55]">{t('sup.newTicketTitle')}</h3>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-lg p-1 text-[#6B7280] hover:bg-[#F5F6FA]"
              aria-label={t('close')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">{t('sup.category')}</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ComplaintCategory)}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
              >
                {SUPPORT_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {t(c.key)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#374151] mb-1">{t('sup.priority')}</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as 'Low' | 'Medium' | 'High')}
                className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
              >
                <option value="Low">Low</option>
                <option value="Medium">Medium</option>
                <option value="High">High</option>
              </select>
            </div>
            {jobs.length > 0 && (
              <div>
                <label className="block text-xs font-medium text-[#374151] mb-1">{t('common.job')}</label>
                <select
                  value={relatedJobId}
                  onChange={(e) => setRelatedJobId(e.target.value)}
                  className="w-full rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-sm"
                >
                  <option value="">—</option>
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.title}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('sup.subject')}</label>
            <input
              type="text"
              required
              minLength={3}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#374151] mb-1">{t('sup.description')}</label>
            <textarea
              required
              minLength={5}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm"
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-2">
              <input
                ref={createFileRef}
                type="file"
                multiple
                accept=".png,.jpg,.jpeg,.webp,.pdf,.txt"
                onChange={(e) => {
                  handlePickFiles(e.target.files, createAttachments, setCreateAttachments);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => createFileRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] px-3 py-1.5 text-xs font-medium text-[#080B55] hover:bg-[#F5F6FA]"
              >
                <Paperclip className="w-3.5 h-3.5" /> {t('sup.attachFile')}
              </button>
              {createAttachments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {createAttachments.map((a) => (
                    <span
                      key={a.id}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#F5F6FA] border border-[#E5E7EB] px-2 py-1 text-xs text-[#0F172A]"
                    >
                      <span className="max-w-[140px] truncate">{a.fileName}</span>
                      <button
                        type="button"
                        onClick={() => setCreateAttachments((p) => p.filter((x) => x.id !== a.id))}
                        className="text-[#6B7280] hover:text-red-600"
                        aria-label={t('close')}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-[#080B55] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#17165F] disabled:opacity-60"
            >
              {submitting ? t('loading') : t('sup.createBtn')}
            </button>
          </div>
        </form>
      )}

      {/* Split Conversation Workspace */}
      {tickets.length === 0 ? (
        <EmptyState
          title={t('sup.noTickets')}
          description={t('sup.privacyHint')}
          actionLabel={t('sup.newTicketTitle')}
          onAction={() => setShowCreate(true)}
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left Ticket List */}
          <div className="lg:col-span-4 rounded-xl bg-white border border-[#E5E7EB] overflow-hidden flex flex-col max-h-[640px]">
            <div className="px-4 py-3 border-b border-[#E5E7EB] bg-[#F5F6FA] flex items-center justify-between">
              <span className="text-xs font-semibold text-[#080B55] uppercase tracking-wider">
                {t('sup.yourTickets')}
              </span>
              <span className="font-mono text-xs text-[#6B7280] tabular-nums">{tickets.length}</span>
            </div>
            <div className="divide-y divide-[#E5E7EB] overflow-y-auto">
              {tickets.map((cmp) => {
                const active = cmp.id === selectedId;
                return (
                  <button
                    key={cmp.id}
                    type="button"
                    onClick={() => setSelectedId(cmp.id)}
                    className={`w-full text-left p-4 transition-colors ${
                      active ? 'bg-[#EEF2FF] border-l-4 border-[#080B55]' : 'hover:bg-[#F5F6FA]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-[#080B55]">
                        {cmp.ticketNo}
                      </span>
                      <StatusLabel status={cmp.status} />
                    </div>
                    <p className="mt-1 text-sm font-semibold text-[#0F172A] truncate">
                      <DynText text={cmp.subject} mode="mixed" />
                    </p>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-[#6B7280]">
                      <span className="truncate">
                        <DynText text={cmp.category || 'General'} mode="text" />
                      </span>
                      <span className="shrink-0 tabular-nums">{formatDateTime(cmp.updatedAt)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Conversation Thread */}
          <div className="lg:col-span-8 rounded-xl bg-white border border-[#E5E7EB] flex flex-col min-h-[480px] max-h-[640px] overflow-hidden">
            {!selectedTicket ? (
              <div className="flex-1 flex items-center justify-center p-8 text-sm text-[#6B7280]">
                {t('sup.selectTicket')}
              </div>
            ) : (
              <>
                <div className="px-5 py-4 border-b border-[#E5E7EB] bg-[#F5F6FA] flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#080B55]">
                        {selectedTicket.ticketNo}
                      </span>
                      <span className="text-xs text-[#6B7280]">· {selectedTicket.category || 'General'}</span>
                      <span className="text-xs font-medium text-[#B45309]">· {selectedTicket.priority}</span>
                    </div>
                    <h3 className="font-display text-base font-bold text-[#0F172A] mt-0.5">
                      <DynText text={selectedTicket.subject} mode="mixed" />
                    </h3>
                    {selectedTicket.relatedJobTitle && (
                      <p className="text-xs text-[#6B7280] mt-0.5">
                        {t('common.job')}: <DynText text={selectedTicket.relatedJobTitle} mode="mixed" />
                      </p>
                    )}
                  </div>
                  <StatusLabel status={selectedTicket.status} />
                </div>

                {/* Thread Messages */}
                <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-[#FAFBFE]">
                  {(selectedTicket.messages || []).length === 0 ? (
                    <div className="rounded-xl bg-[#080B55] text-white p-4 max-w-[85%] ml-auto">
                      <p className="text-sm whitespace-pre-wrap">
                        <DynText text={selectedTicket.description} mode="mixed" />
                      </p>
                      <AttachmentList attachments={selectedTicket.attachments} t={t} />
                      <p className="mt-1.5 text-[10px] text-white/70">{formatDateTime(selectedTicket.createdAt)}</p>
                    </div>
                  ) : (
                    (selectedTicket.messages || []).map((msg) => {
                      const isMine = msg.senderRole === role;
                      const isStaff =
                        msg.senderRole === 'support_manager' ||
                        msg.senderRole === 'super_admin' ||
                        msg.senderRole === 'admin';
                      return (
                        <div
                          key={msg.id}
                          className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[85%] rounded-2xl px-4 py-3 shadow-xs border ${
                              isMine
                                ? 'bg-[#080B55] text-white border-[#080B55]'
                                : msg.isInfoRequest
                                  ? 'bg-[#FFFBEB] text-[#0F172A] border-[#FFC928]'
                                  : 'bg-white text-[#0F172A] border-[#E5E7EB]'
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-2 mb-1">
                              <span
                                className={`text-[11px] font-semibold ${
                                  isMine ? 'text-[#FFC928]' : 'text-[#080B55]'
                                }`}
                              >
                                <DynText text={msg.senderName} mode="name" />
                              </span>
                              {isStaff && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#16A34A]">
                                  <ShieldCheck className="w-3 h-3" /> {t('sup.supportBadge')}
                                </span>
                              )}
                              {msg.isInfoRequest && (
                                <span className="text-[10px] font-bold text-[#B45309]">
                                  {t('sup.infoRequestBadge')}
                                </span>
                              )}
                            </div>
                            <p className="text-sm whitespace-pre-wrap leading-relaxed">
                              <DynText text={msg.body} mode="mixed" />
                            </p>
                            <AttachmentList attachments={msg.attachments} t={t} />
                            <p
                              className={`mt-1.5 text-[10px] tabular-nums ${
                                isMine ? 'text-white/65' : 'text-[#6B7280]'
                              }`}
                            >
                              {formatDateTime(msg.createdAt)}
                            </p>
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={threadEndRef} />
                </div>

                {/* Reply Composer */}
                {selectedTicket.status === 'Closed' ? (
                  <div className="px-5 py-3.5 border-t border-[#E5E7EB] bg-[#F5F6FA] text-center text-xs font-medium text-[#6B7280]">
                    {t('sup.ticketClosed')}
                  </div>
                ) : (
                  <form onSubmit={handleReply} className="p-4 border-t border-[#E5E7EB] bg-white space-y-2.5">
                    {replyAttachments.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {replyAttachments.map((a) => (
                          <span
                            key={a.id}
                            className="inline-flex items-center gap-1.5 rounded-md bg-[#F5F6FA] border border-[#E5E7EB] px-2 py-1 text-xs"
                          >
                            <span className="max-w-[140px] truncate">{a.fileName}</span>
                            <button
                              type="button"
                              onClick={() => setReplyAttachments((p) => p.filter((x) => x.id !== a.id))}
                              className="text-[#6B7280] hover:text-red-600"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="flex items-end gap-2">
                      <input
                        ref={replyFileRef}
                        type="file"
                        multiple
                        accept=".png,.jpg,.jpeg,.webp,.pdf,.txt"
                        onChange={(e) => {
                          handlePickFiles(e.target.files, replyAttachments, setReplyAttachments);
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => replyFileRef.current?.click()}
                        title={t('sup.attachFile')}
                        aria-label={t('sup.attachFile')}
                        className="rounded-lg border border-[#E5E7EB] p-2.5 text-[#080B55] hover:bg-[#F5F6FA] shrink-0"
                      >
                        <Paperclip className="w-4 h-4" />
                      </button>
                      <textarea
                        rows={2}
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder={t('sup.replyPlaceholder')}
                        className="flex-1 rounded-lg border border-[#E5E7EB] px-3 py-2 text-sm resize-none focus:border-[#080B55] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={sending || !replyText.trim()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#FFC928] px-4 py-2.5 text-sm font-bold text-[#080B55] hover:bg-[#F0B810] disabled:opacity-50 shrink-0"
                      >
                        <Send className="w-4 h-4" />
                        <span className="hidden sm:inline">{t('sup.sendReply')}</span>
                      </button>
                    </div>
                  </form>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
