import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle, AlertTriangle, CheckCircle, ChevronLeft, ChevronRight, Eye, Loader2, MessageSquareWarning, Plus, Send, X,
} from 'lucide-react';

const API_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '');
const CATEGORIES = ['Academic', 'Technical', 'Fees', 'Transport', 'Wellbeing', 'General'];
const PRIORITIES = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'critical', label: 'Critical' },
];
const EMPTY_FORM = { title: '', description: '', category: 'Academic', priority: 'medium' };
const PAGE_SIZE = 8;

// Status → tag colour (same tag style as Excuse Letters)
const STATUS_TONE = {
  open: 'border-amber-200 bg-amber-50 text-amber-700',
  pending: 'border-amber-200 bg-amber-50 text-amber-700',
  in_progress: 'border-blue-200 bg-blue-50 text-blue-700',
  resolved: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  closed: 'border-slate-200 bg-slate-50 text-slate-600',
  rejected: 'border-rose-200 bg-rose-50 text-rose-700',
};
const PRIORITY_TONE = {
  low: 'text-slate-500', medium: 'text-amber-600', high: 'text-orange-600', critical: 'text-rose-600',
};
const statusKey = (c) => String(c?.status || 'open').toLowerCase();
const statusLabel = (c) => statusKey(c).replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
const fmtDate = (v) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

