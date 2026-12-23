import React, { useState, useEffect, useCallback } from "react";
import Cropper, { Area } from 'react-easy-crop';
import { 
  Settings, 
  FileSpreadsheet, 
  CheckSquare, 
  MapPin, 
  PhoneCall, 
  Coins, 
  Clock, 
  RefreshCw, 
  CheckCircle2, 
  QrCode,
  ArrowDownToLine,
  Lock,
  Unlock,
  AlertTriangle,
  Trash2,
  Download,
  Upload,
  Save
} from "lucide-react";
import { InstituteSettings, Teacher, Student, Batch, FeeInstallment, AttendanceRecord } from "../types";
import { doc, setDoc, updateDoc, deleteDoc, serverTimestamp, collection, query, where, getDocs, onSnapshot, writeBatch } from "firebase/firestore";
import { signInWithEmailAndPassword, sendPasswordResetEmail, createUserWithEmailAndPassword, signOut } from "firebase/auth";
import { auth, db, secondaryAuth } from "../firebase";
import { authFetch, safeCell } from "../utils";

interface ReportsSettingsViewProps {
  settings: InstituteSettings;
  onUpdateSettings: (s: InstituteSettings) => Promise<any>;
  teachers: Teacher[];
  onAddTeacherState: (t: Teacher) => void;
  onUpdateTeacherState?: (t: Teacher) => void;
  onDeleteTeacherState?: (id: string) => void;
  batches: Batch[];
  students: Student[];
  installments?: FeeInstallment[];
  attendance?: AttendanceRecord[];
  onResetAllStudentData?: () => void;
  isSubscribed?: boolean;
  onSubscriptionBlocked?: () => void;
}

const createImage = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener('load', () => resolve(image));
    image.addEventListener('error', (error) => reject(error));
    image.setAttribute('crossOrigin', 'anonymous');
    image.src = url;
  });

export async function getCroppedImg(imageSrc: string, pixelCrop: Area): Promise<string> {
  const image = await createImage(imageSrc);
  const canvas = document.createElement('canvas');
  canvas.width = pixelCrop.width;
  canvas.height = pixelCrop.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return "";
  ctx.drawImage(
    image,
    pixelCrop.x,
    pixelCrop.y,
    pixelCrop.width,
    pixelCrop.height,
    0,
    0,
    pixelCrop.width,
    pixelCrop.height
  );
  return canvas.toDataURL('image/jpeg');
}

