'use client'

import { useState } from 'react'
import DashboardLayout from '@/app/dashboard-layout'
import { trackMyLotRequest } from '@/lib/api'
import toast from 'react-hot-toast'
import { Search } from 'lucide-react'

const STATUS_LABELS = {
  pending_allocator_review: 'Pending Review',
  awaiting_payment: 'Awaiting Payment',
  pop_uploaded: 'POP Uploaded',
  payment_confirmed: 'Payment Confirmed',
  approved: 'Approved',
  rejected: 'Rejected'
}

const RMU_STATUS_LABELS = {
  received_from_surveyor: 'Received by RMU',
  submitted_to_controller: 'With Controller',
  returned_from_controller: 'Returned — Pending Collection',
  collected: 'Received from RMU',
  in_storage: 'In Storage'
}

const CONTROLLER_STAGE_LABELS = {
  received_unassigned: 'With Controller — Not Yet Assigned',
  sent_to_registration: 'Sent to Registration & Reservation',
  received_from_registration: 'In Registration & Reservation',
  sent_to_capturing: 'Sent to Capturing',
  received_from_capturing: 'In Capturing',
  sent_to_examination: 'Sent to Examination',
  received_from_examination: 'In Examination',
  sent_to_approval: 'Sent to Approval',
  received_from_approval: 'In Approval'
}

const getFileProgress = (r) => {
  if (!r.rmuStatus) return null
  if (r.rmuStatus === 'submitted_to_controller' && r.controllerStage && CONTROLLER_STAGE_LABELS[r.controllerStage]) {
    return CONTROLLER_STAGE_LABELS[r.controllerStage]
  }
  return RMU_STATUS_LABELS[r.rmuStatus] || r.rmuStatus
}

const inp = 'w-full border border-slate-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500'

export default function TrackFilePage() {
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState(null)

  const handleSearch = async (e) => {
    e.preventDefault()
    if (!query.trim()) return
    setSearching(true)
    try {
      const res = await trackMyLotRequest(query.trim())
      setResults(res.data.data)
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to track file')
    } finally {
      setSearching(false)
    }
  }

  return (
    <DashboardLayout title="Track File">
      <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-6">
        <div className="flex items-center gap-2 mb-4">
          <Search size={18} className="text-indigo-600" />
          <h3 className="font-semibold text-slate-800">Track File (SR# · DSM# · Lot Number)</h3>
        </div>
        <form onSubmit={handleSearch} className="flex gap-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="e.g. 2/2026 or Lot 234 Tsabong"
            className={inp}
          />
          <button
            type="submit"
            disabled={searching}
            className="bg-indigo-600 text-white px-5 py-2.5 rounded-lg text-sm font-medium hover:bg-indigo-700 active:scale-[0.98] transition disabled:opacity-50 shrink-0"
          >
            {searching ? 'Tracking...' : 'Track'}
          </button>
        </form>

        {results && (
          <div className="mt-5 space-y-3">
            {results.length === 0 ? (
              <p className="text-slate-500 text-sm">No file found for that number.</p>
            ) : (
              results.map((r) => {
                const fileProgress = getFileProgress(r)
                return (
                  <div key={r._id} className="border border-slate-100 rounded-xl p-4 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <span className="font-medium text-sm text-slate-800">{r.village}</span>
                        <span className="text-xs text-slate-400 capitalize">{r.requestType?.replace(/_/g, ' ')}</span>
                      </div>
                      <span className="text-xs text-slate-400">{new Date(r.createdAt).toLocaleDateString()}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      {fileProgress ? (
                        <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-violet-50 text-violet-700">
                          {fileProgress}
                        </span>
                      ) : (
                        <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                          r.status === 'approved' ? 'bg-emerald-50 text-emerald-700' :
                          r.status === 'rejected' ? 'bg-rose-50 text-rose-700' :
                          'bg-amber-50 text-amber-700'
                        }`}>
                          {STATUS_LABELS[r.status] || r.status?.replace(/_/g, ' ')}
                        </span>
                      )}
                    </div>

                    {r.plots?.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1">
                        {r.plots.map((plot, i) => (
                          <div key={i} className="bg-slate-50 rounded-lg p-3 text-xs space-y-1">
                            <p className="font-mono font-bold text-indigo-700">{plot.plotNumber}</p>
                            <p className="text-slate-500">SR#: <span className="font-mono">{plot.surveyRecordNumber}</span></p>
                            <p className="text-slate-500">DSM#: <span className="font-mono">{plot.dsmNumber}</span></p>
                            <p className="text-slate-500">OS#: <span className="font-mono">{plot.osNumber}</span></p>
                          </div>
                        ))}
                      </div>
                    )}

                    {r.rejectionReason && (
                      <p className="text-xs text-rose-600 bg-rose-50 rounded-lg px-3 py-2">
                        Rejection reason: {r.rejectionReason}
                      </p>
                    )}
                  </div>
                )
              })
            )}
          </div>
        )}
      </div>
    </DashboardLayout>
  )
}
