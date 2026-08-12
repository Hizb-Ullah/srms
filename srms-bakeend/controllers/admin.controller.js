const User = require('../models/User.model')
const File = require('../models/File.model')
const PlotNumber = require('../models/PlotNumber.model')
const AuditLog = require('../models/AuditLog.model')
const bcrypt = require('bcryptjs')
const ResetRequest = require('../models/ResetRequest.model')

const LotAllocationRequest = require('../models/LotAllocationRequest.model')

// Get all users
const getAllUsers = async (req, res) => {
  try {
    const users = await User.find().select('-password').sort({ createdAt: -1 })
    res.status(200).json({ success: true, count: users.length, data: users })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

// Lock or unlock a user
const toggleUserLock = async (req, res) => {
  try {
    const user = await User.findById(req.params.id)
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' })
    }

    user.isLocked = !user.isLocked
    user.failedLoginAttempts = 0
    await user.save()

    res.status(200).json({
      success: true,
      message: `User ${user.isLocked ? 'locked' : 'unlocked'} successfully`,
      data: { id: user._id, name: user.name, isLocked: user.isLocked }
    })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

// Get dashboard statistics
const getDashboardStats = async (req, res) => {
  try {
    const totalUsers    = await User.countDocuments()
    const totalFiles    = await File.countDocuments()
    const totalPlots    = await PlotNumber.countDocuments()

    const filesByStatus = await File.aggregate([
      { $group: { _id: '$status', count: { $sum: 1 } } }
    ])

    const usersByRole = await User.aggregate([
      { $group: { _id: '$role', count: { $sum: 1 } } }
    ])

    const recentFiles = await File.find()
      .populate('surveyorId', 'name email')
      .sort({ createdAt: -1 })
      .limit(10)

    const recentLogs = await AuditLog.find()
      .populate('performedBy', 'name role')
      .sort({ timestamp: -1 })
      .limit(10)

    res.status(200).json({
      success: true,
      data: {
        totalUsers,
        totalFiles,
        totalPlots,
        filesByStatus,
        usersByRole,
        recentFiles,
        recentLogs
      }
    })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

// Get all audit logs
const getAuditLogs = async (req, res) => {
  try {
    const logs = await AuditLog.find()
      .populate('performedBy', 'name role')
      .populate('fileId', 'plotNumber')
      .sort({ timestamp: -1 })

    res.status(200).json({ success: true, count: logs.length, data: logs })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

// Create a new user (admin only)
const createUser = async (req, res) => {
  try {
    const { name, email, password, role, group, subRole, surveyorCode } = req.body

    if (!name || !email || !password || !role) {
      return res.status(400).json({ success: false, message: 'All fields are required' })
    }

    // Max 1 Director and max 1 Secretary allowed
    const SINGLE_SLOT_ROLES = ['Director', 'Secretary']
    if (subRole && SINGLE_SLOT_ROLES.includes(subRole)) {
      const existing = await User.findOne({ group, subRole })
      if (existing) {
        return res.status(400).json({
          success: false,
          message: `Only one ${subRole} account is allowed. The existing account must be deleted first.`
        })
      }
    }

    const userExists = await User.findOne({ email })
    if (userExists) {
      return res.status(400).json({ success: false, message: 'A user with this email already exists' })
    }

    const salt = await bcrypt.genSalt(12)
    const hashedPassword = await bcrypt.hash(password, salt)

    // Admin accounts are auto-approved; all others require Director approval
    const autoApproved = role === 'admin'

    const user = await User.create({
      name, email, password: hashedPassword, role,
      ...(group && { group }),
      ...(subRole && { subRole }),
      ...(surveyorCode && { surveyorCode }),
      isApproved: autoApproved
    })

    res.status(201).json({
      success: true,
      message: autoApproved
        ? 'User created successfully'
        : 'User created — pending Director approval before they can log in',
      data: {
        id: user._id, name: user.name, email: user.email,
        role: user.role, group: user.group, subRole: user.subRole,
        surveyorCode: user.surveyorCode, isApproved: user.isApproved
      }
    })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

// Director approves a pending user account. Admin may only approve the
// Director account itself — approval of every other account (DSM sub-roles,
// Private/Land Board surveyors) is the Director's responsibility.
const approveUser = async (req, res) => {
  try {
    const user = await User.findById(req.params.id)
    if (!user) return res.status(404).json({ success: false, message: 'User not found' })
    if (user.isApproved) return res.status(400).json({ success: false, message: 'User is already approved' })

    const isAdmin = req.user.role === 'admin'
    const isDirector = req.user.group === 'DSM' && req.user.subRole === 'Director'
    if (isAdmin && !isDirector && user.subRole !== 'Director') {
      return res.status(403).json({
        success: false,
        message: 'Admin can only approve the Director account. All other accounts must be approved by the Director.'
      })
    }

    user.isApproved = true
    user.approvedBy = req.user.id
    user.approvedAt = new Date()
    await user.save()

    res.status(200).json({ success: true, message: `Account approved for ${user.name}` })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

// Director rejects a pending user account (removes it). Same authorization
// rule as approveUser — Admin may only reject the Director account itself.
const rejectUser = async (req, res) => {
  try {
    const user = await User.findById(req.params.id)
    if (!user) return res.status(404).json({ success: false, message: 'User not found' })
    if (user.isApproved) return res.status(400).json({ success: false, message: 'User is already approved' })

    const isAdmin = req.user.role === 'admin'
    const isDirector = req.user.group === 'DSM' && req.user.subRole === 'Director'
    if (isAdmin && !isDirector && user.subRole !== 'Director') {
      return res.status(403).json({
        success: false,
        message: 'Admin can only reject the Director account. All other accounts must be rejected by the Director.'
      })
    }

    await user.deleteOne()

    res.status(200).json({ success: true, message: `Account rejected for ${user.name}` })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

// Update a user's details (admin only)
const updateUser = async (req, res) => {
  try {
    const { name, email, role, group, subRole, surveyorCode } = req.body
    const user = await User.findById(req.params.id)

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' })
    }

    // Prevent demoting the only admin
    if (user.role === 'admin' && role !== 'admin') {
      const adminCount = await User.countDocuments({ role: 'admin' })
      if (adminCount <= 1) {
        return res.status(400).json({
          success: false,
          message: 'Cannot change role of the only admin account'
        })
      }
    }

    if (name) user.name = name
    if (email) user.email = email
    if (role) user.role = role
    if (group !== undefined) user.group = group || undefined
    if (subRole !== undefined) user.subRole = subRole || undefined
    if (surveyorCode !== undefined) user.surveyorCode = surveyorCode || undefined

    await user.save()

    res.status(200).json({
      success: true,
      message: 'User updated successfully',
      data: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        group: user.group,
        subRole: user.subRole,
        surveyorCode: user.surveyorCode
      }
    })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

// Request delete (marks as pending, other party confirms)
const requestDeleteUser = async (req, res) => {
  try {
    const { reason } = req.body
    if (!reason || !reason.trim()) {
      return res.status(400).json({ success: false, message: 'Delete reason is required' })
    }
    const user = await User.findById(req.params.id)
    if (!user) return res.status(404).json({ success: false, message: 'User not found' })
    if (user.role === 'admin') return res.status(400).json({ success: false, message: 'Cannot delete admin account' })
    if (user.pendingDelete) return res.status(400).json({ success: false, message: 'Delete already pending approval' })

    user.pendingDelete = true
    user.deleteRequestedBy = req.user._id
    user.deleteReason = reason.trim()
    await user.save()

    res.status(200).json({ success: true, message: 'Delete request submitted — awaiting approval' })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

// Confirm delete (the other party approves)
const confirmDeleteUser = async (req, res) => {
  try {
    const user = await User.findById(req.params.id)
    if (!user) return res.status(404).json({ success: false, message: 'User not found' })
    if (!user.pendingDelete) return res.status(400).json({ success: false, message: 'No pending delete request' })

    const requester = user.deleteRequestedBy?.toString()
    const confirmer = req.user._id.toString()

    // Same person cannot confirm their own delete request
    if (requester === confirmer) {
      return res.status(403).json({ success: false, message: 'You cannot confirm your own delete request' })
    }

    await user.deleteOne()
    res.status(200).json({ success: true, message: `User deleted successfully` })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

// Cancel delete request
const cancelDeleteUser = async (req, res) => {
  try {
    const user = await User.findById(req.params.id)
    if (!user) return res.status(404).json({ success: false, message: 'User not found' })
    user.pendingDelete = false
    user.deleteRequestedBy = undefined
    user.deleteReason = undefined
    await user.save()
    res.status(200).json({ success: true, message: 'Delete request cancelled' })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

// Delete a user (admin only)
const deleteUser = async (req, res) => {
  try {
    const user = await User.findById(req.params.id)

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' })
    }

    if (user.role === 'admin') {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete the admin account'
      })
    }

    await user.deleteOne()

    res.status(200).json({
      success: true,
      message: 'User deleted successfully'
    })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

// Reset a user's password (admin only)
const resetUserPassword = async (req, res) => {
  try {
    const { newPassword } = req.body
    const user = await User.findById(req.params.id)

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' })
    }

    if (!newPassword || newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: 'New password must be at least 8 characters'
      })
    }

    const salt = await bcrypt.genSalt(12)
    user.password = await bcrypt.hash(newPassword, salt)
    user.failedLoginAttempts = 0
    user.isLocked = false

    await user.save()

    res.status(200).json({
      success: true,
      message: `Password reset successfully for ${user.name}`
    })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}
// Get all pending password reset requests
const getResetRequests = async (req, res) => {
  try {
    const requests = await ResetRequest.find({ status: 'pending' })
      .populate('userId', 'name email role')
      .sort({ createdAt: -1 })

    res.status(200).json({ success: true, count: requests.length, data: requests })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

// Mark a reset request as resolved (call after using resetUserPassword)
const resolveResetRequest = async (req, res) => {
  try {
    const request = await ResetRequest.findById(req.params.id)
    if (!request) {
      return res.status(404).json({ success: false, message: 'Request not found' })
    }

    request.status = 'resolved'
    request.resolvedBy = req.user.id
    request.resolvedAt = new Date()
    await request.save()

    res.status(200).json({ success: true, message: 'Request marked as resolved' })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

const getDirectorStats = async (req, res) => {
  try {
    const [pendingLots, capturing, rework, registration, examination, approval] = await Promise.all([
      LotAllocationRequest.countDocuments({ status: 'pending_allocator_review' }),
      File.countDocuments({ currentStage: 'capturing' }),
      File.countDocuments({ status: 'rework' }),
      File.countDocuments({ currentStage: 'submitted' }),
      File.countDocuments({ currentStage: 'examination' }),
      File.countDocuments({ currentStage: 'approval' }),
    ])
    res.status(200).json({ success: true, data: { pendingLots, capturing, rework, registration, examination, approval } })
  } catch (error) {
    res.status(500).json({ success: false, message: error.message })
  }
}

module.exports = {
  getAllUsers,
  toggleUserLock,
  getDashboardStats,
  getAuditLogs,
  createUser,
  approveUser,
  rejectUser,
  updateUser,
  deleteUser,
  resetUserPassword,
  getResetRequests,
  resolveResetRequest,
  getDirectorStats,
  requestDeleteUser,
  confirmDeleteUser,
  cancelDeleteUser
}