export default function ReportsSettingsView({
  settings,
  onUpdateSettings,
  teachers = [],
  onAddTeacherState,
  onUpdateTeacherState,
  onDeleteTeacherState,
  batches = [],
  students = [],
  installments = [],
  attendance = [],
  onResetAllStudentData,
  isSubscribed = true,
  onSubscriptionBlocked
}: ReportsSettingsViewProps) {
  
  // Navigation tabs state
  const [subTab, setSubTab] = useState<"attendance_reports" | "audits" | "settings">("attendance_reports");

  // Historical Attendance Desk state
  interface RootAttendanceDoc {
    id: string;
    instituteId: string;
    batchId: string;
    batchName: string;
    date: string;
    records: {
      studentId: string;
      studentName: string;
      status: "Present" | "Absent" | "Late";
    }[];
  }

  const [attendanceDocs, setAttendanceDocs] = useState<RootAttendanceDoc[]>([]);
  const [fetchingDocs, setFetchingDocs] = useState(false);
  const [fetchError, setFetchError] = useState("");

  const [selectedBatchId, setSelectedBatchId] = useState<string>("");
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [refreshCounter, setRefreshCounter] = useState(0);

  const loadHistoricalAttendance = async () => {
    setRefreshCounter((prev) => prev + 1);
  };

  useEffect(() => {
    const user = auth.currentUser;
    if (!user) {
      setFetchError("Please log in to query administrative attendance reports.");
      return;
    }

    setFetchingDocs(true);
    setFetchError("");

    const attendanceRef = collection(db, "attendance");
    let q = query(attendanceRef, where("instituteId", "==", user.uid));
    
    if (selectedBatchId) {
      q = query(
        attendanceRef, 
        where("instituteId", "==", user.uid), 
        where("batchId", "==", selectedBatchId)
      );
    }

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const normalizeStatus = (raw: any): "Present" | "Absent" | "Late" => {
        const s = String(raw || "").trim().toLowerCase();
        if (s === "absent" || s === "a") return "Absent";
        if (s === "late" || s === "l" || s === "leave") return "Late";
        return "Present";
      };

      const grouped = new Map<string, RootAttendanceDoc>();
      snapshot.docs.forEach((docItem) => {
        const data = docItem.data();
        const date = String(data.date || "");
        const batchId = String(data.batchId || "");
        const batchName = String(data.batchName || batches.find((b) => b.id === batchId)?.name || "");
        const groupKey = `${batchId}_${date}`;

        if (!grouped.has(groupKey)) {
          grouped.set(groupKey, {
            id: docItem.id,
            instituteId: String(data.instituteId || ""),
            batchId,
            batchName,
            date,
            records: []
          });
        }
        const entry = grouped.get(groupKey)!;

        // Flat 6-layer schema doc: { instituteId, batchId, studentId, date, status }
        if (data.studentId && !data.records) {
          const st = students.find((s) => s.id === data.studentId);
          entry.records.push({
            studentId: String(data.studentId),
            studentName: st?.name || String(data.studentName || data.studentId),
            status: normalizeStatus(data.status)
          });
        } else if (Array.isArray(data.records)) {
          data.records.forEach((r: any) => {
            if (r && typeof r === "object") {
              entry.records.push({
                studentId: r.studentId || "",
                studentName: r.studentName || "",
                status: normalizeStatus(r.status)
              });
            }
          });
        } else if (data.records && typeof data.records === "object") {
          Object.entries(data.records).forEach(([key, val]: [string, any]) => {
            if (val && typeof val === "object") {
              entry.records.push({
                studentId: val.studentId || key,
                studentName: val.studentName || val.name || "",
                status: normalizeStatus(val.status)
              });
            } else {
              entry.records.push({
                studentId: key,
                studentName: "",
                status: normalizeStatus(val)
              });
            }
          });
        }
      });

      const docsList: RootAttendanceDoc[] = Array.from(grouped.values());
      // Sort by date descending
      docsList.sort((a, b) => b.date.localeCompare(a.date));
      setAttendanceDocs(docsList);
      setFetchingDocs(false);
    }, (err: any) => {
      console.error("Error with real-time reports listener:", err);
      setFetchError("Failed to observe live changes: " + err.message);
      setFetchingDocs(false);
    });

    return () => {
      unsubscribe();
    };
  }, [selectedBatchId, refreshCounter]);

  // auto select first report if loaded and none is active
  useEffect(() => {
    if (attendanceDocs.length > 0) {
      if (!selectedBatchId) {
        setSelectedBatchId(attendanceDocs[0].batchId);
      }
      if (!selectedDate) {
        setSelectedDate(attendanceDocs[0].date);
      }
    }
  }, [attendanceDocs]);

  // Aggregate unique dates from loaded docs
  const availableDates = Array.from(new Set<string>((attendanceDocs || []).map((doc) => doc.date))).sort((a, b) => b.localeCompare(a));

  const activeReportDoc = attendanceDocs?.find(
    (d) => d.batchId === selectedBatchId && d.date === selectedDate
  );

  const handleDownloadCSVReport = () => {
    if (!activeReportDoc) return;

    const batchObj = batches.find((b) => b.id === activeReportDoc.batchId);
    const rawBatchName = (batchObj ? batchObj.name : activeReportDoc.batchName) || "Unknown_Batch";
    
    // safe clean name
    const sanitizedBatchName = String(rawBatchName).replace(/[^a-zA-Z0-9_\-]/g, "_");
    const fileName = `Attendance_Report_${sanitizedBatchName}_${activeReportDoc.date}.csv`;

    const headers = ["Student ID", "Student Name", "Status", "Date", "Batch Code"];
    const rows = (activeReportDoc.records || []).map((r) => [
      safeCell(r.studentId),
      safeCell(r.studentName || ""),
      safeCell(r.status),
      safeCell(activeReportDoc.date),
      safeCell(activeReportDoc.batchId)
    ]);

    const csvContent = [
      headers.map(safeCell).join(","),
      ...rows.map((row) => row.join(","))
    ].join("\n");

    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", fileName);
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Settings edit state
  const [name, setName] = useState(settings.name);
  const [logo, setLogo] = useState(settings.logo);
  const [address, setAddress] = useState(settings.address);
  const [contact, setContact] = useState(settings.contact);

  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState("");
  const [showResetLogoConfirm, setShowResetLogoConfirm] = useState(false);
  const [pendingLogo, setPendingLogo] = useState<string | null>(null);
  const [showAdjustmentModal, setShowAdjustmentModal] = useState(false);
  const [crop, setCrop] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);

  // Teacher creation state (no plaintext password ever collected or stored)
  const [tName, setTName] = useState("");
  const [tEmail, setTEmail] = useState("");
  const [tAssignedBatches, setTAssignedBatches] = useState<string[]>([]);
  const [tLoading, setTLoading] = useState(false);
  const [tSuccess, setTSuccess] = useState("");
  const [tError, setTError] = useState("");

  // Teacher batch assignment editor state
  const [selectedTeacher, setSelectedTeacher] = useState<Teacher | null>(null);
  const [editAssignedBatches, setEditAssignedBatches] = useState<string[]>([]);
  const [editTeacherLoading, setEditTeacherLoading] = useState(false);
  const [editTeacherSuccess, setEditTeacherSuccess] = useState("");
  const [editTeacherError, setEditTeacherError] = useState("");

  // Password reset email status per teacher
  const [resetEmailLoading, setResetEmailLoading] = useState<{ [id: string]: boolean }>({});
  const [resetEmailStatus, setResetEmailStatus] = useState<{ [id: string]: { type: "success" | "error"; message: string } }>({});

  // Teacher deletion state
  const [teacherToDelete, setTeacherToDelete] = useState<Teacher | null>(null);
  const [isDeletingTeacher, setIsDeletingTeacher] = useState(false);
  const [deleteTeacherError, setDeleteTeacherError] = useState("");

  // --- END OF ACADEMIC YEAR RESET STATES & HANDLERS ---
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [ownerEmail, setOwnerEmail] = useState("");
  const [ownerPassword, setOwnerPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  
  const [isExcelExported, setIsExcelExported] = useState(false);
  const [isBackupVerified, setIsBackupVerified] = useState(false);
  const [deleteConfirmationText, setDeleteConfirmationText] = useState("");
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [resetSuccessMsg, setResetSuccessMsg] = useState("");

  // Background scroll lock effect when selected teacher or delete modal is active
  useEffect(() => {
    if (selectedTeacher || showDeleteModal || teacherToDelete) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [selectedTeacher, showDeleteModal, teacherToDelete]);

  const handleUnlockSystem = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    setAuthLoading(true);
    try {
      // Re-authenticate with owner credentials
      await signInWithEmailAndPassword(auth, ownerEmail, ownerPassword);
      setIsUnlocked(true);
      setAuthError("");
    } catch (err: any) {
      console.error("Owner unlock verification failed:", err);
      setAuthError(err.message || "Invalid Owner Credentials. Please try again.");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleExportSortedClassWiseExcel = () => {
    if (students.length === 0) {
      alert("No student data available to export.");
      return;
    }

    const studentsByClass: { [key: string]: Student[] } = {};
    students.forEach((s) => {
      const className = s.gradeLevel || s.grade || s.class || s.classLevel || "Unassigned Class";
      if (!studentsByClass[className]) {
        studentsByClass[className] = [];
      }
      studentsByClass[className].push(s);
    });

    const sortedClasses = Object.keys(studentsByClass).sort((a, b) => 
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );

    const csvRows: string[][] = [];

    // Metadata/Header
    csvRows.push([`"INSTITUTE NAME: ${settings.name || "ClasSetu Premium Coaching"}"`]);
    csvRows.push([`"EXCEL EXPORT COMPLETED AT: ${new Date().toLocaleString()}"`]);
    csvRows.push([]); // Spacer

    sortedClasses.forEach((className) => {
      // Class Header Section
      csvRows.push([`--- CLASS: ${className.toUpperCase()} ---`]);
      
      // Column headers for this class
      csvRows.push([
        "Student ID",
        "Student Name",
        "Parent Name",
        "Parent WhatsApp Mobile",
        "Alternate Contact",
        "School Name",
        "Admission Date",
        "Total Academic Fees (₹)",
        "Payment Plan",
        "Status"
      ]);

      // Students sorted within class by name ascending
      const classStudents = [...studentsByClass[className]].sort((a, b) => 
        a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
      );
      classStudents.forEach((s) => {
        csvRows.push([
          s.id,
          s.name,
          s.parentName,
          s.parentMobile,
          s.alternateMobile || "N/A",
          s.schoolName || "N/A",
          s.admissionDate || "N/A",
          (s.totalFees || s.feesAmount || 0).toString(),
          s.feesPlan || "quarterly",
          s.status || "active"
        ]);
      });

      csvRows.push([]); // Empty separator row after each class group
    });

    const csvContent = csvRows
      .map((row) => {
        if (row.length === 0) return "";
        return row.map((val) => safeCell(val)).join(",");
      })
      .join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `${(settings.name || "institute").toLowerCase().replace(/\s+/g, "_")}_full_students_roster_classwise.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    setIsExcelExported(true);
  };

  const handlePermanentlyResetSystem = async () => {
    if (isSubscribed === false) {
      onSubscriptionBlocked?.();
      setShowDeleteModal(false);
      return;
    }
    if (!isBackupVerified) {
      setDeleteError("Please confirm backup verification by checking the checkbox.");
      return;
    }
    const isConfirmed = deleteConfirmationText.trim().replace(/\s+/g, " ").toUpperCase() === "DELETE ALL";
    if (!isConfirmed) {
      setDeleteError("Please type 'DELETE ALL' to confirm execution.");
      return;
    }
    setIsDeleting(true);
    setDeleteError("");
    try {
      const user = auth.currentUser;
      if (!user) {
        throw new Error("No active authenticated user session found.");
      }
      
      // Bulk update student documents to deleted_status = 1 (soft-delete)
      const studentsQuery = query(collection(db, "students"), where("instituteId", "==", user.uid));
      const studentsSnap = await getDocs(studentsQuery);
      
      const studentDocIds = new Set<string>();
      for (const studentDoc of studentsSnap.docs) {
        studentDocIds.add(studentDoc.id);
      }
      for (const s of students) {
        if (s.id) {
          studentDocIds.add(s.id);
        }
      }

      if (studentDocIds.size > 0) {
        const chunks: string[][] = [];
        const allIds = Array.from(studentDocIds);
        for (let i = 0; i < allIds.length; i += 400) {
          chunks.push(allIds.slice(i, i + 400));
        }
        for (const chunk of chunks) {
          const batch = writeBatch(db);
          for (const sid of chunk) {
            batch.update(doc(db, "students", sid), {
              deleted_status: 1
            });
          }
          await batch.commit();
        }
      }

      // Clear fees collection records for this institute
      try {
        const feesQuery = query(collection(db, "fees"), where("instituteId", "==", user.uid));
        const feesSnap = await getDocs(feesQuery);
        if (!feesSnap.empty) {
          const feeIds = feesSnap.docs.map((d) => d.id);
          for (let i = 0; i < feeIds.length; i += 400) {
            const feeBatch = writeBatch(db);
            for (const fid of feeIds.slice(i, i + 400)) {
              feeBatch.delete(doc(db, "fees", fid));
            }
            await feeBatch.commit();
          }
        }
      } catch (feeErr) {
        console.warn("Could not batch clear fees collection:", feeErr);
      }

      // Clear attendance collection records for this institute
      try {
        const attendanceQuery = query(collection(db, "attendance"), where("instituteId", "==", user.uid));
        const attendanceSnap = await getDocs(attendanceQuery);
        if (!attendanceSnap.empty) {
          const attChunks: string[][] = [];
          const allAttIds = attendanceSnap.docs.map(d => d.id);
          for (let i = 0; i < allAttIds.length; i += 400) {
            attChunks.push(allAttIds.slice(i, i + 400));
          }
          for (const chunk of attChunks) {
            const attBatch = writeBatch(db);
            for (const docId of chunk) {
              attBatch.delete(doc(db, "attendance", docId));
            }
            await attBatch.commit();
          }
        }
      } catch (attErr) {
        console.warn("Could not batch clear attendance collection:", attErr);
      }

      // Reset states locally in App.tsx using prop callback
      if (onResetAllStudentData) {
        onResetAllStudentData();
      }

      setResetSuccessMsg("System successfully reset! All active students have been archived, instantly clearing the dashboard while preserving records.");
      setShowDeleteModal(false);
      setDeleteConfirmationText("");
      setIsBackupVerified(false);
      setIsUnlocked(false); // Relock
      setIsExcelExported(false); // Reset export status
    } catch (err: any) {
      console.error("System reset failed:", err);
      setDeleteError(err.message || "An error occurred during resetting. Please try again.");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCreateTeacherSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubscribed === false) {
      onSubscriptionBlocked?.();
      return;
    }

    const ownerUser = auth.currentUser;
    if (!ownerUser) {
      setTError("You must be signed in as the Institute Owner to create teacher accounts.");
      return;
    }

    const cleanName = tName.trim();
    const cleanEmail = tEmail.trim().toLowerCase();
    if (cleanName.length < 2 || !cleanEmail) {
      setTError("Please enter a valid teacher name and email address.");
      return;
    }

    setTLoading(true);
    setTError("");
    setTSuccess("");

    let createdSecondaryUser: import("firebase/auth").User | null = null;
    try {
      // Generate a strong CSPRNG one-time password (never displayed, never stored in Firestore)
      const randomBytes = new Uint8Array(24);
      window.crypto.getRandomValues(randomBytes);
      const tempPassword =
        Array.from(randomBytes, (b) => b.toString(16).padStart(2, "0")).join("") + "!Aa1";

      // Create the teacher Auth account on the Secondary app so the Institute Owner stays signed in
      const userCred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, tempPassword);
      createdSecondaryUser = userCred.user;
      const teacherUid = userCred.user.uid;
      const createdAtIso = new Date().toISOString();

      // Layer 3: teachers/{teacherUid} — Doc ID MUST be Auth UID, NEVER store password
      await setDoc(doc(db, "teachers", teacherUid), {
        instituteId: ownerUser.uid,
        name: cleanName,
        email: cleanEmail,
        assignedBatches: Array.isArray(tAssignedBatches) ? tAssignedBatches : [],
        createdAt: createdAtIso,
      });

      const createdTeacher: Teacher = {
        id: teacherUid,
        instituteId: ownerUser.uid,
        name: cleanName,
        email: cleanEmail,
        assignedBatches: Array.isArray(tAssignedBatches) ? tAssignedBatches : [],
        createdAt: createdAtIso,
        role: "teacher",
      };
      onAddTeacherState(createdTeacher);

      // Dispatch Firebase Auth password reset email so the teacher sets their own password securely
      let resetNote = "";
      try {
        await sendPasswordResetEmail(secondaryAuth, cleanEmail);
        resetNote = " A password setup link has been sent to their email.";
      } catch (resetErr: any) {
        resetNote = ` (Could not auto-send reset email: ${resetErr.message}. Use 'Send Reset Link' button.)`;
      }

      setTSuccess(`Teacher "${cleanName}" created with Auth UID (${teacherUid}).${resetNote}`);
      setTName("");
      setTEmail("");
      setTAssignedBatches([]);
    } catch (err: any) {
      // Roll back orphaned Auth user if Firestore write failed after account creation
      if (createdSecondaryUser) {
        await createdSecondaryUser.delete().catch(() => {});
      }
      console.error("Failed to register teacher sub-account:", err);
      if (err?.code === "auth/email-already-in-use") {
        setTError("An account with this email already exists in Firebase Auth.");
      } else if (err?.code === "auth/invalid-email") {
        setTError("Please enter a valid email address.");
      } else {
        setTError(err.message || "An unexpected error occurred during teacher registration.");
      }
    } finally {
      // Always sign out the Secondary auth instance so no teacher session lingers
      await signOut(secondaryAuth).catch(() => {});
      setTLoading(false);
    }
  };

  const handleSendResetEmail = async (teacher: Teacher) => {
    setResetEmailLoading((prev) => ({ ...prev, [teacher.id]: true }));
    try {
      await sendPasswordResetEmail(auth, teacher.email);
      setResetEmailStatus((prev) => ({
        ...prev,
        [teacher.id]: { type: "success", message: `Reset link sent to ${teacher.email}` },
      }));
      setTimeout(() => {
        setResetEmailStatus((prev) => {
          const next = { ...prev };
          delete next[teacher.id];
          return next;
        });
      }, 5000);
    } catch (err: any) {
      setResetEmailStatus((prev) => ({
        ...prev,
        [teacher.id]: { type: "error", message: err.message || "Failed to send reset link" },
      }));
    } finally {
      setResetEmailLoading((prev) => ({ ...prev, [teacher.id]: false }));
    }
  };

  const handleSettingsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubscribed === false) {
      onSubscriptionBlocked?.();
      return;
    }
    setLoading(true);
    setSuccess("");
    try {
      await onUpdateSettings({ name, logo, address, contact });
      setSuccess("Institute configurations updated successfully!");
      setTimeout(() => setSuccess(""), 4000);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const triggerCSVDownload = (fileName: string, csvRows: (string | number)[][]) => {
    const csvContent = csvRows
      .map((row) => {
        if (row.length === 0) return "";
        return row.map((val) => safeCell(val)).join(",");
      })
      .join("\n");

    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", fileName);
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadCSV = (type: "attendance" | "fees" | "general") => {
    try {
      const sanitizedInstName = (settings.name || "institute").toLowerCase().replace(/[^a-zA-Z0-9_-]/g, "_");
      const todayStr = new Date().toISOString().split("T")[0];
      const activeStudents = (students || []).filter((s) => s.deleted_status !== 1);
      const studentMap = new Map(activeStudents.map((s) => [s.id, s]));
      const batchMap = new Map((batches || []).map((b) => [b.id, b]));

      if (type === "attendance") {
        const rows: (string | number)[][] = [
          ["Date", "Student ID", "Student Name", "Class / Grade", "Batch", "Parent Name", "Parent WhatsApp Mobile", "Attendance Status"]
        ];

        if (attendanceDocs && attendanceDocs.length > 0) {
          const sortedDocs = [...attendanceDocs].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
          sortedDocs.forEach((docItem) => {
            const docDate = docItem.date || todayStr;
            const batchName = docItem.batchName || batchMap.get(docItem.batchId)?.name || "Unassigned";
            (docItem.records || []).forEach((rec) => {
              const student = studentMap.get(rec.studentId);
              const studentName = student?.name || rec.studentName || "Student " + rec.studentId;
              const studentClass = student?.class || student?.grade || "-";
              const parentName = student?.parentName || "-";
              const parentMobile = student?.parentMobile || "-";
              rows.push([
                docDate,
                rec.studentId,
                studentName,
                studentClass,
                batchName,
                parentName,
                parentMobile,
                rec.status
              ]);
            });
          });
        } else if (attendance && attendance.length > 0) {
          const sortedAttendance = [...attendance].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
          sortedAttendance.forEach((rec) => {
            const student = studentMap.get(rec.studentId);
            const studentName = student?.name || "Student " + rec.studentId;
            const studentClass = student?.class || student?.grade || "-";
            const batchName = student?.batchId ? (batchMap.get(student.batchId)?.name || "Unassigned") : "Unassigned";
            const parentName = student?.parentName || "-";
            const parentMobile = student?.parentMobile || "-";
            rows.push([
              rec.date || todayStr,
              rec.studentId,
              studentName,
              studentClass,
              batchName,
              parentName,
              parentMobile,
              rec.status
            ]);
          });
        } else {
          rows.push([todayStr, "-", "No attendance records recorded yet", "-", "-", "-", "-", "-"]);
        }

        triggerCSVDownload(`${sanitizedInstName}_daily_attendance_audit_${todayStr}.csv`, rows);
        setSuccess("Daily Attendance Audit Log exported successfully!");
        setTimeout(() => setSuccess(""), 4000);

      } else if (type === "fees") {
        const rows: (string | number)[][] = [
          [
            "Student ID",
            "Student Name",
            "Class / Grade",
            "Batch Name",
            "Parent WhatsApp Mobile",
            "Parent Name",
            "Fee Plan",
            "Installment #",
            "Due Date",
            "Installment Amount (INR)",
            "Paid Amount (INR)",
            "Outstanding Balance (INR)",
            "Payment Status",
            "Payment Date"
          ]
        ];

        const activeInstallments = (installments || []).filter((inst) => studentMap.has(inst.studentId));

        if (activeStudents.length === 0) {
          rows.push(["-", "No active students enrolled in current session", "-", "-", "-", "-", "-", "-", "-", 0, 0, 0, "-", "-"]);
        } else {
          activeStudents.forEach((student) => {
            const studentInsts = activeInstallments
              .filter((i) => i.studentId === student.id)
              .sort((a, b) => a.installmentNumber - b.installmentNumber);

            const studentBatch = student.batchId ? (batchMap.get(student.batchId)?.name || "Unassigned") : "Unassigned";
            const studentClass = student.class || student.grade || "N/A";

            if (studentInsts.length > 0) {
              studentInsts.forEach((inst) => {
                const balance = Math.max(0, (inst.amount || 0) - (inst.paidAmount || 0));
                let statusLabel = inst.status;
                if (balance === 0 && (inst.amount || 0) > 0) {
                  statusLabel = "Paid";
                } else if (inst.paidAmount > 0) {
                  statusLabel = "Partially Paid";
                } else {
                  statusLabel = "Unpaid";
                }

                rows.push([
                  student.id,
                  student.name,
                  studentClass,
                  studentBatch,
                  student.parentMobile || "N/A",
                  student.parentName || "N/A",
                  student.paymentTerms || student.feesPlan || "quarterly",
                  `Installment ${inst.installmentNumber}`,
                  inst.dueDate || "-",
                  inst.amount || 0,
                  inst.paidAmount || 0,
                  balance,
                  statusLabel,
                  inst.paymentDate || (inst.paidAmount > 0 ? inst.dueDate : "-")
                ]);
              });
            } else {
              const feeAmt = Number(student.totalFee ?? student.totalFees ?? student.feesAmount ?? 0) || 0;
              rows.push([
                student.id,
                student.name,
                studentClass,
                studentBatch,
                student.parentMobile || "N/A",
                student.parentName || "N/A",
                student.feesPlan || "Full / Lump sum",
                "Standard Total",
                "-",
                feeAmt,
                0,
                feeAmt,
                "Pending Setup",
                "-"
              ]);
            }
          });
        }

        triggerCSVDownload(`${sanitizedInstName}_term_dues_payment_roster_${todayStr}.csv`, rows);
        setSuccess("Term Dues & Payment Status Roster exported successfully!");
        setTimeout(() => setSuccess(""), 4000);

      } else {
        // General Institute Revenue Ledger
        const activeInstallments = (installments || []).filter((inst) => studentMap.has(inst.studentId));
        
        const totalBilled = activeInstallments.length > 0
          ? activeInstallments.reduce((sum, inst) => sum + (inst.amount || 0), 0)
          : activeStudents.reduce((sum, s) => sum + (s.totalFees || s.feesAmount || 0), 0);
        const totalCollected = activeInstallments.reduce((sum, inst) => sum + (inst.paidAmount || 0), 0);
        const totalPending = Math.max(0, totalBilled - totalCollected);
        const recoveryRatio = totalBilled > 0 ? Math.round((totalCollected / totalBilled) * 100) : 100;

        const rows: (string | number)[][] = [
          ["=== EXECUTIVE INSTITUTE AUDIT SUMMARY ==="],
          ["Institute Name", settings.name || "ClasSetu Coaching"],
          ["Generated Date", new Date().toLocaleString("en-IN")],
          ["Institute Address", settings.address || "N/A"],
          ["Official Contact", settings.contact || "N/A"],
          ["Total Active Students", activeStudents.length],
          ["Total Defined Batches", (batches || []).length],
          ["Total Teaching Staff", (teachers || []).length],
          ["Total Revenue Billed (INR)", totalBilled],
          ["Total Revenue Realized / Collected (INR)", totalCollected],
          ["Total Outstanding Pending Fees (INR)", totalPending],
          ["Fee Collection Recovery Ratio", `${recoveryRatio}%`],
          [],
          ["=== ACTIVE BATCHES DIRECTORY ==="],
          ["Batch ID", "Batch Name", "Timings", "Max Capacity", "Assigned Students Count", "Target Class"],
          ...(batches || []).map((b) => {
            const count = activeStudents.filter((s) => s.batchId === b.id).length;
            return [
              b.id,
              b.name,
              `${b.startTime} - ${b.endTime}`,
              b.capacity || 0,
              count,
              b.targetClass || b.targetGrade || b.class || "All Grades"
            ];
          }),
          [],
          ["=== STUDENT-BY-STUDENT FINANCIAL & REGISTRATION ROSTER ==="],
          ["Student ID", "Student Name", "Class / Grade", "Assigned Batch", "Admission Date", "Parent WhatsApp Contact", "Total Fee Plan (INR)", "Total Paid (INR)", "Pending Dues (INR)", "Overall Status"],
          ...activeStudents.map((s) => {
            const studentInsts = activeInstallments.filter((i) => i.studentId === s.id);
            const studentBilled = studentInsts.length > 0
              ? studentInsts.reduce((sum, i) => sum + (i.amount || 0), 0)
              : (s.totalFees || s.feesAmount || 0);
            const studentPaid = studentInsts.reduce((sum, i) => sum + (i.paidAmount || 0), 0);
            const studentPending = Math.max(0, studentBilled - studentPaid);
            const batchName = s.batchId ? (batchMap.get(s.batchId)?.name || "Unassigned") : "Unassigned";

            return [
              s.id,
              s.name,
              s.class || s.grade || "N/A",
              batchName,
              s.admissionDate || "N/A",
              s.parentMobile || "N/A",
              studentBilled,
              studentPaid,
              studentPending,
              studentPending === 0 ? "Settled" : (studentPaid > 0 ? "Partially Paid" : "Unpaid")
            ];
          })
        ];

        if (activeStudents.length === 0) {
          rows.push(["-", "No active students enrolled", "-", "-", "-", "-", 0, 0, 0, "-"]);
        }

        triggerCSVDownload(`${sanitizedInstName}_general_revenue_ledger_${todayStr}.csv`, rows);
        setSuccess("General Institute Revenue Ledger exported successfully!");
        setTimeout(() => setSuccess(""), 4000);
      }
    } catch (err: any) {
      console.error("Error generating CSV download:", err);
      alert("Failed to export CSV: " + (err.message || "Unknown error"));
    }
  };

  return (
    <div className="space-y-8 animate-fade-in text-slate-800">
      
      {/* Title */}
      <div>
        <h2 className="font-display text-2xl font-bold text-slate-800">
          Reports Desk & Portal Settings
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Execute instant data audits, download secure excel formats, and modify school profile parameters.
        </p>
      </div>

      {/* Sub tabs navigation */}
      <div className="flex flex-wrap border-b border-slate-100 pb-px gap-2">
        <button
          onClick={() => setSubTab("attendance_reports")}
          className={`pb-3 px-4 text-xs uppercase tracking-wider font-bold border-b-2 transition-all cursor-pointer ${
            subTab === "attendance_reports"
              ? "border-emerald-600 text-emerald-800"
              : "border-transparent text-slate-400 hover:text-slate-600"
          }`}
        >
          📋 Attendance Reports Desk
        </button>
        <button
          onClick={() => setSubTab("audits")}
          className={`pb-3 px-4 text-xs uppercase tracking-wider font-bold border-b-2 transition-all cursor-pointer ${
            subTab === "audits"
              ? "border-emerald-600 text-emerald-800"
              : "border-transparent text-slate-400 hover:text-slate-600"
          }`}
        >
          📊 Audit Spreadsheets
        </button>
        <button
          onClick={() => setSubTab("settings")}
          className={`pb-3 px-4 text-xs uppercase tracking-wider font-bold border-b-2 transition-all cursor-pointer ${
            subTab === "settings"
              ? "border-emerald-600 text-emerald-800"
              : "border-transparent text-slate-400 hover:text-slate-600"
          }`}
        >
          ⚙️ Portal settings & sub-accounts
        </button>
      </div>

      {success && (
        <div className="p-4 bg-emerald-50 border-l-4 border-emerald-500 rounded-lg text-emerald-800 text-sm flex gap-2">
          <CheckCircle2 className="w-5 h-5 flex-shrink-0 text-emerald-600" />
          <span>{success}</span>
        </div>
      )}

      {/* RENDER ACTIVE TAB CORES */}

      {subTab === "attendance_reports" && (
        <div className="space-y-6">
          {/* Top Filter and Download control block */}
          <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <h3 className="font-display font-bold text-slate-800 text-base flex items-center gap-2">
                  <span>Historical Attendance Ledger</span>
                </h3>
                <p className="text-xs text-slate-450 mt-1">
                  Query student registers directly saved under your institute identifier.
                </p>
              </div>

              {/* Filters dropdown */}
              <div className="flex flex-wrap items-center gap-3">
                <div className="space-y-1">
                  <label className="block text-[10px] uppercase font-bold text-slate-400">Select Batch</label>
                  <select
                    value={selectedBatchId}
                    onChange={(e) => setSelectedBatchId(e.target.value)}
                    className="px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-700 text-xs font-bold min-w-[160px]"
                  >
                    <option value="">-- Choose Batch --</option>
                    {batches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name} ({b.targetClass || "General"})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-[10px] uppercase font-bold text-slate-400">Select Date</label>
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="px-4 py-1.5 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-700 text-xs font-bold font-mono min-w-[150px] cursor-pointer"
                  />
                  {availableDates.length > 0 && (
                    <div className="text-[10px] text-slate-400 mt-1 flex flex-wrap gap-1 items-center">
                      <span>Available:</span>
                      {availableDates.slice(0, 3).map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setSelectedDate(d)}
                          className={`px-1.5 py-0.5 rounded-md border text-[9px] font-bold font-mono transition-colors cursor-pointer ${
                            selectedDate === d
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                          }`}
                        >
                          {d}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-5 flex gap-1.5 ml-2">
                  <button 
                    onClick={loadHistoricalAttendance}
                    disabled={fetchingDocs}
                    className="p-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-slate-600 hover:text-slate-850 transition-colors cursor-pointer"
                    title="Refresh from Firestore"
                  >
                    <RefreshCw className={`w-4 h-4 ${fetchingDocs ? "animate-spin" : ""}`} />
                  </button>
                  
                  {activeReportDoc && (
                    <button
                      onClick={handleDownloadCSVReport}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 px-4 rounded-xl text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-sm transition-all cursor-pointer"
                    >
                      <ArrowDownToLine className="w-4 h-4" /> Download Report
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Attendance Session Statistics Banner */}
            {activeReportDoc && (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-4 p-4 bg-slate-50 rounded-2xl border border-slate-100 text-slate-800">
                <div className="p-3 bg-white rounded-xl border border-slate-100">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider font-sans">Total Enrolled</span>
                  <span className="text-lg font-black text-slate-850 font-mono">{activeReportDoc.records.length}</span>
                </div>
                <div className="p-3 bg-white rounded-xl border border-slate-100">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider font-sans">Present Count</span>
                  <span className="text-lg font-black text-emerald-600 font-mono">
                    {activeReportDoc.records.filter((r) => r.status === "Present").length}
                  </span>
                </div>
                <div className="p-3 bg-white rounded-xl border border-slate-100">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider font-sans">Absent Count</span>
                  <span className="text-lg font-black text-rose-600 font-mono">
                    {activeReportDoc.records.filter((r) => r.status === "Absent").length}
                  </span>
                </div>
                <div className="p-3 bg-white rounded-xl border border-slate-100">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider font-sans">Late Count</span>
                  <span className="text-lg font-black text-amber-600 font-mono">
                    {activeReportDoc.records.filter((r) => r.status === "Late").length}
                  </span>
                </div>
                <div className="p-3 bg-white rounded-xl border border-slate-100">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider font-sans">Present Rate</span>
                  <span className="text-lg font-black text-indigo-600 font-mono">
                    {activeReportDoc.records.length > 0 
                      ? `${Math.round((activeReportDoc.records.filter((r) => r.status === "Present").length / activeReportDoc.records.length) * 100)}%`
                      : "0%"}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Table display */}
          <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden p-6 space-y-4">
            {fetchingDocs ? (
              <div className="text-center py-20 space-y-4">
                <RefreshCw className="w-10 h-10 animate-spin text-emerald-600 mx-auto" />
                <p className="text-sm text-slate-500 font-bold font-display">Reaching Firestore servers, pulling registers logs...</p>
              </div>
            ) : fetchError ? (
              <div className="p-4 bg-rose-50 border-l-4 border-rose-500 rounded-xl text-rose-800 text-xs font-semibold">
                {fetchError}
              </div>
            ) : activeReportDoc ? (
              <div className="space-y-4">
                <div className="flex justify-between items-center px-1">
                  <h4 className="font-display font-bold text-sm text-slate-800 tracking-tight">
                    Attendance Marked Records ({activeReportDoc.records.length} students)
                  </h4>
                  <span className="text-[10px] font-mono text-slate-400 uppercase font-bold">
                    Doc ID: {activeReportDoc.id}
                  </span>
                </div>

                <div className="border border-slate-100 rounded-2xl overflow-hidden shadow-sm">
                  <table className="w-full text-left border-collapse bg-white">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-100 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                        <th className="py-3 px-5">Student ID</th>
                        <th className="py-3 px-5">Student Name</th>
                        <th className="py-3 px-5 text-center">Status</th>
                        <th className="py-3 px-5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs font-semibold text-slate-700">
                      {activeReportDoc?.records?.map((r) => {
                        const matchingStudent = students.find((s) => s.id === r.studentId);
                        const displayStudentName = matchingStudent?.name || r.studentName || r.studentId;
                        const mobile = matchingStudent?.parentMobile || matchingStudent?.alternateMobile || "";
                        const cleanNumber = mobile.replace(/[^0-9]/g, "");
                        const formattedPhone = cleanNumber.length === 10 ? `91${cleanNumber}` : cleanNumber;
                        const liveBatchName = batches.find((b) => b.id === activeReportDoc?.batchId)?.name || activeReportDoc?.batchName || 'classes';
                        const msg = `Respected Parent, your child ${displayStudentName} was marked ABSENT for batch ${liveBatchName} on ${selectedDate}. Kindly reply with the reason for absence.`;
                        const waLink = `https://wa.me/${formattedPhone}?text=${encodeURIComponent(msg)}`;

                        return (
                          <tr key={r.studentId} className="hover:bg-slate-50/50 transition-colors">
                            <td className="py-3 px-5 font-mono text-slate-450">{r.studentId}</td>
                            <td className="py-3 px-5 font-extrabold text-slate-800">{displayStudentName}</td>
                            <td className="py-3 px-5 text-center">
                              <span className={`px-3 py-1 rounded-full text-[10px] font-extrabold uppercase ${
                                r.status === "Present"
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-100"
                                  : r.status === "Late"
                                  ? "bg-amber-50 text-amber-700 border border-amber-100"
                                  : "bg-rose-50 text-rose-700 border border-rose-100"
                              }`}>
                                {r.status}
                              </span>
                            </td>
                            <td className="py-3 px-5 text-right">
                              {r.status === "Absent" && mobile ? (
                                <a
                                  href={waLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-bold inline-flex items-center gap-1 shadow-xs transition-all cursor-pointer"
                                  title="WhatsApp Parent"
                                >
                                  💬 WhatsApp Parent
                                </a>
                              ) : (
                                <span className="text-[10px] text-slate-300 font-mono">-</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="text-center py-16 space-y-4 flex flex-col items-center">
                <div className="w-16 h-16 bg-slate-50 text-slate-350 rounded-full flex items-center justify-center text-3xl shadow-inner border border-slate-100">
                  📬
                </div>
                <div>
                  <h4 className="font-bold text-slate-700 text-sm">No historical attendance records matches selection</h4>
                  <p className="text-xs text-slate-450 max-w-md mx-auto mt-1 leading-relaxed">
                    {attendanceDocs.length === 0 
                      ? "No records found in the 'attendance' collection yet. When attendance is marked from the Attendance section, registers will appear here." 
                      : "Please select an available Batch and Date combination from the dropdown filters above to load marked student rosters."}
                  </p>
                </div>

                {attendanceDocs.length > 0 && (
                  <div className="w-full max-w-md pt-4 text-left">
                    <span className="block text-[10px] uppercase font-bold text-slate-400 tracking-wider mb-2 text-center">Available Sessions in DB:</span>
                    <div className="flex flex-wrap gap-2 justify-center max-h-[140px] overflow-y-auto p-1.5 border border-slate-100 rounded-2xl bg-slate-50/50">
                      {attendanceDocs.map((doc) => (
                        <button
                          key={doc.id}
                          onClick={() => {
                            setSelectedBatchId(doc.batchId);
                            setSelectedDate(doc.date);
                          }}
                          className="bg-white hover:bg-emerald-50 border border-slate-200 hover:border-emerald-250 rounded-lg px-2.5 py-1 text-[10px] font-bold text-slate-700 flex items-center gap-1 transition-all cursor-pointer"
                        >
                          📅 {doc.date} | {doc.batchName || doc.batchId}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === "audits" && (
        <div className="space-y-6">
          <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-6">
          <div className="flex justify-between items-center pb-2 border-b">
            <h3 className="font-display font-medium text-base text-slate-800 flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-emerald-600" /> Data Export & Reporting
            </h3>
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">
            Generate comprehensive CSV reports for analysis in Microsoft Excel, Google Sheets, or Apple Numbers.
          </p>

          <div className="space-y-4 pt-2">
            
            {/* Daily Mark List */}
            <div className="p-4 bg-slate-50 hover:bg-slate-100/50 rounded-2xl border border-slate-100 flex items-center justify-between transition-colors">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-indigo-50 text-indigo-700 rounded-xl flex items-center justify-center font-bold text-lg">
                  📝
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-800">Daily Attendance Audit Log</h4>
                  <p className="text-xs text-slate-400">Date-wise student registers, parent contact status, present ratios.</p>
                </div>
              </div>
              <button 
                onClick={() => handleDownloadCSV("attendance")}
                className="bg-white hover:bg-slate-50 border p-2 rounded-xl text-slate-650 hover:text-emerald-700 transition-all cursor-pointer shadow-sm flex items-center gap-1.5 text-xs font-bold"
              >
                <ArrowDownToLine className="w-4 h-4" /> CSV
              </button>
            </div>

            {/* Billings Log */}
            <div className="p-4 bg-slate-50 hover:bg-slate-100/50 rounded-2xl border border-slate-100 flex items-center justify-between transition-colors">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-emerald-50 text-emerald-700 rounded-xl flex items-center justify-center font-bold text-lg">
                  💰
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-800">Term Dues & Payment Status Roster</h4>
                  <p className="text-xs text-slate-400">Installment bills split records, historical cash deposits, outstanding receipts totals.</p>
                </div>
              </div>
              <button 
                onClick={() => handleDownloadCSV("fees")}
                className="bg-white hover:bg-slate-50 border p-2 rounded-xl text-slate-650 hover:text-emerald-700 transition-all cursor-pointer shadow-sm flex items-center gap-1.5 text-xs font-bold"
              >
                <ArrowDownToLine className="w-4 h-4" /> CSV
              </button>
            </div>

            {/* Overall Roster Log */}
            <div className="p-4 bg-slate-50 hover:bg-slate-100/50 rounded-2xl border border-slate-100 flex items-center justify-between transition-colors">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-amber-50 text-amber-700 rounded-xl flex items-center justify-center font-bold text-lg">
                  📋
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-800">General Institute Revenue Ledger</h4>
                  <p className="text-xs text-slate-400">Gross metrics totals, total defined active schedules, active registration ratios.</p>
                </div>
              </div>
              <button 
                onClick={() => handleDownloadCSV("general")}
                className="bg-white hover:bg-slate-50 border p-2 rounded-xl text-slate-650 hover:text-emerald-700 transition-all cursor-pointer shadow-sm flex items-center gap-1.5 text-xs font-bold"
              >
                <ArrowDownToLine className="w-4 h-4" /> CSV
              </button>
            </div>

          </div>
        </div>

        {/* End of Academic Season Reset & Archival Card */}
        <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-6">
          <div className="flex justify-between items-center pb-2 border-b">
            <h3 className="font-display font-medium text-base text-slate-800 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-rose-600" /> Master Session Reset
            </h3>
          </div>

          <p className="text-xs text-slate-500 leading-relaxed">
            When transitioning to a New Academic Year, you can backup student data class-wise in Excel spreadsheets and perform bulk session resets safely. 
            <span className="font-semibold text-rose-650 block mt-1">⚠️ For security and compliance, the delete option remains locked until the class Excel backup is downloaded.</span>
          </p>

          {resetSuccessMsg && (
            <div className="p-4 bg-emerald-50 border border-emerald-100 text-emerald-800 rounded-2xl text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              {resetSuccessMsg}
            </div>
          )}

          {!isUnlocked ? (
            /* Unlock Form */
            <form onSubmit={handleUnlockSystem} className="p-5 bg-slate-50 border border-slate-100 rounded-2xl space-y-4">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                <Lock className="w-3.5 h-3.5 text-slate-500" /> Owner Authentication Required
              </div>
              
              {authError && (
                <p className="text-xs text-rose-600 bg-rose-50 p-2.5 rounded-xl font-medium border border-rose-100">{authError}</p>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Owner Email Address</label>
                  <input 
                    type="email" 
                    required 
                    value={ownerEmail} 
                    onChange={(e) => setOwnerEmail(e.target.value)}
                    placeholder="e.g. owner@example.com"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider mb-1">Password</label>
                  <input 
                    type="password" 
                    required 
                    maxLength={18}
                    value={ownerPassword} 
                    onChange={(e) => setOwnerPassword(e.target.value.slice(0, 18))}
                    placeholder="•••••••• (max 18 chars)"
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs focus:ring-1 focus:ring-emerald-500 focus:border-emerald-500 outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={authLoading}
                className="w-full bg-slate-800 hover:bg-slate-900 text-white font-bold py-2 px-4 rounded-xl text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {authLoading ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <>
                    <Unlock className="w-3.5 h-3.5" /> Verify Owner & Unlock Reset Desk
                  </>
                )}
              </button>
            </form>
          ) : (
            /* Unlocked Actions */
            <div className="p-5 bg-emerald-50/25 border border-emerald-100 rounded-2xl space-y-4">
              <div className="flex items-center justify-between border-b border-emerald-100 pb-2">
                <span className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Owner Session Unlocked
                </span>
                <button 
                  onClick={() => setIsUnlocked(false)}
                  className="text-[11px] font-bold text-slate-500 hover:text-slate-800 cursor-pointer text-slate-600"
                >
                  Lock Desk
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                {/* Step 1: Export */}
                <div className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm flex flex-col justify-between space-y-3">
                  <div>
                    <div className="text-[11px] font-bold text-emerald-700 tracking-wide uppercase">Step 1: Download Backup</div>
                    <h5 className="text-xs font-bold text-slate-800 mt-1">Export Complete Student Data</h5>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Saves all students grouped and ordered class-wise in an Excel/CSV spreadsheet roster before clearing.
                    </p>
                  </div>
                  <button
                    onClick={handleExportSortedClassWiseExcel}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 px-3 rounded-lg text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                  >
                    <Download className="w-3.5 h-3.5" /> Download Class-wise Excel
                  </button>
                </div>

                {/* Step 2: Clear */}
                <div className="bg-white p-4 rounded-xl border border-slate-100 shadow-sm flex flex-col justify-between space-y-3">
                  <div>
                    <div className="text-[11px] font-bold text-rose-700 tracking-wide uppercase">Step 2: Database Reset</div>
                    <h5 className="text-xs font-bold text-slate-800 mt-1">Permanently Delete All Students</h5>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Wipes students registers, installment records, and attendance logs. 
                    </p>
                  </div>
                  
                  {!isExcelExported ? (
                    <div className="p-2 bg-slate-50 border border-slate-150 rounded-lg text-[10px] font-medium text-slate-500 text-center flex items-center justify-center gap-1">
                      <Lock className="w-3 h-3 text-slate-400" /> Unlocks after Excel download is completed
                    </div>
                  ) : (
                    <button
                      onClick={() => setShowDeleteModal(true)}
                      className="w-full bg-rose-600 hover:bg-rose-700 text-white font-bold py-2 px-3 rounded-lg text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Reset Season (Unlock Done)
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    )}

      {subTab === "settings" && (
        <div className="space-y-8">
          {/* Configuration Parameters Card */}
          <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-4">
            <div className="flex justify-between items-center pb-2 border-b">
              <h3 className="font-display font-medium text-base text-slate-800 flex items-center gap-2">
                <Settings className="w-5 h-5 text-emerald-600" /> Institute general settings
              </h3>
            </div>

            <form onSubmit={handleSettingsSubmit} className="space-y-4">
              
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
                  {/* Logo Preview and Upload */}
                  <div className="col-span-1 flex flex-col items-center justify-center p-3 bg-slate-50 border border-slate-200 rounded-2xl h-36 relative group">
                    <span className="text-[10px] text-slate-400 absolute top-2 font-bold tracking-wider">PREVIEW</span>
                    <div className="w-16 h-16 rounded-xl bg-emerald-600 shadow-inner flex items-center justify-center overflow-hidden text-3xl text-white select-none mt-2">
                      {logo && (logo.startsWith("data:image") || logo.startsWith("http")) ? (
                        <img src={logo} alt="Institute Logo" className="w-full h-full object-cover" />
                      ) : (
                        logo || "🎓"
                      )}
                    </div>
                    {logo && (logo.startsWith("data:image") || logo.startsWith("http")) && (
                      <button
                        type="button"
                        onClick={() => setShowResetLogoConfirm(true)}
                        className="absolute bottom-2 text-[10px] text-rose-500 font-bold hover:underline cursor-pointer"
                      >
                        Reset to Emoji
                      </button>
                    )}
                  </div>

                  {/* Upload Controls */}
                  <div className="col-span-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-400 uppercase mb-2">Upload Image Logo</label>
                      <label className="flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-dashed border-slate-300 rounded-xl hover:border-emerald-500 hover:bg-emerald-50/10 cursor-pointer transition-all group h-[42px]">
                        <Upload className="w-4 h-4 text-slate-400 group-hover:text-emerald-600" />
                        <span className="text-xs font-bold text-slate-700 group-hover:text-emerald-600">
                          Choose Logo File
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              const reader = new FileReader();
                              reader.onload = (e) => {
                                setPendingLogo(e.target?.result as string);
                                setShowAdjustmentModal(true);
                              };
                              reader.readAsDataURL(file);
                            }
                          }}
                          className="hidden"
                        />
                      </label>
                    </div>

                    <div className="sm:col-span-1">
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-400 uppercase mb-2">Institute Name</label>
                  <input 
                    type="text" 
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full px-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase mb-2">Street Address</label>
                <div className="relative">
                  <MapPin className="w-4.5 h-4.5 text-slate-450 absolute left-3 top-3 text-slate-400" />
                  <input 
                    type="text" 
                    required
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-700 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase mb-2">Official Contact Number</label>
                <div className="relative">
                  <PhoneCall className="w-4.5 h-4.5 text-slate-450 absolute left-3 top-3 text-slate-400" />
                  <input 
                    type="text" 
                    required
                    value={contact}
                    onChange={(e) => setContact(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-700 focus:outline-none"
                  />
                </div>
              </div>


              <div className="pt-4 border-t border-slate-50">
                <button 
                  type="submit"
                  disabled={loading}
                  className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2.5 rounded-xl text-sm flex justify-center items-center gap-2 cursor-pointer transition-all disabled:opacity-50"
                >
                  {loading ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" /> Saving...
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" /> Save
                    </>
                  )}
                </button>
              </div>

            </form>
          </div>

          {/* Teacher sub-account generator section */}
          <div className="bg-white rounded-3xl p-6 border border-slate-100 shadow-sm space-y-6">
            <div className="flex justify-between items-center pb-2 border-b">
              <div>
                <h3 className="font-display font-medium text-base text-slate-855 flex items-center gap-2">
                  👤 Teacher Portal Sub-Accounts Management
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Generate secure standalone credentials for teachers so they can manage attendance, update batch agendas, and stream dynamic lists via App 3.
                </p>
              </div>
            </div>

            {/* Create Teacher + List segment */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              
              {/* Create Form Column */}
              <div className="lg:col-span-5 bg-slate-50/50 p-5 rounded-2xl border border-slate-100 space-y-4">
                <h4 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                  🗝️ Register Credentials
                </h4>

                {tSuccess && (
                  <div className="p-3 bg-emerald-50 border-l-4 border-emerald-500 rounded-lg text-emerald-800 text-xs font-semibold leading-relaxed">
                    {tSuccess}
                  </div>
                )}

                {tError && (
                  <div className="p-3 bg-rose-50 border-l-4 border-rose-500 rounded-lg text-rose-800 text-xs font-semibold leading-relaxed">
                    {tError}
                  </div>
                )}

                <form onSubmit={handleCreateTeacherSubmit} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-450 uppercase mb-1.5">Teacher Name</label>
                    <input 
                      type="text" 
                      required
                      placeholder="e.g. Professor Sarah"
                      value={tName}
                      onChange={(e) => setTName(e.target.value)}
                      className="w-full px-4 py-2 bg-white border border-slate-200 rounded-xl text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-450 uppercase mb-1.5">Email Address</label>
                    <input 
                      type="email" 
                      required
                      placeholder="e.g. sarah@classsetu.com"
                      value={tEmail}
                      onChange={(e) => setTEmail(e.target.value)}
                      className="w-full px-4 py-2 bg-white border border-slate-200 rounded-xl text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-450 uppercase mb-1.5">Assign Batches</label>
                    {batches.length === 0 ? (
                      <p className="text-[11px] text-slate-400 italic">No batches created yet. You can assign batches later.</p>
                    ) : (
                      <div className="flex flex-wrap gap-2 bg-white border border-slate-200 rounded-xl p-2.5 max-h-28 overflow-y-auto">
                        {batches.map((b) => {
                          const checked = tAssignedBatches.includes(b.id);
                          return (
                            <label
                              key={b.id}
                              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer border transition-all ${
                                checked
                                  ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                                  : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setTAssignedBatches((prev) => [...prev, b.id]);
                                  } else {
                                    setTAssignedBatches((prev) => prev.filter((id) => id !== b.id));
                                  }
                                }}
                                className="accent-emerald-600"
                              />
                              <span>{b.name}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="p-3 bg-emerald-50/60 border border-emerald-100 rounded-xl text-[11px] text-emerald-900 space-y-1">
                    <p className="font-bold">Secure Auth Provisioning</p>
                    <p className="text-emerald-800/80">
                      Accounts are created directly in Firebase Auth via a secondary session so you remain signed in. No passwords are ever stored in Firestore; teachers receive a reset link to set their own password.
                    </p>
                  </div>

                  <button 
                    type="submit"
                    disabled={tLoading}
                    className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2.5 rounded-xl text-sm flex justify-center items-center gap-2 cursor-pointer transition-all disabled:opacity-50"
                  >
                    {tLoading ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" /> Provisioning Auth...
                      </>
                    ) : (
                      <>
                         Create Teacher Sub-Account
                      </>
                    )}
                  </button>
                </form>
              </div>

              {/* Teacher Directory Column */}
              <div className="lg:col-span-7 space-y-4">
                <div className="flex justify-between items-center">
                  <h4 className="text-sm font-bold text-slate-800 flex items-center gap-1.5">
                    📁 Registered Teacher Accounts Directory ({teachers.length})
                  </h4>
                </div>

                {teachers.length === 0 ? (
                  <div className="p-8 text-center bg-slate-50 border border-dashed rounded-2xl flex flex-col items-center justify-center">
                    <span className="text-3xl mb-2">👤</span>
                    <p className="text-xs font-bold text-slate-450">No sub-accounts registered yet</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">Use the left container form to generate secure credentials.</p>
                  </div>
                ) : (
                  <div className="border border-slate-100 rounded-2xl overflow-hidden shadow-sm max-h-[360px] overflow-y-auto">
                    <table className="w-full text-left border-collapse bg-white">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-100 text-[10px] font-bold text-slate-450 uppercase tracking-wider">
                          <th className="py-3 px-4">Name</th>
                          <th className="py-3 px-4">Email</th>
                          <th className="py-3 px-3 text-center">Assigned Batches</th>
                          <th className="py-3 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs font-medium text-slate-700">
                        {teachers.map((teacher) => (
                          <tr key={teacher.id} className="hover:bg-slate-50/50 transition-colors">
                            <td className="py-3.5 px-4 font-bold text-slate-800">{teacher.name}</td>
                            <td className="py-3.5 px-4 font-mono text-slate-500">{teacher.email}</td>
                            <td className="py-3.5 px-3 text-center">
                              {(teacher.assignedBatches || []).length === 0 ? (
                                <span className="text-[10px] text-slate-400 italic">None</span>
                              ) : (
                                <div className="flex flex-wrap justify-center gap-1">
                                  {(teacher.assignedBatches || []).map((bid) => (
                                    <span key={bid} className="bg-emerald-50 text-emerald-700 border border-emerald-100 rounded-full px-2 py-0.5 text-[10px] font-bold">
                                      {batches.find((b) => b.id === bid)?.name || bid}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right">
                              <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedTeacher(teacher);
                                    setEditAssignedBatches(Array.isArray(teacher.assignedBatches) ? [...teacher.assignedBatches] : []);
                                    setEditTeacherSuccess("");
                                    setEditTeacherError("");
                                  }}
                                  className="bg-emerald-50 text-emerald-700 border border-emerald-100 hover:bg-emerald-100 font-bold px-2.5 py-1.5 rounded-lg text-[10px] uppercase tracking-wider transition-all cursor-pointer"
                                >
                                  Edit Batches
                                </button>
                                <button
                                  type="button"
                                  disabled={resetEmailLoading[teacher.id]}
                                  onClick={() => handleSendResetEmail(teacher)}
                                  className="bg-indigo-50 text-indigo-700 border border-indigo-100 hover:bg-indigo-100 font-bold px-2.5 py-1.5 rounded-lg text-[10px] uppercase tracking-wider transition-all cursor-pointer disabled:opacity-50"
                                >
                                  {resetEmailLoading[teacher.id] ? "Sending..." : "Send Reset Link"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setTeacherToDelete(teacher);
                                    setDeleteTeacherError("");
                                  }}
                                  className="bg-rose-50 text-rose-700 border border-rose-100 hover:bg-rose-100 font-bold px-2 py-1.5 rounded-lg text-[10px] uppercase tracking-wider transition-all cursor-pointer flex items-center gap-1"
                                >
                                  <Trash2 className="w-3 h-3" /> Delete
                                </button>
                              </div>
                              {resetEmailStatus[teacher.id] && (
                                <p className={`text-[10px] mt-1 font-semibold ${resetEmailStatus[teacher.id].type === "success" ? "text-emerald-600" : "text-rose-600"}`}>
                                  {resetEmailStatus[teacher.id].message}
                                </p>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

            </div>
          </div>
        </div>
      )}

      {/* Edit Teacher Assigned Batches Modal (no password editing) */}
      {selectedTeacher && (
        <div className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 border border-slate-100 shadow-2xl relative animate-fade-in space-y-5">
            <div className="flex justify-between items-center pb-4 border-b">
              <div>
                <h3 className="font-display font-bold text-lg text-slate-800">
                  Manage Assigned Batches
                </h3>
                <p className="text-xs text-slate-450 font-mono mt-0.5">
                  Auth UID: {selectedTeacher.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTeacher(null)}
                className="text-slate-450 hover:text-slate-700 font-bold p-1 rounded-lg transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-2 bg-slate-50 p-4 rounded-2xl border border-slate-100 text-xs">
              <div className="flex justify-between items-center">
                <span className="font-semibold text-slate-450 uppercase text-[10px]">Teacher Name:</span>
                <span className="font-bold text-slate-800">{selectedTeacher.name}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="font-semibold text-slate-450 uppercase text-[10px]">Email:</span>
                <span className="font-medium text-slate-600 font-mono">{selectedTeacher.email}</span>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold text-slate-600 uppercase">Assigned Batches</label>
              {batches.length === 0 ? (
                <p className="text-xs text-slate-400 italic">No batches available.</p>
              ) : (
                <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto p-3 bg-slate-50 rounded-xl border border-slate-200">
                  {batches.map((b) => {
                    const checked = editAssignedBatches.includes(b.id);
                    return (
                      <label
                        key={b.id}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer border transition-all ${
                          checked
                            ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                            : "bg-white border-slate-200 text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setEditAssignedBatches((prev) => [...prev, b.id]);
                            } else {
                              setEditAssignedBatches((prev) => prev.filter((id) => id !== b.id));
                            }
                          }}
                          className="accent-emerald-600"
                        />
                        <span>{b.name}</span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>

            {editTeacherSuccess && (
              <div className="p-3 bg-emerald-50 border-l-4 border-emerald-600 rounded-xl text-emerald-850 text-xs font-semibold">
                {editTeacherSuccess}
              </div>
            )}
            {editTeacherError && (
              <div className="p-3 bg-rose-50 border-l-4 border-rose-600 rounded-xl text-rose-850 text-xs font-semibold">
                {editTeacherError}
              </div>
            )}

            <div className="flex gap-3 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSelectedTeacher(null)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2.5 rounded-xl text-xs uppercase tracking-wider cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                disabled={editTeacherLoading}
                onClick={async () => {
                  if (isSubscribed === false) {
                    onSubscriptionBlocked?.();
                    setSelectedTeacher(null);
                    return;
                  }
                  setEditTeacherLoading(true);
                  setEditTeacherError("");
                  setEditTeacherSuccess("");
                  try {
                    if (!auth.currentUser) {
                      throw new Error("You must be signed in as the Institute Owner to update assigned batches.");
                    }
                    const nextAssignedBatches = Array.isArray(editAssignedBatches) ? editAssignedBatches : [];
                    await updateDoc(doc(db, "teachers", selectedTeacher.id), {
                      assignedBatches: nextAssignedBatches,
                    });
                    const updatedTeacher: Teacher = {
                      ...selectedTeacher,
                      assignedBatches: nextAssignedBatches,
                    };
                    onUpdateTeacherState?.(updatedTeacher);
                    setSelectedTeacher(updatedTeacher);
                    setEditTeacherSuccess("Assigned batches updated successfully.");
                  } catch (err: any) {
                    console.error("Failed to update teacher assigned batches:", err);
                    setEditTeacherError(err?.message || "Failed to update assigned batches.");
                  } finally {
                    setEditTeacherLoading(false);
                  }
                }}
                className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2.5 rounded-xl text-xs uppercase tracking-wider cursor-pointer disabled:opacity-55"
              >
                {editTeacherLoading ? "Saving..." : "Save Batches"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Teacher Deletion Confirmation Modal */}
      {teacherToDelete && (
        <div className="fixed inset-0 z-50 overflow-y-auto flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 border border-slate-100 shadow-2xl relative animate-fade-in space-y-6">
            <div className="flex justify-between items-center pb-4 border-b">
              <div>
                <h3 className="font-display font-bold text-lg text-slate-800 flex items-center gap-2">
                  <Trash2 className="w-5 h-5 text-rose-600" /> Remove Teacher Account
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Permanently remove teacher portal sub-account
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTeacherToDelete(null)}
                className="text-slate-450 hover:text-slate-700 font-bold p-1 rounded-lg transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4">
              <div className="p-4 bg-rose-50/50 rounded-2xl border border-rose-100 text-xs space-y-2">
                <p className="font-bold text-slate-800">Are you sure you want to delete this teacher account?</p>
                <p className="text-slate-600 leading-relaxed">
                  Deleting <span className="font-bold text-slate-800">"{teacherToDelete.name}"</span> ({teacherToDelete.email}) will remove their access to App 3 (Teacher Portal). This action is permanent and cannot be undone.
                </p>
              </div>

              {deleteTeacherError && (
                <div className="p-3 bg-rose-50 border-l-4 border-rose-600 rounded-xl text-rose-850 text-xs font-semibold leading-relaxed">
                  {deleteTeacherError}
                </div>
              )}

              <div className="flex gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setTeacherToDelete(null)}
                  className="flex-1 bg-slate-100 hover:bg-slate-150 text-slate-700 font-bold py-2.5 rounded-xl text-xs uppercase tracking-wider transition-all text-center cursor-pointer border border-slate-150"
                  disabled={isDeletingTeacher}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isDeletingTeacher}
                  onClick={async () => {
                    if (isSubscribed === false) {
                      onSubscriptionBlocked?.();
                      setTeacherToDelete(null);
                      return;
                    }
                    setIsDeletingTeacher(true);
                    setDeleteTeacherError("");
                    try {
                      const res = await authFetch(`/api/teachers/${teacherToDelete.id}`, {
                        method: "DELETE",
                      });
                      const data = await res.json().catch(() => ({}));
                      if (!res.ok) {
                        throw new Error(data.error || "Failed to delete teacher account.");
                      }
                      onDeleteTeacherState?.(teacherToDelete.id);
                      setTeacherToDelete(null);
                    } catch (err: any) {
                      console.error("Failed to delete teacher sub-account:", err);
                      setDeleteTeacherError(err.message || "An unexpected error occurred during deletion.");
                    } finally {
                      setIsDeletingTeacher(false);
                    }
                  }}
                  className="flex-1 bg-rose-600 hover:bg-rose-700 text-white font-bold py-2.5 rounded-xl text-xs uppercase tracking-wider transition-all text-center cursor-pointer flex justify-center items-center gap-1.5 disabled:opacity-55"
                >
                  {isDeletingTeacher ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" /> Deleting...
                    </>
                  ) : (
                    "Confirm Delete"
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Logo Reset Confirmation Modal */}
      {showResetLogoConfirm && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 border border-slate-100 shadow-2xl space-y-4">
            <h3 className="font-bold text-slate-800">Reset Logo?</h3>
            <p className="text-xs text-slate-600">Are you sure you want to reset the institute logo to the default emoji?</p>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowResetLogoConfirm(false)}
                className="flex-1 bg-slate-100 text-slate-600 py-2 rounded-xl text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setLogo("🎓");
                  setShowResetLogoConfirm(false);
                }}
                className="flex-1 bg-rose-600 text-white py-2 rounded-xl text-xs font-bold"
              >
                Confirm Reset
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Logo Adjustment Modal */}
      {showAdjustmentModal && pendingLogo && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 border border-slate-100 shadow-2xl space-y-4">
            <h3 className="font-bold text-slate-800">Adjust Logo</h3>
            <div className="relative w-full h-64 bg-slate-50 rounded-xl overflow-hidden">
              <Cropper
                image={pendingLogo}
                crop={crop}
                zoom={zoom}
                aspect={1}
                onCropChange={setCrop}
                onCropComplete={(_, pixels) => setCroppedAreaPixels(pixels)}
                onZoomChange={setZoom}
              />
            </div>
            <input
              type="range"
              value={zoom}
              min={1}
              max={3}
              step={0.1}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="w-full"
            />
            <p className="text-xs text-slate-600">Drag and zoom to adjust your logo.</p>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setPendingLogo(null);
                  setShowAdjustmentModal(false);
                }}
                className="flex-1 bg-slate-100 text-slate-600 py-2 rounded-xl text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (pendingLogo && croppedAreaPixels) {
                    const croppedImage = await getCroppedImg(pendingLogo, croppedAreaPixels);
                    setLogo(croppedImage);
                  }
                  setPendingLogo(null);
                  setShowAdjustmentModal(false);
                }}
                className="flex-1 bg-emerald-600 text-white py-2 rounded-xl text-xs font-bold"
              >
                Confirm & Apply
              </button>
            </div>
          </div>
        </div>
      )}
      {showResetLogoConfirm && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 border border-slate-100 shadow-2xl space-y-4">
            <h3 className="font-bold text-slate-800">Reset Logo?</h3>
            <p className="text-xs text-slate-600">Are you sure you want to reset the institute logo to the default emoji?</p>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowResetLogoConfirm(false)}
                className="flex-1 bg-slate-100 text-slate-600 py-2 rounded-xl text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setLogo("🎓");
                  setShowResetLogoConfirm(false);
                }}
                className="flex-1 bg-rose-600 text-white py-2 rounded-xl text-xs font-bold"
              >
                Confirm Reset
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 border border-slate-100 shadow-2xl space-y-4">
            <div className="flex items-center gap-3 text-rose-650">
              <div className="p-2.5 bg-rose-50 rounded-xl">
                <AlertTriangle className="w-6 h-6 text-rose-600" />
              </div>
              <h3 className="font-display font-bold text-lg text-slate-800">Dangerous Operation!</h3>
            </div>

            <div className="text-xs text-slate-600 space-y-2 leading-relaxed">
              <p>
                You are about to archive <strong>{students.filter(s => s.status !== "ARCHIVED").length} active students</strong>. 
                This will clear them from your current active rosters and dashboard, but their records are preserved globally.
              </p>
              <p className="font-semibold text-rose-700">
                You must have a downloaded Excel backup of this data before proceeding.
              </p>
              
              <label className="flex items-start gap-2.5 pt-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isBackupVerified}
                  onChange={(e) => setIsBackupVerified(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-rose-600 focus:ring-rose-500"
                />
                <span className="text-[11px] font-medium text-slate-600">
                  I confirm that I have successfully downloaded the class-wise Master Excel Backup.
                </span>
              </label>

              <div className="flex items-center justify-between pt-2">
                <span className="text-[11px] text-slate-600">
                  Type <span className="font-bold text-slate-800 font-mono bg-slate-100 px-1.5 py-0.5 rounded">DELETE ALL</span> in the box below:
                </span>
                <button
                  type="button"
                  onClick={() => setDeleteConfirmationText("DELETE ALL")}
                  className="text-[10px] font-bold text-rose-600 bg-rose-50 hover:bg-rose-100 px-2 py-0.5 rounded-lg border border-rose-200 transition-colors cursor-pointer"
                >
                  Quick Fill
                </button>
              </div>
            </div>

            {deleteError && (
              <p className="text-[11px] text-rose-600 bg-rose-50 p-2.5 rounded-xl border border-rose-150 font-medium">{deleteError}</p>
            )}

            <input
              type="text"
              value={deleteConfirmationText}
              onChange={(e) => setDeleteConfirmationText(e.target.value.toUpperCase())}
              placeholder="Type DELETE ALL here..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs focus:ring-1 focus:ring-rose-500 focus:border-rose-500 outline-none font-mono text-center tracking-widest uppercase font-bold"
            />

            {deleteConfirmationText.trim().replace(/\s+/g, " ").toUpperCase() === "DELETE ALL" ? (
              <p className="text-[11px] text-emerald-600 font-bold flex items-center justify-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" /> Text matched! Click Confirm Reset below.
              </p>
            ) : deleteConfirmationText.length > 0 ? (
              <p className="text-[10px] text-amber-600 text-center font-medium">
                Type <strong>DELETE ALL</strong> or click Quick Fill above
              </p>
            ) : null}

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowDeleteModal(false);
                  setDeleteConfirmationText("");
                  setIsBackupVerified(false);
                  setDeleteError("");
                }}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold py-2 rounded-xl text-xs transition-colors cursor-pointer"
                disabled={isDeleting}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handlePermanentlyResetSystem}
                disabled={isDeleting || !isBackupVerified || deleteConfirmationText.trim().replace(/\s+/g, " ").toUpperCase() !== "DELETE ALL"}
                className="flex-1 bg-rose-600 hover:bg-rose-700 disabled:bg-rose-200 disabled:text-rose-400 disabled:cursor-not-allowed text-white font-bold py-2 rounded-xl text-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5 shadow-sm"
              >
                {isDeleting ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" /> Confirm Reset
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
