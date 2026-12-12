import { AppError } from '../utils/AppError.js'
import Course from '../models/LMS/Course.js'
import Video from '../models/LMS/Video.js'
import Payment, { ENTITLED_PAYMENT_STATUSES } from '../models/LMS/Payment.js'

export async function requireCourseEntitlement(req, res, next) {
  try {
    const isAdmin = req.user?.role === 'admin'
    const courseFilter = isAdmin 
    ? { _id: req.params.courseId }
    : { _id: req.params.courseId, active: true }

    const course = await Course.findOne (courseFilter)
    if (!course) return next(new AppError('Course not found', 404, 'NOT_FOUND'))

   
    const owns = isAdmin || await Payment.exists({ 
      user: req.user.sub, 
      plan: course.plan,
      status: { $in:ENTITLED_PAYMENT_STATUSES } })
    if (!owns) {
      return next(new AppError('You have not purchased the plan that unlocks this course', 403, 'NOT_ENTITLED'))
    }

    req.course = course
    next()
  } catch (err) {
    next(err)
  }
}



export async function requireVideoEntitlement(req, res, next) {
  try {
const isAdmin = req.user?.role === 'admin'
const videoFilter = isAdmin
? { _id: req.params.videoId }
: { _id: req.params.videoId, active: true }


    const videoQuery =  Video.findOne(videoFilter )
    if (req.path.endsWith('/key')) {
      videoQuery.select('+encryptionKeyHex')
    }
    const video = await videoQuery
    if (!video) return next(new AppError('Video not found or still processing', 404, 'NOT_FOUND'))
 
      const courseFilter = isAdmin
      ? { _id: video.course }
      : { _id: video.course, active: true }

    const course = await Course.findOne( courseFilter)
    if (!course) return next(new AppError('Course not found', 404, 'NOT_FOUND'))
 
    const owns = isAdmin || await Payment.exists({ 
      user: req.user.sub,
       plan: course.plan, 
       status: { $in: ENTITLED_PAYMENT_STATUSES }, })
    if (!owns) {
      return next(new AppError('You have not purchased the plan that unlocks this video', 403, 'NOT_ENTITLED'))
    }
 
    req.video = video
    req.course = course
    next()
  } catch (err) {
    next(err)
  }
}
 