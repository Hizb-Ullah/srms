'use client'

import { useState, useEffect, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import DashboardLayout from '@/app/dashboard-layout'
import { useAuth } from '@/context/AuthContext'
import {
  getAllLotRequests,
  reviewLotRequest,
  markPaymentReceived,
  approveLotRequest,
  rejectLotRequest,
  getAllUsers,
  approveUserAccount,
  rejectUserAccount,
  getDirectorStats,
  getAllComplaints,
  resolveComplaint
} from '@/lib/api'
import toast from 'react-hot-toast'
import { ChevronDown, ChevronUp, CheckCircle, XCircle, CreditCard, ClipboardCheck, MapPin, FolderOpen, AlertTriangle, FileCheck, FileSearch, Send, Inbox, MessageSquare, BarChart3 } from 'lucide-react'
import { TableSkeleton } from '@/components/ui/Skeleton'

// Note: the LotAllocationRequest's own "approved" status is the Lot
// Allocator's digital sign-off on the plot allocation itself — displayed as
// "Authorised". The word "Approved" is reserved for when the physical survey
// record is finally approved after the full RMU/Controller review pipeline
// (see rmuOutcome-based labels elsewhere), a different, later milestone.
const STATUS_LABELS = {
  pending_allocator_review: 'Pending Review',
  awaiting_payment: 'Awaiting Payment',
  pop_uploaded: 'POP Uploaded',
  payment_confirmed: 'Payment Confirmed',
  approved: 'Authorised',
  rejected: 'Rejected'
}

const STATUS_COLOR = {
  pending_allocator_review: 'bg-amber-50 text-amber-700',
  awaiting_payment: 'bg-sky-50 text-sky-700',
  pop_uploaded: 'bg-violet-50 text-violet-700',
  payment_confirmed: 'bg-teal-50 text-teal-700',
  approved: 'bg-emerald-50 text-emerald-700',
  rejected: 'bg-rose-50 text-rose-700'
}

function ResolveComplaintInline({ id, onDone }) {
  const [res, setRes] = useState('')
  const [saving, setSaving] = useState(false)
  const [open, setOpen] = useState(false)

  const handle = async () => {
    setSaving(true)
    try {
      await resolveComplaint(id, { resolution: res })
      toast.success('Complaint resolved')
      onDone()
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed')
    } finally {
      setSaving(false)
    }
  }

  if (!open) return (
    <button onClick={() => setOpen(true)}
      className="text-xs bg-emerald-600 text-white px-3 py-1.5 rounded-lg hover:bg-emerald-700 transition shrink-0">
      Resolve
    </button>
  )

  return (
    <div className="flex gap-2 shrink-0">
      <input value={res} onChange={e => setRes(e.target.value)}
        placeholder="Resolution note (optional)"
        className="border border-slate-200 rounded-lg px-2 py-1 text-xs focus:outline-none focus:ring-1 focus:ring-emerald-400 w-40" />
      <button onClick={handle} disabled={saving}
        className="text-xs bg-emerald-600 text-white px-3 py-1.5 rounded-lg hover:bg-emerald-700 transition disabled:opacity-50">
        {saving ? '...' : 'Save'}
      </button>
    </div>
  )
}

function LotAllocatorContent() {
  const { user } = useAuth()
  const searchParams = useSearchParams()
  const tab = searchParams.get('tab') || 'requests'
  const [requests, setRequests] = useState([])
  const [pendingUsers, setPendingUsers] = useState([])
  const [directorStats, setDirectorStats] = useState(null)
  const [complaints, setComplaints] = useState([])
  const [fetching, setFetching] = useState(true)
  const [expanded, setExpanded] = useState(null)
  const [rejectReason, setRejectReason] = useState('')
  const [rejectingId, setRejectingId] = useState(null)
  const [actionLoading, setActionLoading] = useState(null)
  const [plotStartFor, setPlotStartFor] = useState(null)
  const [plotStartNumber, setPlotStartNumber] = useState('')

  useEffect(() => { fetchRequests() }, [])

  const fetchRequests = async () => {
    try {
      const res = await getAllLotRequests()
      setRequests(res.data.data)
      const cRes = await getAllComplaints()
      setComplaints(cRes.data.data)
      if (user?.subRole === 'Director') {
        const uRes = await getAllUsers()
        setPendingUsers(uRes.data.data.filter(u => !u.isApproved && u.role !== 'admin'))
        const sRes = await getDirectorStats()
        setDirectorStats(sRes.data.data)
      }
    } catch {
      toast.error('Failed to load requests')
    } finally {
      setFetching(false)
    }
  }

  const act = async (fn, id, successMsg, data) => {
    setActionLoading(id)
    try {
      await fn(id, data)
      toast.success(successMsg)
      setPlotStartFor(null)
      setPlotStartNumber('')
      fetchRequests()
    } catch (err) {
      toast.error(err.response?.data?.message || 'Action failed')
    } finally {
      setActionLoading(null)
    }
  }

  const handleReject = async (id) => {
    if (!rejectReason.trim()) return toast.error('Rejection reason is required')
    setActionLoading(id)
    try {
      await rejectLotRequest(id, { reason: rejectReason })
      toast.success('Request rejected')
      setRejectingId(null)
      setRejectReason('')
      fetchRequests()
    } catch (err) {
      toast.error(err.response?.data?.message || 'Rejection failed')
    } finally {
      setActionLoading(null)
    }
  }

  const pending = requests.filter((r) => !['approved', 'rejected'].includes(r.status))
  const closed  = requests.filter((r) => ['approved', 'rejected'].includes(r.status))

  // Per client: Lot Allocator only does plot allocations — their statistics
  // are Received Request / Issued Request / Authorised Request, monthly.
  // "Authorised" here (not "Approved") — "Approved" is reserved for when the
  // physical survey record is finally approved after the RMU/Controller
  // pipeline, a separate, later milestone.
  const receivedCount   = requests.length
  const issuedCount     = requests.filter(r => r.plots && r.plots.length > 0).length
  const authorisedCount = requests.filter(r => r.status === 'approved').length

  const monthlyStats = Object.values(
    requests.reduce((acc, r) => {
      const d = new Date(r.createdAt)
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      if (!acc[key]) {
        acc[key] = {
          key,
          label: d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
          received: 0,
          issued: 0,
          authorised: 0
        }
      }
      acc[key].received += 1
      if (r.plots && r.plots.length > 0) acc[key].issued += 1
      if (r.status === 'approved') acc[key].authorised += 1
      return acc
    }, {})
  ).sort((a, b) => b.key.localeCompare(a.key))

  const renderRequest = (req) => (
    <div key={req._id} className="border border-slate-100 rounded-xl overflow-hidden">
      <button
        onClick={() => setExpanded(expanded === req._id ? null : req._id)}
        className="w-full flex items-center justify-between px-4 py-3 hover:bg-slate-50 transition text-left"
      >
        <div className="flex items-center gap-3 flex-wrap">
          <span className="font-medium text-sm text-slate-800">{req.village}</span>
          <span className="text-xs text-slate-400 capitalize">{req.requestType?.replace(/_/g, ' ')}</span>
          <span className="text-xs text-slate-400">{req.requestedBy?.name || '—'}</span>
          <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${STATUS_COLOR[req.status] || 'bg-slate-100 text-slate-600'}`}>
            {STATUS_LABELS[req.status] || req.status}
          </span>
          {req.paymentReceiptNumber && (
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
              Paid · Receipt {req.paymentReceiptNumber}
            </span>
          )}
          {req.rmuStatus && (
            <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 capitalize">
              RMU: {req.rmuStatus.replace(/_/g, ' ')}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 text-slate-400 shrink-0">
          <span className="text-xs">{new Date(req.createdAt).toLocaleDateString()}</span>
          {expanded === req._id ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </div>
      </button>

      {expanded === req._id && (
        <div className="px-4 pb-4 border-t border-slate-50 pt-3 space-y-3">
          {/* Plot details */}
          {req.plots?.length === 0 ? (
            <p className="text-xs text-amber-600 bg-amber-50 rounded-lg px-3 py-2">
              First request for {req.village} — {req.pendingPlotCount || 1} plot number(s) pending your assignment below.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {req.plots?.map((plot, i) => (
                <div key={i} className="bg-slate-50 rounded-lg p-3 text-xs space-y-1">
                  <p className="font-mono font-bold text-indigo-700">{plot.plotNumber}</p>
                  <p className="text-slate-500">SR#: <span className="font-mono">{plot.surveyRecordNumber}</span></p>
                  <p className="text-slate-500">DSM#: <span className="font-mono">{plot.dsmNumber}</span></p>
                  <p className="text-slate-500">OS#: <span className="font-mono">{plot.osNumber}</span></p>
                </div>
              ))}
            </div>
          )}

          {req.sectionalSchemeName && (
            <p className="text-xs text-slate-500">Sectional Scheme Name: <span className="font-medium">{req.sectionalSchemeName}</span></p>
          )}

          {req.parentPlotNumber && (
            <p className="text-xs text-slate-500">Parent plot: <span className="font-mono font-medium">{req.parentPlotNumber}</span></p>
          )}

          {req.surveyorCode && (
            <p className="text-xs text-slate-500">Surveyor Code: <span className="font-mono font-medium">{req.surveyorCode}</span></p>
          )}

          {req.popDocumentUrl && (
            <a
              href={req.popDocumentUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block text-xs text-indigo-600 underline"
            >
              View Proof of Payment
            </a>
          )}

          {req.rejectionReason && (
            <p className="text-xs text-rose-600 bg-rose-50 rounded-lg px-3 py-2">
              Rejection reason: {req.rejectionReason}
            </p>
          )}

          {/* Action buttons */}
          <div className="flex flex-wrap gap-2 pt-1">
            {req.status === 'pending_allocator_review' && (
              req.plots?.length === 0 ? (
                plotStartFor === req._id ? (
                  <div className="flex flex-wrap gap-2 items-center">
                    <input
                      type="number"
                      min={1}
                      value={plotStartNumber}
                      onChange={(e) => setPlotStartNumber(e.target.value)}
                      placeholder="Starting plot number"
                      className="border border-amber-300 rounded-lg px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-amber-400 w-40"
                    />
                    <button
                      onClick={() => {
                        if (!plotStartNumber) return toast.error('Starting plot number is required')
                        act(reviewLotRequest, req._id, 'Request reviewed — payment opened', { manualPlotStart: plotStartNumber })
                      }}
                      disabled={actionLoading === req._id}
                      className="flex items-center gap-1.5 bg-sky-600 text-white px-3 py-2 rounded-lg text-xs font-medium hover:bg-sky-700 active:scale-[0.98] transition disabled:opacity-50"
                    >
                      <ClipboardCheck size={14} /> Confirm & Open Payment
                    </button>
                    <button
                      onClick={() => { setPlotStartFor(null); setPlotStartNumber('') }}
                      className="border border-slate-200 text-slate-500 px-3 py-2 rounded-lg text-xs hover:bg-slate-50 transition"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => { setPlotStartFor(req._id); setPlotStartNumber('') }}
                    className="flex items-center gap-1.5 bg-amber-500 text-white px-3 py-2 rounded-lg text-xs font-medium hover:bg-amber-600 active:scale-[0.98] transition"
                  >
                    <ClipboardCheck size={14} /> Assign Starting Plot Number
                  </button>
                )
              ) : (
                <button
                  onClick={() => act(reviewLotRequest, req._id, 'Request reviewed — payment opened')}
                  disabled={actionLoading === req._id}
                  className="flex items-center gap-1.5 bg-sky-600 text-white px-3 py-2 rounded-lg text-xs font-medium hover:bg-sky-700 active:scale-[0.98] transition disabled:opacity-50"
                >
                  <ClipboardCheck size={14} /> Review & Open Payment
                </button>
              )
            )}

            {req.status === 'pending_allocator_review' && (
              <button
                onClick={() => setRejectingId(req._id)}
                className="flex items-center gap-1.5 bg-rose-50 text-rose-700 px-3 py-2 rounded-lg text-xs font-medium hover:bg-rose-100 transition"
              >
                <XCircle size={14} /> Reject
              </button>
            )}

            {req.status === 'pop_uploaded' && (
              <>
                <button
                  onClick={() => act(markPaymentReceived, req._id, 'Payment confirmed')}
                  disabled={actionLoading === req._id}
                  className="flex items-center gap-1.5 bg-teal-600 text-white px-3 py-2 rounded-lg text-xs font-medium hover:bg-teal-700 active:scale-[0.98] transition disabled:opacity-50"
                >
                  <CreditCard size={14} /> Confirm Payment
                </button>
                <button
                  onClick={() => setRejectingId(req._id)}
                  className="flex items-center gap-1.5 bg-rose-50 text-rose-700 px-3 py-2 rounded-lg text-xs font-medium hover:bg-rose-100 transition"
                >
                  <XCircle size={14} /> Reject
                </button>
              </>
            )}

            {req.status === 'payment_confirmed' && (
              <>
                <button
                  onClick={() => act(approveLotRequest, req._id, 'Request authorised — Accounts office notified')}
                  disabled={actionLoading === req._id}
                  className="flex items-center gap-1.5 bg-emerald-600 text-white px-3 py-2 rounded-lg text-xs font-medium hover:bg-emerald-700 active:scale-[0.98] transition disabled:opacity-50"
                >
                  <CheckCircle size={14} /> Final Authorisation
                </button>
                <button
                  onClick={() => setRejectingId(req._id)}
                  className="flex items-center gap-1.5 bg-rose-50 text-rose-700 px-3 py-2 rounded-lg text-xs font-medium hover:bg-rose-100 transition"
                >
                  <XCircle size={14} /> Reject
                </button>
              </>
            )}
          </div>

          {/* Inline reject form */}
          {rejectingId === req._id && (
            <div className="flex gap-2 pt-1">
              <input
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Rejection reason (required)"
                className="flex-1 border border-rose-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-rose-400"
              />
              <button
                onClick={() => handleReject(req._id)}
                disabled={actionLoading === req._id}
                className="bg-rose-600 text-white px-3 py-2 rounded-lg text-xs font-medium hover:bg-rose-700 transition disabled:opacity-50"
              >
                Confirm
              </button>
              <button
                onClick={() => { setRejectingId(null); setRejectReason('') }}
                className="border border-slate-200 text-slate-500 px-3 py-2 rounded-lg text-xs hover:bg-slate-50 transition"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )

  return (
    <DashboardLayout title={`DSM — ${user?.subRole || "Dashboard"}`}>
      <div className="space-y-6">

        {/* Director: workflow stats */}
        {user?.subRole === 'Director' && directorStats && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {[
              { label: 'Pending Lot Allocations', value: directorStats.pendingLots,  icon: MapPin,       color: 'bg-amber-50 text-amber-700 border-amber-200' },
              { label: 'Files with Controller',   value: directorStats.capturing,    icon: FolderOpen,   color: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
              { label: 'Files on RTS',            value: directorStats.rework,       icon: AlertTriangle,color: 'bg-rose-50 text-rose-700 border-rose-200' },
              { label: 'Registration & Reservation', value: directorStats.registration, icon: Inbox,     color: 'bg-sky-50 text-sky-700 border-sky-200' },
              { label: 'Files in Capturing',      value: directorStats.capturing,    icon: FileCheck,    color: 'bg-violet-50 text-violet-700 border-violet-200' },
              { label: 'Files in Examination',    value: directorStats.examination,  icon: FileSearch,   color: 'bg-teal-50 text-teal-700 border-teal-200' },
              { label: 'Files in Approval',       value: directorStats.approval,     icon: Send,         color: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
            ].map(({ label, value, icon: Icon, color }) => (
              <div key={label} className={`border rounded-xl p-4 flex items-center gap-3 ${color}`}>
                <Icon size={20} />
                <div>
                  <p className="text-xs font-medium opacity-80">{label}</p>
                  <p className="text-2xl font-bold">{value ?? '—'}</p>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Director: pending user approvals */}
        {user?.subRole === 'Director' && pendingUsers.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-5">
            <h3 className="font-semibold text-amber-800 mb-3">
              Pending Account Approvals
              <span className="ml-2 bg-amber-200 text-amber-800 text-xs font-medium px-2 py-0.5 rounded-full">{pendingUsers.length}</span>
            </h3>
            <div className="space-y-2">
              {pendingUsers.map(u => (
                <div key={u._id} className="flex items-center justify-between bg-white rounded-lg px-4 py-2.5 border border-amber-100">
                  <div>
                    <p className="text-sm font-medium text-slate-800">{u.name}</p>
                    <p className="text-xs text-slate-500">{u.email} · {u.group} — {u.subRole}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={async () => {
                        try {
                          const r = await approveUserAccount(u._id)
                          toast.success(r.data.message)
                          fetchRequests()
                        } catch (err) { toast.error(err.response?.data?.message || 'Failed') }
                      }}
                      className="flex items-center gap-1.5 bg-emerald-600 text-white px-3 py-1.5 rounded-lg text-xs font-medium hover:bg-emerald-700 transition"
                    >
                      <CheckCircle size={13} /> Approve
                    </button>
                    <button
                      onClick={async () => {
                        try {
                          const r = await rejectUserAccount(u._id)
                          toast.success(r.data.message)
                          fetchRequests()
                        } catch (err) { toast.error(err.response?.data?.message || 'Failed') }
                      }}
                      className="flex items-center gap-1.5 bg-rose-600 text-white px-3 py-1.5 rounded-lg text-xs font-medium hover:bg-rose-700 transition"
                    >
                      <XCircle size={13} /> Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'stats' ? (
          <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-6">
            <div className="flex items-center gap-2 mb-4">
              <BarChart3 size={18} className="text-indigo-600" />
              <h3 className="font-semibold text-slate-800">Statistics</h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
              <div className="border border-sky-200 bg-sky-50 rounded-xl p-4">
                <p className="text-xs font-medium text-sky-700 opacity-80">Received Request</p>
                <p className="text-2xl font-bold text-sky-700">{fetching ? '—' : receivedCount}</p>
              </div>
              <div className="border border-violet-200 bg-violet-50 rounded-xl p-4">
                <p className="text-xs font-medium text-violet-700 opacity-80">Issued Request</p>
                <p className="text-2xl font-bold text-violet-700">{fetching ? '—' : issuedCount}</p>
              </div>
              <div className="border border-emerald-200 bg-emerald-50 rounded-xl p-4">
                <p className="text-xs font-medium text-emerald-700 opacity-80">Authorised Request</p>
                <p className="text-2xl font-bold text-emerald-700">{fetching ? '—' : authorisedCount}</p>
              </div>
            </div>

            {fetching ? (
              <TableSkeleton rows={4} />
            ) : monthlyStats.length === 0 ? (
              <p className="text-slate-500 text-sm">No data yet.</p>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-slate-500 border-b border-slate-100">
                    <th className="pb-3">Month</th>
                    <th className="pb-3">Received Request</th>
                    <th className="pb-3">Issued Request</th>
                    <th className="pb-3">Authorised Request</th>
                  </tr>
                </thead>
                <tbody>
                  {monthlyStats.map(m => (
                    <tr key={m.key} className="border-b border-slate-50 hover:bg-slate-50 transition">
                      <td className="py-3 font-medium">{m.label}</td>
                      <td className="py-3 text-sky-700 font-semibold">{m.received}</td>
                      <td className="py-3 text-violet-700 font-semibold">{m.issued}</td>
                      <td className="py-3 text-emerald-700 font-semibold">{m.authorised}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : (
          <>
            <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-6">
              <h3 className="font-semibold text-slate-800 mb-4">
                Active Requests
                {pending.length > 0 && (
                  <span className="ml-2 bg-amber-100 text-amber-700 text-xs font-medium px-2 py-0.5 rounded-full">
                    {pending.length}
                  </span>
                )}
              </h3>

              {fetching ? (
                <TableSkeleton rows={4} />
              ) : pending.length === 0 ? (
                <p className="text-slate-500 text-sm">No active requests.</p>
              ) : (
                <div className="space-y-3">{pending.map(renderRequest)}</div>
              )}
            </div>

            {closed.length > 0 && (
              <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-6">
                <h3 className="font-semibold text-slate-800 mb-4">Closed Requests</h3>
                <div className="space-y-3">{closed.map(renderRequest)}</div>
              </div>
            )}

            {/* Complaints panel */}
            {complaints.length > 0 && (
              <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-6">
                <h3 className="font-semibold text-slate-800 mb-4 flex items-center gap-2">
                  <MessageSquare size={18} className="text-orange-500" />
                  Surveyor Complaints
                  {complaints.filter(c => c.status === 'open').length > 0 && (
                    <span className="bg-orange-100 text-orange-700 text-xs font-medium px-2 py-0.5 rounded-full">
                      {complaints.filter(c => c.status === 'open').length} open
                    </span>
                  )}
                </h3>
                <div className="space-y-3">
                  {complaints.map(c => (
                    <div key={c._id} className={`border rounded-xl p-4 ${
                      c.status === 'open' ? 'border-orange-200 bg-orange-50' : 'border-slate-100'
                    }`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex-1">
                          <p className="text-sm font-medium text-slate-800">{c.submittedBy?.name}</p>
                          <p className="text-xs text-slate-500">{c.submittedBy?.surveyorCode} · {c.requestId?.village} ({c.requestId?.status?.replace(/_/g,' ')})</p>
                          <p className="text-sm text-slate-700 mt-1">{c.message}</p>
                          {c.resolution && <p className="text-xs text-emerald-700 mt-1">Resolution: {c.resolution}</p>}
                        </div>
                        {c.status === 'open' && (
                          <ResolveComplaintInline id={c._id} onDone={fetchRequests} />
                        )}
                        {c.status === 'resolved' && (
                          <span className="text-xs text-emerald-600 font-medium shrink-0">Resolved</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  )
}

export default function LotAllocatorPage() {
  return (
    <Suspense fallback={null}>
      <LotAllocatorContent />
    </Suspense>
  )
}
