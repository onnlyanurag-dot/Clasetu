import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import { 
  Users, 
  Layers, 
  CalendarCheck, 
  CircleDollarSign, 
  Settings, 
  MessageSquareCode, 
  TrendingUp, 
  LogOut,
  Sparkles,
  Menu,
  X,
  MoreVertical,
  AlertTriangle
} from "lucide-react";
import { Student, Batch, FeeInstallment, AttendanceRecord, AttendanceStatus, Notice, NotificationLog, InstituteSettings, Teacher, TransferRequest } from "./types";
import AuthPage from "./components/AuthPage";
import DashboardView from "./components/DashboardView";
import StudentManagerView from "./components/StudentManagerView";
import AIBatchSchedulerView from "./components/AIBatchSchedulerView";
import BatchAttendanceView from "./components/BatchAttendanceView";
import FeesManagerView from "./components/FeesManagerView";
import WhatsAppCenterView from "./components/WhatsAppCenterView";
import ReportsSettingsView from "./components/ReportsSettingsView";
import BillingManagerView from "./components/BillingManagerView";
import AccountSuspendedScreen from "./components/AccountSuspendedScreen";
import { signOut } from "firebase/auth";
import { doc, getDoc, setDoc, updateDoc, collection, query, where, getDocs, deleteDoc, serverTimestamp, onSnapshot, writeBatch } from "firebase/firestore";
import { auth, db, handleFirestoreError, OperationType, verifyInstituteAdminAccess, INSTITUTE_OWNER_DENIAL_REASON } from "./firebase";
import { authFetch, formatGrade, getInstallmentDueDates } from "./utils";

function normalizeAttendanceStatus(raw: any): AttendanceStatus {
  if (raw === "Absent") return "Absent";
  if (raw === "Late" || raw === "Leave" || raw === "L") return "Late";
  return "Present";
}

function evaluateInstituteAccess(data: Record<string, any> | null | undefined): {
  blocked: boolean;
  kind: "suspended" | "inactive" | null;
} {
  if (!data) {
    return { blocked: false, kind: null };
  }
  const rawStatus = typeof data.status === "string" ? data.status.trim().toLowerCase() : "";
  if (rawStatus === "suspended") {
    return { blocked: true, kind: "suspended" };
  }
  if (rawStatus === "inactive" || data.isActive === false || data.subscribed === false) {
    return { blocked: true, kind: "inactive" };
  }
  return { blocked: false, kind: null };
}

