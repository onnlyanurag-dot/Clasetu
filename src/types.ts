export interface InstituteSettings {
  name: string;
  logo: string;
  address: string;
  contact: string;
  phone?: string;
}

/**
 * Layer 1: institutes/{ownerUid}
 * Document ID = owner's Firebase Auth UID.
 * Never store whatsappConfig or accessToken here.
 */
export interface InstituteDoc {
  instituteId: string;
  name: string;
  phone: string;
  createdAt?: any;
  updatedAt?: any;
  billingModel?: string;
  isSmsEnabled?: boolean;
  isSubscribed?: boolean;
  isWhatsAppEnabled?: boolean;
  smsSent?: number;
  whatsappSent?: number;
}

/**
 * Layer 4: students/{studentId}
 */
export interface Student {
  id: string;
  docId?: string;
  instituteId?: string;
  batchId: string | null;
  serialNo?: number | string;
  name: string;
  parentMobile: string;
  status: "active" | "inactive" | "ACTIVE" | "ARCHIVED" | "READY_TO_TRANSFER";
  // Optional UI fields
  parentName: string;
  alternateMobile: string;
  grade: string;
  schoolName: string;
  schoolTiming: string;
  preferredTuitionTiming: string;
  reasonForPreferredTiming: string;
  subjects: string[];
  admissionDate: string;
  feesAmount: number;
  feesPlan: "quarterly" | "half-yearly";
  gradeLevel?: string;
  totalFees?: number;
  totalFee?: number;
  paymentTerms?: "quarterly" | "half-yearly" | string;
  paidAmount?: number;
  pendingFee?: number;
  createdAt?: any;
  updatedAt?: any;
  deleted_status?: number;
  isDeleted?: boolean;
  deletedAt?: any;
  class?: string;
  classLevel?: string;
}

export interface TransferLog {
  transfer_id: string;
  student_unique_code: string;
  from_institute_id: string;
  to_institute_id: string | null;
  transfer_pin: string;
  log_status: "PENDING" | "ACCEPTED" | "CANCELLED";
  created_at: any;
}

/**
 * Layer 2: batches/{batchId}
 */
export interface Batch {
  id: string;
  instituteId?: string;
  name: string;
  timings?: string;
  createdAt?: any;
  // Optional UI fields
  startTime: string;
  endTime: string;
  capacity: number;
  days: string[];
  assignedTeacherIds?: string[];
  targetGrade?: string;
  targetClass?: string;
  class?: string;
  classLevel?: string;
}

/**
 * Layer 3: teachers/{teacherUid}
 * Document ID = teacher's Firebase Auth UID.
 * Never store a password field in Firestore.
 */
export interface Teacher {
  id: string; // teacher's Firebase Auth UID
  instituteId: string;
  name: string;
  email: string;
  assignedBatches: string[];
  role?: "teacher" | "TEACHER" | string;
  createdAt?: string;
  createdByAdminEmail?: string;
  createdByAdminUid?: string;
}

/**
 * Layer 5: attendance/{recordId}
 * Status strictly 'Present' | 'Absent' | 'Late'
 */
export type AttendanceStatus = "Present" | "Absent" | "Late";

export interface AttendanceRecord {
  id?: string;
  instituteId?: string;
  batchId?: string;
  date: string;
  studentId: string;
  status: AttendanceStatus;
}

/**
 * Layer 6: fees/{feeId}
 * amount must be > 0
 */
export interface FeeInstallment {
  id: string;
  instituteId?: string;
  studentId: string;
  studentName?: string;
  totalFee?: number;
  paymentTerms?: string;
  installmentNumber: number;
  amount: number;
  dueAmount?: number;
  pendingAmount?: number;
  dueDate: string;
  status: "Paid" | "Partially Paid" | "Unpaid";
  paidAmount: number;
  paymentDate?: string;
}

export interface Notice {
  id: string;
  title: string;
  body: string;
  recipientType: "All Students" | "All Parents" | "Selected Students";
  recipients: string[];
  sentAt: string;
  status: "Delivered" | "Failed";
  medium?: "WhatsApp" | "SMS";
}

export interface NotificationLog {
  id: string;
  studentId: string;
  type: "absent_alert" | "fee_reminder" | "notice";
  recipientMobile: string;
  text: string;
  sentAt: string;
  status: "Sent" | "Blocked" | "Delivered" | "Failed" | string;
  medium?: "WhatsApp" | "SMS";
}

export interface TransferRequest {
  id: string;
  student_code: string;
  student_name: string;
  student_phone: string;
  from_institute_id: string;
  to_institute_id: string;
  request_status: "PENDING" | "APPROVED" | "REJECTED";
  created_at: any;
}