const StudentComplaints = () => {
  const [complaints, setComplaints] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [page, setPage] = useState(1);

  const buildHeaders = () => ({
    'Content-Type': 'application/json',
    Authorization: `Bearer ${localStorage.getItem('token')}`,
  });

  const loadComplaints = useCallback(async () => {
    try {
      const response = await fetch(`${API_BASE}/api/student/auth/complaints`, { headers: buildHeaders() });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || 'Unable to load complaints');
      setComplaints(Array.isArray(payload?.complaints) ? payload.complaints : []);
    } catch (err) {
      setError(err.message || 'Unable to load complaints');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadComplaints(); }, [loadComplaints]);

  const openNew = () => { setForm(EMPTY_FORM); setFormError(''); setDrawerOpen(true); };
  const closeDrawer = () => { if (!submitting) { setDrawerOpen(false); setFormError(''); } };

  const submit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setFormError('');
    try {
      const response = await fetch(`${API_BASE}/api/student/auth/complaints`, {
        method: 'POST', headers: buildHeaders(), body: JSON.stringify(form),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || 'Unable to submit complaint');
      setComplaints((current) => [payload, ...current]);
      setForm(EMPTY_FORM);
      setDrawerOpen(false);
      setPage(1);
      setSuccess('Complaint submitted. You can follow its status here.');
      setTimeout(() => setSuccess(''), 4000);
    } catch (err) {
      setFormError(err.message || 'Unable to submit complaint');
    } finally {
      setSubmitting(false);
    }
  };

  const openCount = complaints.filter((c) => ['open', 'pending'].includes(statusKey(c))).length;
  const progressCount = complaints.filter((c) => statusKey(c) === 'in_progress').length;
  const resolvedCount = complaints.filter((c) => ['resolved', 'closed'].includes(statusKey(c))).length;
  const pageCount = Math.max(1, Math.ceil(complaints.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageRows = complaints.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const inputCls = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100';

  return (
    <div className="h-full p-3 sm:p-4">
      {/* ─── One card: header, stats and the complaint list ─── */}
      <div className="flex h-full min-h-0 flex-col rounded-2xl border border-slate-100 bg-white shadow-[0_2px_10px_rgba(15,23,42,0.05)]">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-100">
            <MessageSquareWarning className="h-5 w-5 text-indigo-600" />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-bold text-slate-900">Complaints</h1>
            <p className="text-xs text-slate-500">Raise an issue and follow its resolution.</p>
          </div>
          <button type="button" onClick={openNew}
            className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700">
            <Plus className="h-4 w-4" /> New Complaint
          </button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 gap-2 px-4 pt-3 sm:grid-cols-4 sm:px-5">
          {[
            { label: 'Total', value: complaints.length, tone: 'bg-indigo-50 text-indigo-700' },
            { label: 'Open', value: openCount, tone: 'bg-amber-50 text-amber-700' },
            { label: 'In Progress', value: progressCount, tone: 'bg-blue-50 text-blue-700' },
            { label: 'Resolved', value: resolvedCount, tone: 'bg-emerald-50 text-emerald-700' },
          ].map((item) => (
            <div key={item.label} className={`rounded-xl px-3 py-2 ${item.tone}`}>
              <p className="text-lg font-bold leading-tight">{item.value}</p>
              <p className="text-[11px] font-medium opacity-80">{item.label}</p>
            </div>
          ))}
        </div>

        {success && (
          <div className="mx-4 mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700 sm:mx-5">
            <CheckCircle className="h-4 w-4 shrink-0" /> {success}
          </div>
        )}
        {error && (
          <div className="mx-4 mt-3 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 sm:mx-5">
            <AlertCircle className="h-4 w-4 shrink-0" /> {error}
          </div>
        )}

        {/* Complaint table */}
        <div className="min-h-0 flex-1 overflow-auto px-4 py-3 sm:px-5">
          {loading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
              <span className="ml-2 text-sm text-slate-500">Loading complaints...</span>
            </div>
          ) : complaints.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 py-14 text-center">
              <MessageSquareWarning className="mx-auto mb-2 h-10 w-10 text-slate-300" />
              <p className="text-sm font-medium text-slate-600">No complaints yet</p>
              <p className="mt-0.5 text-xs text-slate-400">Tap “New Complaint” to raise an issue.</p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-100">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Sl No</th>
                    <th className="px-3 py-2.5">Ticket</th>
                    <th className="px-3 py-2.5">Title</th>
                    <th className="px-3 py-2.5">Category</th>
                    <th className="px-3 py-2.5">Priority</th>
                    <th className="px-3 py-2.5">Submitted</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageRows.map((item, i) => (
                    <tr key={item.id || item._id || item.ticketNumber} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2.5 text-xs font-semibold text-slate-500">{(currentPage - 1) * PAGE_SIZE + i + 1}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs text-slate-600">{item.ticketNumber || '—'}</td>
                      <td className="max-w-[16rem] truncate px-3 py-2.5 text-xs font-medium text-slate-800" title={item.title}>{item.title}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs text-slate-600">{item.category || 'General'}</td>
                      <td className={`whitespace-nowrap px-3 py-2.5 text-xs font-semibold capitalize ${PRIORITY_TONE[String(item.priority || 'medium').toLowerCase()] || 'text-slate-500'}`}>{item.priority || 'medium'}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-xs text-slate-600">{fmtDate(item.createdAt)}</td>
                      <td className="px-3 py-2.5">
                        <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${STATUS_TONE[statusKey(item)] || STATUS_TONE.open}`}>{statusLabel(item)}</span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center justify-end">
                          <button type="button" onClick={() => setViewing(item)} title="View complaint" aria-label="View complaint" className="flex h-8 w-8 items-center justify-center rounded-full text-indigo-600 transition hover:bg-indigo-50">
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Pagination */}
        {complaints.length > PAGE_SIZE && (
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500 sm:px-5">
            <span>Showing {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, complaints.length)} of {complaints.length}</span>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => setPage(currentPage - 1)} disabled={currentPage === 1} aria-label="Previous page" className="flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 transition disabled:opacity-40">
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              {Array.from({ length: pageCount }, (_, i) => i + 1).map((n) => (
                <button key={n} type="button" onClick={() => setPage(n)}
                  className={`h-7 min-w-7 rounded-full px-2 text-xs font-semibold ${n === currentPage ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
                  {n}
                </button>
              ))}
              <button type="button" onClick={() => setPage(currentPage + 1)} disabled={currentPage === pageCount} aria-label="Next page" className="flex h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 transition disabled:opacity-40">
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ═══════ NEW COMPLAINT DRAWER (right side) ═══════ */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[2px]" onClick={(e) => { if (e.target === e.currentTarget) closeDrawer(); }}>
          <form onSubmit={submit} className="excuse-drawer-in flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">New Complaint</h2>
                <p className="text-[11px] text-slate-500">Describe the issue and we&apos;ll route it to the right person.</p>
              </div>
              <button type="button" onClick={closeDrawer} aria-label="Close"
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {formError && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  <AlertTriangle className="h-4 w-4 shrink-0" /> {formError}
                </div>
              )}
              <div>
                <label htmlFor="complaint-title" className="mb-1.5 block text-xs font-semibold text-slate-600">Title</label>
                <input id="complaint-title" aria-label="Complaint title" required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Short summary of the issue" className={inputCls} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="complaint-category" className="mb-1.5 block text-xs font-semibold text-slate-600">Category</label>
                  <select id="complaint-category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={inputCls}>
                    {CATEGORIES.map((item) => <option key={item}>{item}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="complaint-priority" className="mb-1.5 block text-xs font-semibold text-slate-600">Priority</label>
                  <select id="complaint-priority" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className={inputCls}>
                    {PRIORITIES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="complaint-description" className="mb-1.5 block text-xs font-semibold text-slate-600">Description</label>
                <textarea id="complaint-description" aria-label="Complaint description" required rows={6} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="What happened? Add any details that help resolve it." className={`${inputCls} resize-none`} />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">
              <button type="button" onClick={closeDrawer} disabled={submitting} className="rounded-full border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Cancel</button>
              <button type="submit" disabled={submitting} className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60">
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Submit
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ═══════ VIEW COMPLAINT ═══════ */}
      {viewing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={(e) => { if (e.target === e.currentTarget) setViewing(null); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="complaint-view-title" className="w-full max-w-lg rounded-2xl bg-white shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div className="min-w-0">
                <h2 id="complaint-view-title" className="text-base font-bold text-slate-900">{viewing.title}</h2>
                <p className="mt-0.5 text-xs text-slate-500">{viewing.ticketNumber || 'Ticket'} · {fmtDate(viewing.createdAt)}{viewing.owner ? ` · Assigned to ${viewing.owner}` : ''}</p>
              </div>
              <button type="button" onClick={() => setViewing(null)} aria-label="Close" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3 px-5 py-4">
              <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
                <span className={`rounded-full border px-2.5 py-0.5 ${STATUS_TONE[statusKey(viewing)] || STATUS_TONE.open}`}>{statusLabel(viewing)}</span>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-slate-600">{viewing.category || 'General'}</span>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 capitalize text-slate-600">{viewing.priority || 'medium'} priority</span>
              </div>
              <p className="whitespace-pre-line text-sm text-slate-700">{viewing.description}</p>
              {viewing.resolutionNotes && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Resolution: {viewing.resolutionNotes}</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StudentComplaints;