export default function App() {
  // Subscription & real-time suspension states
  const [isSubscribed, setIsSubscribed] = useState<boolean>(true);
  const [subscriptionAlert, setSubscriptionAlert] = useState<string | null>(null);
  const [accountLock, setAccountLock] = useState<{
    blocked: boolean;
    kind: "suspended" | "inactive" | null;
  }>({ blocked: false, kind: null });
  const [instituteStatusChecking, setInstituteStatusChecking] = useState<boolean>(false);
  const [instituteData, setInstituteData] = useState<{
    billingModel?: string;
    isWhatsAppEnabled?: boolean;
    isSmsEnabled?: boolean;
    whatsappLimit?: number;
    whatsappSent?: number;
    whatsappLeft?: number;
    smsLimit?: number;
    smsSent?: number;
    smsLeft?: number;
  } | null>(null);

  // Authentication states (derived strictly from Firebase Auth — no localStorage tokens)
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [authAccessError, setAuthAccessError] = useState<string>("");
  const [adminUser, setAdminUser] = useState<{ email: string; name: string } | null>(null);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  const batchesUnsubRef = useRef<(() => void) | null>(null);
  const studentsUnsubRef = useRef<(() => void) | null>(null);
  const feesUnsubRef = useRef<(() => void) | null>(null);
  const attendanceUnsubRef = useRef<(() => void) | null>(null);
  const transferUnsubRef = useRef<(() => void) | null>(null);
  const workspaceLoadedForUidRef = useRef<string | null>(null);

  // Global entities state
  const [students, setStudents] = useState<Student[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [installments, setInstallments] = useState<FeeInstallment[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [logs, setLogs] = useState<NotificationLog[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [transferRequests, setTransferRequests] = useState<TransferRequest[]>([]);
  const [settings, setSettings] = useState<InstituteSettings>({
    name: "ClasSetu Premium Coaching",
    logo: "🎓",
    address: "",
    contact: ""
  });

  // Active navigation tab
  const [activeTab, setActiveTab] = useState<string>("dashboard");
  const [menuOpen, setMenuOpen] = useState(false);
  const [autoOpenAddStudent, setAutoOpenAddStudent] = useState(false);

  // Background scroll lock effect when modal or overlay is open
  useEffect(() => {
    if (showLogoutConfirm || menuOpen || subscriptionAlert) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [showLogoutConfirm, menuOpen, subscriptionAlert]);

  const cleanupWorkspaceListeners = () => {
    if (batchesUnsubRef.current) {
      batchesUnsubRef.current();
      batchesUnsubRef.current = null;
    }
    if (studentsUnsubRef.current) {
      studentsUnsubRef.current();
      studentsUnsubRef.current = null;
    }
    if (feesUnsubRef.current) {
      feesUnsubRef.current();
      feesUnsubRef.current = null;
    }
    if (attendanceUnsubRef.current) {
      attendanceUnsubRef.current();
      attendanceUnsubRef.current = null;
    }
    if (transferUnsubRef.current) {
      transferUnsubRef.current();
      transferUnsubRef.current = null;
    }
  };

  // Load Firestore states strictly from 6-layer schema scoped by instituteId === uid
  const loadWorkspaceStateForUser = async (uid: string) => {
    cleanupWorkspaceListeners();

    try {
      // Layer 1: institutes/{ownerUid} (never store whatsappConfig or accessToken)
      const instRef = doc(db, "institutes", uid);
      const instSnap = await getDoc(instRef);
      if (!instSnap.exists()) {
        cleanupWorkspaceListeners();
        workspaceLoadedForUidRef.current = null;
        try {
          await signOut(auth);
        } catch (signOutErr) {
          console.error("Failed to sign out non-owner account:", signOutErr);
        }
        setIsAuthenticated(false);
        setAdminUser(null);
        setAccountLock({ blocked: false, kind: null });
        setInstituteStatusChecking(false);
        setAuthAccessError(INSTITUTE_OWNER_DENIAL_REASON);
        return;
      }

      const instDoc: any = instSnap.data();

      const instName = instDoc.name || "ClasSetu Premium Coaching";
      const userEmail = auth.currentUser?.email || "";

      setSettings({
        name: instName,
        logo: instDoc.logo || "🎓",
        address: instDoc.address || "",
        contact: instDoc.phone || "",
        phone: instDoc.phone || ""
      });

      setAdminUser({
        email: userEmail,
        name: instName.split(" ")[0] || "Admin"
      });

      // Layer 2: batches/{batchId} (real-time listener scoped by instituteId === uid)
      try {
        const batchesQuery = query(collection(db, "batches"), where("instituteId", "==", uid));
        batchesUnsubRef.current = onSnapshot(
          batchesQuery,
          (batchesSnap) => {
            const batchRecords: Batch[] = batchesSnap.docs.map((bSnap) => {
              const data = bSnap.data();
              const timingsStr = typeof data.timings === "string" ? data.timings : "";
              const [parsedStart, parsedEnd] = timingsStr.includes("-")
                ? timingsStr.split("-").map((p: string) => p.trim())
                : ["03:00 PM", "04:30 PM"];
              return {
                id: bSnap.id,
                instituteId: uid,
                name: data.name || "",
                timings: timingsStr || `${data.startTime || "03:00 PM"} - ${data.endTime || "04:30 PM"}`,
                startTime: data.startTime || parsedStart || "03:00 PM",
                endTime: data.endTime || parsedEnd || "04:30 PM",
                capacity: Number(data.capacity) || 15,
                days: Array.isArray(data.days) ? data.days : ["Mon", "Wed", "Fri"],
                assignedTeacherIds: Array.isArray(data.assignedTeacherIds) ? data.assignedTeacherIds : [],
                targetClass: data.targetClass || "",
                createdAt: data.createdAt
              } as Batch;
            });
            setBatches(batchRecords);
          },
          (batchErr) => {
            console.error("Error in real-time batches listener:", batchErr);
            handleFirestoreError(batchErr, OperationType.LIST, "batches");
          }
        );
      } catch (batchErr) {
        console.error("Error setting up batches listener:", batchErr);
        handleFirestoreError(batchErr, OperationType.LIST, "batches");
      }

      // Layer 3: teachers/{teacherUid} (strictly scoped by instituteId === uid)
      try {
        const teachersQuery = query(collection(db, "teachers"), where("instituteId", "==", uid));
        const teachersSnap = await getDocs(teachersQuery);
        const teacherRecords: Teacher[] = teachersSnap.docs.map((tSnap) => {
          const data = tSnap.data();
          return {
            id: tSnap.id,
            instituteId: data.instituteId || uid,
            name: data.name || "",
            email: data.email || "",
            assignedBatches: Array.isArray(data.assignedBatches) ? data.assignedBatches : [],
            role: data.role || "teacher",
            createdAt: data.createdAt || ""
          };
        });
        setTeachers(teacherRecords);
      } catch (teacherErr) {
        console.error("Error loading teachers:", teacherErr);
      }

      // Layer 4: students/{studentId} (real-time listener scoped by instituteId === uid)
      try {
        const studentsQuery = query(collection(db, "students"), where("instituteId", "==", uid));
        studentsUnsubRef.current = onSnapshot(
          studentsQuery,
          (querySnap) => {
            const studentRecords: Student[] = [];
            querySnap.forEach((stSnap) => {
              const studentData = stSnap.data();
              if (studentData.isDeleted !== true && studentData.deleted_status !== 1) {
                const canonicalTotalFee = Number(
                  studentData.totalFee ?? studentData.totalFees ?? studentData.feesAmount ?? 0
                ) || 0;
                const rawPlan = studentData.paymentTerms ?? studentData.feesPlan ?? "quarterly";
                const canonicalPlan: "quarterly" | "half-yearly" =
                  rawPlan === "half-yearly" ? "half-yearly" : "quarterly";
                studentRecords.push({
                  ...studentData,
                  id: studentData.id || stSnap.id,
                  docId: stSnap.id,
                  instituteId: studentData.instituteId || uid,
                  serialNo: studentData.serialNo ?? studentData.id ?? stSnap.id,
                  batchId: studentData.batchId ?? null,
                  parentMobile: studentData.parentMobile || "",
                  status: studentData.status || "active",
                  feesAmount: canonicalTotalFee,
                  totalFees: canonicalTotalFee,
                  totalFee: canonicalTotalFee,
                  feesPlan: canonicalPlan,
                  paymentTerms: canonicalPlan,
                  paidAmount: Number(studentData.paidAmount) || 0,
                  pendingFee:
                    studentData.pendingFee !== undefined
                      ? Number(studentData.pendingFee) || 0
                      : Math.max(0, canonicalTotalFee - (Number(studentData.paidAmount) || 0))
                } as Student);
              }
            });
            setStudents(studentRecords);
          },
          (studentsErr) => {
            console.error("Error in real-time students listener:", studentsErr);
            handleFirestoreError(studentsErr, OperationType.LIST, "students");
          }
        );
      } catch (studentsErr) {
        console.error("Error setting up students listener:", studentsErr);
        handleFirestoreError(studentsErr, OperationType.LIST, "students");
      }

      // Layer 5: attendance/{recordId} (real-time listener scoped by instituteId === uid)
      try {
        const attendanceQuery = query(collection(db, "attendance"), where("instituteId", "==", uid));
        attendanceUnsubRef.current = onSnapshot(
          attendanceQuery,
          (snapshot) => {
            const fetchedAttendance: AttendanceRecord[] = [];
            snapshot.docs.forEach((docItem) => {
              const data = docItem.data();
              const date = data.date || "";
              if (!date) return;

              // Strict 6-layer flat document shape: { instituteId, batchId, studentId, date, status }
              if (data.studentId && typeof data.status === "string") {
                fetchedAttendance.push({
                  id: docItem.id,
                  instituteId: data.instituteId || uid,
                  batchId: data.batchId || "",
                  date,
                  studentId: data.studentId,
                  status: normalizeAttendanceStatus(data.status)
                });
              } else if (Array.isArray(data.records)) {
                data.records.forEach((r: any) => {
                  if (r && typeof r === "object" && r.studentId) {
                    fetchedAttendance.push({
                      instituteId: uid,
                      batchId: data.batchId || "",
                      date,
                      studentId: r.studentId,
                      status: normalizeAttendanceStatus(r.status)
                    });
                  }
                });
              } else if (data.records && typeof data.records === "object") {
                Object.entries(data.records).forEach(([key, val]: [string, any]) => {
                  if (val && typeof val === "object") {
                    fetchedAttendance.push({
                      instituteId: uid,
                      batchId: data.batchId || "",
                      date,
                      studentId: val.studentId || key,
                      status: normalizeAttendanceStatus(val.status)
                    });
                  } else {
                    fetchedAttendance.push({
                      instituteId: uid,
                      batchId: data.batchId || "",
                      date,
                      studentId: key,
                      status: normalizeAttendanceStatus(val)
                    });
                  }
                });
              }
            });
            setAttendance(fetchedAttendance);
          },
          (attErr) => {
            console.error("Error in real-time attendance listener:", attErr);
          }
        );
      } catch (attendanceErr) {
        console.error("Error setting up real-time attendance collection listener:", attendanceErr);
      }

      // Layer 6: fees/{feeId} (real-time listener scoped by instituteId === uid)
      try {
        const feesQuery = query(collection(db, "fees"), where("instituteId", "==", uid));
        feesUnsubRef.current = onSnapshot(
          feesQuery,
          (feesSnap) => {
            const feeRecords: FeeInstallment[] = feesSnap.docs.map((fSnap) => {
              const data = fSnap.data();
              const amount = Number(data.amount) || 0;
              const paidAmount = Number(data.paidAmount) || 0;
              const dueAmount =
                data.dueAmount !== undefined ? Number(data.dueAmount) || 0 : Math.max(0, amount - paidAmount);
              return {
                id: fSnap.id,
                instituteId: data.instituteId || uid,
                studentId: data.studentId || "",
                studentName: data.studentName || "",
                totalFee: data.totalFee !== undefined ? Number(data.totalFee) || 0 : undefined,
                paymentTerms: data.paymentTerms || undefined,
                installmentNumber: Number(data.installmentNumber) || 1,
                amount,
                dueAmount,
                pendingAmount:
                  data.pendingAmount !== undefined ? Number(data.pendingAmount) || 0 : dueAmount,
                dueDate: data.dueDate || "",
                status: data.status || "Unpaid",
                paidAmount,
                paymentDate: data.paymentDate
              } as FeeInstallment;
            });
            setInstallments(feeRecords);
          },
          (feesErr) => {
            console.error("Error in real-time fees listener:", feesErr);
            handleFirestoreError(feesErr, OperationType.LIST, "fees");
          }
        );
      } catch (feesErr) {
        console.error("Error setting up fees listener:", feesErr);
        handleFirestoreError(feesErr, OperationType.LIST, "fees");
      }

      // Live synchronization of incoming transfer requests where from_institute_id == uid
      try {
        const incomingRequestsQuery = query(
          collection(db, "transfer_requests"),
          where("from_institute_id", "==", uid)
        );
        transferUnsubRef.current = onSnapshot(
          incomingRequestsQuery,
          (snapshot) => {
            const reqs: TransferRequest[] = [];
            snapshot.docs.forEach((d) => {
              const data = d.data();
              reqs.push({
                id: d.id,
                student_code: data.student_code || "",
                student_name: data.student_name || "",
                student_phone: data.student_phone || "",
                from_institute_id: data.from_institute_id || "",
                to_institute_id: data.to_institute_id || "",
                request_status: data.request_status || "PENDING",
                created_at: data.created_at
              } as TransferRequest);
            });
            setTransferRequests(reqs);
          },
          (trErr) => {
            console.error("Error listening to transfer requests:", trErr);
          }
        );
      } catch (err) {
        console.error("Error setting up transfer requests listener:", err);
      }
    } catch (err) {
      console.error("Firestore DB read/load error:", err);
      handleFirestoreError(err, OperationType.GET, `institutes/${uid}`);
    }
  };

  useEffect(() => {
    let isMounted = true;
    let unsubscribeInstitute: (() => void) | null = null;
    const unsubscribeAuth = auth.onAuthStateChanged(async (user) => {
      if (unsubscribeInstitute) {
        unsubscribeInstitute();
        unsubscribeInstitute = null;
      }

      if (user) {
        const access = await verifyInstituteAdminAccess(user);
        if (!isMounted) return;

        if (!access.allowed) {
          cleanupWorkspaceListeners();
          workspaceLoadedForUidRef.current = null;
          try {
            await signOut(auth);
          } catch (signOutErr) {
            console.error("Failed to sign out non-owner account:", signOutErr);
          }
          setIsAuthenticated(false);
          setAdminUser(null);
          setAccountLock({ blocked: false, kind: null });
          setInstituteStatusChecking(false);
          setAuthAccessError(access.reason || INSTITUTE_OWNER_DENIAL_REASON);
          setAuthChecking(false);
          return;
        }

        if (auth.currentUser?.uid !== user.uid) {
          setAuthChecking(false);
          return;
        }

        setAuthAccessError("");
        setIsAuthenticated(true);
        setInstituteStatusChecking(true);
        workspaceLoadedForUidRef.current = null;
        const adminObj = {
          email: user.email || "",
          name: user.email?.split("@")[0] || "Institute Admin"
        };
        setAdminUser(adminObj);
        setAuthChecking(false);

        // REAL-TIME GUARD: onSnapshot listener on institutes/{ownerUid}
        // Immediately locks dashboard if status is suspended/inactive or isActive/subscribed is false,
        // and automatically unlocks in real time when reactivated back to 'active'.
        const instRef = doc(db, "institutes", user.uid);
        unsubscribeInstitute = onSnapshot(
          instRef,
          (docSnap) => {
            if (!isMounted || auth.currentUser?.uid !== user.uid) return;

            if (!docSnap.exists()) {
              cleanupWorkspaceListeners();
              workspaceLoadedForUidRef.current = null;
              setIsAuthenticated(false);
              setAdminUser(null);
              setAccountLock({ blocked: false, kind: null });
              setInstituteStatusChecking(false);
              setInstituteData(null);
              setAuthAccessError(INSTITUTE_OWNER_DENIAL_REASON);
              signOut(auth).catch((signOutErr) => {
                console.error("Failed to sign out account missing institute doc:", signOutErr);
              });
              return;
            }

            const data = docSnap.data();
            const accessState = evaluateInstituteAccess(data);
            setAccountLock(accessState);
            setInstituteStatusChecking(false);

            if (typeof data.name === "string" && data.name.trim()) {
              setSettings((prev) => ({
                ...prev,
                name: data.name,
                logo: data.logo || prev.logo || "🎓",
                address: data.address ?? prev.address,
                contact: data.phone ?? prev.contact,
                phone: data.phone ?? prev.phone
              }));
            }
            const subStatus =
              data.isSubscribed !== false &&
              data.status !== "expired" &&
              data.status !== "inactive" &&
              data.status !== "suspended" &&
              data.status !== "EXPIRED";
            setIsSubscribed(subStatus);
            setInstituteData({
              billingModel: data.billingModel || "PAY_AS_YOU_GO",
              isWhatsAppEnabled: data.isWhatsAppEnabled ?? true,
              isSmsEnabled: data.isSmsEnabled ?? true,
              whatsappLimit: Number(data.whatsappLimit ?? 0),
              whatsappSent: Number(data.whatsappSent ?? 0),
              whatsappLeft: 999999,
              smsLimit: Number(data.smsLimit ?? 0),
              smsSent: Number(data.smsSent ?? 0),
              smsLeft: 999999
            });

            if (accessState.blocked) {
              // Tear down dashboard data listeners & overlays while locked
              cleanupWorkspaceListeners();
              workspaceLoadedForUidRef.current = null;
              setMenuOpen(false);
              setShowLogoutConfirm(false);
              setSubscriptionAlert(null);
            } else if (workspaceLoadedForUidRef.current !== user.uid) {
              workspaceLoadedForUidRef.current = user.uid;
              loadWorkspaceStateForUser(user.uid);
            }
          },
          (error) => {
            console.error("Error listening to institute status:", error);
            if (!isMounted) return;
            setInstituteStatusChecking(false);
            if (error?.code === "permission-denied" || workspaceLoadedForUidRef.current !== user.uid) {
              cleanupWorkspaceListeners();
              workspaceLoadedForUidRef.current = null;
              setIsAuthenticated(false);
              setAdminUser(null);
              setAccountLock({ blocked: false, kind: null });
              setInstituteData(null);
              setAuthAccessError(INSTITUTE_OWNER_DENIAL_REASON);
              signOut(auth).catch((signOutErr) => {
                console.error("Failed to sign out after institute status error:", signOutErr);
              });
            }
          }
        );
      } else {
        cleanupWorkspaceListeners();
        workspaceLoadedForUidRef.current = null;
        setIsAuthenticated(false);
        setAccountLock({ blocked: false, kind: null });
        setInstituteStatusChecking(false);
        setAdminUser(null);
        setStudents([]);
        setBatches([]);
        setInstallments([]);
        setAttendance([]);
        setTeachers([]);
        setTransferRequests([]);
        setIsSubscribed(true);
        setAuthChecking(false);
      }
    });
    return () => {
      isMounted = false;
      unsubscribeAuth();
      cleanupWorkspaceListeners();
      if (unsubscribeInstitute) {
        unsubscribeInstitute();
      }
    };
  }, []);

  // Auth Handlers (matches AuthPage onLoginSuccess(adminUser))
  const handleLoginSuccess = (user: { email: string; name: string }) => {
    setAuthAccessError("");
    setAdminUser(user);
    setActiveTab("dashboard");
  };

  const handleLogout = async () => {
    try {
      await auth.signOut();
    } catch (error) {
      console.error("Failed to sign out:", error);
    }
  };

  // Student Admissions action handlers
  const handleRefreshStudents = async () => {
    const user = auth.currentUser;
    if (!user) return;
    try {
      const studentsQuery = query(collection(db, "students"), where("instituteId", "==", user.uid));
      const querySnap = await getDocs(studentsQuery);
      const studentRecords: Student[] = [];
      querySnap.forEach((stSnap) => {
        const studentData = stSnap.data();
        if (studentData.isDeleted !== true && studentData.deleted_status !== 1) {
          studentRecords.push(studentData as Student);
        }
      });
      setStudents(studentRecords);
    } catch (err) {
      console.error("Error refreshing students after bulk import:", err);
    }
  };

  const handleAddStudent = async (stdData: Partial<Student>) => {
    const user = auth.currentUser;
    if (!user) return;
    
    // Generate standard student ID per requirements
    const newId = stdData.id || ("STD-" + Math.random().toString(36).substr(2, 6).toUpperCase());
    const canonicalTotalFee = Math.max(
      0,
      Number(stdData.totalFee ?? stdData.totalFees ?? stdData.feesAmount ?? 0) || 0
    );
    const rawPlan = stdData.paymentTerms ?? stdData.feesPlan ?? "quarterly";
    const canonicalPlan: "quarterly" | "half-yearly" =
      rawPlan === "half-yearly" ? "half-yearly" : "quarterly";

    const newStudent: Student = {
      id: newId,
      instituteId: user.uid,
      serialNo: stdData.serialNo ?? newId,
      name: stdData.name || "Unnamed Student",
      parentName: stdData.parentName || "",
      parentMobile: stdData.parentMobile || "",
      alternateMobile: stdData.alternateMobile || "",
      grade: formatGrade(stdData.gradeLevel || stdData.grade),
      gradeLevel: formatGrade(stdData.gradeLevel || stdData.grade),
      schoolName: stdData.schoolName || "",
      schoolTiming: "",
      preferredTuitionTiming: "",
      reasonForPreferredTiming: "",
      subjects: [],
      admissionDate: stdData.admissionDate || new Date().toISOString().split("T")[0],
      feesAmount: canonicalTotalFee,
      totalFees: canonicalTotalFee,
      totalFee: canonicalTotalFee,
      feesPlan: canonicalPlan,
      paymentTerms: canonicalPlan,
      paidAmount: 0,
      pendingFee: canonicalTotalFee,
      batchId: stdData.batchId === "unassigned" ? "" : (stdData.batchId || ""),
      status: "active"
    };

    // Calculate installments with exact integer distribution (only amount > 0 written to fees)
    const isQuarterly = newStudent.feesPlan === "quarterly";
    const numInstallments = isQuarterly ? 4 : 2;
    const baseAmount = Math.floor(canonicalTotalFee / numInstallments);
    const remainder = canonicalTotalFee - baseAmount * numInstallments;

    const dueDates = getInstallmentDueDates(newStudent.admissionDate, newStudent.feesPlan);
    const newInstallments: FeeInstallment[] = [];
    if (canonicalTotalFee > 0) {
      for (let i = 1; i <= numInstallments; i++) {
        const instAmt = i === numInstallments ? baseAmount + remainder : baseAmount;
        if (instAmt <= 0) continue;
        const dueDateStr = dueDates[i - 1] || newStudent.admissionDate;
        newInstallments.push({
          id: `INST-${newStudent.id}-${i}`,
          instituteId: user.uid,
          studentId: newStudent.id,
          studentName: newStudent.name,
          totalFee: canonicalTotalFee,
          paymentTerms: canonicalPlan,
          installmentNumber: i,
          amount: instAmt,
          dueAmount: instAmt,
          pendingAmount: instAmt,
          dueDate: dueDateStr,
          status: "Unpaid",
          paidAmount: 0
        });
      }
    }

    try {
      const batch = writeBatch(db);

      // Layer 4: students/{studentId}
      batch.set(doc(db, "students", newStudent.id), {
        id: newStudent.id,
        instituteId: user.uid,
        batchId: newStudent.batchId || "",
        serialNo: newStudent.serialNo,
        name: newStudent.name,
        parentMobile: newStudent.parentMobile,
        status: "active",
        gradeLevel: newStudent.gradeLevel,
        grade: newStudent.grade,
        parentName: newStudent.parentName,
        alternateMobile: newStudent.alternateMobile,
        schoolName: newStudent.schoolName,
        admissionDate: newStudent.admissionDate,
        totalFees: canonicalTotalFee,
        totalFee: canonicalTotalFee,
        feesAmount: canonicalTotalFee,
        feesPlan: canonicalPlan,
        paymentTerms: canonicalPlan,
        paidAmount: 0,
        pendingFee: canonicalTotalFee,
        deleted_status: 0,
        isDeleted: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });

      // Layer 6: fees/{feeId} (amount must be > 0)
      for (const inst of newInstallments) {
        if (inst.amount > 0) {
          batch.set(doc(db, "fees", inst.id), {
            instituteId: user.uid,
            studentId: inst.studentId,
            studentName: newStudent.name,
            totalFee: canonicalTotalFee,
            paymentTerms: canonicalPlan,
            installmentNumber: inst.installmentNumber,
            amount: inst.amount,
            dueAmount: inst.amount,
            pendingAmount: inst.amount,
            dueDate: inst.dueDate,
            status: "Unpaid",
            paidAmount: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
        }
      }

      await batch.commit();

      setStudents((prev) =>
        prev.some((s) => s.id === newStudent.id)
          ? prev.map((s) => (s.id === newStudent.id ? newStudent : s))
          : [...prev, newStudent]
      );
      if (newInstallments.length > 0) {
        setInstallments((prev) => {
          const filtered = prev.filter((i) => i.studentId !== newStudent.id);
          return [...filtered, ...newInstallments];
        });
      }
    } catch (err) {
      console.error("Failed to add student to Firestore:", err);
      handleFirestoreError(err, OperationType.CREATE, `students/${newStudent.id}`);
    }
  };

  const handleUpdateStudent = async (id: string, stdData: Partial<Student>) => {
    const user = auth.currentUser;
    if (!user) return;

    try {
      const index = students.findIndex((s) => s.id === id);
      if (index === -1) return;

      const prevStudent = students[index];
      const targetStudentDocId = prevStudent.docId || id;
      const candidateStudentIds = Array.from(
        new Set(
          [
            id,
            prevStudent.id,
            prevStudent.docId || "",
            prevStudent.serialNo !== undefined && prevStudent.serialNo !== null
              ? String(prevStudent.serialNo)
              : ""
          ]
            .map((v) => String(v).trim())
            .filter(Boolean)
        )
      );
      const canonicalStudentId = prevStudent.id || targetStudentDocId;

      const prevPlan: "quarterly" | "half-yearly" =
        (prevStudent.paymentTerms ?? prevStudent.feesPlan) === "half-yearly" ? "half-yearly" : "quarterly";
      const prevTotalFee = Number(prevStudent.totalFee ?? prevStudent.totalFees ?? prevStudent.feesAmount ?? 0) || 0;

      const newName =
        stdData.name !== undefined ? stdData.name.trim() || prevStudent.name : prevStudent.name;
      const newTotalFee = Math.max(
        0,
        Number(
          stdData.totalFee ??
            stdData.totalFees ??
            stdData.feesAmount ??
            prevTotalFee
        ) || 0
      );
      const rawNewPlan = stdData.paymentTerms ?? stdData.feesPlan ?? prevPlan;
      const newPlan: "quarterly" | "half-yearly" =
        rawNewPlan === "half-yearly" ? "half-yearly" : "quarterly";

      // Query authoritative fees docs scoped to instituteId === user.uid matching ANY ID alias for this student
      const feesQuery =
        candidateStudentIds.length === 1
          ? query(
              collection(db, "fees"),
              where("instituteId", "==", user.uid),
              where("studentId", "==", candidateStudentIds[0])
            )
          : query(
              collection(db, "fees"),
              where("instituteId", "==", user.uid),
              where("studentId", "in", candidateStudentIds.slice(0, 10))
            );
      const feesSnap = await getDocs(feesQuery);

      // Query optional attendance docs separately so an attendance query issue never aborts student/fees sync
      let attendanceDocs: typeof feesSnap.docs = [];
      try {
        const attendanceQuery =
          candidateStudentIds.length === 1
            ? query(
                collection(db, "attendance"),
                where("instituteId", "==", user.uid),
                where("studentId", "==", candidateStudentIds[0])
              )
            : query(
                collection(db, "attendance"),
                where("instituteId", "==", user.uid),
                where("studentId", "in", candidateStudentIds.slice(0, 10))
              );
        const attendanceSnap = await getDocs(attendanceQuery);
        attendanceDocs = attendanceSnap.docs;
      } catch (attQueryErr) {
        console.warn("[StudentUpdate] Optional attendance lookup skipped:", attQueryErr);
      }

      const paidDocs = feesSnap.docs.filter((d) => {
        const data = d.data();
        const paid = Number(data.paidAmount) || 0;
        return paid > 0 || (data.status && data.status !== "Unpaid");
      });
      const unpaidDocs = feesSnap.docs.filter((d) => {
        const data = d.data();
        const paid = Number(data.paidAmount) || 0;
        return paid <= 0 && (!data.status || data.status === "Unpaid");
      });

      const expectedSplits = newPlan === "half-yearly" ? 2 : 4;
      const currentFeesTotal = feesSnap.docs.reduce((sum, d) => sum + (Number(d.data().amount) || 0), 0);
      const currentFeesPlanMismatch = feesSnap.docs.some((d) => {
        const pt = d.data().paymentTerms;
        return typeof pt === "string" && pt !== "" && pt !== newPlan;
      });
      const currentStudentIdMismatch = feesSnap.docs.some(
        (d) => d.data().studentId !== canonicalStudentId
      );

      const paidTotal = paidDocs.reduce((sum, d) => sum + (Number(d.data().paidAmount) || 0), 0);
      const pendingFee = Math.max(0, newTotalFee - paidTotal);
      const newAdmissionDate =
        stdData.admissionDate !== undefined ? stdData.admissionDate : prevStudent.admissionDate;

      const needsFeesRebuild =
        prevPlan !== newPlan ||
        prevTotalFee !== newTotalFee ||
        feesSnap.empty ||
        currentFeesTotal !== newTotalFee ||
        (paidDocs.length === 0 && unpaidDocs.length !== expectedSplits) ||
        currentFeesPlanMismatch;

      console.log("[StudentUpdate] Save Changes fees query summary:", {
        targetStudentDocId,
        canonicalStudentId,
        candidateStudentIds,
        oldFeesDocsFound: feesSnap.docs.length,
        paidDocsCount: paidDocs.length,
        unpaidDocsCount: unpaidDocs.length,
        currentFeesTotal,
        newTotalFee,
        prevPlan,
        newPlan,
        expectedSplits,
        needsFeesRebuild,
        matchedDocs: feesSnap.docs.map((d) => ({
          id: d.id,
          studentId: d.data().studentId,
          amount: d.data().amount,
          paidAmount: d.data().paidAmount,
          status: d.data().status,
          paymentTerms: d.data().paymentTerms
        }))
      });

      if (feesSnap.empty) {
        const localMatches = installments.filter((inst) =>
          candidateStudentIds.includes(inst.studentId)
        );
        if (localMatches.length > 0) {
          console.warn(
            "[StudentUpdate] Firestore fees query returned 0 docs, but local state had matching installments:",
            localMatches
          );
        }
      }

      const updatedStudent: Student = {
        ...prevStudent,
        id: canonicalStudentId,
        docId: targetStudentDocId,
        instituteId: user.uid,
        serialNo: stdData.serialNo ?? prevStudent.serialNo ?? canonicalStudentId,
        name: newName,
        parentName: stdData.parentName !== undefined ? stdData.parentName : prevStudent.parentName,
        parentMobile: stdData.parentMobile !== undefined ? stdData.parentMobile : prevStudent.parentMobile,
        alternateMobile: stdData.alternateMobile !== undefined ? stdData.alternateMobile : prevStudent.alternateMobile,
        grade: stdData.grade !== undefined ? formatGrade(stdData.grade) : formatGrade(prevStudent.grade),
        gradeLevel:
          stdData.gradeLevel !== undefined
            ? formatGrade(stdData.gradeLevel)
            : prevStudent.gradeLevel
            ? formatGrade(prevStudent.gradeLevel)
            : formatGrade(stdData.grade),
        schoolName: stdData.schoolName !== undefined ? stdData.schoolName : prevStudent.schoolName,
        schoolTiming: stdData.schoolTiming !== undefined ? stdData.schoolTiming : prevStudent.schoolTiming,
        preferredTuitionTiming:
          stdData.preferredTuitionTiming !== undefined
            ? stdData.preferredTuitionTiming
            : prevStudent.preferredTuitionTiming,
        reasonForPreferredTiming:
          stdData.reasonForPreferredTiming !== undefined
            ? stdData.reasonForPreferredTiming
            : prevStudent.reasonForPreferredTiming,
        subjects: Array.isArray(stdData.subjects) ? stdData.subjects : prevStudent.subjects,
        admissionDate: newAdmissionDate,
        feesAmount: newTotalFee,
        totalFees: newTotalFee,
        totalFee: newTotalFee,
        feesPlan: newPlan,
        paymentTerms: newPlan,
        paidAmount: paidTotal,
        pendingFee,
        batchId: stdData.batchId !== undefined ? stdData.batchId : prevStudent.batchId,
        status: stdData.status !== undefined ? stdData.status : prevStudent.status
      };

      const batch = writeBatch(db);
      let deletedCount = 0;
      let updatedCount = 0;
      let createdCount = 0;

      // 1. Atomic update of Layer 4: students/{targetStudentDocId} (exclude in-memory docId & undefined values)
      const { docId: _ignoredDocId, ...persistableStudent } = updatedStudent;
      const sanitizedStudentPayload = Object.fromEntries(
        Object.entries({
          ...persistableStudent,
          instituteId: user.uid,
          deleted_status: updatedStudent.deleted_status !== undefined ? updatedStudent.deleted_status : 0,
          isDeleted: updatedStudent.isDeleted === true,
          updatedAt: serverTimestamp()
        }).filter(([, value]) => value !== undefined)
      );
      batch.set(doc(db, "students", targetStudentDocId), sanitizedStudentPayload, { merge: true });

      // 2. Atomic sync of Layer 6: fees/{feeId}
      const nextStudentInstallments: FeeInstallment[] = [];

      if (needsFeesRebuild) {
        const deletedRefIds = new Set<string>();
        // Delete ALL old unpaid installments in the same atomic batch
        for (const unpaidDoc of unpaidDocs) {
          batch.delete(unpaidDoc.ref);
          deletedRefIds.add(unpaidDoc.id);
          deletedCount++;
        }

        // Finalize existing paid/partially-paid installments to their actual collected amount (docPaid)
        // so the remaining unpaid balance (newTotalFee - paidTotal) is NEVER double-counted on both
        // the old partial split and the newly created unpaid splits.
        const paidInstNumbers = new Set<number>();
        for (const paidDoc of paidDocs) {
          const data = paidDoc.data();
          const docAmount = Number(data.amount) || 0;
          const docPaid = Math.max(0, Number(data.paidAmount) || 0);
          const finalizedAmount = docPaid > 0 ? docPaid : docAmount;
          const finalizedDue = docPaid > 0 ? 0 : Math.max(0, docAmount - docPaid);
          const finalizedStatus: FeeInstallment["status"] =
            docPaid > 0 ? "Paid" : (data.status || "Unpaid");
          const instNum = Number(data.installmentNumber) || 1;
          paidInstNumbers.add(instNum);

          batch.update(paidDoc.ref, {
            studentId: canonicalStudentId,
            studentName: newName,
            totalFee: newTotalFee,
            paymentTerms: newPlan,
            amount: finalizedAmount,
            dueAmount: finalizedDue,
            pendingAmount: finalizedDue,
            status: finalizedStatus,
            updatedAt: serverTimestamp()
          });
          updatedCount++;

          nextStudentInstallments.push({
            id: paidDoc.id,
            instituteId: user.uid,
            studentId: canonicalStudentId,
            studentName: newName,
            totalFee: newTotalFee,
            paymentTerms: newPlan,
            installmentNumber: instNum,
            amount: finalizedAmount,
            dueAmount: finalizedDue,
            pendingAmount: finalizedDue,
            dueDate: data.dueDate || newAdmissionDate,
            status: finalizedStatus,
            paidAmount: docPaid,
            paymentDate: data.paymentDate
          });
        }

        // Recreate exact splits for the new plan so total sums accurately to newTotalFee - paidTotal
        const totalNum = expectedSplits;
        const remainingSlots = Math.max(0, totalNum - paidDocs.length);
        const dueDates = getInstallmentDueDates(newAdmissionDate, newPlan);
        const stamp = Date.now().toString(36);

        if (pendingFee > 0) {
          if (remainingSlots > 0) {
            const baseAmount = Math.floor(pendingFee / remainingSlots);
            const remainder = pendingFee - baseAmount * remainingSlots;
            let nextNumber = 1;

            for (let slotIdx = 0; slotIdx < remainingSlots; slotIdx++) {
              while (paidInstNumbers.has(nextNumber)) {
                nextNumber++;
              }
              const instAmount = slotIdx === remainingSlots - 1 ? baseAmount + remainder : baseAmount;
              if (instAmount <= 0) {
                nextNumber++;
                continue;
              }
              const dueDateStr = dueDates[nextNumber - 1] || newAdmissionDate;
              // Never call batch.delete(ref) + batch.set(ref) on the same document reference in one batch
              const preferredId = `INST-${canonicalStudentId}-${nextNumber}`;
              const newInstId = deletedRefIds.has(preferredId)
                ? `${preferredId}-${stamp}`
                : preferredId;

              const newInst: FeeInstallment = {
                id: newInstId,
                instituteId: user.uid,
                studentId: canonicalStudentId,
                studentName: newName,
                totalFee: newTotalFee,
                paymentTerms: newPlan,
                installmentNumber: nextNumber,
                amount: instAmount,
                dueAmount: instAmount,
                pendingAmount: instAmount,
                dueDate: dueDateStr,
                status: "Unpaid",
                paidAmount: 0
              };
              nextStudentInstallments.push(newInst);
              batch.set(doc(db, "fees", newInstId), {
                instituteId: user.uid,
                studentId: canonicalStudentId,
                studentName: newName,
                totalFee: newTotalFee,
                paymentTerms: newPlan,
                installmentNumber: nextNumber,
                amount: instAmount,
                dueAmount: instAmount,
                pendingAmount: instAmount,
                dueDate: dueDateStr,
                status: "Unpaid",
                paidAmount: 0,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
              });
              createdCount++;
              nextNumber++;
            }
          } else {
            // All previous installments were already paid, but totalFee increased — create a balance installment
            const maxPaidNum = Math.max(0, ...Array.from(paidInstNumbers));
            const nextNumber = maxPaidNum + 1;
            const dueDateStr = dueDates[dueDates.length - 1] || newAdmissionDate;
            const preferredBalanceId = `INST-${canonicalStudentId}-${nextNumber}`;
            const balanceInstId = deletedRefIds.has(preferredBalanceId)
              ? `${preferredBalanceId}-${stamp}`
              : preferredBalanceId;

            const balanceInst: FeeInstallment = {
              id: balanceInstId,
              instituteId: user.uid,
              studentId: canonicalStudentId,
              studentName: newName,
              totalFee: newTotalFee,
              paymentTerms: newPlan,
              installmentNumber: nextNumber,
              amount: pendingFee,
              dueAmount: pendingFee,
              pendingAmount: pendingFee,
              dueDate: dueDateStr,
              status: "Unpaid",
              paidAmount: 0
            };
            nextStudentInstallments.push(balanceInst);
            batch.set(doc(db, "fees", balanceInstId), {
              instituteId: user.uid,
              studentId: canonicalStudentId,
              studentName: newName,
              totalFee: newTotalFee,
              paymentTerms: newPlan,
              installmentNumber: nextNumber,
              amount: pendingFee,
              dueAmount: pendingFee,
              pendingAmount: pendingFee,
              dueDate: dueDateStr,
              status: "Unpaid",
              paidAmount: 0,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp()
            });
            createdCount++;
          }
        }
      } else {
        // Fees already match plan & total: update studentName, studentId normalization, totalFee, paymentTerms, dueAmount/pendingAmount
        for (const feeDoc of feesSnap.docs) {
          const data = feeDoc.data();
          const docAmount = Number(data.amount) || 0;
          const docPaid = Number(data.paidAmount) || 0;
          const docDue = Math.max(0, docAmount - docPaid);

          batch.update(feeDoc.ref, {
            ...(currentStudentIdMismatch ? { studentId: canonicalStudentId } : {}),
            studentName: newName,
            totalFee: newTotalFee,
            paymentTerms: newPlan,
            dueAmount: docDue,
            pendingAmount: docDue,
            updatedAt: serverTimestamp()
          });
          updatedCount++;

          nextStudentInstallments.push({
            id: feeDoc.id,
            instituteId: user.uid,
            studentId: canonicalStudentId,
            studentName: newName,
            totalFee: newTotalFee,
            paymentTerms: newPlan,
            installmentNumber: Number(data.installmentNumber) || 1,
            amount: docAmount,
            dueAmount: docDue,
            pendingAmount: docDue,
            dueDate: data.dueDate || newAdmissionDate,
            status: data.status || (docDue === 0 ? "Paid" : docPaid > 0 ? "Partially Paid" : "Unpaid"),
            paidAmount: docPaid,
            paymentDate: data.paymentDate
          });
        }
      }

      // 3. Atomic sync of any attendance docs that cache studentName (strictly scoped to instituteId & studentId)
      let opsCount = 1 + deletedCount + updatedCount + createdCount;
      for (const attDoc of attendanceDocs) {
        const data = attDoc.data();
        if (typeof data.studentName === "string" && data.studentName !== newName && opsCount < 490) {
          batch.update(attDoc.ref, { studentName: newName });
          opsCount++;
        }
      }

      await batch.commit();

      console.log("[StudentUpdate] Atomic batch committed:", {
        targetStudentDocId,
        canonicalStudentId,
        deletedFeesDocs: deletedCount,
        updatedFeesDocs: updatedCount,
        createdFeesDocs: createdCount,
        newInstallments: nextStudentInstallments.map((i) => ({
          id: i.id,
          installmentNumber: i.installmentNumber,
          amount: i.amount,
          status: i.status
        }))
      });

      // Immediately update local React state so every view reflects the committed edit without waiting/reloading
      const aliasSet = new Set(candidateStudentIds);
      setStudents((prev) =>
        prev.map((s) =>
          s.id === id || s.docId === targetStudentDocId ? updatedStudent : s
        )
      );
      setInstallments((prev) => [
        ...prev.filter((inst) => !aliasSet.has(inst.studentId)),
        ...nextStudentInstallments.sort((a, b) => a.installmentNumber - b.installmentNumber)
      ]);
    } catch (err) {
      console.error("[StudentUpdate] Failed to atomically update student in Firestore:", err);
      handleFirestoreError(err, OperationType.UPDATE, `students/${id}`);
      throw err;
    }
  };

  const handleApproveTransferRequest = async (request: TransferRequest) => {
    try {
      const res = await authFetch(`/api/transfers/${encodeURIComponent(request.id)}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to approve transfer request.");
      }

      // Remove the transferred student from local state list
      setStudents((prev) => prev.filter((s) => s.id !== request.student_code));
      alert(`Transfer request for student ${request.student_name} approved successfully.`);
    } catch (err: any) {
      console.error("Failed to approve transfer request:", err);
      alert(err?.message || "Failed to approve transfer request. Please try again.");
    }
  };

  const handleRejectTransferRequest = async (request: TransferRequest) => {
    try {
      const res = await authFetch(`/api/transfers/${encodeURIComponent(request.id)}/reject`, {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to reject transfer request.");
      }

      alert(`Transfer request for student ${request.student_name} rejected.`);
    } catch (err: any) {
      console.error("Failed to reject transfer request:", err);
      alert(err?.message || "Failed to reject transfer request. Please try again.");
    }
  };

  const handleDeleteStudent = async (id: string) => {
    const user = auth.currentUser;
    if (!user) return;

    const targetStudent = students.find((s) => s.id === id || s.docId === id);
    const targetStudentDocId = targetStudent?.docId || id;

    try {
      // Remove from active local state immediately so it disappears from all institute views
      setStudents((prev) =>
        prev.filter((s) => s.id !== id && s.id !== targetStudentDocId && s.docId !== targetStudentDocId)
      );

      // Layer 4: soft-delete student doc (preserve studentCode/serialNo and instituteId for transfers)
      await updateDoc(doc(db, "students", targetStudentDocId), {
        isDeleted: true,
        deleted_status: 1,
        deletedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      console.error("Failed to soft-delete student in Firestore:", err);
      handleFirestoreError(err, OperationType.UPDATE, `students/${targetStudentDocId}`);
    }
  };

  // Layer 2: Batches CRUD (batches/{batchId})
  const handleAddBatch = async (batchData: Partial<Batch>) => {
    const user = auth.currentUser;
    if (!user) return;

    const startTime = batchData.startTime || "03:00 PM";
    const endTime = batchData.endTime || "04:30 PM";
    const newBatchRef = doc(collection(db, "batches"));
    const newBatch: Batch = {
      id: newBatchRef.id,
      instituteId: user.uid,
      name: batchData.name || "New Tuition Batch",
      timings: `${startTime} - ${endTime}`,
      startTime,
      endTime,
      capacity: Number(batchData.capacity) || 15,
      days: Array.isArray(batchData.days) ? batchData.days : ["Mon", "Wed", "Fri"],
      assignedTeacherIds: Array.isArray(batchData.assignedTeacherIds) ? batchData.assignedTeacherIds : [],
      targetClass: batchData.targetClass || ""
    };

    try {
      await setDoc(newBatchRef, {
        instituteId: user.uid,
        name: newBatch.name,
        timings: newBatch.timings,
        startTime: newBatch.startTime,
        endTime: newBatch.endTime,
        capacity: newBatch.capacity,
        days: newBatch.days,
        assignedTeacherIds: newBatch.assignedTeacherIds,
        targetClass: newBatch.targetClass,
        createdAt: serverTimestamp()
      });
      setBatches((prev) => (prev.some((b) => b.id === newBatch.id) ? prev : [...prev, newBatch]));
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `batches/${newBatch.id}`);
    }
  };

  const handleUpdateBatch = async (id: string, batchData: Partial<Batch>) => {
    const user = auth.currentUser;
    if (!user) return;

    const existing = batches.find((b) => b.id === id);
    if (!existing) return;

    const startTime = batchData.startTime !== undefined ? batchData.startTime : existing.startTime;
    const endTime = batchData.endTime !== undefined ? batchData.endTime : existing.endTime;
    const updatedBatch: Batch = {
      ...existing,
      instituteId: user.uid,
      name: batchData.name !== undefined ? batchData.name : existing.name,
      timings: `${startTime} - ${endTime}`,
      startTime,
      endTime,
      capacity: batchData.capacity !== undefined ? Number(batchData.capacity) : existing.capacity,
      days: Array.isArray(batchData.days) ? batchData.days : existing.days,
      assignedTeacherIds: batchData.assignedTeacherIds !== undefined ? batchData.assignedTeacherIds : existing.assignedTeacherIds,
      targetClass: batchData.targetClass !== undefined ? batchData.targetClass : existing.targetClass
    };

    setBatches((prev) => prev.map((b) => (b.id === id ? updatedBatch : b)));

    try {
      await setDoc(
        doc(db, "batches", id),
        {
          instituteId: user.uid,
          name: updatedBatch.name,
          timings: updatedBatch.timings,
          startTime: updatedBatch.startTime,
          endTime: updatedBatch.endTime,
          capacity: updatedBatch.capacity,
          days: updatedBatch.days,
          assignedTeacherIds: updatedBatch.assignedTeacherIds,
          targetClass: updatedBatch.targetClass,
          updatedAt: serverTimestamp()
        },
        { merge: true }
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `batches/${id}`);
    }
  };

  const handleDeleteBatch = async (id: string) => {
    const user = auth.currentUser;
    if (!user) return;

    const affected = students.filter((s) => s.batchId === id);
    setBatches((prev) => prev.filter((b) => b.id !== id));
    setStudents((prev) => prev.map((s) => (s.batchId === id ? { ...s, batchId: null } : s)));

    try {
      for (const s of affected) {
        await updateDoc(doc(db, "students", s.id), { batchId: null });
      }
      await deleteDoc(doc(db, "batches", id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `batches/${id}`);
    }
  };

  // Layer 5: Attendance registries marking (attendance/{recordId})
  const handleMarkAttendance = async (
    date: string,
    records: { [studentId: string]: "Present" | "Absent" | "Late" }
  ) => {
    if (isSubscribed === false) {
      setSubscriptionAlert("Subscription Expired. Please renew to add or modify data.");
      return;
    }
    const user = auth.currentUser;
    if (!user) return;

    try {
      const updatedAttendance = [...attendance];
      const newLogs: NotificationLog[] = [];

      for (const [studentId, rawStatus] of Object.entries(records)) {
        const status = normalizeAttendanceStatus(rawStatus);
        const student = students.find((s) => s.id === studentId);
        const recordId = `${user.uid}_${date}_${studentId}`;
        const batchId = student?.batchId || "";

        const existingIdx = updatedAttendance.findIndex((a) => a.date === date && a.studentId === studentId);
        if (existingIdx !== -1) {
          updatedAttendance[existingIdx] = {
            ...updatedAttendance[existingIdx],
            id: recordId,
            instituteId: user.uid,
            batchId,
            status
          };
        } else {
          updatedAttendance.push({
            id: recordId,
            instituteId: user.uid,
            batchId,
            date,
            studentId,
            status
          });
        }

        await setDoc(doc(db, "attendance", recordId), {
          instituteId: user.uid,
          batchId,
          studentId,
          date,
          status
        });

        if (status === "Absent" && student?.parentMobile) {
          newLogs.push({
            id: `LOG-${Math.floor(1000 + Math.random() * 9000)}`,
            studentId: student.id,
            type: "absent_alert",
            recipientMobile: student.parentMobile,
            text: `Absence Alert: ${student.name} was marked ABSENT today (${date}) at ${settings.name || "ClasSetu"}.`,
            sentAt: new Date().toISOString(),
            status: "Logged"
          });
        }
      }

      setAttendance(updatedAttendance);
      if (newLogs.length > 0) {
        setLogs((prev) => [...newLogs, ...prev]);
      }

      // Trigger authenticated backend route to process WhatsApp dispatch strictly from Firestore parentMobile
      try {
        await authFetch("/api/attendance/mark", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            date,
            records: Object.fromEntries(
              Object.entries(records).map(([sid, st]) => [sid, normalizeAttendanceStatus(st)])
            )
          })
        });
      } catch (apiErr) {
        console.error("Backend WhatsApp dispatcher loop failed to execute:", apiErr);
      }
    } catch (err) {
      console.error("Failed to mark attendance in Firestore:", err);
      handleFirestoreError(err, OperationType.UPDATE, `attendance`);
    }
  };

  // Layer 6: Fees cash payment clear logs (fees/{feeId})
  const handlePayInstallment = async (installmentId: string, amountPaid: number) => {
    if (isSubscribed === false) {
      setSubscriptionAlert("Subscription Expired. Please renew to add or modify data.");
      return;
    }
    const user = auth.currentUser;
    if (!user) return;

    try {
      const existing = installments.find((i) => i.id === installmentId);
      if (!existing) return;

      const payAmount = Number(amountPaid) || 0;
      const newPaidTotal = Math.min(existing.amount, (existing.paidAmount || 0) + payAmount);
      const paymentDate = new Date().toISOString().split("T")[0];
      const newStatus: FeeInstallment["status"] =
        newPaidTotal >= existing.amount
          ? "Paid"
          : newPaidTotal > 0
          ? "Partially Paid"
          : "Unpaid";

      const newDue = Math.max(0, existing.amount - newPaidTotal);
      const student = students.find((s) => s.id === existing.studentId);
      const studentTotalFee = Number(student?.totalFee ?? student?.totalFees ?? student?.feesAmount ?? 0) || 0;
      const studentInsts = installments.map((i) =>
        i.id === installmentId ? { ...i, paidAmount: newPaidTotal } : i
      ).filter((i) => i.studentId === existing.studentId);
      const nextStudentPaid = studentInsts.reduce((sum, i) => sum + (i.paidAmount || 0), 0);
      const nextStudentPending = Math.max(0, studentTotalFee - nextStudentPaid);

      const updated: FeeInstallment = {
        ...existing,
        instituteId: user.uid,
        studentName: student?.name || existing.studentName || "",
        totalFee: studentTotalFee || existing.totalFee,
        paymentTerms: student?.paymentTerms || student?.feesPlan || existing.paymentTerms,
        paidAmount: newPaidTotal,
        dueAmount: newDue,
        pendingAmount: newDue,
        paymentDate,
        status: newStatus
      };

      const batch = writeBatch(db);
      batch.set(
        doc(db, "fees", installmentId),
        {
          instituteId: user.uid,
          studentId: updated.studentId,
          studentName: updated.studentName,
          totalFee: updated.totalFee ?? studentTotalFee,
          paymentTerms: updated.paymentTerms ?? "quarterly",
          installmentNumber: updated.installmentNumber,
          amount: updated.amount,
          dueAmount: newDue,
          pendingAmount: newDue,
          dueDate: updated.dueDate,
          paidAmount: updated.paidAmount,
          paymentDate: updated.paymentDate,
          status: updated.status,
          updatedAt: serverTimestamp()
        },
        { merge: true }
      );
      if (student) {
        batch.update(doc(db, "students", student.id), {
          paidAmount: nextStudentPaid,
          pendingFee: nextStudentPending,
          updatedAt: serverTimestamp()
        });
      }
      await batch.commit();

      setInstallments((prev) => prev.map((i) => (i.id === installmentId ? updated : i)));
      if (student) {
        setStudents((prev) =>
          prev.map((s) =>
            s.id === student.id ? { ...s, paidAmount: nextStudentPaid, pendingFee: nextStudentPending } : s
          )
        );
      }
    } catch (err) {
      console.error("Failed to log fee payment in Firestore:", err);
      handleFirestoreError(err, OperationType.UPDATE, `fees/${installmentId}`);
    }
  };

  // Trigger outbound fee reminder via authenticated backend (no client-supplied parentMobile)
  const handleTriggerReminder = async (studentId: string, installmentId: string) => {
    const user = auth.currentUser;
    if (!user) return;

    const student = students.find((s) => s.id === studentId);
    const installment = installments.find((i) => i.id === installmentId);
    if (!student || !installment) return;

    try {
      const res = await authFetch("/api/fees/reminder-trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId,
          feeId: installmentId
        })
      });
      const data = await res.json();
      if (data.log) {
        setLogs((prev) => [data.log, ...prev]);
      } else {
        setLogs((prev) => [
          {
            id: `LOG-${Math.floor(1000 + Math.random() * 9000)}`,
            studentId,
            type: "fee_reminder",
            recipientMobile: student.parentMobile || "On file",
            text: `Fee Reminder Update: Tuition fees pending of ₹${installment.amount - (installment.paidAmount || 0)} (Due: ${installment.dueDate}).`,
            sentAt: new Date().toISOString(),
            status: res.ok ? "Sent" : "Logged"
          },
          ...prev
        ]);
      }
    } catch (err) {
      console.error("Failed to process fee reminder:", err);
    }
  };

  // Issue broadcast notice board update (kept in session state; no users/{uid} write)
  const handleSendNotice = async (noticeData: Partial<Notice> & { selectedStudentIds?: string[] }) => {
    const user = auth.currentUser;
    if (!user) return;

    const selectedMedium = noticeData.medium || "WhatsApp";
    const newNotice: Notice = {
      id: `NTC-${Math.floor(100 + Math.random() * 900)}`,
      title: noticeData.title || "Announcement",
      body: noticeData.body || "",
      recipientType: noticeData.recipientType || "All Students",
      recipients: Array.isArray(noticeData.selectedStudentIds) ? noticeData.selectedStudentIds : [],
      sentAt: new Date().toISOString(),
      status: "Delivered",
      medium: selectedMedium
    };

    const targetStudents =
      noticeData.recipientType === "Selected Students"
        ? students.filter((s) => newNotice.recipients.includes(s.id))
        : students;

    const createdLogs: NotificationLog[] = targetStudents.map((student) => ({
      id: `LOG-${Math.floor(1000 + Math.random() * 9000)}`,
      studentId: student.id,
      type: "notice",
      recipientMobile: student.parentMobile || student.alternateMobile || "On file",
      text: `NOTICE (${newNotice.title}): ${newNotice.body}`,
      sentAt: new Date().toISOString(),
      status: "Published",
      medium: "SMS"
    }));

    setNotices((prev) => [newNotice, ...prev]);
    setLogs((prev) => [...createdLogs, ...prev]);
  };

  // Dedicated Absent Student WhatsApp notification (server reads parentMobile from Firestore)
  const handleSendAbsentWhatsApp = async (studentId: string, customText?: string) => {
    if (isSubscribed === false) {
      setSubscriptionAlert("Subscription Expired. Please renew to add or modify data.");
      return { success: false, error: "Subscription Expired" };
    }
    if (instituteData?.isWhatsAppEnabled === false) {
      return { success: false, error: "WhatsApp alerts are disabled for this institute by the administrator." };
    }
    const todayDate = new Date().toISOString().split("T")[0];

    try {
      const res = await authFetch("/api/absent/send-whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId,
          date: todayDate,
          customMessage: customText
        })
      });
      const data = await res.json();
      if (data.log) {
        setLogs((prev) => [data.log, ...prev]);
      }
      return data;
    } catch (err: any) {
      console.error("Failed to dispatch absent WhatsApp:", err);
      return { success: false, error: err.message };
    }
  };

  // Bulk Absent Students WhatsApp notification (server reads parentMobile from Firestore)
  const handleSendAllAbsentWhatsApp = async (date: string, batchId?: string, customText?: string) => {
    if (isSubscribed === false) {
      setSubscriptionAlert("Subscription Expired. Please renew to add or modify data.");
      return { success: false, error: "Subscription Expired" };
    }
    if (instituteData?.isWhatsAppEnabled === false) {
      return { success: false, error: "WhatsApp alerts are disabled for this institute by the administrator." };
    }
    const absentRecords = attendance.filter((a) => a.date === date && a.status === "Absent");
    let targetStudents = students.filter((s) => absentRecords.some((a) => a.studentId === s.id));
    if (batchId) {
      targetStudents = targetStudents.filter((s) => s.batchId === batchId);
    }
    if (targetStudents.length === 0) {
      return { success: false, error: "No absent students found for the selected criteria" };
    }

    const payload = targetStudents.map((s) => ({
      studentId: s.id,
      customMessage: customText
    }));

    try {
      const res = await authFetch("/api/absent/bulk-whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentIds: targetStudents.map((s) => s.id),
          date,
          records: payload
        })
      });
      const data = await res.json();
      if (data.logs && Array.isArray(data.logs)) {
        setLogs((prev) => [...data.logs, ...prev]);
      }
      return data;
    } catch (err: any) {
      console.error("Failed to dispatch bulk absent WhatsApp:", err);
      return { success: false, error: err.message };
    }
  };

  // Layer 1: Update institute profile in institutes/{ownerUid} (never store whatsappConfig or accessToken)
  const handleUpdateSettings = async (updatedSettings: InstituteSettings) => {
    const user = auth.currentUser;
    if (!user) return;

    setSettings(updatedSettings);

    try {
      const instRef = doc(db, "institutes", user.uid);
      await setDoc(
        instRef,
        {
          instituteId: user.uid,
          name: updatedSettings.name,
          phone: updatedSettings.contact || updatedSettings.phone || "",
          logo: updatedSettings.logo || "🎓",
          address: updatedSettings.address || "",
          updatedAt: serverTimestamp()
        },
        { merge: true }
      );
    } catch (err) {
      console.error("Failed to update settings in Firestore:", err);
      handleFirestoreError(err, OperationType.UPDATE, `institutes/${user.uid}`);
    }
  };

  // Reset all student data locally on complete academic season clear
  const handleResetAllStudentData = () => {
    setStudents([]);
    setInstallments([]);
    setAttendance([]);
  };

  const handleAddTeacherState = (newTeacher: Teacher) => {
    setTeachers((prev) => {
      if (prev.some((t) => t.id === newTeacher.id)) return prev;
      return [...prev, newTeacher];
    });
  };

  const handleUpdateTeacherState = (updatedTeacher: Teacher) => {
    setTeachers((prev) => prev.map((t) => (t.id === updatedTeacher.id ? updatedTeacher : t)));
  };

  const handleDeleteTeacherState = (teacherId: string) => {
    setTeachers((prev) => prev.filter((t) => t.id !== teacherId));
  };

  // Commit manual batch allocator assignment
  const handleFinalizeSchedule = async (assignments: { studentId: string; batchId: string | null }[]) => {
    const user = auth.currentUser;
    if (!user) {
      throw new Error("Please sign in to update student batch assignments.");
    }

    const previousStudents = students;
    const normalizedAssignments = assignments.map((a) => ({
      studentId: a.studentId,
      batchId: a.batchId || ""
    }));

    const updatedStudents = students.map((s) => {
      const match = normalizedAssignments.find(
        (a) => a.studentId === s.id || (s.docId && a.studentId === s.docId)
      );
      if (match) {
        return { ...s, batchId: match.batchId };
      }
      return s;
    });

    setStudents(updatedStudents);

    try {
      for (const assignment of normalizedAssignments) {
        const targetStudent = previousStudents.find(
          (s) => s.id === assignment.studentId || (s.docId && s.docId === assignment.studentId)
        );
        const targetDocId = targetStudent?.docId || assignment.studentId;
        await updateDoc(doc(db, "students", targetDocId), {
          batchId: assignment.batchId,
          updatedAt: serverTimestamp()
        });
      }
    } catch (err) {
      console.error("Failed to finalize schedule:", err);
      setStudents(previousStudents);
      handleFirestoreError(err, OperationType.UPDATE, `students`);
      throw err;
    }
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3 text-slate-500">
          <div className="w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-semibold tracking-wide uppercase">Verifying Portal Access...</p>
        </div>
      </div>
    );
  }

  // Render Login state block if unauthenticated
  if (!isAuthenticated) {
    return (
      <AuthPage
        onLoginSuccess={handleLoginSuccess}
        externalError={authAccessError}
        onClearExternalError={() => setAuthAccessError("")}
      />
    );
  }

  // Wait for initial institute status check before revealing the dashboard
  if (instituteStatusChecking) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3 text-slate-500">
          <div className="w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-semibold tracking-wide uppercase">Checking Account Status...</p>
        </div>
      </div>
    );
  }

  // Real-time Account Suspended / Subscription Inactive lock screen
  if (accountLock.blocked && accountLock.kind) {
    return (
      <AccountSuspendedScreen
        kind={accountLock.kind}
        instituteName={settings.name}
        userEmail={adminUser?.email}
        onSignOut={handleLogout}
      />
    );
  }

  // Navigation tab templates configuration
  const tabsConfig = [
    { 
      id: "dashboard", 
      line1: "Dashboard Hub", 
      line2: "Live analytics & core trackers", 
      line3: "Quick admission form active", 
      icon: "📊" 
    },
    { 
      id: "students", 
      line1: "Students Database", 
      line2: "Student directory & personal folders", 
      line3: "Edit personal detail sheets", 
      icon: "👥" 
    },
    { 
      id: "batches", 
      line1: "Batches & Timings", 
      line2: "Course & lecture calendars", 
      line3: "Group timings configuration", 
      icon: "📅" 
    },
    { 
      id: "fees", 
      line1: "Dues & Receipts", 
      line2: "Installments ledger tracker", 
      line3: "Record cash & bank clearings", 
      icon: "💵" 
    },
    { 
      id: "whatsapp", 
      line1: "Absentee WhatsApp", 
      line2: "Notify absent students' parents", 
      line3: "1-Click WhatsApp & automated alerts", 
      icon: "💬" 
    },
    { 
      id: "ai_scheduler", 
      line1: "Batch Allocator", 
      line2: "Manage student timing slots", 
      line3: "Rosters alignments & search filters", 
      icon: "🔄" 
    },
    { 
      id: "billing", 
      line1: "Billing & Plans", 
      line2: "Pay As You Go usage & ledger", 
      line3: "WhatsApp & SMS API bills", 
      icon: "💳" 
    },
    { 
      id: "reports", 
      line1: "Settings & Audits", 
      line2: "Custom branding & variables", 
      line3: "Classes & terms setups", 
      icon: "⚙️" 
    }
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans transition-all duration-300">
      
      {/* Real-time subscription check warning banner */}
      {isSubscribed === false && (
        <div className="bg-rose-900 text-white font-bold px-4 py-3 text-xs text-center border-b border-rose-950 flex items-center justify-center gap-2.5 animate-pulse shadow-md z-50 sticky top-0">
          <AlertTriangle className="w-4 h-4 text-white flex-shrink-0" />
          <span className="tracking-wide">Subscription Expired. Read-only mode is active. You can still view, search, and download your existing reports/PDFs, but adding or modifying data is frozen.</span>
        </div>
      )}

      {/* Action Blocked Overlay Modal */}
      {subscriptionAlert && (
        <div 
          className="fixed inset-0 bg-slate-900/70 backdrop-blur-xs z-50 flex items-center justify-center p-4 select-none touch-none overscroll-none"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSubscriptionAlert(null);
          }}
        >
          <div className="bg-white rounded-3xl shadow-2xl border border-amber-100 w-full max-w-md overflow-hidden p-6 text-center space-y-4 animate-fade-in touch-auto select-text">
            <div className="mx-auto w-12 h-12 bg-amber-50 text-amber-500 rounded-full flex items-center justify-center border border-amber-200">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-display text-lg font-black text-slate-800">Operation Blocked</h3>
              <p className="text-slate-600 text-xs mt-2 leading-relaxed font-semibold">
                {subscriptionAlert}
              </p>
            </div>
            <div className="pt-2">
              <button
                onClick={() => setSubscriptionAlert(null)}
                className="w-full py-3 bg-slate-900 hover:bg-slate-800 text-white font-bold rounded-xl text-xs uppercase tracking-wider transition-all cursor-pointer h-11"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}
      
      {/* --- DASHBOARD HEADER --- */}
      <header className="bg-slate-900 text-white sticky top-0 z-30 shadow-md border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 md:px-8 h-18 flex justify-between items-center">
          
          {/* Logo & Institute names branding */}
          <div className="flex items-center gap-3">
            <div className="text-2xl bg-emerald-600 h-10 w-10 mt-0.5 rounded-xl shadow-inner flex items-center justify-center select-none overflow-hidden">
              {settings.logo && (settings.logo.startsWith("data:image") || settings.logo.startsWith("http")) ? (
                <img src={settings.logo} alt="Logo" className="w-full h-full object-cover" />
              ) : (
                settings.logo || "🎓"
              )}
            </div>
            <div>
              <h1 className="font-display font-black text-lg tracking-tight uppercase leading-none">
                {settings.name || "ClasSetu"}
              </h1>
            </div>
          </div>

          {/* Unified Desktop & Mobile Header Actions */}
          <div className="flex items-center gap-3 sm:gap-4 font-semibold relative">
            {/* Live Indicator (only on desktop/laptop) */}
            <div className="hidden lg:flex bg-slate-800/80 py-1.5 px-3 rounded-full border border-slate-700/60 items-center gap-2 select-none">
              <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block animate-pulse"></span>
              <span className="text-slate-300 text-[10px] uppercase font-bold tracking-wider">Live Active Hub</span>
            </div>

            {/* Current Active Module Name Badge (Desktop only) */}
            <div className="hidden sm:flex items-center gap-2 bg-emerald-950/40 text-emerald-400 border border-emerald-900/30 px-3 py-1.5 rounded-xl text-xs font-bold leading-none select-none">
              <span className="text-sm">{tabsConfig.find(t => t.id === activeTab)?.icon}</span>
              <span className="truncate">{tabsConfig.find(t => t.id === activeTab)?.line1}</span>
            </div>

            {/* Unified 3-line Menu Button (Hamburger) */}
            <button
              onClick={() => setMenuOpen(!menuOpen)}
              className="p-2.5 bg-slate-800 hover:bg-slate-750 text-slate-100 hover:text-white rounded-xl border border-slate-700 transition-all cursor-pointer flex items-center justify-center gap-2"
              id="unified-workspace-menu-trigger"
              title="Workspace Menu"
            >
              <span className="font-extrabold text-[10px] uppercase tracking-wider hidden md:inline select-none">Workspace Menu</span>
              {menuOpen ? <X className="w-5 h-5 text-rose-450" /> : <Menu className="w-5 h-5 text-emerald-400" />}
            </button>
          </div>

        </div>
      </header>

      {/* --- UNIFIED NAVIGATION DROPDOWN (DESKTOP & MOBILE) --- */}
      <AnimatePresence>
        {menuOpen && (
          <>
            {/* Click-away backdrop */}
            <div 
              className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-xs transition-opacity"
              onClick={() => setMenuOpen(false)}
            />
            
            {/* The Dropdown Panel */}
            <motion.div
              initial={{ opacity: 0, y: -20, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -20, scale: 0.98 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
              className="fixed left-0 right-0 top-18 bg-slate-900 border-b border-slate-800 shadow-2xl z-40 max-h-[85vh] overflow-y-auto"
            >
              <div className="max-w-7xl mx-auto px-4 md:px-8 py-6 md:py-8">
                
                {/* Heading info */}
                <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-6">
                  <div>
                    <h3 className="text-xs font-black uppercase tracking-widest text-slate-400">
                      Workspace Modules
                    </h3>
                    <p className="text-[11px] text-emerald-400 font-bold mt-1">
                       {tabsConfig.length} Modules Connected • Instant Real-time Database Sync
                    </p>
                  </div>
                  
                  {/* Current Selected badge */}
                  <div className="bg-emerald-950/80 text-emerald-400 border border-emerald-800/40 px-3 py-1 rounded-full text-[10px] font-bold">
                    Active Screen: {tabsConfig.find(t => t.id === activeTab)?.line1}
                  </div>
                </div>

                {/* Modules Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {tabsConfig.map((tab) => {
                    const isActive = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        onClick={() => {
                          setActiveTab(tab.id);
                          setMenuOpen(false);
                        }}
                        className={`w-full text-left p-4 rounded-xl transition-all border flex items-start gap-4 cursor-pointer group select-none ${
                          isActive 
                            ? "bg-slate-800 border-emerald-500/30 text-white shadow-xl" 
                            : "bg-slate-850 hover:bg-slate-800 border-transparent hover:border-slate-800 text-slate-300 hover:text-white"
                        }`}
                      >
                        <span className="text-2xl pt-0.5 bg-slate-900 p-2.5 rounded-xl border border-slate-800 group-hover:border-slate-750 transition-colors">
                          {tab.icon}
                        </span>
                        <div className="space-y-0.5 min-w-0 flex-1">
                          <p className={`text-sm font-extrabold truncate ${isActive ? "text-emerald-400 font-black" : "text-slate-200 group-hover:text-white"}`}>
                            {tab.line1}
                          </p>
                          <p className="text-xs text-slate-400 font-medium truncate mt-0.5">
                            {tab.line2}
                          </p>
                          <p className="text-[9px] uppercase tracking-wider font-extrabold text-slate-500 truncate mt-1">
                            {tab.line3}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Footer Account & Options */}
                <div className="border-t border-slate-800 mt-6 pt-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-600/20 text-emerald-400 flex items-center justify-center font-bold text-base border border-emerald-500/20">
                      {(adminUser?.name || "A")[0].toUpperCase()}
                    </div>
                    <div>
                      <h4 className="font-extrabold text-slate-200 text-xs">
                        {adminUser?.name || "Administrator"}
                      </h4>
                      <p className="text-[10px] text-slate-400 font-mono mt-0.5">
                        {adminUser?.email || "No Session Detected"}
                      </p>
                    </div>
                  </div>

                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      setShowLogoutConfirm(true);
                    }}
                    className="flex items-center justify-center gap-2 py-2.5 px-5 bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white rounded-xl text-xs font-black transition-all cursor-pointer shadow-lg shadow-rose-600/10"
                  >
                    <LogOut className="w-4 h-4" /> Log Out Portal Session
                  </button>
                </div>

              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* --- SIDEBAR + MAIN CONTENT AREA (3-LINE NAVIGATION SPLIT LAYOUT) --- */}
      <div className="flex-1 max-w-7xl mx-auto w-full px-4 md:px-8 py-8 flex gap-8">
        
         {/* Right Main Content Frame */}
         <div className="flex-1 min-w-0">
           {activeTab === "dashboard" && (
             <DashboardView 
               students={students} 
               batches={batches} 
               installments={installments} 
               attendance={attendance} 
               instituteData={instituteData}
               transferRequests={transferRequests}
               onApproveRequest={handleApproveTransferRequest}
               onRejectRequest={handleRejectTransferRequest}
               onNavigate={(id, action) => {
                  setActiveTab(id);
                  if (id === "students" && action === "add") {
                    setAutoOpenAddStudent(true);
                  }
                }}
               
             />
           )}

           {activeTab === "students" && (
             <StudentManagerView 
               students={students} 
               setStudents={setStudents}
               batches={batches} 
               installments={installments} 
               attendance={attendance}
               onAddStudent={handleAddStudent}
               onUpdateStudent={handleUpdateStudent}
               onDeleteStudent={handleDeleteStudent}
                autoOpenAdd={autoOpenAddStudent}
                onResetAutoOpenAdd={() => setAutoOpenAddStudent(false)}
                onRefreshStudents={handleRefreshStudents}
                isSubscribed={isSubscribed}
                onSubscriptionBlocked={() => setSubscriptionAlert("Subscription Expired. Please renew to add or modify data.")}
               onPayInstallment={handlePayInstallment}
             />
           )}

           {activeTab === "batches" && (
             <BatchAttendanceView 
                teachers={teachers}
               students={students} 
               batches={batches} 
               attendance={attendance}
               onAddBatch={handleAddBatch}
               onUpdateBatch={handleUpdateBatch}
               onDeleteBatch={handleDeleteBatch}
               onMarkAttendance={handleMarkAttendance}
                isSubscribed={isSubscribed}
                onSubscriptionBlocked={() => setSubscriptionAlert("Subscription Expired. Please renew to add or modify data.")}
                instituteData={instituteData}
             />
           )}

           {activeTab === "fees" && (
             <FeesManagerView 
               students={students} 
               installments={installments}
                batches={batches} 
               onPayInstallment={handlePayInstallment}
               onTriggerReminder={handleTriggerReminder}
                isSubscribed={isSubscribed}
                onSubscriptionBlocked={() => setSubscriptionAlert("Subscription Expired. Please renew to add or modify data.")}
                settings={settings}
             />
           )}

           {activeTab === "whatsapp" && (
             <WhatsAppCenterView 
               students={students} 
               batches={batches}
               attendance={attendance}
               notices={notices} 
               logs={logs}
               settings={settings}
               onMarkAttendance={handleMarkAttendance}
               onSendAbsentWhatsApp={handleSendAbsentWhatsApp}
               onSendAllAbsentWhatsApp={handleSendAllAbsentWhatsApp}
               isSubscribed={isSubscribed}
               onSubscriptionBlocked={() => setSubscriptionAlert("Subscription Expired. Please renew to add or modify data.")}
               instituteData={instituteData}
             />
           )}

           {activeTab === "ai_scheduler" && (
             <AIBatchSchedulerView 
               students={students}
               batches={batches}
               onFinalizeSchedule={handleFinalizeSchedule}
                isSubscribed={isSubscribed}
                onSubscriptionBlocked={() => setSubscriptionAlert("Subscription Expired. Please renew to add or modify data.")}
             />
           )}

           {activeTab === "billing" && (
             <BillingManagerView 
               instituteData={instituteData}
               logs={logs}
               settings={settings}
               isSubscribed={isSubscribed}
             />
           )}

           {activeTab === "reports" && (
             <ReportsSettingsView 
                teachers={teachers}
                onAddTeacherState={handleAddTeacherState}
                onUpdateTeacherState={handleUpdateTeacherState}
                onDeleteTeacherState={handleDeleteTeacherState}
               settings={settings} 
               onUpdateSettings={handleUpdateSettings}
               batches={batches}
               students={students}
               installments={installments}
               attendance={attendance}
                onResetAllStudentData={handleResetAllStudentData}
                isSubscribed={isSubscribed}
                onSubscriptionBlocked={() => setSubscriptionAlert("Subscription Expired. Please renew to add or modify data.")}
             />
           )}
         </div>

      </div>

      {/* --- SYSTEM FOOTER --- */}
      <footer className="bg-white border-t border-slate-200 mt-12 py-6 text-center text-[11px] text-slate-400">
        <div className="max-w-7xl mx-auto px-8 flex flex-col md:flex-row justify-between items-center gap-2">
          <p>© {new Date().getFullYear()} ClasSetu Premium SaaS • Encrypted administration workspace.</p>
          <div className="flex gap-4 font-semibold text-slate-400">
            <span>Server Status: Online</span>
            <span>Region: Secure Cloud</span>
          </div>
        </div>
      </footer>

      {/* --- LOGOUT CONFIRMATION BOTTOM SHEET --- */}
      <AnimatePresence>
        {showLogoutConfirm && (
          <>
            {/* Backdrop overlay */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowLogoutConfirm(false)}
              className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-50 transition-opacity"
            />
            
            {/* Slide-out Bottom Sheet */}
            <motion.div
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: "spring", damping: 28, stiffness: 280 }}
              className="fixed bottom-0 left-0 right-0 bg-white rounded-t-3xl shadow-2xl border-t border-slate-200/80 z-50 max-h-[85vh] overflow-y-auto pb-safe md:max-w-xl md:mx-auto md:bottom-4 md:rounded-2xl md:border"
            >
              <div className="p-6 md:p-8">
                {/* Visual Accent drag indicator on mobile */}
                <div className="flex justify-center mb-5 md:hidden">
                  <div className="w-12 h-1.5 bg-slate-200 rounded-full"></div>
                </div>

                <div className="flex items-start gap-4 mb-6">
                  <div className="bg-rose-50 text-rose-600 p-3.5 rounded-2xl flex-shrink-0 animate-pulse">
                    <LogOut className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-lg font-extrabold text-slate-900 leading-tight">
                      Sign Out of Workspace?
                    </h3>
                    <p className="text-xs font-semibold text-slate-400 mt-0.5">
                      ClasSetu Premium Administration
                    </p>
                  </div>
                </div>

                <p className="text-sm text-slate-600 leading-relaxed mb-6">
                  Are you sure you want to log out of <strong>{settings.name || "ClasSetu"}</strong>? Your changes and database states are safely secured and synchronized in Cloud Firestore. You will be redirected to the secure login fold.
                </p>

                {/* Confirm & Cancel Actions */}
                <div className="flex flex-col-reverse sm:flex-row gap-3">
                  <button
                    onClick={() => setShowLogoutConfirm(false)}
                    className="flex-1 py-3 px-5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 transition-all cursor-pointer text-center"
                  >
                    Stay Logged In
                  </button>
                  <button
                    onClick={async () => {
                      setShowLogoutConfirm(false);
                      setMenuOpen(false);
                      await handleLogout();
                    }}
                    className="flex-1 py-3 px-5 rounded-xl bg-rose-600 hover:bg-rose-700 active:bg-rose-800 text-white text-xs font-bold shadow-lg shadow-rose-600/15 hover:shadow-rose-600/25 transition-all cursor-pointer text-center"
                  >
                    Yes, Sign Out
                  </button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

    </div>
  );
}
